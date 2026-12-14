import { verifyAccessToken } from '../middleware/jwtAuth.js';
import { Trip } from '../models/Trip.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { boardStateManager } from '../services/boardStateManager.js';
import { evaluateRoomConflicts } from '../services/conflictDetector.js';

const LEADER_GRACE_MS = Number(process.env.LEADER_DISCONNECT_GRACE_MS) || 10000;

function envelope(event, tripId, payload) {
  return {
    event,
    tripId: tripId ? String(tripId) : null,
    payload,
    ts: Date.now()
  };
}

function summarizeOnlineUsers(roomState) {
  return Array.from(roomState.onlineUsers.values()).map((u) => ({
    userId: u.userId,
    displayName: u.displayName,
    role: u.role
  }));
}

export function attachTripGateway(io) {
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) {
      return next(new Error('Unauthorized: missing handshake JWT'));
    }
    try {
      const decoded = verifyAccessToken(token);
      socket.user = {
        id: decoded.sub,
        email: decoded.email,
        displayName: decoded.displayName,
        role: decoded.role
      };
      return next();
    } catch {
      return next(new Error('Unauthorized: invalid or expired handshake JWT'));
    }
  });

  const broadcastVoteResolved = async (tripId, itemId, lockWinner = true) => {
    try {
      const resolved = await boardStateManager.resolveVote({ tripId, itemId, lockWinner });
      const roomChannel = `trip:${tripId}`;
      io.to(roomChannel).emit(
        'trip.vote.resolved',
        envelope('trip.vote.resolved', tripId, {
          itemId: resolved.itemId,
          winningVenueId: resolved.winningVenueId,
          winningCandidate: resolved.winningCandidate,
          tally: resolved.tally
        })
      );
      io.to(roomChannel).emit(
        'trip.board.update',
        envelope('trip.board.update', tripId, {
          mutation: 'vote_resolved',
          itemId: resolved.itemId,
          item: resolved.item,
          items: resolved.items
        })
      );
      await evaluateRoomConflicts({ tripId, items: resolved.items, io });
      return resolved;
    } catch (err) {
      return null;
    }
  };

  io.on('connection', (socket) => {
    socket.joinedTrips = new Map();

    socket.on('trip.sync.ping', ({ tripId, clientSentAt } = {}) => {
      socket.emit(
        'trip.sync.pong',
        envelope('trip.sync.pong', tripId, {
          clientSentAt,
          serverReceivedAt: Date.now()
        })
      );
    });

    socket.on('trip.room.join', async ({ tripId } = {}, ack) => {
      try {
        if (!tripId) throw new Error('tripId is required');
        const trip = await Trip.findById(tripId);
        if (!trip) throw new Error('Trip Room not found');

        const isLeader = trip.leaderUserId.toString() === socket.user.id;
        const mappedRole = trip.participantRoles?.get(socket.user.id);
        const roomRole =
          socket.user.role === 'admin' ? 'admin' : isLeader ? 'leader' : mappedRole;

        if (!roomRole) {
          throw new Error('Forbidden: not a participant of this Trip Room');
        }

        const room = boardStateManager.rooms.get(String(tripId));
        const roomChannel = `trip:${tripId}`;
        await socket.join(roomChannel);
        socket.joinedTrips.set(String(tripId), roomRole);

        const existingPresence = room.onlineUsers.get(socket.user.id);
        if (existingPresence) {
          existingPresence.socketIds.add(socket.id);
        } else {
          room.onlineUsers.set(socket.user.id, {
            userId: socket.user.id,
            displayName: socket.user.displayName,
            role: roomRole,
            socketIds: new Set([socket.id])
          });
        }

        if (isLeader && (room.disconnectTimer || room.leaderDisconnected)) {
          if (room.disconnectTimer) {
            clearTimeout(room.disconnectTimer);
            room.disconnectTimer = null;
          }
          if (room.leaderDisconnected) {
            room.leaderDisconnected = false;
            io.to(roomChannel).emit(
              'trip.presence.update',
              envelope('trip.presence.update', tripId, {
                participantId: socket.user.id,
                displayName: socket.user.displayName,
                action: 'leader_reconnected',
                leaderDisconnected: false,
                participantCount: room.onlineUsers.size,
                onlineUsers: summarizeOnlineUsers(room)
              })
            );
          }
        }

        const presencePayload = {
          participantId: socket.user.id,
          displayName: socket.user.displayName,
          role: roomRole,
          action: 'joined',
          leaderDisconnected: room.leaderDisconnected,
          participantCount: room.onlineUsers.size,
          onlineUsers: summarizeOnlineUsers(room)
        };

        io.to(roomChannel).emit(
          'trip.presence.update',
          envelope('trip.presence.update', tripId, presencePayload)
        );

        const initialSync = {
          tripId: String(tripId),
          roomRole,
          leaderDisconnected: room.leaderDisconnected,
          items: boardStateManager.getItemsArray(room),
          onlineUsers: summarizeOnlineUsers(room)
        };

        if (typeof ack === 'function') ack({ ok: true, ...initialSync });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('trip.board.pin', async ({ tripId, payload } = {}, ack) => {
      try {
        const roomRole = socket.joinedTrips.get(String(tripId));
        if (!roomRole) throw new Error('Join the Trip Room before mutating the board.');

        const result = await boardStateManager.pinItem({
          tripId,
          user: { ...socket.user, roomRole },
          payload
        });

        io.to(`trip:${tripId}`).emit(
          'trip.board.update',
          envelope('trip.board.update', tripId, {
            mutation: 'pin',
            item: result.item,
            items: result.items
          })
        );

        await evaluateRoomConflicts({ tripId, items: result.items, io });

        if (typeof ack === 'function') ack({ ok: true, item: result.item });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('trip.board.move', async ({ tripId, payload } = {}, ack) => {
      try {
        const roomRole = socket.joinedTrips.get(String(tripId));
        if (!roomRole) throw new Error('Join the Trip Room before mutating the board.');

        const result = await boardStateManager.moveItem({
          tripId,
          user: { ...socket.user, roomRole },
          payload
        });

        if (result.conflict) {
          socket.emit(
            'trip.board.conflict',
            envelope('trip.board.conflict', tripId, result.conflict)
          );
          if (typeof ack === 'function') ack({ ok: false, conflict: result.conflict });
          return;
        }

        io.to(`trip:${tripId}`).emit(
          'trip.board.update',
          envelope('trip.board.update', tripId, {
            mutation: 'move',
            itemId: result.item._id,
            dayIndex: result.item.dayIndex,
            startTime: result.item.startTime,
            endTime: result.item.endTime,
            lifecycleStage: result.item.lifecycleStage,
            positionVersion: result.item.positionVersion,
            item: result.item,
            items: result.items
          })
        );

        await evaluateRoomConflicts({ tripId, items: result.items, io });

        if (typeof ack === 'function') ack({ ok: true, item: result.item });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('trip.board.stage', async ({ tripId, payload } = {}, ack) => {
      try {
        const roomRole = socket.joinedTrips.get(String(tripId));
        if (!roomRole) throw new Error('Join the Trip Room before mutating the board.');

        const result = await boardStateManager.transitionStage({
          tripId,
          user: { ...socket.user, roomRole },
          payload
        });

        io.to(`trip:${tripId}`).emit(
          'trip.board.update',
          envelope('trip.board.update', tripId, {
            mutation: 'stage',
            itemId: result.item._id,
            lifecycleStage: result.item.lifecycleStage,
            positionVersion: result.item.positionVersion,
            item: result.item,
            items: result.items
          })
        );

        if (typeof ack === 'function') ack({ ok: true, item: result.item });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('trip.board.remove', async ({ tripId, payload } = {}, ack) => {
      try {
        const roomRole = socket.joinedTrips.get(String(tripId));
        if (!roomRole) throw new Error('Join the Trip Room before mutating the board.');

        const result = await boardStateManager.removeItem({
          tripId,
          user: { ...socket.user, roomRole },
          itemId: payload?.itemId
        });

        io.to(`trip:${tripId}`).emit(
          'trip.board.update',
          envelope('trip.board.update', tripId, {
            mutation: 'remove',
            removedItemId: result.removedItemId,
            items: result.items
          })
        );

        if (typeof ack === 'function') ack({ ok: true, removedItemId: result.removedItemId });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('trip.board.vote', async ({ tripId, payload } = {}, ack) => {
      try {
        const roomRole = socket.joinedTrips.get(String(tripId));
        if (!roomRole) throw new Error('Join the Trip Room before voting.');

        const result = await boardStateManager.toggleCardVote({
          tripId,
          user: { ...socket.user, roomRole },
          payload
        });

        io.to(`trip:${tripId}`).emit(
          'trip.board.update',
          envelope('trip.board.update', tripId, {
            mutation: 'vote',
            item: result.item,
            items: result.items
          })
        );

        if (typeof ack === 'function') ack({ ok: true, item: result.item });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('trip.vote.open', async ({ tripId, payload } = {}, ack) => {
      try {
        const roomRole = socket.joinedTrips.get(String(tripId));
        if (!roomRole) throw new Error('Join the Trip Room before opening a vote.');

        const voteData = await boardStateManager.openVote({
          tripId,
          user: { ...socket.user, roomRole },
          payload,
          onAutoResolve: (expiredItemId) => broadcastVoteResolved(tripId, expiredItemId, true)
        });

        const roomChannel = `trip:${tripId}`;
        io.to(roomChannel).emit(
          'trip.vote.open',
          envelope('trip.vote.open', tripId, {
            itemId: voteData.itemId,
            candidateVenueIds: voteData.candidateVenueIds,
            candidates: voteData.candidates,
            closesAt: voteData.closesAt
          })
        );
        io.to(roomChannel).emit(
          'trip.board.update',
          envelope('trip.board.update', tripId, {
            mutation: 'vote_open',
            item: voteData.item,
            items: voteData.items
          })
        );

        if (typeof ack === 'function') {
          ack({
            ok: true,
            itemId: voteData.itemId,
            candidateVenueIds: voteData.candidateVenueIds,
            closesAt: voteData.closesAt
          });
        }
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('trip.vote.cast', async ({ tripId, payload } = {}, ack) => {
      try {
        const roomRole = socket.joinedTrips.get(String(tripId));
        if (!roomRole) throw new Error('Join the Trip Room before casting a vote.');

        const castResult = await boardStateManager.castVote({
          tripId,
          user: { ...socket.user, roomRole },
          payload
        });

        io.to(`trip:${tripId}`).emit(
          'trip.vote.cast',
          envelope('trip.vote.cast', tripId, castResult)
        );

        if (typeof ack === 'function') ack({ ok: true, ...castResult });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('trip.vote.resolve', async ({ tripId, payload } = {}, ack) => {
      try {
        const roomRole = socket.joinedTrips.get(String(tripId));
        if (roomRole !== 'leader' && roomRole !== 'admin') {
          throw new Error('Forbidden: Only the Trip Leader can manually resolve a vote.');
        }

        const resolved = await broadcastVoteResolved(
          tripId,
          payload?.itemId,
          payload?.lockWinner !== false
        );
        if (!resolved) throw new Error('Unable to resolve vote session.');

        if (typeof ack === 'function') ack({ ok: true, ...resolved });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('trip.chat.message', async ({ tripId, body } = {}, ack) => {
      try {
        const roomRole = socket.joinedTrips.get(String(tripId));
        if (!roomRole) throw new Error('Join the Trip Room before sending chat messages.');
        const cleanBody = String(body || '').trim();
        if (!cleanBody) throw new Error('Message body cannot be empty.');

        const msg = await ChatMessage.create({
          tripId,
          userId: socket.user.id,
          senderName: socket.user.displayName,
          type: 'chat',
          body: cleanBody.slice(0, 2000),
          ts: Date.now()
        });

        const msgPayload = {
          messageId: msg._id.toString(),
          userId: socket.user.id,
          senderName: socket.user.displayName,
          type: 'chat',
          body: msg.body,
          tsSeconds: Math.floor(msg.ts / 1000),
          ts: msg.ts
        };

        io.to(`trip:${tripId}`).emit(
          'trip.chat.message',
          envelope('trip.chat.message', tripId, msgPayload)
        );

        if (typeof ack === 'function') ack({ ok: true, message: msgPayload });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('disconnect', async () => {
      for (const [tripId, roomRole] of socket.joinedTrips.entries()) {
        const room = boardStateManager.rooms.get(String(tripId));
        if (!room) continue;

        const entry = room.onlineUsers.get(socket.user.id);
        if (entry) {
          entry.socketIds.delete(socket.id);
          if (entry.socketIds.size === 0) {
            room.onlineUsers.delete(socket.user.id);
          }
        }

        const roomChannel = `trip:${tripId}`;
        io.to(roomChannel).emit(
          'trip.presence.update',
          envelope('trip.presence.update', tripId, {
            participantId: socket.user.id,
            displayName: socket.user.displayName,
            role: roomRole,
            action: 'left',
            leaderDisconnected: room.leaderDisconnected,
            participantCount: room.onlineUsers.size,
            onlineUsers: summarizeOnlineUsers(room)
          })
        );

        const isLeader = room.leaderUserId === socket.user.id;
        const leaderStillOnline = room.onlineUsers.has(socket.user.id);
        if (isLeader && !leaderStillOnline && !room.disconnectTimer) {
          room.disconnectTimer = setTimeout(() => {
            room.disconnectTimer = null;
            if (!room.onlineUsers.has(socket.user.id)) {
              room.leaderDisconnected = true;
              io.to(roomChannel).emit(
                'trip.presence.update',
                envelope('trip.presence.update', tripId, {
                  participantId: socket.user.id,
                  displayName: socket.user.displayName,
                  action: 'leader_disconnected',
                  leaderDisconnected: true,
                  details:
                    'Trip Leader disconnected. Lock and room setting mutations are frozen until reconnection.',
                  participantCount: room.onlineUsers.size,
                  onlineUsers: summarizeOnlineUsers(room)
                })
              );
            }
          }, LEADER_GRACE_MS);
        }
      }
    });
  });
}
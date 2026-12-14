import mongoose from 'mongoose';
import { Trip } from '../models/Trip.js';
import { ItineraryItem } from '../models/ItineraryItem.js';
import { VenueMetadata } from '../models/VenueMetadata.js';

const roomsCache = new Map();

const VALID_TRANSITIONS = {
  drafting: ['voting', 'locked'],
  voting: ['drafting', 'locked'],
  locked: ['drafting']
};

function serializeItem(doc) {
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  return {
    ...obj,
    _id: obj._id.toString(),
    tripId: obj.tripId.toString(),
    venueId: obj.venueId ? obj.venueId.toString() : null,
    pinnedByUserId: obj.pinnedByUserId ? obj.pinnedByUserId.toString() : null
  };
}

class BoardStateManager {
  constructor() {
    this.rooms = roomsCache;
  }

  async getOrLoadRoom(tripId) {
    const key = String(tripId);
    if (this.rooms.has(key)) {
      return this.rooms.get(key);
    }

    if (mongoose.connection.readyState !== 1) return null;
    const trip = await Trip.findById(key);
    if (!trip) return null;

    const dbItems = await ItineraryItem.find({ tripId: trip._id }).sort({
      dayIndex: 1,
      startTime: 1
    });

    const itemsMap = new Map();
    dbItems.forEach((item) => {
      const serialized = serializeItem(item);
      itemsMap.set(serialized._id, serialized);
    });

    const roomState = {
      tripId: key,
      leaderUserId: trip.leaderUserId.toString(),
      destination: trip.destination,
      totalBudget: trip.totalBudget,
      totalBudgetCents: trip.totalBudgetCents,
      lockRoom: Boolean(trip.settings?.lockRoom),
      leaderDisconnected: false,
      disconnectTimer: null,
      onlineUsers: new Map(),
      items: itemsMap,
      activeVotes: new Map(),
      dirtyItemIds: new Set(),
      flushTimer: null
    };

    this.rooms.set(key, roomState);
    return roomState;
  }

  getItemsArray(roomState) {
    return Array.from(roomState.items.values()).sort((a, b) => {
      if (a.dayIndex !== b.dayIndex) return a.dayIndex - b.dayIndex;
      return String(a.startTime).localeCompare(String(b.startTime));
    });
  }

  scheduleFlush(roomState) {
    if (roomState.flushTimer) return;
    roomState.flushTimer = setTimeout(async () => {
      roomState.flushTimer = null;
      await this.flushDirtyItems(roomState.tripId);
    }, 400);
  }

  async flushDirtyItems(tripId) {
    const roomState = this.rooms.get(String(tripId));
    if (!roomState || roomState.dirtyItemIds.size === 0) return;

    const ids = Array.from(roomState.dirtyItemIds);
    roomState.dirtyItemIds.clear();

    const ops = [];
    for (const id of ids) {
      const item = roomState.items.get(id);
      if (!item) continue;
      ops.push({
        updateOne: {
          filter: { _id: new mongoose.Types.ObjectId(id) },
          update: {
            $set: {
              title: item.title,
              venueCode: item.venueCode,
              pricePerPerson: item.pricePerPerson,
              dietaryTags: item.dietaryTags || [],
              dayIndex: item.dayIndex,
              startTime: item.startTime,
              endTime: item.endTime,
              lifecycleStage: item.lifecycleStage,
              positionVersion: item.positionVersion,
              votes: item.votes || {},
              voteClosesAt: item.voteClosesAt || null
            }
          }
        }
      });
    }

    if (ops.length > 0) {
      await ItineraryItem.bulkWrite(ops);
    }
  }

  async pinItem({ tripId, user, payload }) {
    const room = await this.getOrLoadRoom(tripId);
    if (!room) throw Object.assign(new Error('Trip Room not found.'), { status: 404 });
    if (user.roomRole === 'viewer') {
      throw Object.assign(new Error('Forbidden: Viewers cannot pin itinerary items.'), { status: 403 });
    }
    if (room.lockRoom && user.roomRole !== 'leader' && user.role !== 'admin') {
      throw Object.assign(new Error('Room is locked by Leader.'), { status: 403 });
    }

    const {
      venueId = null,
      venueCode = null,
      title,
      category = 'activity',
      pricePerPerson = 0,
      dietaryTags = [],
      dayIndex = 1,
      startTime = '12:00',
      endTime = '13:30'
    } = payload || {};

    if (!title || !String(title).trim()) {
      throw Object.assign(new Error('Item title is required.'), { status: 400 });
    }

    const createdDoc = await ItineraryItem.create({
      tripId: room.tripId,
      venueId: venueId && mongoose.Types.ObjectId.isValid(venueId) ? venueId : null,
      venueCode,
      title: String(title).trim(),
      category,
      pricePerPerson: Number(pricePerPerson) || 0,
      dietaryTags: Array.isArray(dietaryTags) ? dietaryTags : [],
      dayIndex: Math.max(1, Number(dayIndex) || 1),
      startTime,
      endTime,
      lifecycleStage: 'drafting',
      pinnedByUserId: user.id,
      pinnedByName: user.displayName || 'Traveler',
      positionVersion: 1
    });

    const item = serializeItem(createdDoc);
    room.items.set(item._id, item);

    return { item, items: this.getItemsArray(room) };
  }

  async moveItem({ tripId, user, payload }) {
    const room = await this.getOrLoadRoom(tripId);
    if (!room) throw Object.assign(new Error('Trip Room not found.'), { status: 404 });
    if (user.roomRole === 'viewer') {
      throw Object.assign(new Error('Forbidden: Viewers cannot move itinerary items.'), { status: 403 });
    }

    const { itemId, dayIndex, startTime, endTime, expectedVersion, positionVersion } = payload || {};
    const item = room.items.get(String(itemId));
    if (!item) {
      throw Object.assign(new Error('Itinerary item not found.'), { status: 404 });
    }

    if (item.lifecycleStage === 'locked') {
      return {
        conflict: {
          conflictType: 'lockedItem',
          itemIds: [item._id],
          details: `"${item.title}" is Locked and cannot be moved without Leader override.`,
          currentItem: item
        }
      };
    }

    if (item.lifecycleStage === 'voting') {
      return {
        conflict: {
          conflictType: 'votingInProgress',
          itemIds: [item._id],
          details: `"${item.title}" is currently in an active contested-slot vote.`,
          currentItem: item
        }
      };
    }

    const clientVersion = Number(expectedVersion ?? positionVersion);
    if (!Number.isNaN(clientVersion) && clientVersion !== item.positionVersion) {
      return {
        conflict: {
          conflictType: 'staleVersion',
          itemIds: [item._id],
          details: `Concurrent edit conflict on "${item.title}": expected v${clientVersion}, server is at v${item.positionVersion}.`,
          expectedVersion: clientVersion,
          actualVersion: item.positionVersion,
          currentItem: item
        }
      };
    }

    if (dayIndex !== undefined) item.dayIndex = Math.max(1, Number(dayIndex) || item.dayIndex);
    if (startTime) item.startTime = String(startTime);
    if (endTime) item.endTime = String(endTime);
    item.positionVersion += 1;
    item.updatedAt = new Date().toISOString();

    room.items.set(item._id, item);
    room.dirtyItemIds.add(item._id);
    this.scheduleFlush(room);

    return { item, items: this.getItemsArray(room) };
  }

  async transitionStage({ tripId, user, payload }) {
    const room = await this.getOrLoadRoom(tripId);
    if (!room) throw Object.assign(new Error('Trip Room not found.'), { status: 404 });

    const { itemId, targetStage, overrideLock = false } = payload || {};
    const item = room.items.get(String(itemId));
    if (!item) {
      throw Object.assign(new Error('Itinerary item not found.'), { status: 404 });
    }

    const isLeaderOrAdmin = user.roomRole === 'leader' || user.role === 'admin';

    if (targetStage === 'locked' || item.lifecycleStage === 'locked') {
      if (!isLeaderOrAdmin) {
        throw Object.assign(
          new Error('Forbidden: Only the Trip Leader can lock or unlock itinerary items.'),
          { status: 403 }
        );
      }
      if (room.leaderDisconnected && user.role !== 'admin') {
        throw Object.assign(
          new Error('Room lock mutations are frozen while Trip Leader is disconnected.'),
          { status: 409 }
        );
      }
    } else if (user.roomRole === 'viewer') {
      throw Object.assign(new Error('Forbidden: Viewers cannot change item lifecycle stage.'), {
        status: 403
      });
    }

    const allowedNext = VALID_TRANSITIONS[item.lifecycleStage] || [];
    if (!allowedNext.includes(targetStage)) {
      throw Object.assign(
        new Error(`Invalid lifecycle transition from '${item.lifecycleStage}' to '${targetStage}'.`),
        { status: 400 }
      );
    }

    if (item.lifecycleStage === 'locked' && targetStage === 'drafting' && !overrideLock) {
      throw Object.assign(
        new Error('Unlocking a finalized item requires explicit Leader overrideLock=true.'),
        { status: 400 }
      );
    }

    item.lifecycleStage = targetStage;
    item.positionVersion += 1;
    item.updatedAt = new Date().toISOString();

    room.items.set(item._id, item);
    room.dirtyItemIds.add(item._id);
    await this.flushDirtyItems(tripId);

    return { item, items: this.getItemsArray(room) };
  }

  async toggleCardVote({ tripId, user, payload }) {
    const room = await this.getOrLoadRoom(tripId);
    if (!room) throw Object.assign(new Error('Trip Room not found.'), { status: 404 });
    if (user.roomRole === 'viewer') {
      throw Object.assign(new Error('Forbidden: Viewers cannot vote on itinerary items.'), { status: 403 });
    }

    const item = room.items.get(String(payload?.itemId));
    if (!item) throw Object.assign(new Error('Itinerary item not found.'), { status: 404 });
    if (item.lifecycleStage === 'locked') {
      throw Object.assign(new Error('Cannot vote on a Locked item.'), { status: 409 });
    }

    const votes = { ...(item.votes || {}) };
    const uid = String(user.id);
    if (votes[uid]) {
      delete votes[uid];
    } else {
      votes[uid] = user.displayName || 'Traveler';
    }

    item.votes = votes;
    const voteCount = Object.keys(votes).length;
    if (voteCount > 0 && item.lifecycleStage === 'drafting') {
      item.lifecycleStage = 'voting';
    } else if (voteCount === 0 && item.lifecycleStage === 'voting' && !room.activeVotes.has(item._id)) {
      item.lifecycleStage = 'drafting';
    }
    item.updatedAt = new Date().toISOString();

    room.items.set(item._id, item);
    room.dirtyItemIds.add(item._id);
    await this.flushDirtyItems(tripId);

    return { item, items: this.getItemsArray(room) };
  }

  async openVote({ tripId, user, payload, onAutoResolve }) {
    const room = await this.getOrLoadRoom(tripId);
    if (!room) throw Object.assign(new Error('Trip Room not found.'), { status: 404 });
    if (user.roomRole === 'viewer') {
      throw Object.assign(new Error('Forbidden: Viewers cannot open contested-slot votes.'), {
        status: 403
      });
    }

    const {
      itemId,
      candidateVenueIds = [],
      candidates = [],
      durationMs = 30000
    } = payload || {};

    const item = room.items.get(String(itemId));
    if (!item) throw Object.assign(new Error('Itinerary item not found.'), { status: 404 });
    if (item.lifecycleStage === 'locked') {
      throw Object.assign(new Error('Cannot open vote on a Locked item.'), { status: 409 });
    }

    // Build rich candidate list from provided candidates or VenueMetadata lookup
    let resolvedCandidates = Array.isArray(candidates) && candidates.length > 0 ? [...candidates] : [];
    if (resolvedCandidates.length === 0 && Array.isArray(candidateVenueIds)) {
      for (const vid of candidateVenueIds) {
        if (vid === (item.venueCode || item._id)) {
          resolvedCandidates.push({
            venueId: vid,
            name: item.title,
            pricePerPerson: item.pricePerPerson,
            dietaryTags: item.dietaryTags || []
          });
        } else {
          const vDoc = await VenueMetadata.findOne({ venueCode: vid });
          resolvedCandidates.push(
            vDoc
              ? {
                  venueId: vDoc.venueCode,
                  name: vDoc.name,
                  pricePerPerson: vDoc.pricePerPerson,
                  dietaryTags: vDoc.dietaryTags || []
                }
              : {
                  venueId: String(vid),
                  name: String(vid),
                  pricePerPerson: item.pricePerPerson,
                  dietaryTags: []
                }
          );
        }
      }
    }

    if (resolvedCandidates.length < 2) {
      throw Object.assign(new Error('At least 2 candidates are required to open a vote.'), {
        status: 400
      });
    }

    const existingVote = room.activeVotes.get(item._id);
    if (existingVote?.timer) clearTimeout(existingVote.timer);

    const safeDuration = Math.max(150, Math.min(300000, Number(durationMs) || 30000));
    const closesAt = new Date(Date.now() + safeDuration).toISOString();
    const idsList = resolvedCandidates.map((c) => c.venueId);

    const voteSession = {
      itemId: item._id,
      candidateVenueIds: idsList,
      candidates: resolvedCandidates,
      votes: {},
      openedByUserId: user.id,
      closesAt,
      timer: null
    };

    if (typeof onAutoResolve === 'function') {
      voteSession.timer = setTimeout(() => {
        onAutoResolve(item._id);
      }, safeDuration);
    }

    room.activeVotes.set(item._id, voteSession);

    item.lifecycleStage = 'voting';
    item.votes = {};
    item.voteClosesAt = closesAt;
    item.positionVersion += 1;

    room.items.set(item._id, item);
    room.dirtyItemIds.add(item._id);
    await this.flushDirtyItems(tripId);

    return {
      itemId: item._id,
      candidateVenueIds: idsList,
      candidates: resolvedCandidates,
      closesAt,
      item,
      items: this.getItemsArray(room)
    };
  }

  async castVote({ tripId, user, payload }) {
    const room = await this.getOrLoadRoom(tripId);
    if (!room) throw Object.assign(new Error('Trip Room not found.'), { status: 404 });

    const { itemId, choiceVenueId, choice } = payload || {};
    const selectedId = String(choiceVenueId || choice || '');
    const voteSession = room.activeVotes.get(String(itemId));
    if (!voteSession) {
      throw Object.assign(new Error('No active vote session for this itinerary item.'), {
        status: 404
      });
    }

    if (!voteSession.candidateVenueIds.includes(selectedId)) {
      throw Object.assign(new Error(`Invalid vote option '${selectedId}'.`), { status: 400 });
    }

    voteSession.votes[user.id] = selectedId;

    const tally = {};
    for (const cid of voteSession.candidateVenueIds) tally[cid] = 0;
    for (const chosen of Object.values(voteSession.votes)) {
      tally[chosen] = (tally[chosen] || 0) + 1;
    }

    const item = room.items.get(String(itemId));
    if (item) {
      item.votes = { ...voteSession.votes };
      room.dirtyItemIds.add(item._id);
      this.scheduleFlush(room);
    }

    return {
      itemId: String(itemId),
      userId: user.id,
      displayName: user.displayName,
      choiceVenueId: selectedId,
      tally,
      totalVotes: Object.keys(voteSession.votes).length
    };
  }

  async resolveVote({ tripId, itemId, lockWinner = true }) {
    const room = await this.getOrLoadRoom(tripId);
    if (!room) throw Object.assign(new Error('Trip Room not found.'), { status: 404 });

    const key = String(itemId);
    const voteSession = room.activeVotes.get(key);
    if (!voteSession) {
      throw Object.assign(new Error('No active vote session to resolve.'), { status: 404 });
    }

    if (voteSession.timer) {
      clearTimeout(voteSession.timer);
      voteSession.timer = null;
    }
    room.activeVotes.delete(key);

    const tally = {};
    for (const cid of voteSession.candidateVenueIds) tally[cid] = 0;
    for (const chosen of Object.values(voteSession.votes)) {
      tally[chosen] = (tally[chosen] || 0) + 1;
    }

    // Determine winner deterministically (Leader vote breaks ties, else candidate order)
    let winningVenueId = voteSession.candidateVenueIds[0];
    let bestCount = -1;
    const leaderChoice = voteSession.votes[room.leaderUserId];

    for (const cid of voteSession.candidateVenueIds) {
      const count = tally[cid] || 0;
      if (count > bestCount) {
        bestCount = count;
        winningVenueId = cid;
      } else if (count === bestCount && leaderChoice === cid) {
        winningVenueId = cid;
      }
    }

    const winningCandidate =
      voteSession.candidates.find((c) => c.venueId === winningVenueId) ||
      voteSession.candidates[0];

    const item = room.items.get(key);
    if (item && winningCandidate) {
      item.venueCode = winningCandidate.venueId;
      item.title = winningCandidate.name;
      if (typeof winningCandidate.pricePerPerson === 'number') {
        item.pricePerPerson = winningCandidate.pricePerPerson;
      }
      if (Array.isArray(winningCandidate.dietaryTags)) {
        item.dietaryTags = winningCandidate.dietaryTags;
      }
      item.lifecycleStage = lockWinner ? 'locked' : 'drafting';
      item.voteClosesAt = null;
      item.positionVersion += 1;
      item.updatedAt = new Date().toISOString();

      room.items.set(key, item);
      room.dirtyItemIds.add(key);
      await this.flushDirtyItems(tripId);
    }

    return {
      itemId: key,
      winningVenueId,
      winningCandidate,
      tally,
      item,
      items: this.getItemsArray(room)
    };
  }

  async removeItem({ tripId, user, itemId }) {
    const room = await this.getOrLoadRoom(tripId);
    if (!room) throw Object.assign(new Error('Trip Room not found.'), { status: 404 });
    if (user.roomRole === 'viewer') {
      throw Object.assign(new Error('Forbidden: Viewers cannot remove itinerary items.'), { status: 403 });
    }

    const item = room.items.get(String(itemId));
    if (!item) {
      throw Object.assign(new Error('Itinerary item not found.'), { status: 404 });
    }

    if (item.lifecycleStage === 'locked' && user.roomRole !== 'leader' && user.role !== 'admin') {
      throw Object.assign(new Error('Forbidden: Cannot remove a Locked item without Leader override.'), {
        status: 403
      });
    }

    const activeVote = room.activeVotes.get(String(itemId));
    if (activeVote?.timer) clearTimeout(activeVote.timer);
    room.activeVotes.delete(String(itemId));

    room.items.delete(String(itemId));
    room.dirtyItemIds.delete(String(itemId));
    await ItineraryItem.deleteOne({ _id: itemId });

    return { removedItemId: String(itemId), items: this.getItemsArray(room) };
  }

  invalidateRoom(tripId) {
    const room = this.rooms.get(String(tripId));
    if (room?.flushTimer) clearTimeout(room.flushTimer);
    if (room?.disconnectTimer) clearTimeout(room.disconnectTimer);
    if (room?.activeVotes) {
      for (const v of room.activeVotes.values()) {
        if (v.timer) clearTimeout(v.timer);
      }
    }
    this.rooms.delete(String(tripId));
  }
}

export const boardStateManager = new BoardStateManager();
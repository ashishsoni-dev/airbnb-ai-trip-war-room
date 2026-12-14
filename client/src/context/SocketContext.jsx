import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { io } from 'socket.io-client';

const SocketContext = createContext(null);

function getStoredUserRole() {
  try {
    const rawUser =
      localStorage.getItem('warroom_user') ||
      localStorage.getItem('user') ||
      sessionStorage.getItem('user');
    if (!rawUser) return null;
    const parsed = JSON.parse(rawUser);
    return parsed?.role || null;
  } catch {
    return null;
  }
}

export function SocketProvider({ children }) {
  const socketRef = useRef(null);
  const [connected, setConnected] = useState(false);
  const [latencyMs, setLatencyMs] = useState(null);
  const [activeTripId, setActiveTripId] = useState(null);
  const [roomRole, setRoomRole] = useState(() => getStoredUserRole());
  const [leaderDisconnected, setLeaderDisconnected] = useState(false);
  const [items, setItems] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [messages, setMessages] = useState([]);
  const [conflict, setConflict] = useState(null);
  const [latestAiSuggestion, setLatestAiSuggestion] = useState(null);

  const connectAndJoin = useCallback((tripId, initialMessages = [], fallbackRole = null) => {
    const token =
      localStorage.getItem('warroom_access_token') ||
      localStorage.getItem('accessToken') ||
      localStorage.getItem('token') ||
      sessionStorage.getItem('accessToken');

    const resolvedFallbackRole = fallbackRole || getStoredUserRole() || 'member';
    if (fallbackRole || getStoredUserRole()) {
      setRoomRole((prev) => prev || resolvedFallbackRole);
    }

    if (!token || !tripId) return;

    setMessages(initialMessages);
    setConflict(null);

    if (socketRef.current) {
      socketRef.current.disconnect();
    }

    const serverUrl = import.meta.env.VITE_API_URL
      ? import.meta.env.VITE_API_URL.replace(/\/api\/v1\/?$/, '')
      : 'http://localhost:5000';

    const sock = io(serverUrl, {
      auth: { token },
      query: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 500
    });

    socketRef.current = sock;

    const joinRoom = () => {
      sock.emit('trip.room.join', { tripId }, (ack) => {
        if (ack?.ok) {
          setActiveTripId(tripId);
          setRoomRole(ack.roomRole || resolvedFallbackRole);
          setLeaderDisconnected(Boolean(ack.leaderDisconnected));
          if (Array.isArray(ack.items) && ack.items.length > 0) {
            setItems(ack.items);
          }
          if (Array.isArray(ack.onlineUsers)) {
            setOnlineUsers(ack.onlineUsers);
          }
        } else {
          setActiveTripId(tripId);
          setRoomRole((prev) => prev || resolvedFallbackRole);
        }
      });
    };

    sock.on('connect', () => {
      setConnected(true);
      joinRoom();
    });

    sock.on('disconnect', () => {
      setConnected(false);
    });

    sock.on('connect_error', () => {
      setConnected(false);
    });

    sock.on('trip.sync.pong', (evt) => {
      const sent = evt?.payload?.clientSentAt;
      if (typeof sent === 'number') {
        setLatencyMs(Math.max(1, Date.now() - sent));
      }
    });

    sock.on('trip.board.update', (evt) => {
      if (Array.isArray(evt?.payload?.items)) {
        setItems(evt.payload.items);
      }
    });

    sock.on('trip.board.conflict', (evt) => {
      setConflict(evt?.payload || { details: 'Board synchronization conflict detected.' });
    });

    sock.on('trip.presence.update', (evt) => {
      const p = evt?.payload || {};
      if (Array.isArray(p.onlineUsers)) setOnlineUsers(p.onlineUsers);
      if (typeof p.leaderDisconnected === 'boolean') {
        setLeaderDisconnected(p.leaderDisconnected);
      }
    });

    sock.on('trip.chat.message', (evt) => {
      if (evt?.payload) {
        setMessages((prev) => [...prev, evt.payload]);
      }
    });

    sock.on('trip.ai.suggestion', (evt) => {
      if (evt?.payload) {
        setLatestAiSuggestion(evt.payload);
        setMessages((prev) => [
          ...prev,
          {
            messageId: evt.payload.messageId || `ai_${Date.now()}`,
            senderName: 'AI Concierge',
            type: 'ai_answer',
            body: evt.payload.answer,
            metadata: evt.payload,
            ts: evt.ts || Date.now()
          }
        ]);
      }
    });
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      if (socketRef.current?.connected && activeTripId) {
        socketRef.current.emit('trip.sync.ping', {
          tripId: activeTripId,
          clientSentAt: Date.now()
        });
      }
    }, 4000);
    return () => clearInterval(interval);
  }, [activeTripId]);

  useEffect(() => {
    return () => {
      if (socketRef.current) socketRef.current.disconnect();
    };
  }, []);

  const emitAck = useCallback((event, body) => {
    return new Promise((resolve) => {
      if (!socketRef.current?.connected) {
        resolve({ ok: false, error: 'WebSocket disconnected.' });
        return;
      }
      socketRef.current.emit(event, body, (ack) => resolve(ack || { ok: true }));
    });
  }, []);

  const pinCard = (tripId, payload) => emitAck('trip.board.pin', { tripId, payload });
  const moveCard = (tripId, payload) => emitAck('trip.board.move', { tripId, payload });
  const stageCard = (tripId, payload) => emitAck('trip.board.stage', { tripId, payload });
  const voteCard = (tripId, itemId) => emitAck('trip.board.vote', { tripId, payload: { itemId } });
  const removeCard = (tripId, itemId) => emitAck('trip.board.remove', { tripId, payload: { itemId } });
  const sendChat = (tripId, body) => emitAck('trip.chat.message', { tripId, body });

  return (
    <SocketContext.Provider
      value={{
        connected,
        latencyMs,
        roomRole,
        leaderDisconnected,
        items,
        setItems,
        onlineUsers,
        messages,
        conflict,
        setConflict,
        latestAiSuggestion,
        setLatestAiSuggestion,
        connectAndJoin,
        pinCard,
        moveCard,
        stageCard,
        voteCard,
        removeCard,
        sendChat
      }}
    >
      {children}
    </SocketContext.Provider>
  );
}

export function useTripSocket() {
  return useContext(SocketContext);
}
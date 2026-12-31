import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Client, type StompSubscription } from '@stomp/stompjs';
import SockJS from 'sockjs-client';
import { api, ApiError, type CreateRoomOptions, type UpdateRoomPatch } from '../lib/api';
import { MAX_MESSAGE_LENGTH, REACTION_EMOJIS } from '../lib/constants';
import { roomTitle } from '../lib/rooms';
import type {
  Attachment,
  AuthSession,
  ChatNotification,
  ConnectionStatus,
  PinEntry,
  RawMessage,
  RoomRead,
  RoomSummary,
} from '../types';
import type { ToastTone } from '../hooks/useToasts';
import {
  chatReducer,
  initialChatState,
  normalizeMessage,
  normalizeReactions,
  type ReactionEvent,
} from './chatReducer';

export interface ChatEngineOptions {
  onSessionExpired: (message: string) => void;
  notify: (text: string, tone?: ToastTone) => void;
  onNotification?: (notification: ChatNotification) => void;
  onPins?: (roomId: number, pins: PinEntry[]) => void;
}

const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please log in again.';
const TYPING_REFRESH_MS = 1500;
const TYPING_STOP_MS = 2000;
const TYPING_EXPIRY_MS = 3000;

const ALLOWED_EMOJIS: ReadonlySet<string> = new Set(REACTION_EMOJIS);

/**
 * Owns all chat state and side effects: REST loading, the authenticated STOMP
 * connection, room subscriptions, reconnect/resync, typing, read receipts,
 * uploads, room/member management and real-time notifications.
 */
export function useChatEngine(session: AuthSession, options: ChatEngineOptions) {
  const [state, dispatch] = useReducer(chatReducer, initialChatState);
  const [connection, setConnection] = useState<ConnectionStatus>('connecting');
  const [typingUsers, setTypingUsers] = useState<string[]>([]);

  const stateRef = useRef(state);
  stateRef.current = state;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const clientRef = useRef<Client | null>(null);
  const hasConnectedRef = useRef(false);
  const reconnectingRef = useRef(false);
  const loadSeqRef = useRef(0);
  const activeRoomTokenRef = useRef<{ roomId: number; token: number } | null>(null);
  const roomsRefreshTimerRef = useRef<number | null>(null);
  const readStateRef = useRef<Record<number, number>>({});

  // Typing indicator bookkeeping
  const typingTimeoutsRef = useRef<Map<string, number>>(new Map());
  const typingStopTimerRef = useRef<number | null>(null);
  const typingLastSentRef = useRef(0);
  const typingRoomRef = useRef<number | null>(null);
  const previousRoomRef = useRef<number | null>(null);

  const handleFailure = useCallback((err: unknown): boolean => {
    if (err instanceof ApiError && err.status === 401) {
      optionsRef.current.onSessionExpired(SESSION_EXPIRED_MESSAGE);
      return true;
    }
    return false;
  }, []);

  /* ── Sidebar data: rooms + members ── */

  const loadRooms = useCallback(async (): Promise<RoomSummary[] | null> => {
    try {
      const rooms = await api.getRoomSummaries(sessionRef.current.token);
      dispatch({ type: 'ROOMS_LOADED', rooms });
      return rooms;
    } catch (err) {
      handleFailure(err);
      return null;
    }
  }, [handleFailure]);

  const loadUsers = useCallback(async () => {
    try {
      const users = await api.getUsers(sessionRef.current.token);
      dispatch({ type: 'USERS_LOADED', users });
    } catch (err) {
      handleFailure(err);
    }
  }, [handleFailure]);

  const scheduleRoomsRefresh = useCallback(() => {
    if (roomsRefreshTimerRef.current != null) {
      window.clearTimeout(roomsRefreshTimerRef.current);
    }
    roomsRefreshTimerRef.current = window.setTimeout(() => {
      roomsRefreshTimerRef.current = null;
      void loadRooms();
    }, 200);
  }, [loadRooms]);

  useEffect(() => {
    void loadRooms();
    void loadUsers();
    // Mark ourselves online; AuthService already does this on login, this also
    // covers sessions restored from sessionStorage.
    api.setUserStatus(session.token, session.id, true).catch((err: unknown) => {
      handleFailure(err);
    });
  }, [session.id, session.token, loadRooms, loadUsers, handleFailure]);

  /* ── Incoming typing indicator ── */

  const handleTypingEvent = useCallback((username: string, typing: boolean) => {
    const timeouts = typingTimeoutsRef.current;
    const existing = timeouts.get(username);
    if (existing != null) {
      window.clearTimeout(existing);
      timeouts.delete(username);
    }
    if (typing) {
      setTypingUsers((prev) => (prev.includes(username) ? prev : [...prev, username]));
      const timeout = window.setTimeout(() => {
        timeouts.delete(username);
        setTypingUsers((prev) => prev.filter((name) => name !== username));
      }, TYPING_EXPIRY_MS);
      timeouts.set(username, timeout);
    } else {
      setTypingUsers((prev) => (prev.includes(username) ? prev.filter((name) => name !== username) : prev));
    }
  }, []);

  const clearTypingUsers = useCallback(() => {
    typingTimeoutsRef.current.forEach((timeout) => window.clearTimeout(timeout));
    typingTimeoutsRef.current.clear();
    setTypingUsers((prev) => (prev.length ? [] : prev));
  }, []);

  const activeRoomId = state.activeRoomId;
  const activeRoomName = state.activeRoomName;

  useEffect(() => {
    clearTypingUsers();
  }, [activeRoomId, connection, clearTypingUsers]);

  /* ── STOMP connection ── */

  useEffect(() => {
    let disposed = false;
    reconnectingRef.current = false;
    hasConnectedRef.current = false;

    const client = new Client({
      webSocketFactory: () => new SockJS('/ws'),
      connectHeaders: { Authorization: `Bearer ${session.token}` },
      reconnectDelay: 2500,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      debug: () => {},
    });

    client.onConnect = () => {
      if (disposed) return;
      hasConnectedRef.current = true;
      reconnectingRef.current = false;
      setConnection('connected');
      // Targeted notifications: DMs and @mentions.
      client.subscribe('/user/queue/notifications', (frame) => {
        try {
          const data = JSON.parse(frame.body) as Partial<ChatNotification>;
          if (!data || (data.type !== 'dm' && data.type !== 'mention')) return;
          if (typeof data.roomId !== 'number' || typeof data.messageId !== 'number') return;
          optionsRef.current.onNotification?.({
            type: data.type,
            roomId: data.roomId,
            roomName: typeof data.roomName === 'string' ? data.roomName : '',
            messageId: data.messageId,
            from: typeof data.from === 'string' && data.from ? data.from : 'Someone',
            preview: typeof data.preview === 'string' ? data.preview : '',
            sentAt: typeof data.sentAt === 'string' ? data.sentAt : null,
          });
        } catch {
          // Ignore malformed frames.
        }
      });
      // Subscriptions are re-established on every (re)connect.
      client.subscribe('/topic/presence', () => {
        void loadUsers();
      });
      client.subscribe('/topic/rooms', () => {
        scheduleRoomsRefresh();
      });
      // Catch anything missed while disconnected.
      void loadUsers();
      scheduleRoomsRefresh();
    };

    client.onWebSocketClose = () => {
      if (disposed) return;
      if (hasConnectedRef.current) reconnectingRef.current = true;
      setConnection(hasConnectedRef.current ? 'reconnecting' : 'connecting');
    };

    client.onStompError = (frame) => {
      if (disposed) return;
      const detail = frame.headers['message'] || frame.body || '';
      // A STOMP ERROR during the handshake or a reconnect attempt means the
      // broker rejected our CONNECT (expired/invalid JWT, restarted server).
      if (!hasConnectedRef.current || reconnectingRef.current || /unauthor|forbidden|token|expired/i.test(detail)) {
        void client.deactivate();
        optionsRef.current.onSessionExpired(SESSION_EXPIRED_MESSAGE);
      } else {
        optionsRef.current.notify('Something went wrong with the live connection.', 'error');
      }
    };

    clientRef.current = client;
    client.activate();

    return () => {
      disposed = true;
      if (clientRef.current === client) clientRef.current = null;
      activeRoomTokenRef.current = null;
      void client.deactivate();
    };
  }, [session.token, loadUsers, scheduleRoomsRefresh]);

  /* ── Active room: subscriptions + history + reads (also reconnect resync) ── */

  useEffect(() => {
    if (connection !== 'connected' || activeRoomId == null) return;
    const client = clientRef.current;
    if (!client || !client.connected) return;

    const roomId = activeRoomId;
    const roomName = activeRoomName ?? '';
    const token = (loadSeqRef.current += 1);
    activeRoomTokenRef.current = { roomId, token };
    // Starts the load. For a reconnect resync this keeps existing messages on
    // screen and buffers live events until fresh history arrives.
    dispatch({ type: 'ROOM_LOAD_START', roomId, roomName, token });

    const subscriptions: StompSubscription[] = [];
    const addSubscription = (destination: string, handler: (body: string) => void) => {
      const subscription = client.subscribe(destination, (frame) => {
        try {
          handler(frame.body);
        } catch {
          // Ignore malformed frames; the server is the only publisher.
        }
      });
      subscriptions.push(subscription);
    };

    addSubscription(`/topic/room/${roomId}`, (body) => {
      const message = normalizeMessage(JSON.parse(body) as RawMessage);
      dispatch({ type: 'LIVE_MESSAGE', roomId, token, message });
    });

    addSubscription(`/topic/room/${roomId}/update`, (body) => {
      const message = normalizeMessage(JSON.parse(body) as RawMessage);
      dispatch({ type: 'LIVE_UPDATE', roomId, token, message });
    });

    addSubscription(`/topic/room/${roomId}/reactions`, (body) => {
      const data = JSON.parse(body) as { messageId?: unknown; reactions?: unknown };
      const messageId = Number(data.messageId);
      if (!Number.isFinite(messageId)) return;
      const reaction: ReactionEvent = { messageId, reactions: normalizeReactions(data.reactions) };
      dispatch({ type: 'LIVE_REACTIONS', roomId, token, reaction });
    });

    addSubscription(`/topic/room/${roomId}/reads`, (body) => {
      const read = JSON.parse(body) as Partial<RoomRead>;
      if (typeof read.userId !== 'number') return;
      dispatch({
        type: 'READ_EVENT',
        roomId,
        token,
        read: {
          roomId,
          userId: read.userId,
          lastReadMessageId: typeof read.lastReadMessageId === 'number' ? read.lastReadMessageId : null,
        },
      });
    });

    addSubscription(`/topic/room/${roomId}/pins`, (body) => {
      const parsed = JSON.parse(body) as unknown;
      if (!Array.isArray(parsed)) return;
      const current = activeRoomTokenRef.current;
      if (!current || current.roomId !== roomId || current.token !== token) return;
      optionsRef.current.onPins?.(roomId, parsed as PinEntry[]);
    });

    addSubscription(`/topic/typing/${roomId}`, (body) => {
      const current = activeRoomTokenRef.current;
      if (!current || current.roomId !== roomId || current.token !== token) return;
      const data = JSON.parse(body) as { username?: unknown; typing?: unknown };
      if (typeof data.username !== 'string' || !data.username) return;
      if (data.username === sessionRef.current.username) return; // ignore our own echo
      handleTypingEvent(data.username, Boolean(data.typing));
    });

    // History first, then read pointers and pins. All are validated against the
    // load token, so stale responses are harmless.
    void (async () => {
      try {
        const history = await api.getMessages(sessionRef.current.token, roomId);
        dispatch({
          type: 'HISTORY_LOADED',
          roomId,
          token,
          messages: history.map(normalizeMessage),
        });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          optionsRef.current.onSessionExpired(SESSION_EXPIRED_MESSAGE);
          return;
        }
        dispatch({ type: 'HISTORY_FAILED', roomId, token });
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          optionsRef.current.notify('Could not load messages for this channel.', 'error');
        }
      }
    })();

    void (async () => {
      try {
        const reads = await api.getReads(sessionRef.current.token, roomId);
        dispatch({ type: 'READS_LOADED', roomId, token, reads });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          optionsRef.current.onSessionExpired(SESSION_EXPIRED_MESSAGE);
        }
      }
    })();

    void (async () => {
      try {
        const pins = await api.getPins(sessionRef.current.token, roomId);
        const current = activeRoomTokenRef.current;
        if (current && current.roomId === roomId && current.token === token) {
          optionsRef.current.onPins?.(roomId, pins);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          optionsRef.current.onSessionExpired(SESSION_EXPIRED_MESSAGE);
        }
      }
    })();

    return () => {
      subscriptions.forEach((subscription) => {
        try {
          subscription.unsubscribe();
        } catch {
          // Already unsubscribed when the connection dropped.
        }
      });
      if (activeRoomTokenRef.current?.token === token) {
        activeRoomTokenRef.current = null;
      }
    };
  }, [connection, activeRoomId, activeRoomName, handleTypingEvent]);

  /* ── Active room removed (or access revoked) elsewhere ── */

  useEffect(() => {
    if (!state.roomsLoaded || state.activeRoomId == null) return;
    if (!state.rooms.some((room) => room.id === state.activeRoomId)) {
      dispatch({ type: 'ROOM_CLEARED' });
      optionsRef.current.notify('That channel is no longer available.', 'info');
    }
  }, [state.rooms, state.roomsLoaded, state.activeRoomId]);

  /* ── Outgoing typing indicator ── */

  const sendTypingFrame = (roomId: number, typing: boolean) => {
    const client = clientRef.current;
    if (!client || !client.connected) return;
    try {
      client.publish({
        destination: `/app/typing/${roomId}`,
        body: JSON.stringify({ typing }),
      });
    } catch {
      // Connection dropped mid-keystroke; ignore.
    }
  };

  const stopTyping = useCallback((roomId: number) => {
    if (typingStopTimerRef.current != null) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    typingLastSentRef.current = 0;
    typingRoomRef.current = null;
    sendTypingFrame(roomId, false);
  }, []);

  const notifyTyping = useCallback(
    (roomId: number, typing: boolean) => {
      if (!typing) {
        stopTyping(roomId);
        return;
      }
      const now = Date.now();
      if (typingStopTimerRef.current != null) {
        window.clearTimeout(typingStopTimerRef.current);
      }
      if (typingRoomRef.current !== roomId || now - typingLastSentRef.current > TYPING_REFRESH_MS) {
        sendTypingFrame(roomId, true);
        typingLastSentRef.current = now;
        typingRoomRef.current = roomId;
      }
      typingStopTimerRef.current = window.setTimeout(() => {
        typingStopTimerRef.current = null;
        typingLastSentRef.current = 0;
        typingRoomRef.current = null;
        sendTypingFrame(roomId, false);
      }, TYPING_STOP_MS);
    },
    [stopTyping],
  );

  // Tell the previous room we stopped typing when switching channels.
  useEffect(() => {
    const previous = previousRoomRef.current;
    if (previous != null && previous !== activeRoomId) {
      if (typingStopTimerRef.current != null) {
        window.clearTimeout(typingStopTimerRef.current);
        typingStopTimerRef.current = null;
        sendTypingFrame(previous, false);
      }
      typingLastSentRef.current = 0;
      typingRoomRef.current = null;
    }
    previousRoomRef.current = activeRoomId;
  }, [activeRoomId]);

  useEffect(
    () => () => {
      if (typingStopTimerRef.current != null) window.clearTimeout(typingStopTimerRef.current);
      if (roomsRefreshTimerRef.current != null) window.clearTimeout(roomsRefreshTimerRef.current);
      typingTimeoutsRef.current.forEach((timeout) => window.clearTimeout(timeout));
      typingTimeoutsRef.current.clear();
    },
    [],
  );

  /* ── Actions ── */

  const publish = useCallback((destination: string, body: unknown): boolean => {
    const client = clientRef.current;
    if (!client || !client.connected) {
      optionsRef.current.notify('You are offline. Reconnecting…', 'error');
      return false;
    }
    try {
      client.publish({ destination, body: JSON.stringify(body) });
      return true;
    } catch {
      optionsRef.current.notify('Could not send — please try again.', 'error');
      return false;
    }
  }, []);

  const selectRoom = useCallback((roomId: number, roomName: string) => {
    dispatch({ type: 'ROOM_SELECTED', roomId, roomName });
  }, []);

  const clearActiveRoom = useCallback(() => {
    dispatch({ type: 'ROOM_CLEARED' });
  }, []);

  /** Uploads a file and resolves with its attachment metadata. Throws on failure. */
  const uploadFile = useCallback(
    async (
      file: File,
      onProgress?: (percent: number) => void,
      signal?: AbortSignal,
    ): Promise<Attachment> => {
      try {
        return await api.uploadFile(sessionRef.current.token, file, onProgress, signal);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          optionsRef.current.onSessionExpired(SESSION_EXPIRED_MESSAGE);
        }
        throw err;
      }
    },
    [],
  );

  const sendMessage = useCallback(
    (content: string, replyToId: number | null, attachmentId?: string | null): boolean => {
      const roomId = stateRef.current.activeRoomId;
      if (roomId == null) return false;
      const trimmed = content.trim();
      if (!trimmed && !attachmentId) return false;
      if (trimmed.length > MAX_MESSAGE_LENGTH) {
        optionsRef.current.notify(`Messages can be up to ${MAX_MESSAGE_LENGTH} characters.`, 'error');
        return false;
      }
      stopTyping(roomId);
      const payload: Record<string, unknown> = { content: trimmed, messageType: 'CHAT' };
      if (replyToId != null) payload.replyToId = replyToId;
      if (attachmentId) payload.attachmentId = attachmentId;
      return publish(`/app/chat/${roomId}`, payload);
    },
    [publish, stopTyping],
  );

  const editMessage = useCallback(
    (messageId: number, content: string): boolean => {
      const roomId = stateRef.current.activeRoomId;
      if (roomId == null) return false;
      const trimmed = content.trim();
      if (!trimmed) {
        optionsRef.current.notify('Message cannot be empty.', 'error');
        return false;
      }
      if (trimmed.length > MAX_MESSAGE_LENGTH) {
        optionsRef.current.notify(`Messages can be up to ${MAX_MESSAGE_LENGTH} characters.`, 'error');
        return false;
      }
      return publish(`/app/chat/${roomId}/edit`, { messageId, content: trimmed });
    },
    [publish],
  );

  const deleteMessage = useCallback(
    (messageId: number): boolean => {
      const roomId = stateRef.current.activeRoomId;
      if (roomId == null) return false;
      return publish(`/app/chat/${roomId}/delete`, { messageId });
    },
    [publish],
  );

  const sendReaction = useCallback(
    (messageId: number, emoji: string) => {
      const roomId = stateRef.current.activeRoomId;
      if (roomId == null || !ALLOWED_EMOJIS.has(emoji)) return;
      publish(`/app/chat/${roomId}/react`, { messageId, emoji });
    },
    [publish],
  );

  const createRoom = useCallback(
    async (name: string, options: CreateRoomOptions = {}): Promise<RoomSummary | null> => {
      const trimmed = name.trim();
      if (!trimmed) return null;
      try {
        const created = await api.createRoom(sessionRef.current.token, trimmed, options);
        const rooms = await loadRooms();
        // Open the new room right away so the first message is one click away.
        const target =
          (created?.id != null ? rooms?.find((room) => room.id === created.id) : undefined) ?? created ?? null;
        if (target) {
          dispatch({ type: 'ROOM_SELECTED', roomId: target.id, roomName: roomTitle(target) });
        }
        return target;
      } catch (err) {
        if (handleFailure(err)) return null;
        optionsRef.current.notify(
          err instanceof Error ? err.message : 'Could not create channel.',
          'error',
        );
        return null;
      }
    },
    [handleFailure, loadRooms],
  );

  /** Opens or reuses the 1:1 DM with another user and selects it. */
  const openDm = useCallback(
    async (userId: number): Promise<RoomSummary | null> => {
      try {
        const dm = await api.openDm(sessionRef.current.token, userId);
        const rooms = await loadRooms();
        const target = rooms?.find((room) => room.id === dm.id) ?? dm;
        dispatch({ type: 'ROOM_SELECTED', roomId: target.id, roomName: roomTitle(target) });
        return target;
      } catch (err) {
        if (handleFailure(err)) return null;
        optionsRef.current.notify(
          err instanceof Error ? err.message : 'Could not start a direct message.',
          'error',
        );
        return null;
      }
    },
    [handleFailure, loadRooms],
  );

  const updateRoom = useCallback(
    async (roomId: number, patch: UpdateRoomPatch): Promise<boolean> => {
      try {
        await api.updateRoom(sessionRef.current.token, roomId, patch);
        await loadRooms();
        optionsRef.current.notify('Channel updated', 'success');
        return true;
      } catch (err) {
        if (handleFailure(err)) return false;
        optionsRef.current.notify(
          err instanceof Error ? err.message : 'Could not update channel.',
          'error',
        );
        return false;
      }
    },
    [handleFailure, loadRooms],
  );

  const addRoomMember = useCallback(
    async (roomId: number, userId: number): Promise<boolean> => {
      try {
        await api.addRoomMember(sessionRef.current.token, roomId, userId);
        await loadRooms();
        optionsRef.current.notify('Member added', 'success');
        return true;
      } catch (err) {
        if (handleFailure(err)) return false;
        optionsRef.current.notify(
          err instanceof Error ? err.message : 'Could not add member.',
          'error',
        );
        return false;
      }
    },
    [handleFailure, loadRooms],
  );

  const removeRoomMember = useCallback(
    async (roomId: number, userId: number): Promise<boolean> => {
      try {
        await api.removeRoomMember(sessionRef.current.token, roomId, userId);
        await loadRooms();
        optionsRef.current.notify(
          userId === sessionRef.current.id ? 'You left the channel' : 'Member removed',
          'success',
        );
        return true;
      } catch (err) {
        if (handleFailure(err)) return false;
        optionsRef.current.notify(
          err instanceof Error ? err.message : 'Could not remove member.',
          'error',
        );
        return false;
      }
    },
    [handleFailure, loadRooms],
  );

  const deleteRoom = useCallback(
    async (roomId: number, kind: 'channel' | 'dm' = 'channel'): Promise<boolean> => {
      try {
        await api.deleteRoom(sessionRef.current.token, roomId);
        if (stateRef.current.activeRoomId === roomId) dispatch({ type: 'ROOM_CLEARED' });
        await loadRooms();
        optionsRef.current.notify(kind === 'dm' ? 'Conversation deleted' : 'Channel deleted', 'success');
        return true;
      } catch (err) {
        if (handleFailure(err)) return false;
        optionsRef.current.notify(
          err instanceof Error
            ? err.message
            : kind === 'dm'
              ? 'Could not delete conversation.'
              : 'Could not delete channel.',
          'error',
        );
        return false;
      }
    },
    [handleFailure, loadRooms],
  );

  /* ── Read receipts ── */

  useEffect(() => {
    readStateRef.current = state.reads;
  }, [state.reads]);

  const markRead = useCallback(
    async (messageId: number) => {
      const current = stateRef.current;
      const roomId = current.activeRoomId;
      if (roomId == null || !current.historyLoaded) return;
      const token = current.loadToken;
      const userId = sessionRef.current.id;
      const already = readStateRef.current[userId] ?? 0;
      if (messageId <= already) return;

      readStateRef.current = { ...readStateRef.current, [userId]: messageId };
      dispatch({ type: 'READ_OPTIMISTIC', roomId, token, userId, messageId });
      try {
        await api.markRead(sessionRef.current.token, roomId, messageId);
        scheduleRoomsRefresh();
      } catch (err) {
        if (handleFailure(err)) return;
        if (readStateRef.current[userId] === messageId) {
          const restored = { ...readStateRef.current };
          if (already > 0) restored[userId] = already;
          else delete restored[userId];
          readStateRef.current = restored;
        }
        dispatch({ type: 'READ_ROLLBACK', roomId, token, userId, messageId, previous: already });
      }
    },
    [handleFailure, scheduleRoomsRefresh],
  );

  const lastMessage = state.messages.length > 0 ? state.messages[state.messages.length - 1] : null;
  const lastMessageId = lastMessage ? lastMessage.id : null;
  const lastMessageIdRef = useRef<number | null>(lastMessageId);
  lastMessageIdRef.current = lastMessageId;

  // Advance the read pointer whenever the newest message changes while the
  // room is open and the tab is visible.
  useEffect(() => {
    if (lastMessageId == null || !state.historyLoaded) return;
    if (document.visibilityState === 'visible') void markRead(lastMessageId);
  }, [lastMessageId, state.historyLoaded, state.activeRoomId, markRead]);

  // Catch up after switching back to a hidden tab.
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && lastMessageIdRef.current != null) {
        void markRead(lastMessageIdRef.current);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [markRead]);

  return {
    rooms: state.rooms,
    roomsLoaded: state.roomsLoaded,
    users: state.users,
    activeRoomId: state.activeRoomId,
    activeRoomName: state.activeRoomName,
    historyLoaded: state.historyLoaded,
    messages: state.messages,
    reads: state.reads,
    connection,
    typingUsers,
    selectRoom,
    clearActiveRoom,
    uploadFile,
    createRoom,
    openDm,
    updateRoom,
    addRoomMember,
    removeRoomMember,
    deleteRoom,
    sendMessage,
    editMessage,
    deleteMessage,
    sendReaction,
    notifyTyping,
  };
}

export type ChatEngine = ReturnType<typeof useChatEngine>;

import type { Attachment, Message, RawMessage, Reaction, RoomRead, RoomSummary, User } from '../types';
import { roomTitle } from '../lib/rooms';

export interface ReactionEvent {
  messageId: number;
  reactions: Reaction[];
}

export interface ChatState {
  rooms: RoomSummary[];
  roomsLoaded: boolean;
  users: User[];
  activeRoomId: number | null;
  activeRoomName: string | null;
  /** Monotonic id for the current room load/resync; stale events are ignored. */
  loadToken: number;
  historyLoaded: boolean;
  messages: Message[];
  /** Live events that arrived while history was loading. */
  pendingMessages: Message[];
  pendingUpdates: Message[];
  pendingReactions: ReactionEvent[];
  /** userId -> last read message id for the active room. */
  reads: Record<number, number>;
}

export const initialChatState: ChatState = {
  rooms: [],
  roomsLoaded: false,
  users: [],
  activeRoomId: null,
  activeRoomName: null,
  loadToken: 0,
  historyLoaded: false,
  messages: [],
  pendingMessages: [],
  pendingUpdates: [],
  pendingReactions: [],
  reads: {},
};

export type ChatAction =
  | { type: 'ROOMS_LOADED'; rooms: RoomSummary[] }
  | { type: 'USERS_LOADED'; users: User[] }
  | { type: 'ROOM_SELECTED'; roomId: number; roomName: string }
  | { type: 'ROOM_CLEARED' }
  | { type: 'ROOM_LOAD_START'; roomId: number; roomName: string; token: number }
  | { type: 'HISTORY_LOADED'; roomId: number; token: number; messages: Message[] }
  | { type: 'HISTORY_FAILED'; roomId: number; token: number }
  | { type: 'LIVE_MESSAGE'; roomId: number; token: number; message: Message }
  | { type: 'LIVE_UPDATE'; roomId: number; token: number; message: Message }
  | { type: 'LIVE_REACTIONS'; roomId: number; token: number; reaction: ReactionEvent }
  | { type: 'READ_EVENT'; roomId: number; token: number; read: RoomRead }
  | { type: 'READS_LOADED'; roomId: number; token: number; reads: RoomRead[] }
  | { type: 'READ_OPTIMISTIC'; roomId: number; token: number; userId: number; messageId: number }
  | {
      type: 'READ_ROLLBACK';
      roomId: number;
      token: number;
      userId: number;
      messageId: number;
      previous: number;
    };

export function normalizeReactions(list: unknown): Reaction[] {
  if (!Array.isArray(list)) return [];
  const result: Reaction[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.userId !== 'number' || typeof record.emoji !== 'string' || !record.emoji) {
      continue;
    }
    result.push({
      ...(typeof record.id === 'number' ? { id: record.id } : {}),
      userId: record.userId,
      emoji: record.emoji,
    });
  }
  return result;
}

export function normalizeAttachment(raw: unknown): Attachment | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id) return null;
  return {
    id: record.id,
    filename: typeof record.filename === 'string' && record.filename ? record.filename : 'file',
    contentType:
      typeof record.contentType === 'string' && record.contentType
        ? record.contentType
        : 'application/octet-stream',
    size: typeof record.size === 'number' && Number.isFinite(record.size) ? record.size : 0,
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : null,
  };
}

export function normalizeMessage(raw: RawMessage): Message {
  const sender = raw.sender
    ? {
        id: raw.sender.id,
        username: typeof raw.sender.username === 'string' ? raw.sender.username : '',
        online: Boolean(raw.sender.online),
      }
    : null;
  return {
    id: raw.id,
    content: typeof raw.content === 'string' ? raw.content : '',
    sender,
    replyToId: typeof raw.replyToId === 'number' ? raw.replyToId : null,
    edited: Boolean(raw.edited),
    deleted: Boolean(raw.deleted),
    sentAt: typeof raw.sentAt === 'string' ? raw.sentAt : null,
    reactions: normalizeReactions(raw.reactions),
    attachment: normalizeAttachment(raw.attachment),
  };
}

function compareById(a: Message, b: Message): number {
  return a.id - b.id;
}

function isCurrentRoom(state: ChatState, roomId: number, token: number): boolean {
  return state.activeRoomId === roomId && state.loadToken === token;
}

function upsertMessage(list: Message[], message: Message): Message[] {
  const index = list.findIndex((item) => item.id === message.id);
  if (index === -1) return [...list, message];
  const next = list.slice();
  next[index] = message;
  return next;
}

function upsertReactionEvent(list: ReactionEvent[], event: ReactionEvent): ReactionEvent[] {
  const index = list.findIndex((item) => item.messageId === event.messageId);
  if (index === -1) return [...list, event];
  const next = list.slice();
  next[index] = event;
  return next;
}

/**
 * Combines history (or existing messages) with live events buffered while the
 * fetch was in flight: new messages first, then edits, then latest reactions.
 */
function applyPending(
  base: Map<number, Message>,
  pendingMessages: Message[],
  pendingUpdates: Message[],
  pendingReactions: ReactionEvent[],
): Message[] {
  for (const message of pendingMessages) base.set(message.id, message);
  for (const message of pendingUpdates) base.set(message.id, message);
  for (const event of pendingReactions) {
    const existing = base.get(event.messageId);
    if (existing) base.set(event.messageId, { ...existing, reactions: event.reactions });
  }
  return Array.from(base.values()).sort(compareById);
}

function mergeRead(
  reads: Record<number, number>,
  userId: number,
  lastReadMessageId: number | null | undefined,
): Record<number, number> {
  if (
    typeof userId !== 'number' ||
    typeof lastReadMessageId !== 'number' ||
    !Number.isFinite(userId) ||
    !Number.isFinite(lastReadMessageId)
  ) {
    return reads;
  }
  const previous = reads[userId] ?? 0;
  if (lastReadMessageId <= previous) return reads;
  return { ...reads, [userId]: lastReadMessageId };
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'ROOMS_LOADED': {
      // Keep the open room's title in sync (renames, private channels, DM display names).
      const active =
        state.activeRoomId != null
          ? action.rooms.find((room) => room.id === state.activeRoomId)
          : undefined;
      return {
        ...state,
        rooms: action.rooms,
        roomsLoaded: true,
        activeRoomName: active ? roomTitle(active) : state.activeRoomName,
      };
    }

    case 'USERS_LOADED':
      return { ...state, users: action.users };

    case 'ROOM_SELECTED': {
      if (state.activeRoomId === action.roomId) return state;
      return {
        ...state,
        activeRoomId: action.roomId,
        activeRoomName: action.roomName,
        loadToken: state.loadToken + 1,
        historyLoaded: false,
        messages: [],
        pendingMessages: [],
        pendingUpdates: [],
        pendingReactions: [],
        reads: {},
      };
    }

    case 'ROOM_CLEARED':
      return {
        ...state,
        activeRoomId: null,
        activeRoomName: null,
        loadToken: state.loadToken + 1,
        historyLoaded: false,
        messages: [],
        pendingMessages: [],
        pendingUpdates: [],
        pendingReactions: [],
        reads: {},
      };

    case 'ROOM_LOAD_START': {
      if (state.activeRoomId !== action.roomId) return state;
      return {
        ...state,
        activeRoomName: action.roomName || state.activeRoomName,
        loadToken: action.token,
        historyLoaded: false,
        // Existing messages/reads stay on screen during a reconnect resync;
        // a fresh room selection has already cleared them.
        pendingMessages: [],
        pendingUpdates: [],
        pendingReactions: [],
      };
    }

    case 'HISTORY_LOADED': {
      if (!isCurrentRoom(state, action.roomId, action.token)) return state;
      const base = new Map<number, Message>();
      for (const message of action.messages) base.set(message.id, message);
      const messages = applyPending(
        base,
        state.pendingMessages,
        state.pendingUpdates,
        state.pendingReactions,
      );
      return {
        ...state,
        historyLoaded: true,
        messages,
        pendingMessages: [],
        pendingUpdates: [],
        pendingReactions: [],
      };
    }

    case 'HISTORY_FAILED': {
      if (!isCurrentRoom(state, action.roomId, action.token)) return state;
      if (state.historyLoaded) return state;
      const base = new Map(state.messages.map((message) => [message.id, message]));
      const messages = applyPending(
        base,
        state.pendingMessages,
        state.pendingUpdates,
        state.pendingReactions,
      );
      return {
        ...state,
        historyLoaded: true,
        messages,
        pendingMessages: [],
        pendingUpdates: [],
        pendingReactions: [],
      };
    }

    case 'LIVE_MESSAGE': {
      if (!isCurrentRoom(state, action.roomId, action.token)) return state;
      if (!state.historyLoaded) {
        return { ...state, pendingMessages: upsertMessage(state.pendingMessages, action.message) };
      }
      if (state.messages.some((message) => message.id === action.message.id)) return state;
      return { ...state, messages: [...state.messages, action.message].sort(compareById) };
    }

    case 'LIVE_UPDATE': {
      if (!isCurrentRoom(state, action.roomId, action.token)) return state;
      if (!state.historyLoaded) {
        return { ...state, pendingUpdates: upsertMessage(state.pendingUpdates, action.message) };
      }
      const exists = state.messages.some((message) => message.id === action.message.id);
      if (!exists) {
        return { ...state, messages: [...state.messages, action.message].sort(compareById) };
      }
      return {
        ...state,
        messages: state.messages.map((message) =>
          message.id === action.message.id ? action.message : message,
        ),
      };
    }

    case 'LIVE_REACTIONS': {
      if (!isCurrentRoom(state, action.roomId, action.token)) return state;
      if (!state.historyLoaded) {
        return { ...state, pendingReactions: upsertReactionEvent(state.pendingReactions, action.reaction) };
      }
      let changed = false;
      const messages = state.messages.map((message) => {
        if (message.id !== action.reaction.messageId) return message;
        changed = true;
        return { ...message, reactions: action.reaction.reactions };
      });
      return changed ? { ...state, messages } : state;
    }

    case 'READ_EVENT': {
      if (!isCurrentRoom(state, action.roomId, action.token)) return state;
      const reads = mergeRead(state.reads, action.read.userId, action.read.lastReadMessageId);
      return reads === state.reads ? state : { ...state, reads };
    }

    case 'READS_LOADED': {
      if (!isCurrentRoom(state, action.roomId, action.token)) return state;
      let reads = state.reads;
      for (const read of action.reads) {
        reads = mergeRead(reads, read.userId, read.lastReadMessageId);
      }
      return reads === state.reads ? state : { ...state, reads };
    }

    case 'READ_OPTIMISTIC': {
      if (!isCurrentRoom(state, action.roomId, action.token)) return state;
      const reads = mergeRead(state.reads, action.userId, action.messageId);
      return reads === state.reads ? state : { ...state, reads };
    }

    case 'READ_ROLLBACK': {
      if (!isCurrentRoom(state, action.roomId, action.token)) return state;
      if (state.reads[action.userId] !== action.messageId) return state;
      const reads = { ...state.reads };
      if (action.previous > 0) reads[action.userId] = action.previous;
      else delete reads[action.userId];
      return { ...state, reads };
    }

    default:
      return state;
  }
}

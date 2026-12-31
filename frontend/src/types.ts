export interface User {
  id: number;
  username: string;
  online: boolean;
}

export interface Reaction {
  id?: number;
  userId: number;
  emoji: string;
}

/** Metadata of an uploaded file. Bytes are fetched separately via the authenticated API. */
export interface Attachment {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  createdAt?: string | null;
}

/** Raw message shape as broadcast by the Spring backend. */
export interface RawMessage {
  id: number;
  content?: string | null;
  sender?: User | null;
  replyToId?: number | null;
  edited?: boolean;
  editedAt?: string | null;
  deleted?: boolean;
  sentAt?: string | null;
  messageType?: string;
  reactions?: Reaction[] | null;
  attachment?: Attachment | null;
}

/** Normalised message used throughout the React UI. */
export interface Message {
  id: number;
  content: string;
  sender: User | null;
  replyToId: number | null;
  edited: boolean;
  deleted: boolean;
  sentAt: string | null;
  reactions: Reaction[];
  attachment: Attachment | null;
}

export interface RoomSummary {
  id: number;
  name: string;
  /** Per-viewer title (DMs show the other participant's username). */
  displayName?: string | null;
  type?: string;
  privateRoom?: boolean;
  topic?: string | null;
  createdBy?: number | null;
  memberIds?: number[];
  lastMessageContent?: string | null;
  lastMessageDeleted?: boolean;
  lastMessageSender?: string | null;
  lastMessageAt?: string | null;
  lastMessageAttachmentType?: string | null;
  unreadCount: number;
  mentionCount?: number;
}

/** Room member as returned by GET /api/rooms/{id}/members. */
export interface RoomMember {
  id: number;
  username: string;
  online: boolean;
}

export type NotificationType = 'dm' | 'mention';

/** Targeted real-time event delivered on /user/queue/notifications. */
export interface ChatNotification {
  type: NotificationType;
  roomId: number;
  roomName: string;
  messageId: number;
  from: string;
  preview: string;
  sentAt?: string | null;
}

export interface PinEntry {
  id: number;
  roomId: number;
  messageId: number;
  pinnedBy?: number | null;
  pinnedByUsername?: string | null;
  pinnedAt?: string | null;
  message: RawMessage;
}

export interface SavedEntry {
  id: number;
  messageId: number;
  roomId: number;
  roomName: string;
  savedAt?: string | null;
  message: RawMessage;
}

export interface SearchResultItem {
  message: RawMessage;
  roomId: number;
  roomName: string;
  roomType?: string;
  privateRoom?: boolean;
}

export interface RoomRead {
  id?: number;
  roomId: number;
  userId: number;
  lastReadMessageId: number | null;
}

export interface AuthResponse {
  token: string;
  username: string;
  userId: number;
}

export interface AuthSession {
  id: number;
  username: string;
  token: string;
}

export type ChatTheme = 'theme-whatsapp' | 'theme-dark' | 'theme-gradient' | 'theme-minimal';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

export type AuthNoticeTone = 'info' | 'success' | 'error';

export interface AuthNotice {
  text: string;
  tone: AuthNoticeTone;
}

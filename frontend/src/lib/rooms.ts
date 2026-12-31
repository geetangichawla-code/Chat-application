import type { RoomSummary } from '../types';
import { attachmentSummary, isImageAttachment } from './attachments';

/** Room title for the current viewer: DMs show the other participant's name. */
export function roomTitle(room: Pick<RoomSummary, 'name' | 'displayName'>): string {
  const display = typeof room.displayName === 'string' ? room.displayName.trim() : '';
  return display || room.name;
}

export function isDmRoom(room: Pick<RoomSummary, 'type'> | null | undefined): boolean {
  return room?.type === 'DM';
}

export function isPrivateChannel(room: Pick<RoomSummary, 'type' | 'privateRoom'> | null | undefined): boolean {
  return Boolean(room && room.type !== 'DM' && room.privateRoom);
}

/** Short preview line shown for a room in the sidebar and lobby cards. */
export function roomPreview(room: RoomSummary, myUsername: string): string {
  if (!room.lastMessageAt) return 'No messages yet';
  if (room.lastMessageDeleted) return 'This message was deleted';
  const who = room.lastMessageSender === myUsername ? 'You' : room.lastMessageSender || 'Unknown';
  const content = (room.lastMessageContent ?? '').trim();
  let text = content;
  if (!text) {
    if (room.lastMessageAttachmentType) {
      text = isImageAttachment({ contentType: room.lastMessageAttachmentType, filename: '' })
        ? '[Image]'
        : '[File]';
    } else if (room.type === 'DM') {
      text = 'Direct message';
    }
  }
  return `${who}: ${text}`;
}

function activityTime(room: RoomSummary): number {
  if (!room.lastMessageAt) return 0;
  const parsed = Date.parse(room.lastMessageAt);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** Most recently active rooms first; empty rooms fall back to newest id. */
export function sortRoomsByActivity(rooms: RoomSummary[]): RoomSummary[] {
  return [...rooms].sort((a, b) => activityTime(b) - activityTime(a) || b.id - a.id);
}

export function roomIconKind(room: RoomSummary): 'public' | 'private' | 'dm' {
  if (isDmRoom(room)) return 'dm';
  if (room.privateRoom) return 'private';
  return 'public';
}

export { attachmentSummary };

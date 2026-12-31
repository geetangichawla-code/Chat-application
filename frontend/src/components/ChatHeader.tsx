import { Check, Hash, Loader2, Lock, Menu, Pencil, Search, Users } from 'lucide-react';
import { avatarGradient, initialOf } from '../lib/avatar';
import { CHAT_THEMES } from '../lib/constants';
import type { ChatTheme, ConnectionStatus, RoomSummary, User } from '../types';

interface ChatHeaderProps {
  room: RoomSummary | null;
  roomName: string;
  users: User[];
  sessionId: number;
  connection: ConnectionStatus;
  chatTheme: ChatTheme;
  isMobile: boolean;
  onOpenSidebar: () => void;
  onChangeTheme: (theme: ChatTheme) => void;
  onOpenSearch: () => void;
  onOpenMembers: () => void;
  /** Provided only when the current user owns this channel (DMs are never editable). */
  onEditRoom?: () => void;
}

export function ChatHeader({
  room,
  roomName,
  users,
  sessionId,
  connection,
  chatTheme,
  isMobile,
  onOpenSidebar,
  onChangeTheme,
  onOpenSearch,
  onOpenMembers,
  onEditRoom,
}: ChatHeaderProps) {
  const isDm = room?.type === 'DM';
  const isPrivate = Boolean(room && room.type !== 'DM' && room.privateRoom);
  const memberIds = room?.memberIds ?? [];
  const restricted = isDm || isPrivate;
  const memberSet = restricted ? new Set(memberIds) : null;
  const visibleUsers = memberSet ? users.filter((user) => memberSet.has(user.id)) : users;
  const onlineCount = visibleUsers.filter((user) => user.online).length;
  const memberCount = restricted ? Math.max(memberIds.length, visibleUsers.length) : users.length;

  const otherId = isDm ? memberIds.find((id) => id !== sessionId) : undefined;
  const otherUser = otherId != null ? users.find((user) => user.id === otherId) : undefined;
  const otherOnline = Boolean(otherUser?.online);
  const avatarSeed = otherId ?? roomName;

  let subtitle = 'Real-time chat';
  if (isDm) {
    subtitle = `${otherOnline ? 'Online' : 'Offline'} · Direct message`;
  } else if (room) {
    const base =
      users.length > 0 || memberCount > 0
        ? `${onlineCount} online · ${memberCount} member${memberCount === 1 ? '' : 's'}`
        : 'Real-time chat';
    subtitle = room.topic ? `${room.topic} · ${base}` : base;
  }

  return (
    <header className="chat-header">
      {isMobile && (
        <button
          type="button"
          className="icon-btn mobile-menu-btn"
          onClick={onOpenSidebar}
          aria-label="Open channels"
          title="Open channels"
        >
          <Menu size={19} aria-hidden="true" />
        </button>
      )}

      <span
        className={`chat-room-icon ${isDm ? 'dm' : isPrivate ? 'private' : ''}`.trim()}
        style={isDm ? { backgroundImage: avatarGradient(avatarSeed) } : undefined}
        aria-hidden="true"
      >
        {isDm ? initialOf(roomName) : isPrivate ? <Lock size={18} /> : <Hash size={20} />}
      </span>

      <div className="chat-room-details">
        <h1 id="currentRoomName" title={isDm ? roomName : `#${roomName}`}>
          {roomName}
        </h1>
        <p title={subtitle}>
          <span
            className={`chat-sub-dot ${isDm ? (otherOnline ? 'online' : 'offline') : ''}`.trim()}
            aria-hidden="true"
          />
          {subtitle}
        </p>
      </div>

      <div className="chat-header-tools">
        {connection !== 'connected' && (
          <span className={`conn-pill ${connection}`} role="status">
            <Loader2 className="spin" size={13} aria-hidden="true" />
            {connection === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
          </span>
        )}
        <button
          type="button"
          className="header-icon-btn header-search-btn"
          onClick={onOpenSearch}
          title="Search messages"
          aria-label="Search messages"
        >
          <Search size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="header-icon-btn header-members-btn"
          onClick={onOpenMembers}
          title={isDm ? 'Conversation details' : 'Channel members'}
          aria-label={isDm ? 'Conversation details' : 'Channel members'}
        >
          <Users size={17} aria-hidden="true" />
        </button>
        {onEditRoom && !isDm && (
          <button
            type="button"
            className="header-icon-btn header-edit-btn"
            onClick={onEditRoom}
            title="Edit channel"
            aria-label="Edit channel"
          >
            <Pencil size={15} aria-hidden="true" />
          </button>
        )}
        <div className="theme-picker" role="group" aria-label="Chat canvas theme">
          <span className="theme-picker-label">Canvas</span>
          {CHAT_THEMES.map((theme) => {
            const active = chatTheme === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                className={`theme-dot ${active ? 'active' : ''} ${theme.light ? 'light' : ''}`.trim()}
                style={{ background: theme.swatch }}
                onClick={() => onChangeTheme(theme.id)}
                title={`${theme.name} theme`}
                aria-label={`${theme.name} theme`}
                aria-pressed={active}
              >
                {active && <Check size={11} strokeWidth={3.4} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
}

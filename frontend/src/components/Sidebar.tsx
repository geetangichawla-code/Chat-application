import { useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  Bookmark,
  Loader2,
  Lock,
  LockKeyhole,
  LogOut,
  MessageCircle,
  Moon,
  Plus,
  Search,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { avatarGradient, initialOf } from '../lib/avatar';
import { MAX_ROOM_NAME_LENGTH } from '../lib/constants';
import { isDmRoom, roomPreview, roomTitle, sortRoomsByActivity } from '../lib/rooms';
import { roomTimeLabel } from '../lib/time';
import type { AuthSession, ConnectionStatus, RoomSummary, User } from '../types';
import { Brand } from './Brand';

interface SidebarProps {
  session: AuthSession;
  connection: ConnectionStatus;
  rooms: RoomSummary[];
  roomsLoaded: boolean;
  activeRoomId: number | null;
  users: User[];
  darkMode: boolean;
  isMobile: boolean;
  mobileOpen: boolean;
  savedCount: number;
  unreadNotifications: number;
  onToggleDark: () => void;
  onLogout: () => void;
  onSelectRoom: (room: RoomSummary) => void;
  onCreateRoom: (name: string) => Promise<boolean>;
  onRequestDeleteRoom: (room: RoomSummary) => void;
  onOpenDm: (userId: number) => void;
  onOpenPrivateChannel: () => void;
  onOpenSearch: () => void;
  onOpenSaved: () => void;
  onOpenNotifications: () => void;
  onCloseMobile: () => void;
}

export function Sidebar({
  session,
  connection,
  rooms,
  roomsLoaded,
  activeRoomId,
  users,
  darkMode,
  isMobile,
  mobileOpen,
  savedCount,
  unreadNotifications,
  onToggleDark,
  onLogout,
  onSelectRoom,
  onCreateRoom,
  onRequestDeleteRoom,
  onOpenDm,
  onOpenPrivateChannel,
  onOpenSearch,
  onOpenSaved,
  onOpenNotifications,
  onCloseMobile,
}: SidebarProps) {
  const [newRoomName, setNewRoomName] = useState('');
  const [creating, setCreating] = useState(false);

  const statusText =
    connection === 'connected'
      ? 'Online'
      : connection === 'reconnecting'
        ? 'Reconnecting…'
        : 'Connecting…';

  const sortedRooms = useMemo(() => sortRoomsByActivity(rooms), [rooms]);
  const channels = useMemo(() => sortedRooms.filter((room) => !isDmRoom(room)), [sortedRooms]);
  const dms = useMemo(() => sortedRooms.filter((room) => isDmRoom(room)), [sortedRooms]);
  const sortedUsers = useMemo(
    () =>
      [...users].sort(
        (a, b) =>
          Number(b.online) - Number(a.online) ||
          a.username.localeCompare(b.username, undefined, { sensitivity: 'base' }),
      ),
    [users],
  );
  const onlineCount = useMemo(() => users.filter((user) => user.online).length, [users]);
  const usersById = useMemo(() => new Map(users.map((user) => [user.id, user])), [users]);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newRoomName.trim();
    if (!name || creating) return;
    setCreating(true);
    const ok = await onCreateRoom(name);
    setCreating(false);
    if (ok) setNewRoomName('');
  };

  const renderRoom = (room: RoomSummary) => {
    const active = room.id === activeRoomId;
    const isDm = isDmRoom(room);
    const title = roomTitle(room);
    const unread = room.unreadCount > 0;
    const mentionCount = room.mentionCount ?? 0;
    const otherId = isDm ? room.memberIds?.find((id) => id !== session.id) : undefined;
    const otherUser = otherId != null ? usersById.get(otherId) : undefined;
    const otherOnline = Boolean(otherUser?.online);
    const canDelete = isDm ? true : room.createdBy == null || room.createdBy === session.id;
    const openLabel = isDm ? `Open conversation with ${title}` : `Open #${room.name}`;

    return (
      <div
        className={`room-item ${active ? 'active' : ''} ${isDm ? 'dm-room' : ''} ${
          room.privateRoom && !isDm ? 'private-room' : ''
        }`
          .replace(/\s+/g, ' ')
          .trim()}
        key={room.id}
        data-room-id={room.id}
        data-room-type={isDm ? 'dm' : room.privateRoom ? 'private' : 'public'}
      >
        <button
          type="button"
          className="room-main"
          onClick={() => onSelectRoom(room)}
          aria-current={active ? 'true' : undefined}
          title={openLabel}
        >
          <span
            className={`room-icon ${isDm ? 'dm-avatar' : room.privateRoom ? 'private' : ''}`.trim()}
            style={isDm ? { backgroundImage: avatarGradient(otherId ?? title) } : undefined}
            aria-hidden="true"
          >
            {isDm ? (
              <>
                {initialOf(title)}
                <span className={`dm-presence ${otherOnline ? 'on' : 'off'}`} />
              </>
            ) : room.privateRoom ? (
              <Lock size={15} />
            ) : (
              '#'
            )}
          </span>
          <span className="room-info">
            <span className="room-top">
              <span className="room-name">{title}</span>
              <span className="room-time">{roomTimeLabel(room.lastMessageAt)}</span>
            </span>
            <span className="room-bottom">
              <span className={`room-preview ${room.lastMessageDeleted ? 'deleted' : ''}`.trim()}>
                {roomPreview(room, session.username)}
              </span>
              {mentionCount > 0 && (
                <span
                  className="mention-badge"
                  title={`${mentionCount} unread mention${mentionCount === 1 ? '' : 's'}`}
                  aria-label={`${mentionCount} unread mention${mentionCount === 1 ? '' : 's'}`}
                >
                  @{mentionCount > 9 ? '9+' : mentionCount}
                </span>
              )}
              {unread && (
                <span
                  className="unread-badge"
                  aria-label={`${room.unreadCount} unread message${room.unreadCount === 1 ? '' : 's'}`}
                >
                  {room.unreadCount > 99 ? '99+' : room.unreadCount}
                </span>
              )}
            </span>
          </span>
        </button>
        {canDelete && (
          <button
            type="button"
            className="room-delete-btn"
            onClick={() => onRequestDeleteRoom(room)}
            title={isDm ? `Delete conversation with ${title}` : `Delete #${room.name}`}
            aria-label={isDm ? `Delete conversation with ${title}` : `Delete channel ${room.name}`}
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        )}
      </div>
    );
  };

  return (
    <aside
      id="sidebar"
      className={`sidebar ${mobileOpen ? 'open' : ''}`.trim()}
      aria-label="Channels and members"
      inert={isMobile && !mobileOpen ? true : undefined}
    >
      <div className="sidebar-top">
        <Brand />
        <div className="sidebar-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleDark}
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {darkMode ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onLogout}
            title="Log out"
            aria-label="Log out"
          >
            <LogOut size={17} aria-hidden="true" />
          </button>
          {isMobile && (
            <button
              type="button"
              className="icon-btn sidebar-close-btn"
              onClick={onCloseMobile}
              title="Close sidebar"
              aria-label="Close sidebar"
            >
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="sidebar-tools" role="group" aria-label="Workspace tools">
        <button type="button" className="sidebar-tool-btn" onClick={onOpenSearch} title="Search messages">
          <Search size={14} aria-hidden="true" />
          <span>Search</span>
        </button>
        <button type="button" className="sidebar-tool-btn" onClick={onOpenSaved} title="Saved messages">
          <Bookmark size={14} aria-hidden="true" />
          <span>Saved</span>
          {savedCount > 0 && <span className="tool-badge">{savedCount > 99 ? '99+' : savedCount}</span>}
        </button>
        <button
          type="button"
          className="sidebar-tool-btn"
          onClick={onOpenNotifications}
          title="Notifications"
        >
          <Bell size={14} aria-hidden="true" />
          <span>Alerts</span>
          {unreadNotifications > 0 && (
            <span className="tool-badge alert">{unreadNotifications > 9 ? '9+' : unreadNotifications}</span>
          )}
        </button>
      </div>

      <form className="create-room" onSubmit={handleCreate}>
        <span className="create-room-hash" aria-hidden="true">
          #
        </span>
        <input
          type="text"
          id="roomName"
          name="roomName"
          placeholder="Start a new channel…"
          aria-label="New channel name"
          maxLength={MAX_ROOM_NAME_LENGTH}
          autoComplete="off"
          value={newRoomName}
          onChange={(event) => setNewRoomName(event.target.value)}
        />
        <button
          type="submit"
          className="create-room-btn"
          disabled={!newRoomName.trim() || creating}
          title="Create channel"
          aria-label="Create channel"
        >
          {creating ? (
            <Loader2 className="spin" size={17} aria-hidden="true" />
          ) : (
            <Plus size={18} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          className="create-private-btn"
          onClick={onOpenPrivateChannel}
          title="New private channel"
          aria-label="New private channel"
        >
          <LockKeyhole size={17} aria-hidden="true" />
        </button>
      </form>

      <div className="sidebar-scroll">
        <section className="sidebar-section" aria-labelledby="channels-heading">
          <div className="section-head">
            <h3 id="channels-heading">Channels</h3>
            <span className="section-count">{channels.length}</span>
          </div>
          <div className="rooms-list" id="roomsList">
            {channels.map(renderRoom)}
            {roomsLoaded && channels.length === 0 && (
              <div className="empty-list">No channels yet. Start the first one above.</div>
            )}
            {!roomsLoaded && <div className="empty-list">Loading channels…</div>}
          </div>
        </section>

        <section className="sidebar-section dms-section" aria-labelledby="dms-heading">
          <div className="section-head">
            <h3 id="dms-heading">Direct messages</h3>
            <span className="section-count">{dms.length}</span>
          </div>
          <div className="rooms-list" id="dmsList">
            {dms.map(renderRoom)}
            {roomsLoaded && dms.length === 0 && (
              <div className="empty-list">No direct messages yet. Tap the message icon on a member below to start one.</div>
            )}
          </div>
        </section>

        <section className="sidebar-section" aria-labelledby="members-heading">
          <div className="section-head">
            <h3 id="members-heading">Members</h3>
            <span className="section-count" title={`${onlineCount} online`}>
              {onlineCount}/{users.length}
            </span>
          </div>
          <div className="users-list" id="usersList">
            {sortedUsers.map((user) => {
              const online = user.online;
              return (
                <div className={`user-item ${online ? 'online' : 'offline'}`.trim()} key={user.id}>
                  <span
                    className="user-avatar-sm"
                    style={{ backgroundImage: avatarGradient(user.id) }}
                    aria-hidden="true"
                  >
                    {initialOf(user.username)}
                    <span className={`status-dot ${online ? 'on' : 'off'}`} />
                  </span>
                  <span className="user-item-info">
                    <span className="user-name">
                      {user.username}
                      {user.id === session.id && <span className="you-tag">you</span>}
                    </span>
                    <span className="user-status">{online ? 'Online' : 'Offline'}</span>
                  </span>
                  {user.id !== session.id && (
                    <button
                      type="button"
                      className="user-msg-btn"
                      onClick={() => onOpenDm(user.id)}
                      title={`Message ${user.username}`}
                      aria-label={`Message ${user.username}`}
                    >
                      <MessageCircle size={15} aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
            {users.length === 0 && <div className="empty-list">Loading members…</div>}
          </div>
        </section>
      </div>

      <div className="sidebar-footer">
        <span
          className="user-avatar"
          style={{ backgroundImage: avatarGradient(session.id) }}
          aria-hidden="true"
        >
          {initialOf(session.username)}
        </span>
        <div className="user-info">
          <h2 title={session.username}>{session.username}</h2>
          <p className={`presence-line ${connection}`}>
            <span className="presence-dot" />
            {statusText}
          </p>
        </div>
        <span className="sidebar-footer-tag">You</span>
      </div>
    </aside>
  );
}

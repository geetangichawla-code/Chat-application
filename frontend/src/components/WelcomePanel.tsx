import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  CheckCheck,
  Hash,
  Loader2,
  Lock,
  Menu,
  MessageCircle,
  Plus,
  SmilePlus,
  Sparkles,
  Zap,
} from 'lucide-react';
import { MAX_ROOM_NAME_LENGTH } from '../lib/constants';
import { isDmRoom, roomPreview, roomTitle, sortRoomsByActivity } from '../lib/rooms';
import { roomTimeLabel } from '../lib/time';
import type { RoomSummary } from '../types';
import { Brand } from './Brand';

interface WelcomePanelProps {
  username: string;
  rooms: RoomSummary[];
  roomsLoaded: boolean;
  isMobile: boolean;
  onOpenSidebar: () => void;
  onSelectRoom: (room: RoomSummary) => void;
  onCreateRoom: (name: string) => Promise<boolean>;
}

const NOTES = [
  {
    icon: Zap,
    title: 'Instant by default',
    text: 'Messages, edits and reactions sync live.',
  },
  {
    icon: SmilePlus,
    title: 'Say it your way',
    text: 'Reply in context, react, or edit a thought.',
  },
  {
    icon: CheckCheck,
    title: 'Always in step',
    text: 'Read receipts, presence and typing cues.',
  },
];

function greetingForNow(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/** Lobby shown when no channel is open. */
export function WelcomePanel({
  username,
  rooms,
  roomsLoaded,
  isMobile,
  onOpenSidebar,
  onSelectRoom,
  onCreateRoom,
}: WelcomePanelProps) {
  const [channelName, setChannelName] = useState('');
  const [creating, setCreating] = useState(false);

  const greeting = useMemo(greetingForNow, []);
  const firstRun = roomsLoaded && rooms.length === 0;
  const recentRooms = useMemo(() => sortRoomsByActivity(rooms).slice(0, 4), [rooms]);
  const channelCount = rooms.filter((room) => !isDmRoom(room)).length;
  const dmCount = rooms.length - channelCount;

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = channelName.trim();
    if (!name || creating) return;
    setCreating(true);
    const ok = await onCreateRoom(name);
    setCreating(false);
    if (ok) setChannelName('');
  };

  return (
    <div className="welcome-panel">
      {isMobile && (
        <div className="mobile-topbar">
          <button
            type="button"
            className="icon-btn mobile-menu-btn"
            onClick={onOpenSidebar}
            aria-label="Open channels"
            title="Open channels"
          >
            <Menu size={19} aria-hidden="true" />
          </button>
          <Brand compact />
          <span className="mobile-topbar-spacer" aria-hidden="true" />
        </div>
      )}

      <div className="welcome-content">
        <div className="welcome-ambient" aria-hidden="true">
          <span className="welcome-ambient-sun" />
          <span className="welcome-ambient-pine" />
          <span className="welcome-ambient-ring" />
        </div>

        <div className="welcome-inner">
          <header className="welcome-head">
            <div className="welcome-eyebrow">
              <Sparkles size={14} aria-hidden="true" />
              {greeting} · Your workspace
            </div>
            {firstRun ? (
              <h2>
                Start your first <em>conversation.</em>
              </h2>
            ) : (
              <h2>
                Welcome back, <em>{username}.</em>
              </h2>
            )}
            <p className="welcome-lede">
              {firstRun
                ? 'Channels keep every topic in one calm, shared place. Name your first one below and invite the conversation.'
                : 'Pick up where you left off, or open a fresh channel for whatever is next.'}
            </p>
          </header>

          <form className="welcome-create" onSubmit={handleCreate}>
            <div className="welcome-create-lead">
              <span className="welcome-create-icon" aria-hidden="true">
                <Plus size={18} />
              </span>
              <div className="welcome-create-copy">
                <strong>{firstRun ? 'Create your first channel' : 'Start a new channel'}</strong>
                <span>Give it a short, recognizable name.</span>
              </div>
            </div>
            <div className="welcome-create-row">
              <div className="welcome-input-wrap">
                <Hash size={15} aria-hidden="true" />
                <input
                  type="text"
                  id="welcomeRoomName"
                  name="welcomeRoomName"
                  placeholder="e.g. product-launch"
                  aria-label="New channel name"
                  maxLength={MAX_ROOM_NAME_LENGTH}
                  autoComplete="off"
                  value={channelName}
                  onChange={(event) => setChannelName(event.target.value)}
                />
              </div>
              <button
                type="submit"
                className="btn-primary welcome-create-btn"
                disabled={!channelName.trim() || creating}
              >
                {creating ? (
                  <>
                    <Loader2 className="spin" size={16} aria-hidden="true" /> Creating…
                  </>
                ) : (
                  <>
                    Create channel <ArrowUpRight size={16} aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </form>

          {roomsLoaded && recentRooms.length > 0 && (
            <section className="recent-section" aria-labelledby="recent-heading">
              <div className="recent-head">
                <h3 id="recent-heading">Jump back in</h3>
                <span>
                  {channelCount} channel{channelCount === 1 ? '' : 's'}
                  {dmCount > 0 ? ` · ${dmCount} DM${dmCount === 1 ? '' : 's'}` : ''}
                </span>
              </div>
              <div className="recent-grid">
                {recentRooms.map((room) => {
                  const unread = room.unreadCount > 0;
                  const isDm = isDmRoom(room);
                  const title = roomTitle(room);
                  return (
                    <button
                      key={room.id}
                      type="button"
                      className="recent-card"
                      onClick={() => onSelectRoom(room)}
                      aria-label={`Open ${
                        isDm ? `conversation with ${title}` : room.privateRoom ? `private channel ${room.name}` : `channel ${room.name}`
                      }${unread ? `, ${room.unreadCount} unread` : ''}`}
                    >
                      <span className="recent-card-top">
                        <span
                          className={`recent-card-icon ${isDm ? 'dm' : room.privateRoom ? 'private' : ''}`.trim()}
                          aria-hidden="true"
                        >
                          {isDm ? <MessageCircle size={15} /> : room.privateRoom ? <Lock size={14} /> : <Hash size={15} />}
                        </span>
                        <span className="recent-card-name">{title}</span>
                        <span className="recent-card-time">{roomTimeLabel(room.lastMessageAt)}</span>
                      </span>
                      <span className="recent-card-bottom">
                        <span
                          className={`recent-card-preview ${room.lastMessageDeleted ? 'deleted' : ''}`.trim()}
                        >
                          {roomPreview(room, username)}
                        </span>
                        {unread ? (
                          <span className="unread-badge">
                            {room.unreadCount > 99 ? '99+' : room.unreadCount}
                          </span>
                        ) : (
                          <span className="recent-card-go" aria-hidden="true">
                            <ArrowUpRight size={15} />
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {!roomsLoaded && (
            <div className="welcome-loading" role="status">
              <Loader2 className="spin" size={17} aria-hidden="true" /> Loading your channels…
            </div>
          )}

          <ul className="welcome-notes">
            {NOTES.map((note) => {
              const Icon = note.icon;
              return (
                <li key={note.title}>
                  <span className="welcome-note-icon" aria-hidden="true">
                    <Icon size={15} />
                  </span>
                  <span className="welcome-note-copy">
                    <strong>{note.title}</strong>
                    <span>{note.text}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, LogOut, ShieldCheck, UserMinus, UserPlus, Users } from 'lucide-react';
import { api } from '../lib/api';
import { avatarGradient, initialOf } from '../lib/avatar';
import { roomTitle } from '../lib/rooms';
import type { RoomMember, RoomSummary, User } from '../types';
import { Modal } from './Modal';

interface MembersPanelProps {
  token: string;
  room: RoomSummary;
  users: User[];
  currentUserId: number;
  onClose: () => void;
  onAddMember: (userId: number) => Promise<boolean>;
  onRemoveMember: (userId: number) => Promise<boolean>;
}

function sortMembers<T extends { username: string; online: boolean }>(list: readonly T[]): T[] {
  return [...list].sort(
    (a, b) =>
      Number(b.online) - Number(a.online) ||
      a.username.localeCompare(b.username, undefined, { sensitivity: 'base' }),
  );
}

/** Room members / participants panel with private-channel management. */
export function MembersPanel({
  token,
  room,
  users,
  currentUserId,
  onClose,
  onAddMember,
  onRemoveMember,
}: MembersPanelProps) {
  const isDm = room.type === 'DM';
  const isPrivateChannel = !isDm && Boolean(room.privateRoom);
  const isPublic = !isDm && !isPrivateChannel;
  const isOwner = room.createdBy != null && room.createdBy === currentUserId;

  const [members, setMembers] = useState<RoomMember[]>([]);
  const [loading, setLoading] = useState(!isPublic);
  const [error, setError] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<number | null>(null);

  const refreshKey = room.memberIds?.join(',') ?? '';

  const loadMembers = useCallback(async () => {
    if (isPublic) return;
    setLoading(true);
    setError(null);
    try {
      const list = await api.getRoomMembers(token, room.id);
      setMembers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load members.');
    } finally {
      setLoading(false);
    }
  }, [isPublic, token, room.id]);

  useEffect(() => {
    let cancelled = false;
    if (isPublic) {
      setLoading(false);
      return;
    }
    setLoading(true);
    api
      .getRoomMembers(token, room.id)
      .then((list) => {
        if (cancelled) return;
        setMembers(list);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Could not load members.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // refreshKey re-runs the fetch when the room's membership changes live.
  }, [token, room.id, isPublic, refreshKey]);

  const displayMembers: Array<{ id: number; username: string; online: boolean }> = useMemo(() => {
    if (isPublic) return sortMembers(users);
    return sortMembers(members);
  }, [isPublic, users, members]);

  const memberIds = useMemo(() => new Set(displayMembers.map((m) => m.id)), [displayMembers]);

  const addable = useMemo(() => {
    if (!isPrivateChannel || !isOwner) return [];
    return sortMembers(users.filter((user) => !memberIds.has(user.id)));
  }, [isPrivateChannel, isOwner, users, memberIds]);

  const handleAdd = async (userId: number) => {
    if (busyUserId != null) return;
    setBusyUserId(userId);
    const ok = await onAddMember(userId);
    setBusyUserId(null);
    if (ok) void loadMembers();
  };

  const handleRemove = async (userId: number, leaving = false) => {
    if (busyUserId != null) return;
    setBusyUserId(userId);
    const ok = await onRemoveMember(userId);
    setBusyUserId(null);
    if (!ok) return;
    if (leaving) {
      onClose();
      return;
    }
    void loadMembers();
  };

  const title = isDm ? 'Conversation details' : isPrivateChannel ? 'Private channel' : 'Channel members';
  const canLeave = isPrivateChannel && !isOwner && memberIds.has(currentUserId);

  return (
    <Modal
      title={title}
      subtitle={isDm ? roomTitle(room) : `#${room.name}`}
      icon={<Users size={19} aria-hidden="true" />}
      className="members-modal"
      onClose={onClose}
    >
      <div className="members-panel">
        <div className="members-note">
          {isDm && 'Direct messages are only visible to the two people in this conversation.'}
          {isPrivateChannel &&
            (isOwner
              ? 'You own this channel. Add or remove people whenever you like.'
              : 'This private channel is visible only to its members.')}
          {isPublic && 'Public channels are visible to everyone in the workspace.'}
        </div>

        {loading ? (
          <div className="feature-loading" role="status">
            <Loader2 className="spin" size={17} aria-hidden="true" /> Loading members…
          </div>
        ) : error ? (
          <div className="feature-error" role="alert">
            {error}
          </div>
        ) : (
          <ul className="members-list">
            {displayMembers.map((member) => {
              const self = member.id === currentUserId;
              const owner = room.createdBy != null && member.id === room.createdBy;
              const showRemove = isPrivateChannel && isOwner && !self;
              const busy = busyUserId === member.id;
              return (
                <li key={member.id} className="member-row">
                  <span
                    className="user-avatar-sm member-avatar"
                    style={{ backgroundImage: avatarGradient(member.id) }}
                    aria-hidden="true"
                  >
                    {initialOf(member.username)}
                    <span className={`status-dot ${member.online ? 'on' : 'off'}`} />
                  </span>
                  <span className="member-info">
                    <span className="member-name">
                      {member.username}
                      {self && <span className="you-tag light">you</span>}
                    </span>
                    <span className="member-status">{member.online ? 'Online' : 'Offline'}</span>
                  </span>
                  {owner && (
                    <span className="member-owner-tag" title="Channel owner">
                      <ShieldCheck size={13} aria-hidden="true" /> Owner
                    </span>
                  )}
                  {showRemove && (
                    <button
                      type="button"
                      className="member-remove-btn"
                      onClick={() => void handleRemove(member.id)}
                      disabled={busy}
                      title={`Remove ${member.username}`}
                      aria-label={`Remove ${member.username} from channel`}
                    >
                      {busy ? (
                        <Loader2 className="spin" size={15} aria-hidden="true" />
                      ) : (
                        <UserMinus size={15} aria-hidden="true" />
                      )}
                    </button>
                  )}
                </li>
              );
            })}
            {displayMembers.length === 0 && <li className="feature-empty">No members yet.</li>}
          </ul>
        )}

        {isPrivateChannel && isOwner && (
          <section className="members-add" aria-labelledby="members-add-heading">
            <h3 id="members-add-heading">Add people</h3>
            {addable.length === 0 ? (
              <div className="feature-empty">Everyone in the workspace is already here.</div>
            ) : (
              <ul className="members-list">
                {addable.map((user) => {
                  const busy = busyUserId === user.id;
                  return (
                    <li key={user.id} className="member-row">
                      <span
                        className="user-avatar-sm member-avatar"
                        style={{ backgroundImage: avatarGradient(user.id) }}
                        aria-hidden="true"
                      >
                        {initialOf(user.username)}
                        <span className={`status-dot ${user.online ? 'on' : 'off'}`} />
                      </span>
                      <span className="member-info">
                        <span className="member-name">{user.username}</span>
                        <span className="member-status">{user.online ? 'Online' : 'Offline'}</span>
                      </span>
                      <button
                        type="button"
                        className="member-add-btn"
                        onClick={() => void handleAdd(user.id)}
                        disabled={busy}
                        aria-label={`Add ${user.username} to channel`}
                      >
                        {busy ? (
                          <Loader2 className="spin" size={14} aria-hidden="true" />
                        ) : (
                          <UserPlus size={14} aria-hidden="true" />
                        )}
                        Add
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {canLeave && (
          <div className="members-footer">
            <button
              type="button"
              className="btn-secondary members-leave-btn"
              onClick={() => void handleRemove(currentUserId, true)}
              disabled={busyUserId != null}
            >
              <LogOut size={15} aria-hidden="true" /> Leave channel
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}

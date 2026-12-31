import { useMemo, useState, type FormEvent } from 'react';
import { LockKeyhole, Loader2 } from 'lucide-react';
import { avatarGradient, initialOf } from '../lib/avatar';
import { MAX_ROOM_NAME_LENGTH, MAX_TOPIC_LENGTH } from '../lib/constants';
import type { User } from '../types';
import { Modal } from './Modal';

interface NewPrivateChannelModalProps {
  currentUserId: number;
  users: User[];
  onClose: () => void;
  /** Resolves true when the channel was created (the modal then closes). */
  onCreate: (name: string, topic: string, memberIds: number[]) => Promise<boolean>;
}

/** Modal for creating a private channel with a hand-picked member list. */
export function NewPrivateChannelModal({
  currentUserId,
  users,
  onClose,
  onCreate,
}: NewPrivateChannelModalProps) {
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [submitting, setSubmitting] = useState(false);

  const candidates = useMemo(
    () =>
      users
        .filter((user) => user.id !== currentUserId)
        .sort(
          (a, b) =>
            Number(b.online) - Number(a.online) ||
            a.username.localeCompare(b.username, undefined, { sensitivity: 'base' }),
        ),
    [users, currentUserId],
  );

  const toggleMember = (userId: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    const ok = await onCreate(trimmed, topic.trim(), Array.from(selected));
    setSubmitting(false);
    if (ok) onClose();
  };

  return (
    <Modal
      title="New private channel"
      subtitle="Only the people you pick can see it."
      icon={<LockKeyhole size={19} aria-hidden="true" />}
      className="private-modal"
      onClose={onClose}
    >
      <form className="feature-form" onSubmit={handleSubmit}>
        <label className="feature-field">
          <span className="feature-label">Channel name</span>
          <input
            type="text"
            className="feature-input"
            data-autofocus
            placeholder="e.g. launch-planning"
            maxLength={MAX_ROOM_NAME_LENGTH}
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </label>

        <label className="feature-field">
          <span className="feature-label">
            Topic <span className="feature-optional">optional</span>
          </span>
          <input
            type="text"
            className="feature-input"
            placeholder="What is this channel about?"
            maxLength={MAX_TOPIC_LENGTH}
            autoComplete="off"
            value={topic}
            onChange={(event) => setTopic(event.target.value)}
          />
        </label>

        <fieldset className="feature-fieldset">
          <legend className="feature-label">
            Add members <span className="feature-optional">{selected.size} selected</span>
          </legend>
          <div className="member-picker">
            {candidates.length === 0 && (
              <div className="feature-empty">No other members to add yet. You can invite people later.</div>
            )}
            {candidates.map((user) => {
              const checked = selected.has(user.id);
              return (
                <label
                  key={user.id}
                  className={`member-pick ${checked ? 'checked' : ''}`.trim()}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleMember(user.id)}
                  />
                  <span
                    className="user-avatar-sm pick-avatar"
                    style={{ backgroundImage: avatarGradient(user.id) }}
                    aria-hidden="true"
                  >
                    {initialOf(user.username)}
                    <span className={`status-dot ${user.online ? 'on' : 'off'}`} />
                  </span>
                  <span className="pick-info">
                    <span className="pick-name">{user.username}</span>
                    <span className="pick-status">{user.online ? 'Online' : 'Offline'}</span>
                  </span>
                  <span className="pick-check" aria-hidden="true" />
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="feature-form-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={!name.trim() || submitting}>
            {submitting ? (
              <>
                <Loader2 className="spin" size={16} aria-hidden="true" /> Creating…
              </>
            ) : (
              'Create private channel'
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}

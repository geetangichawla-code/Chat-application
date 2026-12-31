import { useState, type FormEvent } from 'react';
import { Loader2, Pencil } from 'lucide-react';
import { MAX_ROOM_NAME_LENGTH, MAX_TOPIC_LENGTH } from '../lib/constants';
import type { RoomSummary } from '../types';
import { Modal } from './Modal';

interface EditRoomModalProps {
  room: RoomSummary;
  onClose: () => void;
  /** Resolves true when the update succeeded. */
  onSave: (patch: { name: string; topic: string }) => Promise<boolean>;
}

/** Channel owner dialog for renaming a channel and editing its topic. */
export function EditRoomModal({ room, onClose, onSave }: EditRoomModalProps) {
  const [name, setName] = useState(room.name);
  const [topic, setTopic] = useState(room.topic ?? '');
  const [saving, setSaving] = useState(false);

  const dirty = name.trim() !== room.name || topic.trim() !== (room.topic ?? '');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    const ok = await onSave({ name: trimmed, topic: topic.trim() });
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <Modal
      title="Edit channel"
      subtitle={`#${room.name}`}
      icon={<Pencil size={18} aria-hidden="true" />}
      className="edit-room-modal"
      onClose={onClose}
    >
      <form className="feature-form" onSubmit={handleSubmit}>
        <label className="feature-field">
          <span className="feature-label">Channel name</span>
          <input
            type="text"
            className="feature-input"
            data-autofocus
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
        <div className="feature-form-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={!name.trim() || !dirty || saving}>
            {saving ? (
              <>
                <Loader2 className="spin" size={16} aria-hidden="true" /> Saving…
              </>
            ) : (
              'Save changes'
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}

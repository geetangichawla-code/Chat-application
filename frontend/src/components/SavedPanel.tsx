import { Bookmark, BookmarkMinus, Hash, Loader2 } from 'lucide-react';
import { messagePreview } from '../lib/attachments';
import { formatFullTimestamp, messageDate, roomTimeLabel } from '../lib/time';
import type { SavedEntry } from '../types';
import { Modal } from './Modal';

interface SavedPanelProps {
  entries: SavedEntry[];
  loaded: boolean;
  onClose: () => void;
  onJump: (entry: SavedEntry) => void;
  onUnsave: (messageId: number) => void;
}

/** Personal list of saved messages across rooms. */
export function SavedPanel({ entries, loaded, onClose, onJump, onUnsave }: SavedPanelProps) {
  return (
    <Modal
      title="Saved messages"
      subtitle={
        loaded
          ? `${entries.length} saved item${entries.length === 1 ? '' : 's'} — only you can see this list.`
          : 'Loading your saved messages…'
      }
      icon={<Bookmark size={19} aria-hidden="true" />}
      className="saved-modal"
      onClose={onClose}
    >
      <div className="saved-panel">
        {!loaded && (
          <div className="feature-loading" role="status">
            <Loader2 className="spin" size={17} aria-hidden="true" /> Loading saved messages…
          </div>
        )}

        {loaded && entries.length === 0 && (
          <div className="feature-empty-state">
            <span className="feature-empty-icon" aria-hidden="true">
              <Bookmark size={22} />
            </span>
            <strong>Nothing saved yet</strong>
            <p>Open the message menu (•••) and choose “Save message” to keep it here for later.</p>
          </div>
        )}

        {loaded && entries.length > 0 && (
          <ul className="saved-list">
            {entries.map((entry) => {
              const message = entry.message;
              const sender = message.sender?.username ?? 'Unknown';
              const when = messageDate(message.sentAt);
              const deleted = Boolean(message.deleted);
              return (
                <li key={`${entry.id}-${entry.messageId}`} className="saved-item">
                  <button
                    type="button"
                    className="saved-jump"
                    onClick={() => onJump(entry)}
                    title="Open in conversation"
                  >
                    <span className="saved-top">
                      <span className="saved-room">
                        <Hash size={12} aria-hidden="true" />
                        {entry.roomName}
                      </span>
                      <span className="saved-sender">{sender}</span>
                      <span className="saved-time" title={formatFullTimestamp(when)}>
                        {roomTimeLabel(message.sentAt)}
                      </span>
                    </span>
                    <span className={`saved-preview ${deleted ? 'deleted' : ''}`.trim()}>
                      {messagePreview(message)}
                    </span>
                    <span className="saved-foot">
                      Saved {entry.savedAt ? roomTimeLabel(entry.savedAt) : 'recently'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="saved-remove"
                    onClick={() => onUnsave(entry.messageId)}
                    title="Remove from saved"
                    aria-label={`Remove saved message from ${entry.roomName}`}
                  >
                    <BookmarkMinus size={16} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}

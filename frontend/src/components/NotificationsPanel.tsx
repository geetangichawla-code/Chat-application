import { AtSign, Bell, MessageCircle, Trash2 } from 'lucide-react';
import { roomTimeLabel } from '../lib/time';
import type { ChatNotification } from '../types';
import { Modal } from './Modal';

interface NotificationsPanelProps {
  notifications: ChatNotification[];
  onClose: () => void;
  onSelect: (notification: ChatNotification) => void;
  onClear: () => void;
}

/** Recent mentions and direct-message alerts for this session. */
export function NotificationsPanel({
  notifications,
  onClose,
  onSelect,
  onClear,
}: NotificationsPanelProps) {
  return (
    <Modal
      title="Notifications"
      subtitle="Mentions and direct messages from this session."
      icon={<Bell size={18} aria-hidden="true" />}
      className="notifications-modal"
      onClose={onClose}
    >
      <div className="notifications-panel">
        {notifications.length === 0 ? (
          <div className="feature-empty-state">
            <span className="feature-empty-icon" aria-hidden="true">
              <Bell size={22} />
            </span>
            <strong>You&apos;re all caught up</strong>
            <p>When someone mentions you or sends a direct message, it will show up here.</p>
          </div>
        ) : (
          <>
            <ul className="notifications-list">
              {notifications.map((notification, index) => {
                const isMention = notification.type === 'mention';
                return (
                  <li key={`${notification.type}-${notification.messageId}-${notification.sentAt ?? index}-${index}`}>
                    <button
                      type="button"
                      className="notification-item"
                      onClick={() => onSelect(notification)}
                    >
                      <span
                        className={`notification-icon ${isMention ? 'mention' : 'dm'}`}
                        aria-hidden="true"
                      >
                        {isMention ? <AtSign size={16} /> : <MessageCircle size={16} />}
                      </span>
                      <span className="notification-body">
                        <span className="notification-top">
                          <span className="notification-title">
                            {isMention
                              ? `${notification.from} mentioned you`
                              : `Direct message from ${notification.from}`}
                          </span>
                          <span className="notification-time">{roomTimeLabel(notification.sentAt)}</span>
                        </span>
                        <span className="notification-room">
                          {isMention ? `#${notification.roomName}` : notification.roomName}
                        </span>
                        {notification.preview && (
                          <span className="notification-preview">{notification.preview}</span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="notifications-foot">
              <button type="button" className="btn-secondary notifications-clear" onClick={onClear}>
                <Trash2 size={14} aria-hidden="true" /> Clear all
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import { Check, CheckCheck, MoreHorizontal } from 'lucide-react';
import { avatarGradient, initialOf } from '../lib/avatar';
import { messagePreview } from '../lib/attachments';
import { groupReactions } from '../lib/constants';
import { splitMentions } from '../lib/mentions';
import { formatFullTimestamp, formatMessageTime, messageDate, truncateQuote } from '../lib/time';
import type { Message } from '../types';
import { AttachmentView } from './AttachmentView';

export interface ReplyInfo {
  /** null when the referenced message is not in the loaded history. */
  target: Message | null;
}

interface MessageItemProps {
  message: Message;
  own: boolean;
  showSender: boolean;
  continuation: boolean;
  reply: ReplyInfo | null;
  currentUserId: number;
  usersById: Map<number, string>;
  /** Lowercase usernames that should be rendered as @mention chips. */
  knownLower: ReadonlySet<string>;
  selfUsername: string;
  token: string;
  highlighted: boolean;
  read: boolean;
  menuOpen: boolean;
  onOpenMenu: (
    messageId: number,
    triggerEl: HTMLElement | null,
    point: { x: number; y: number } | null,
  ) => void;
  onReact: (messageId: number, emoji: string) => void;
}

const LONG_PRESS_MS = 450;
const CLICK_SUPPRESS_MS = 700;

export function MessageItem({
  message,
  own,
  showSender,
  continuation,
  reply,
  currentUserId,
  usersById,
  knownLower,
  selfUsername,
  token,
  highlighted,
  read,
  menuOpen,
  onOpenMenu,
  onReact,
}: MessageItemProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const pressTimerRef = useRef<number | null>(null);
  const pressStartRef = useRef({ x: 0, y: 0 });
  const suppressClickUntilRef = useRef(0);

  const cancelPress = () => {
    if (pressTimerRef.current != null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  useEffect(() => cancelPress, []);

  const menuTriggerFor = (): HTMLElement | null =>
    wrapperRef.current?.querySelector<HTMLElement>('.msg-menu-btn') ?? wrapperRef.current;

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    suppressClickUntilRef.current = 0;
    if (message.deleted || event.pointerType === 'mouse') return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button')) return;
    pressStartRef.current = { x: event.clientX, y: event.clientY };
    cancelPress();
    pressTimerRef.current = window.setTimeout(() => {
      pressTimerRef.current = null;
      suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_MS;
      onOpenMenu(message.id, menuTriggerFor(), { ...pressStartRef.current });
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (pressTimerRef.current == null) return;
    if (
      Math.abs(event.clientX - pressStartRef.current.x) > 10 ||
      Math.abs(event.clientY - pressStartRef.current.y) > 10
    ) {
      cancelPress();
    }
  };

  // A long-press can be followed by a synthetic click; swallow that one so
  // the freshly opened menu does not immediately close again.
  const handleClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressClickUntilRef.current) {
      suppressClickUntilRef.current = 0;
      event.stopPropagation();
      event.preventDefault();
    }
  };

  const handleContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    if (message.deleted) return;
    event.preventDefault();
    cancelPress();
    suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_MS;
    const hasPoint = event.clientX !== 0 || event.clientY !== 0;
    onOpenMenu(message.id, menuTriggerFor(), hasPoint ? { x: event.clientX, y: event.clientY } : null);
  };

  const handleMenuButtonClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    onOpenMenu(message.id, event.currentTarget, null);
  };

  const when = messageDate(message.sentAt);
  const groups = groupReactions(message.reactions, currentUserId, usersById);

  const target = reply?.target;
  let quoteUser = 'Unknown';
  let quoteText = 'Message unavailable';
  if (target != null) {
    quoteUser = target.sender?.username ?? 'Unknown';
    quoteText = messagePreview(target);
  }

  const senderName = message.sender?.username ?? 'Unknown';
  const avatarSeed = message.sender?.id ?? senderName;

  const attachment = !message.deleted ? message.attachment : null;
  const hasText = !message.deleted && message.content.length > 0;
  const mentionParts = hasText ? splitMentions(message.content, knownLower, selfUsername.toLowerCase()) : [];
  const bubbleClass = `message-bubble ${message.deleted ? 'deleted' : ''} ${
    attachment ? 'with-attachment' : ''
  } ${attachment && !hasText ? 'attachment-only' : ''}`
    .replace(/\s+/g, ' ')
    .trim();

  const bubble = (
    <div className={bubbleClass}>
      {message.deleted ? (
        'This message was deleted'
      ) : (
        <>
          {attachment && <AttachmentView attachment={attachment} token={token} own={own} />}
          {hasText && (
            <span className="message-text">
              {mentionParts.map((part, index) =>
                part.mention ? (
                  <span
                    key={index}
                    className={`mention ${part.self ? 'mention-self' : ''}`.trim()}
                  >
                    {part.text}
                  </span>
                ) : (
                  <span key={index}>{part.text}</span>
                ),
              )}
            </span>
          )}
        </>
      )}
    </div>
  );

  const menuButton = !message.deleted ? (
    <button
      type="button"
      className="msg-menu-btn"
      title="Message actions"
      aria-label="Message actions"
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      onClick={handleMenuButtonClick}
    >
      <MoreHorizontal size={18} aria-hidden="true" />
    </button>
  ) : null;

  return (
    <div
      ref={wrapperRef}
      className={`message-wrapper ${own ? 'sent' : 'received'} ${continuation ? 'continuation' : ''} ${
        highlighted ? 'highlight' : ''
      }`
        .replace(/\s+/g, ' ')
        .trim()}
      data-id={message.id}
      onPointerDown={handlePointerDown}
      onPointerUp={cancelPress}
      onPointerCancel={cancelPress}
      onPointerLeave={cancelPress}
      onPointerMove={handlePointerMove}
      onClickCapture={handleClickCapture}
      onContextMenu={handleContextMenu}
    >
      {!own && (
        <span
          className={`msg-avatar ${continuation ? 'ghost' : ''}`.trim()}
          style={continuation ? undefined : { backgroundImage: avatarGradient(avatarSeed) }}
          aria-hidden="true"
        >
          {continuation ? '' : initialOf(senderName)}
        </span>
      )}

      <div className="msg-body">
        {!own && showSender && <div className="message-sender">{senderName}</div>}

        {message.replyToId != null && (
          <div
            className={`reply-quote ${target == null ? 'missing' : target.deleted ? 'deleted' : ''}`.trim()}
            data-reply-to={message.replyToId}
          >
            <span className="reply-quote-user">{quoteUser}</span>
            <span className="reply-quote-text">{`: ${truncateQuote(quoteText)}`}</span>
          </div>
        )}

        <div className="bubble-row">
          {own && menuButton}
          {bubble}
          {!own && menuButton}
        </div>

        {groups.length > 0 && (
          <div className="reactions-row">
            {groups.map((group) => (
              <button
                key={group.emoji}
                type="button"
                className={`reaction-chip ${group.mine ? 'mine' : ''}`.trim()}
                title={group.title}
                aria-label={`React with ${group.emoji}, ${group.count} reaction${group.count === 1 ? '' : 's'}`}
                aria-pressed={group.mine}
                onClick={() => onReact(message.id, group.emoji)}
              >
                <span className="reaction-emoji" aria-hidden="true">
                  {group.emoji}
                </span>
                <span className="reaction-count" aria-hidden="true">
                  {group.count}
                </span>
              </button>
            ))}
          </div>
        )}

        <div className="message-time" title={formatFullTimestamp(when)}>
          {message.edited && !message.deleted && <span className="edited-label">edited</span>}
          {own && (
            <span
              className={`ticks ${read ? 'read' : ''}`.trim()}
              title={read ? 'Read' : 'Sent'}
              aria-label={read ? 'Read' : 'Sent'}
            >
              {read ? (
                <CheckCheck size={14} strokeWidth={2.4} aria-hidden="true" />
              ) : (
                <Check size={13} strokeWidth={2.4} aria-hidden="true" />
              )}
            </span>
          )}
          <span className="message-time-text">{formatMessageTime(when)}</span>
        </div>
      </div>
    </div>
  );
}

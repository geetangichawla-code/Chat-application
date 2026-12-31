import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ChevronDown, MessagesSquare } from 'lucide-react';
import { dayKey, dayLabel, fullDayLabel, messageDate } from '../lib/time';
import type { ChatTheme, Message } from '../types';
import { MessageItem } from './MessageItem';

const GROUP_WINDOW_MS = 5 * 60 * 1000;
const NEAR_BOTTOM_PX = 96;

interface MessageListProps {
  messages: Message[];
  messagesById: Map<number, Message>;
  historyLoaded: boolean;
  currentUserId: number;
  usersById: Map<number, string>;
  /** Highest message id read by any other member in this room. */
  maxOtherReadId: number;
  roomName: string;
  isDm: boolean;
  chatTheme: ChatTheme;
  token: string;
  knownLower: ReadonlySet<string>;
  selfUsername: string;
  /** When set, the list scrolls to this message and flashes it. */
  jumpMessageId: number | null;
  jumpSeq: number;
  onJumpHandled?: () => void;
  menuMessageId: number | null;
  onOpenMenu: (
    messageId: number,
    triggerEl: HTMLElement | null,
    point: { x: number; y: number } | null,
  ) => void;
  onReact: (messageId: number, emoji: string) => void;
}

/** Consecutive messages from the same author within 5 minutes are grouped. */
function isContinuation(previous: Message, current: Message, currentDayKey: string): boolean {
  if (previous.deleted || current.deleted) return false;
  if (current.replyToId != null) return false;
  const prevSender = previous.sender?.id;
  const curSender = current.sender?.id;
  if (prevSender == null || prevSender !== curSender) return false;
  const prevDate = messageDate(previous.sentAt);
  const curDate = messageDate(current.sentAt);
  if (dayKey(prevDate) !== currentDayKey) return false;
  return Math.abs(curDate.getTime() - prevDate.getTime()) <= GROUP_WINDOW_MS;
}

function MessageSkeleton() {
  return (
    <div className="messages-skeleton" aria-hidden="true">
      <div className="skel-row left">
        <span className="skel skel-avatar" />
        <span className="skel skel-bubble w-60" />
      </div>
      <div className="skel-row right">
        <span className="skel skel-bubble w-45" />
      </div>
      <div className="skel-row left">
        <span className="skel skel-avatar" />
        <span className="skel skel-bubble w-35" />
      </div>
      <div className="skel-row right">
        <span className="skel skel-bubble w-52" />
      </div>
    </div>
  );
}

export function MessageList({
  messages,
  messagesById,
  historyLoaded,
  currentUserId,
  usersById,
  maxOtherReadId,
  roomName,
  isDm,
  chatTheme,
  token,
  knownLower,
  selfUsername,
  jumpMessageId,
  jumpSeq,
  onJumpHandled,
  menuMessageId,
  onOpenMenu,
  onReact,
}: MessageListProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const prevLastIdRef = useRef<number | null>(null);
  const messagesLengthRef = useRef(messages.length);
  messagesLengthRef.current = messages.length;
  const [showJump, setShowJump] = useState(false);
  const [newBelow, setNewBelow] = useState(0);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (highlightTimerRef.current != null) window.clearTimeout(highlightTimerRef.current);
    },
    [],
  );

  // Scroll to (and briefly flash) a message jumped to from search, pins or saved.
  useEffect(() => {
    if (jumpMessageId == null) return;
    const container = containerRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`[data-id="${jumpMessageId}"]`);
    if (!target) return; // still loading history; retry when messages arrive
    const frame = window.requestAnimationFrame(() => {
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setHighlightId(jumpMessageId);
      if (highlightTimerRef.current != null) window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = window.setTimeout(() => {
        highlightTimerRef.current = null;
        setHighlightId(null);
      }, 2400);
      onJumpHandled?.();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [jumpMessageId, jumpSeq, messages, onJumpHandled]);

  // New messages arriving during a jump-to-message shouldn't yank the viewport.
  const jumpingRef = useRef(false);
  jumpingRef.current = jumpMessageId != null;

  // Layout effect keeps scroll positioning synchronous with newly appended
  // messages, so there is no visible flicker between paint and scroll.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const last = messages.length > 0 ? messages[messages.length - 1] : null;
    const lastId = last ? last.id : null;
    const prevLastId = prevLastIdRef.current;

    if (lastId == null) {
      // Room cleared or switched: forget the previous room's cursor.
      prevLastIdRef.current = null;
      return;
    }
    if (prevLastId === null) {
      // First history fill (or the first live message): start at the newest.
      prevLastIdRef.current = lastId;
      el.scrollTop = el.scrollHeight;
      nearBottomRef.current = true;
      setShowJump(false);
      setNewBelow(0);
      return;
    }
    if (lastId === prevLastId) return; // edits, reactions or deletions only
    const appended = messages.filter((message) => message.id > prevLastId);
    prevLastIdRef.current = lastId;
    if (appended.length === 0) return;

    const ownAppended = appended.some((message) => message.sender?.id === currentUserId);
    if (jumpingRef.current) {
      // A jump target is pending; don't auto-scroll to the bottom.
      nearBottomRef.current = false;
      setNewBelow((count) => count + appended.filter((m) => m.sender?.id !== currentUserId).length);
      setShowJump(true);
    } else if (nearBottomRef.current || ownAppended) {
      el.scrollTop = el.scrollHeight;
      nearBottomRef.current = true;
      setShowJump(false);
      setNewBelow(0);
    } else {
      const incoming = appended.filter((message) => message.sender?.id !== currentUserId).length;
      if (incoming > 0) {
        setNewBelow((count) => count + incoming);
        setShowJump(true);
      }
    }
  }, [messages, currentUserId]);

  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance < NEAR_BOTTOM_PX;
    nearBottomRef.current = near;
    if (near) {
      setShowJump(false);
      setNewBelow(0);
    } else if (messagesLengthRef.current > 0) {
      setShowJump(true);
    }
  }, []);

  const jumpToLatest = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    nearBottomRef.current = true;
    setShowJump(false);
    setNewBelow(0);
  }, []);

  const renderItems = useMemo(() => {
    const items: ReactNode[] = [];
    let lastDay: string | null = null;
    messages.forEach((message, index) => {
      const date = messageDate(message.sentAt);
      const key = dayKey(date);
      if (key !== lastDay) {
        lastDay = key;
        items.push(
          <div
            key={`day-${key}-${message.id}`}
            className="day-separator"
            title={fullDayLabel(date)}
          >
            <span>{dayLabel(date)}</span>
          </div>,
        );
      }
      const previous = index > 0 ? messages[index - 1] : null;
      const continuation = previous ? isContinuation(previous, message, key) : false;
      const own = message.sender?.id === currentUserId;
      const reply =
        message.replyToId != null
          ? { target: messagesById.get(message.replyToId) ?? null }
          : null;
      items.push(
        <MessageItem
          key={message.id}
          message={message}
          own={own}
          showSender={!own && !continuation}
          continuation={continuation}
          reply={reply}
          currentUserId={currentUserId}
          usersById={usersById}
          knownLower={knownLower}
          selfUsername={selfUsername}
          token={token}
          highlighted={highlightId === message.id}
          read={own && message.id <= maxOtherReadId}
          menuOpen={menuMessageId === message.id}
          onOpenMenu={onOpenMenu}
          onReact={onReact}
        />,
      );
    });
    return items;
  }, [
    messages,
    messagesById,
    currentUserId,
    usersById,
    knownLower,
    selfUsername,
    token,
    highlightId,
    maxOtherReadId,
    menuMessageId,
    onOpenMenu,
    onReact,
  ]);

  const loading = !historyLoaded && messages.length === 0;

  return (
    <div className="messages-wrap">
      <div
        className={`messages-container ${chatTheme}`}
        id="messages"
        ref={containerRef}
        onScroll={handleScroll}
        role="region"
        aria-label={isDm ? `Messages in conversation with ${roomName}` : `Messages in #${roomName}`}
        aria-busy={loading}
      >
        {loading && (
          <>
            <span className="sr-only" role="status">
              Loading messages…
            </span>
            <MessageSkeleton />
          </>
        )}
        {!loading && historyLoaded && messages.length === 0 && (
          <div className="messages-empty">
            <div className="empty-icon" aria-hidden="true">
              <MessagesSquare size={26} />
            </div>
            <h3>
              {isDm ? `This is the start of your chat with ${roomName}` : `This is the start of #${roomName}`}
            </h3>
            <p>Say hello or share something to get the conversation going.</p>
          </div>
        )}
        {messages.length > 0 && <div className="messages-inner">{renderItems}</div>}
      </div>

      {showJump && messages.length > 0 && (
        <button
          type="button"
          className="jump-latest"
          onClick={jumpToLatest}
          title="Jump to latest messages"
          aria-label={
            newBelow > 0
              ? `Jump to latest messages, ${newBelow} new`
              : 'Jump to latest messages'
          }
        >
          <ChevronDown size={16} aria-hidden="true" />
          {newBelow > 0 && (
            <span>
              {newBelow} new message{newBelow === 1 ? '' : 's'}
            </span>
          )}
        </button>
      )}
    </div>
  );
}

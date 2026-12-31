import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, BookmarkMinus, Copy, Pencil, Pin, PinOff, Reply, Trash2 } from 'lucide-react';
import { REACTION_EMOJIS } from '../lib/constants';
import type { Message } from '../types';

export interface MenuRequest {
  /** Bumped on every open so the menu remounts and repositions. */
  token: number;
  messageId: number;
  triggerEl: HTMLElement | null;
  point: { x: number; y: number } | null;
}

interface MessageActionsMenuProps {
  request: MenuRequest;
  message: Message;
  own: boolean;
  currentUserId: number;
  dark: boolean;
  pinned: boolean;
  saved: boolean;
  onClose: (restoreFocus: boolean) => void;
  onReact: (emoji: string) => void;
  onReply: () => void;
  onCopy: () => void;
  onTogglePin: () => void;
  onToggleSave: () => void;
  onEdit: () => void;
  onRequestDelete: () => void;
}

const VIEWPORT_MARGIN = 10;
const ANCHOR_GAP = 8;
const EDGE_OFFSET = 6;

interface MenuActionProps {
  icon: ReactNode;
  label: string;
  danger?: boolean;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}

function MenuAction({ icon, label, danger = false, onClick }: MenuActionProps) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`menu-action ${danger ? 'danger' : ''}`.trim()}
      onClick={onClick}
    >
      <span className="menu-action-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="menu-action-label">{label}</span>
    </button>
  );
}

/**
 * Floating message action menu rendered in a portal so it is never clipped by
 * the message scroller. It anchors next to the bubble (or at the pointer for
 * right-click / long-press), clamps to the viewport and manages focus.
 */
export function MessageActionsMenu({
  request,
  message,
  own,
  currentUserId,
  dark,
  pinned,
  saved,
  onClose,
  onReact,
  onReply,
  onCopy,
  onTogglePin,
  onToggleSave,
  onEdit,
  onRequestDelete,
}: MessageActionsMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
    const vh = window.innerHeight || document.documentElement.clientHeight || 768;

    el.style.visibility = 'hidden';
    el.style.left = '0px';
    el.style.top = '0px';
    const mw = el.offsetWidth || 312;
    const mh = el.offsetHeight || 300;

    let left: number;
    let top: number;
    const point = request.point;

    if (point) {
      left = point.x + EDGE_OFFSET;
      if (left + mw > vw - VIEWPORT_MARGIN) left = point.x - mw - EDGE_OFFSET;
      top = point.y + EDGE_OFFSET;
      if (top + mh > vh - VIEWPORT_MARGIN) top = point.y - mh - EDGE_OFFSET;
    } else {
      const trigger = request.triggerEl;
      const anchor =
        (trigger && trigger.closest ? trigger.closest('.message-wrapper') : null) ?? trigger;
      const rect = anchor
        ? anchor.getBoundingClientRect()
        : { left: vw / 2, right: vw / 2, top: vh / 2, bottom: vh / 2, width: 0, height: 0 };
      const center = rect.left + rect.width / 2;
      left = center - mw / 2;
      const spaceBelow = vh - rect.bottom;
      if (spaceBelow >= mh + ANCHOR_GAP + VIEWPORT_MARGIN || spaceBelow >= rect.top) {
        top = rect.bottom + ANCHOR_GAP;
      } else {
        top = rect.top - mh - ANCHOR_GAP;
      }
    }

    left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - mw - VIEWPORT_MARGIN));
    top = Math.max(VIEWPORT_MARGIN, Math.min(top, vh - mh - VIEWPORT_MARGIN));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.style.visibility = 'visible';

    const first = el.querySelector<HTMLButtonElement>('button');
    if (first) {
      try {
        first.focus({ preventScroll: true });
      } catch {
        first.focus();
      }
    }
  }, [request]);

  useLayoutEffect(() => {
    const handlePointerDown = (event: Event) => {
      const menu = menuRef.current;
      const target = event.target as HTMLElement | null;
      if (!menu || (target && menu.contains(target))) return;
      // Clicks on any kebab button are handled by that button (toggle / switch).
      if (target?.closest?.('.msg-menu-btn')) return;
      onCloseRef.current(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const menu = menuRef.current;
      if (!menu) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current(true);
        return;
      }
      const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>('button'));
      if (buttons.length === 0) return;
      const active = document.activeElement as HTMLElement | null;
      const index = buttons.indexOf(active as HTMLButtonElement);

      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        event.preventDefault();
        buttons[(index + 1 + buttons.length) % buttons.length].focus();
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault();
        buttons[(index - 1 + buttons.length) % buttons.length].focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        buttons[0].focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        buttons[buttons.length - 1].focus();
      } else if (event.key === 'Tab') {
        // Keep keyboard focus inside the menu while it is open.
        event.preventDefault();
        const next = event.shiftKey
          ? (index - 1 + buttons.length) % buttons.length
          : (index + 1) % buttons.length;
        buttons[next].focus();
      }
    };

    const handleResize = () => onCloseRef.current(false);
    const handleScroll = (event: Event) => {
      const target = event.target as Node | null;
      const messages = document.getElementById('messages');
      if (messages && (target === messages || messages.contains(target))) {
        onCloseRef.current(false);
      }
    };

    const handleVisibility = () => {
      if (document.hidden) onCloseRef.current(false);
    };

    document.addEventListener('mousedown', handlePointerDown, true);
    document.addEventListener('touchstart', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleResize);
    document.addEventListener('scroll', handleScroll, true);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown, true);
      document.removeEventListener('touchstart', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('scroll', handleScroll, true);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const reactions = message.reactions ?? [];

  return createPortal(
    <div
      ref={menuRef}
      id="msgMenu"
      className={`msg-menu open ${dark ? 'dark' : ''}`.trim()}
      role="menu"
      aria-label="Message actions"
      style={{ visibility: 'hidden' }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="msg-menu-reactions" role="group" aria-label="Quick reactions">
        {REACTION_EMOJIS.map((emoji) => {
          const mine = reactions.some(
            (reaction) => reaction.userId === currentUserId && reaction.emoji === emoji,
          );
          return (
            <button
              key={emoji}
              type="button"
              className={`menu-emoji ${mine ? 'mine' : ''}`.trim()}
              title={`React ${emoji}`}
              aria-label={`React with ${emoji}`}
              aria-pressed={mine}
              onClick={(event) => {
                event.stopPropagation();
                onReact(emoji);
              }}
            >
              {emoji}
            </button>
          );
        })}
      </div>

      <div className="msg-menu-divider" role="separator" />

      <div className="msg-menu-actions">
        <MenuAction
          icon={<Reply size={18} />}
          label="Reply"
          onClick={(event) => {
            event.stopPropagation();
            onReply();
          }}
        />
        <MenuAction
          icon={<Copy size={17} />}
          label="Copy text"
          onClick={(event) => {
            event.stopPropagation();
            onCopy();
          }}
        />
        <MenuAction
          icon={pinned ? <PinOff size={17} /> : <Pin size={17} />}
          label={pinned ? 'Unpin message' : 'Pin message'}
          onClick={(event) => {
            event.stopPropagation();
            onTogglePin();
          }}
        />
        <MenuAction
          icon={saved ? <BookmarkMinus size={17} /> : <Bookmark size={17} />}
          label={saved ? 'Remove from saved' : 'Save message'}
          onClick={(event) => {
            event.stopPropagation();
            onToggleSave();
          }}
        />
        {own && (
          <MenuAction
            icon={<Pencil size={17} />}
            label="Edit message"
            onClick={(event) => {
              event.stopPropagation();
              onEdit();
            }}
          />
        )}
        {own && (
          <MenuAction
            icon={<Trash2 size={17} />}
            label="Delete message"
            danger
            onClick={(event) => {
              event.stopPropagation();
              onRequestDelete();
            }}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}

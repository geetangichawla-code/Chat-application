import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Pin, PinOff } from 'lucide-react';
import { messagePreview } from '../lib/attachments';
import { formatFullTimestamp, parseTimestamp, roomTimeLabel } from '../lib/time';
import type { PinEntry } from '../types';

interface PinnedBarProps {
  pins: PinEntry[];
  onJump: (pin: PinEntry) => void;
  onUnpin: (messageId: number) => void;
}

function pinLabel(pin: PinEntry): string {
  const sender = pin.message.sender?.username;
  const text = messagePreview(pin.message);
  const preview = text.length > 110 ? `${text.slice(0, 107)}…` : text;
  return sender ? `${sender}: ${preview}` : preview;
}

/** Compact pinned-messages strip shown under the chat header. */
export function PinnedBar({ pins, onJump, onUnpin }: PinnedBarProps) {
  const [open, setOpen] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const latest = pins[0];

  // Collapse the popover if the last pin is removed or the room changes.
  useEffect(() => {
    if (pins.length === 0 && open) setOpen(false);
  }, [pins.length, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (barRef.current && target && !barRef.current.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('touchstart', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('touchstart', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  if (!latest) return null;

  return (
    <div className="pins-bar" ref={barRef} role="region" aria-label="Pinned messages">
      <span className="pins-bar-icon" aria-hidden="true">
        <Pin size={14} />
      </span>
      <button
        type="button"
        className="pins-bar-main"
        onClick={() => onJump(latest)}
        title="Jump to pinned message"
      >
        <span className="pins-bar-label">{pins.length === 1 ? 'Pinned' : `${pins.length} pinned`}</span>
        <span className="pins-bar-preview">{pinLabel(latest)}</span>
      </button>
      <button
        type="button"
        className={`pins-bar-toggle ${open ? 'open' : ''}`.trim()}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="true"
        title="Show all pinned messages"
        aria-label={`Show all pinned messages (${pins.length})`}
      >
        <span className="pins-bar-count">{pins.length}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>

      {open && (
        <div className="pins-popover" role="dialog" aria-label="All pinned messages">
          <div className="pins-popover-head">
            <span>Pinned messages</span>
            <span className="pins-bar-count">{pins.length}</span>
          </div>
          <ul className="pins-popover-list">
            {pins.map((pin) => {
              const when = parseTimestamp(pin.pinnedAt);
              const sender = pin.message.sender?.username ?? 'Unknown';
              return (
                <li key={pin.id} className="pins-popover-item">
                  <button
                    type="button"
                    className="pins-popover-jump"
                    onClick={() => {
                      setOpen(false);
                      onJump(pin);
                    }}
                    title="Jump to message"
                  >
                    <span className="pins-popover-top">
                      <span className="pins-popover-sender">{sender}</span>
                      <span className="pins-popover-time" title={when ? formatFullTimestamp(when) : undefined}>
                        {roomTimeLabel(pin.pinnedAt)}
                      </span>
                    </span>
                    <span className="pins-popover-text">{pinLabel(pin)}</span>
                    {pin.pinnedByUsername && (
                      <span className="pins-popover-by">Pinned by {pin.pinnedByUsername}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    className="pins-popover-unpin"
                    onClick={() => onUnpin(pin.messageId)}
                    title="Unpin message"
                    aria-label="Unpin message"
                  >
                    <PinOff size={14} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

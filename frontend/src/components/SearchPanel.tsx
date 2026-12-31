import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Hash, Loader2, Lock, MessageCircle, Search, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { messagePreview } from '../lib/attachments';
import { formatFullTimestamp, messageDate, roomTimeLabel } from '../lib/time';
import type { SearchResultItem } from '../types';

interface SearchPanelProps {
  token: string;
  onClose: () => void;
  onSelect: (result: SearchResultItem) => void;
  onUnauthorized: () => void;
}

type SearchStatus = 'idle' | 'loading' | 'done' | 'error';

const MIN_QUERY_LENGTH = 2;

/** Command-palette style search across every room the user can access. */
export function SearchPanel({ token, onClose, onSelect, onUnauthorized }: SearchPanelProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [status, setStatus] = useState<SearchStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [searchedQuery, setSearchedQuery] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const trimmed = query.trim();

  // Focus the search field on open and restore focus when the palette closes.
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      try {
        input.focus({ preventScroll: true });
      } catch {
        input.focus();
      }
    });
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown, true);
      if (previous && previous !== document.body && document.contains(previous)) {
        try {
          previous.focus({ preventScroll: true });
        } catch {
          previous.focus();
        }
      }
    };
  }, []);

  useEffect(() => {
    if (trimmed.length < MIN_QUERY_LENGTH) {
      setStatus('idle');
      setResults([]);
      setError(null);
      setSearchedQuery('');
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    setError(null);
    const timer = window.setTimeout(() => {
      api
        .searchMessages(token, trimmed, undefined, controller.signal)
        .then((list) => {
          if (controller.signal.aborted) return;
          setResults(list);
          setActiveIndex(0);
          setSearchedQuery(trimmed);
          setStatus('done');
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (controller.signal.aborted) return;
          if (err instanceof ApiError && err.status === 401) {
            onUnauthorized();
            return;
          }
          setError(err instanceof Error ? err.message : 'Search failed. Please try again.');
          setStatus('error');
        });
    }, 280);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, token, onUnauthorized]);

  useEffect(() => {
    if (status !== 'done' || results.length === 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-result-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, status, results.length]);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && results.length > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % results.length);
    } else if (event.key === 'ArrowUp' && results.length > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + results.length) % results.length);
    } else if (event.key === 'Enter' && status === 'done' && results.length > 0) {
      event.preventDefault();
      const picked = results[Math.min(activeIndex, results.length - 1)];
      if (picked) onSelect(picked);
    }
  };

  const resultCountLabel = useMemo(() => {
    if (status !== 'done') return '';
    return `${results.length} result${results.length === 1 ? '' : 's'}`;
  }, [status, results.length]);

  return (
    <div
      className="dialog-backdrop search-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="feature-modal search-modal" role="dialog" aria-modal="true" aria-label="Search messages">
        <div className="search-head">
          <span className="search-head-icon" aria-hidden="true">
            <Search size={18} />
          </span>
          <input
            ref={inputRef}
            type="text"
            className="search-input"
            placeholder="Search messages, files and DMs…"
            aria-label="Search messages"
            autoComplete="off"
            maxLength={100}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus({ preventScroll: true });
              }}
              title="Clear search"
              aria-label="Clear search"
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="search-cancel"
            onClick={onClose}
            title="Close search"
            aria-label="Close search"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="search-meta" aria-live="polite">
          {status === 'done' && (
            <>
              <span>{resultCountLabel}</span>
              {results.length > 0 && <span className="search-hint">↑↓ to browse · Enter to open</span>}
            </>
          )}
          {trimmed.length > 0 && trimmed.length < MIN_QUERY_LENGTH && (
            <span>Type at least {MIN_QUERY_LENGTH} characters to search.</span>
          )}
        </div>

        <div className="search-body" ref={listRef}>
          {status === 'idle' && (
            <div className="feature-empty-state">
              <span className="feature-empty-icon" aria-hidden="true">
                <Search size={22} />
              </span>
              <strong>Find any message</strong>
              <p>Search across your channels, private groups and direct messages.</p>
            </div>
          )}

          {status === 'loading' && (
            <div className="feature-loading" role="status">
              <Loader2 className="spin" size={17} aria-hidden="true" /> Searching…
            </div>
          )}

          {status === 'error' && (
            <div className="feature-error" role="alert">
              {error}
            </div>
          )}

          {status === 'done' && results.length === 0 && (
            <div className="feature-empty-state">
              <span className="feature-empty-icon" aria-hidden="true">
                <Search size={22} />
              </span>
              <strong>No messages found</strong>
              <p>Nothing matched “{searchedQuery}”. Try a different word or phrase.</p>
            </div>
          )}

          {status === 'done' && results.length > 0 && (
            <ul className="search-results" role="listbox" aria-label="Search results">
              {results.map((result, index) => {
                const message = result.message;
                const sender = message.sender?.username ?? 'Unknown';
                const when = messageDate(message.sentAt);
                const isDm = result.roomType === 'DM';
                const active = index === activeIndex;
                return (
                  <li key={`${result.roomId}-${message.id}`}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={active}
                      data-result-index={index}
                      className={`search-result ${active ? 'active' : ''}`.trim()}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => onSelect(result)}
                    >
                      <span
                        className={`search-result-icon ${isDm ? 'dm' : result.privateRoom ? 'private' : ''}`.trim()}
                        aria-hidden="true"
                      >
                        {isDm ? (
                          <MessageCircle size={15} />
                        ) : result.privateRoom ? (
                          <Lock size={14} />
                        ) : (
                          <Hash size={15} />
                        )}
                      </span>
                      <span className="search-result-body">
                        <span className="search-result-top">
                          <span className="search-result-room">
                            {isDm ? result.roomName : `#${result.roomName}`}
                          </span>
                          <span className="search-result-sender">{sender}</span>
                          <span className="search-result-time" title={formatFullTimestamp(when)}>
                            {roomTimeLabel(message.sentAt)}
                          </span>
                        </span>
                        <span className={`search-result-text ${message.deleted ? 'deleted' : ''}`.trim()}>
                          {messagePreview(message)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

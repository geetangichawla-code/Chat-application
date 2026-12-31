import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import {
  CornerUpLeft,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Pencil,
  RotateCw,
  SendHorizontal,
  X,
} from 'lucide-react';
import {
  formatFileSize,
  isImageAttachment,
  messagePreview,
  UPLOAD_ACCEPT,
  validateUploadFile,
} from '../lib/attachments';
import { MAX_MESSAGE_LENGTH } from '../lib/constants';
import {
  applyMention,
  filterMentionCandidates,
  findMentionQuery,
  type MentionQuery,
} from '../lib/mentions';
import { avatarGradient, initialOf } from '../lib/avatar';
import type { Attachment, Message, User } from '../types';

const MAX_INPUT_HEIGHT = 144;

export interface IncomingFile {
  file: File;
  seq: number;
}

interface PendingUpload {
  file: File;
  status: 'uploading' | 'ready' | 'error';
  progress: number;
  attachment: Attachment | null;
  error: string | null;
}

interface ComposerProps {
  roomId: number;
  roomName: string;
  isDm: boolean;
  /** undefined = referenced message is not in the loaded history. */
  replyToId: number | null;
  replyTarget: Message | null | undefined;
  editingMessage: Message | null;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  mentionCandidates: User[];
  incomingFile: IncomingFile | null;
  onIncomingFileConsumed: () => void;
  onUploadFile: (
    file: File,
    onProgress?: (percent: number) => void,
    signal?: AbortSignal,
  ) => Promise<Attachment>;
  onSend: (content: string, attachmentId: string | null) => boolean;
  onCancelReply: () => void;
  onSaveEdit: (content: string) => boolean;
  onCancelEdit: () => void;
  onTyping: (roomId: number, typing: boolean) => void;
}

export function Composer({
  roomId,
  roomName,
  isDm,
  replyToId,
  replyTarget,
  editingMessage,
  inputRef,
  mentionCandidates,
  incomingFile,
  onIncomingFileConsumed,
  onUploadFile,
  onSend,
  onCancelReply,
  onSaveEdit,
  onCancelEdit,
  onTyping,
}: ComposerProps) {
  const [value, setValue] = useState('');
  const [editValue, setEditValue] = useState('');
  const editInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Attachment upload state
  const [upload, setUpload] = useState<PendingUpload | null>(null);
  const uploadSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  // @mention autocomplete state
  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const mentionList = useMemo(
    () => (mention ? filterMentionCandidates(mentionCandidates, mention.query) : []),
    [mention, mentionCandidates],
  );
  const mentionOpen = !editingMessage && mention != null && mentionList.length > 0;

  // Caret position to apply right after a mention insertion re-renders. Using a
  // layout effect (instead of a delayed rAF) avoids clobbering the caret if the
  // user starts typing immediately after picking a candidate.
  const pendingCaretRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    const caret = pendingCaretRef.current;
    if (caret == null) return;
    pendingCaretRef.current = null;
    const el = inputRef.current;
    if (!el || el.value !== value) return;
    el.focus({ preventScroll: true });
    try {
      el.setSelectionRange(caret, caret);
    } catch {
      // Some browsers reject selection changes while the element is resizing.
    }
  }, [value, inputRef]);

  // Grow the composer textarea with its content, up to a cap.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const next = Math.min(el.scrollHeight, MAX_INPUT_HEIGHT);
    el.style.height = `${Math.max(next, 0)}px`;
    el.style.overflowY = el.scrollHeight > MAX_INPUT_HEIGHT ? 'auto' : 'hidden';
  }, [value, inputRef]);

  // Load the message into the edit bar whenever a new edit starts.
  useEffect(() => {
    if (!editingMessage) {
      setEditValue('');
      return;
    }
    setEditValue(editingMessage.content);
    const frame = window.requestAnimationFrame(() => {
      const el = editInputRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(el.value.length, el.value.length);
    });
    return () => window.cancelAnimationFrame(frame);
    // Only reload + focus when a different message starts being edited.
  }, [editingMessage?.id]);

  // Keep the edit bar text in sync with live server edits/deletes.
  useEffect(() => {
    setEditValue(editingMessage ? editingMessage.content : '');
  }, [editingMessage?.content]);

  // Abort an in-flight upload when the composer unmounts (e.g. room switch).
  useEffect(
    () => () => {
      uploadSeqRef.current += 1;
      abortRef.current?.abort();
    },
    [],
  );

  const removeUpload = useCallback(() => {
    uploadSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setUpload(null);
  }, []);

  const startUpload = useCallback(
    (file: File) => {
      const validation = validateUploadFile(file);
      abortRef.current?.abort();
      abortRef.current = null;
      const seq = (uploadSeqRef.current += 1);
      if (validation) {
        setUpload({ file, status: 'error', progress: 0, attachment: null, error: validation });
        return;
      }
      const controller = new AbortController();
      abortRef.current = controller;
      setUpload({ file, status: 'uploading', progress: 0, attachment: null, error: null });
      onUploadFile(
        file,
        (percent) => {
          if (seq !== uploadSeqRef.current) return;
          setUpload((prev) =>
            prev && prev.status === 'uploading' ? { ...prev, progress: percent } : prev,
          );
        },
        controller.signal,
      )
        .then((attachment) => {
          if (seq !== uploadSeqRef.current) return;
          setUpload({ file, status: 'ready', progress: 100, attachment, error: null });
        })
        .catch((err: unknown) => {
          if (seq !== uploadSeqRef.current) return;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setUpload({
            file,
            status: 'error',
            progress: 0,
            attachment: null,
            error: err instanceof Error ? err.message : 'Upload failed. Please try again.',
          });
        });
    },
    [onUploadFile],
  );

  // Files dropped onto the chat area arrive here via the parent.
  useEffect(() => {
    if (!incomingFile) return;
    startUpload(incomingFile.file);
    onIncomingFileConsumed();
  }, [incomingFile, startUpload, onIncomingFileConsumed]);

  const roomLabel = `${isDm ? '@' : '#'}${roomName}`;
  const uploading = upload?.status === 'uploading';
  const readyAttachment = upload?.status === 'ready' ? upload.attachment : null;
  const canSend = (value.trim().length > 0 || readyAttachment != null) && !uploading;

  const submitMessage = () => {
    const trimmed = value.trim();
    const attachmentId = readyAttachment ? readyAttachment.id : null;
    if (uploading || (!trimmed && !attachmentId)) return;
    const ok = onSend(trimmed, attachmentId);
    if (!ok) return;
    setValue('');
    setMention(null);
    setMentionIndex(0);
    if (readyAttachment) {
      uploadSeqRef.current += 1;
      abortRef.current = null;
      setUpload(null);
    }
    inputRef.current?.focus({ preventScroll: true });
  };

  const selectMention = (user: User) => {
    if (!mention) return;
    const result = applyMention(value, mention, user.username);
    pendingCaretRef.current = result.caret;
    setValue(result.value);
    setMention(null);
    setMentionIndex(0);
    onTyping(roomId, result.value.trim().length > 0);
  };

  const handleInputChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const next = event.target.value;
    setValue(next);
    if (editingMessage) {
      setMention(null);
    } else {
      const caret = event.target.selectionStart ?? next.length;
      setMention(findMentionQuery(next, caret));
      setMentionIndex(0);
    }
    onTyping(roomId, next.trim().length > 0);
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionOpen && mention) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setMentionIndex((index) => (index + 1) % mentionList.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setMentionIndex((index) => (index - 1 + mentionList.length) % mentionList.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        const picked = mentionList[Math.min(mentionIndex, mentionList.length - 1)];
        if (picked) selectMention(picked);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setMention(null);
        return;
      }
    }
    if (event.key !== 'Enter' || event.shiftKey) return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    submitMessage();
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = event.clipboardData?.files;
    if (!files || files.length === 0) return;
    const file = files[0];
    if (!file) return;
    event.preventDefault();
    startUpload(file);
  };

  const handleFilePicked = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) startUpload(file);
  };

  const handleEditKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancelEdit();
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onSaveEdit(editValue);
  };

  const replyUser = replyTarget?.sender?.username ?? 'Unknown';
  const replyText = replyTarget == null ? 'Message unavailable' : messagePreview(replyTarget);
  const nearLimit = value.length > MAX_MESSAGE_LENGTH - 200;

  return (
    <div className="composer-dock">
      {mentionOpen && mention && (
        <div className="mention-popup" id="mention-listbox" role="listbox" aria-label="Mention suggestions">
          <div className="mention-popup-head">Mention someone</div>
          {mentionList.map((user, index) => (
            <button
              key={user.id}
              type="button"
              role="option"
              aria-selected={index === mentionIndex}
              className={`mention-option ${index === mentionIndex ? 'active' : ''}`.trim()}
              onMouseDown={(event) => {
                event.preventDefault();
                selectMention(user);
              }}
              onMouseEnter={() => setMentionIndex(index)}
            >
              <span
                className="mention-avatar"
                style={{ backgroundImage: avatarGradient(user.id) }}
                aria-hidden="true"
              >
                {initialOf(user.username)}
                <span className={`status-dot ${user.online ? 'on' : 'off'}`} />
              </span>
              <span className="mention-name">{user.username}</span>
              <span className="mention-status">{user.online ? 'Online' : 'Offline'}</span>
            </button>
          ))}
        </div>
      )}

      {replyToId != null && (
        <div className="reply-bar visible" role="region" aria-label="Replying to message">
          <span className="bar-accent" aria-hidden="true" />
          <span className="bar-icon" aria-hidden="true">
            <CornerUpLeft size={16} />
          </span>
          <div className="reply-bar-info">
            <span className="reply-bar-title">Replying to {replyUser}</span>
            <span className="reply-bar-text">{replyText}</span>
          </div>
          <button
            type="button"
            className="reply-cancel"
            onClick={onCancelReply}
            title="Cancel reply"
            aria-label="Cancel reply"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {editingMessage && (
        <div className="edit-bar visible" role="region" aria-label="Editing message">
          <span className="bar-accent" aria-hidden="true" />
          <span className="bar-icon" aria-hidden="true">
            <Pencil size={15} />
          </span>
          <div className="edit-bar-info">
            <span className="reply-bar-title">Editing message</span>
            <input
              ref={editInputRef}
              type="text"
              className="edit-input"
              maxLength={MAX_MESSAGE_LENGTH}
              aria-label="Edit message"
              value={editValue}
              onChange={(event) => setEditValue(event.target.value)}
              onKeyDown={handleEditKeyDown}
            />
          </div>
          <button
            type="button"
            className="edit-save-btn"
            onClick={() => onSaveEdit(editValue)}
          >
            Save
          </button>
          <button
            type="button"
            className="reply-cancel"
            onClick={() => {
              onCancelEdit();
              inputRef.current?.focus({ preventScroll: true });
            }}
            title="Cancel edit"
            aria-label="Cancel edit"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {upload && (
        <div
          className={`upload-chip ${upload.status}`.trim()}
          role={upload.status === 'error' ? 'alert' : 'status'}
        >
          <span className="upload-chip-icon" aria-hidden="true">
            {upload.status === 'uploading' ? (
              <Loader2 className="spin" size={17} />
            ) : isImageAttachment({ contentType: upload.file.type, filename: upload.file.name }) ? (
              <ImageIcon size={17} />
            ) : (
              <FileText size={17} />
            )}
          </span>
          <div className="upload-chip-info">
            <span className="upload-chip-name" title={upload.file.name}>
              {upload.file.name}
            </span>
            <span className="upload-chip-meta">
              {upload.status === 'uploading'
                ? `Uploading… ${upload.progress}%`
                : upload.status === 'ready'
                  ? `Ready to send · ${formatFileSize(upload.attachment?.size ?? upload.file.size)}`
                  : upload.error}
            </span>
            {upload.status === 'uploading' && (
              <span
                className="upload-progress"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={upload.progress}
                aria-label="Upload progress"
              >
                <span className="upload-progress-fill" style={{ width: `${upload.progress}%` }} />
              </span>
            )}
          </div>
          {upload.status === 'error' && (
            <button
              type="button"
              className="upload-chip-btn"
              onClick={() => startUpload(upload.file)}
              title="Retry upload"
              aria-label="Retry upload"
            >
              <RotateCw size={14} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="upload-chip-btn remove"
            onClick={removeUpload}
            title="Remove attachment"
            aria-label="Remove attachment"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="input-section">
        <button
          type="button"
          className="attach-btn"
          onClick={() => fileInputRef.current?.click()}
          disabled={Boolean(editingMessage) || uploading}
          title="Attach a file"
          aria-label="Attach a file"
        >
          <Paperclip size={19} aria-hidden="true" />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          className="attach-input"
          accept={UPLOAD_ACCEPT}
          onChange={handleFilePicked}
          tabIndex={-1}
          aria-hidden="true"
        />
        <textarea
          ref={inputRef}
          id="messageInput"
          name="message"
          className="message-input"
          rows={1}
          placeholder={`Message ${roomLabel}`}
          aria-label={`Message ${roomLabel}`}
          maxLength={MAX_MESSAGE_LENGTH}
          autoComplete="off"
          value={value}
          onChange={handleInputChange}
          onKeyDown={handleInputKeyDown}
          onPaste={handlePaste}
          onBlur={() => setMention(null)}
          aria-autocomplete="list"
          aria-expanded={mentionOpen}
          aria-controls={mentionOpen ? 'mention-listbox' : undefined}
        />
        {nearLimit && (
          <span className="char-count" aria-hidden="true">
            {value.length}/{MAX_MESSAGE_LENGTH}
          </span>
        )}
        <button
          type="button"
          className="send-btn"
          onClick={submitMessage}
          disabled={!canSend}
          title={uploading ? 'Waiting for upload…' : 'Send message'}
          aria-label="Send message"
        >
          {uploading ? (
            <Loader2 className="spin" size={18} aria-hidden="true" />
          ) : (
            <SendHorizontal size={19} aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );
}

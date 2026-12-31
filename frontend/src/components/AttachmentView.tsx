import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  File,
  FileArchive,
  FileSpreadsheet,
  FileText,
  FileType,
  ImageOff,
  Loader2,
  Presentation,
  RotateCw,
  X,
} from 'lucide-react';
import {
  attachmentKind,
  downloadAttachment,
  formatFileSize,
  isImageAttachment,
  loadAttachmentUrl,
  peekAttachmentUrl,
} from '../lib/attachments';
import type { Attachment } from '../types';

interface AttachmentViewProps {
  attachment: Attachment;
  token: string;
  own: boolean;
}

type LoadStatus = 'loading' | 'ready' | 'error';

function KindIcon({ attachment }: { attachment: Attachment }) {
  const kind = attachmentKind(attachment);
  switch (kind) {
    case 'pdf':
    case 'text':
      return <FileText size={20} aria-hidden="true" />;
    case 'sheet':
      return <FileSpreadsheet size={20} aria-hidden="true" />;
    case 'slides':
      return <Presentation size={20} aria-hidden="true" />;
    case 'archive':
      return <FileArchive size={20} aria-hidden="true" />;
    case 'doc':
      return <FileType size={20} aria-hidden="true" />;
    default:
      return <File size={20} aria-hidden="true" />;
  }
}

/**
 * Renders a message attachment. Files are fetched with the bearer token and
 * shown through object URLs, so the raw /api/files endpoint is never exposed
 * as an unauthenticated <img src>. Images open a lightbox; other files offer
 * an authenticated download.
 */
export function AttachmentView({ attachment, token, own }: AttachmentViewProps) {
  const isImage = useMemo(() => isImageAttachment(attachment), [attachment]);
  const [url, setUrl] = useState<string | null>(() => peekAttachmentUrl(attachment.id));
  const [status, setStatus] = useState<LoadStatus>(() => (peekAttachmentUrl(attachment.id) ? 'ready' : 'loading'));
  const [retryKey, setRetryKey] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(false);

  useEffect(() => {
    // Only images are fetched eagerly so the chat can show a preview. Other
    // files are fetched when the user downloads them.
    if (!isImage) return;
    let cancelled = false;
    const cached = peekAttachmentUrl(attachment.id);
    if (cached) {
      setUrl(cached);
      setStatus('ready');
      return;
    }
    setStatus('loading');
    loadAttachmentUrl(token, attachment.id)
      .then((next) => {
        if (cancelled) return;
        setUrl(next);
        setStatus('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [attachment.id, isImage, retryKey, token]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setLightboxOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [lightboxOpen]);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadError(false);
    try {
      await downloadAttachment(token, attachment);
    } catch {
      setDownloadError(true);
    } finally {
      setDownloading(false);
    }
  };

  if (isImage) {
    if (status === 'error') {
      return (
        <div className={`attachment-error ${own ? 'own' : ''}`.trim()} role="alert">
          <span className="attachment-error-icon" aria-hidden="true">
            <ImageOff size={18} />
          </span>
          <div className="attachment-error-copy">
            <strong>{attachment.filename}</strong>
            <span>Couldn&apos;t load this image.</span>
          </div>
          <button
            type="button"
            className="attachment-retry"
            onClick={() => setRetryKey((key) => key + 1)}
            title="Try again"
            aria-label="Retry loading image"
          >
            <RotateCw size={14} aria-hidden="true" />
          </button>
        </div>
      );
    }
    if (status === 'loading' || !url) {
      return (
        <div className="attachment-image-loading" role="status" aria-label="Loading image">
          <Loader2 className="spin" size={20} aria-hidden="true" />
        </div>
      );
    }
    return (
      <>
        <button
          type="button"
          className="attachment-image-btn"
          onClick={() => setLightboxOpen(true)}
          title="Open image preview"
          aria-label={`Open image ${attachment.filename}`}
        >
          <img className="attachment-image" src={url} alt={attachment.filename} draggable={false} />
        </button>
        {lightboxOpen &&
          createPortal(
            <div
              className="lightbox-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label={`Image preview: ${attachment.filename}`}
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setLightboxOpen(false);
              }}
            >
              <button
                type="button"
                className="lightbox-close"
                onClick={() => setLightboxOpen(false)}
                aria-label="Close image preview"
                title="Close"
              >
                <X size={20} aria-hidden="true" />
              </button>
              <img className="lightbox-image" src={url} alt={attachment.filename} draggable={false} />
              <div className="lightbox-bar">
                <span className="lightbox-name" title={attachment.filename}>
                  {attachment.filename}
                </span>
                <span className="lightbox-size">{formatFileSize(attachment.size)}</span>
                <button
                  type="button"
                  className="lightbox-download"
                  onClick={() => void handleDownload()}
                  disabled={downloading}
                >
                  {downloading ? (
                    <Loader2 className="spin" size={15} aria-hidden="true" />
                  ) : (
                    <Download size={15} aria-hidden="true" />
                  )}
                  Download
                </button>
              </div>
            </div>,
            document.body,
          )}
      </>
    );
  }

  return (
    <div className={`attachment-file ${own ? 'own' : ''}`.trim()}>
      <span className="attachment-file-icon" aria-hidden="true">
        <KindIcon attachment={attachment} />
      </span>
      <span className="attachment-file-info">
        <span className="attachment-file-name" title={attachment.filename}>
          {attachment.filename}
        </span>
        <span className="attachment-file-meta">
          {downloadError ? 'Download failed — try again' : formatFileSize(attachment.size)}
        </span>
      </span>
      <button
        type="button"
        className="attachment-download-btn"
        onClick={() => void handleDownload()}
        disabled={downloading}
        title={`Download ${attachment.filename}`}
        aria-label={`Download ${attachment.filename}`}
      >
        {downloading ? (
          <Loader2 className="spin" size={16} aria-hidden="true" />
        ) : (
          <Download size={16} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}

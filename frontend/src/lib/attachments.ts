import { api } from './api';
import type { Attachment } from '../types';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Must stay in sync with the server allowlist in FileStorageService. */
export const ALLOWED_UPLOAD_EXTENSIONS = [
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'pdf',
  'txt',
  'csv',
  'md',
  'zip',
  'doc',
  'docx',
  'xlsx',
  'pptx',
] as const;

export const UPLOAD_ACCEPT = [
  ...ALLOWED_UPLOAD_EXTENSIONS.map((ext) => `.${ext}`),
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/zip',
].join(',');

export function extensionOf(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx > 0 ? filename.slice(idx + 1).toLowerCase() : '';
}

/** Client-side pre-check; the server still validates the real bytes. */
export function validateUploadFile(file: File): string | null {
  if (!file || file.size === 0) return 'That file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) return 'File is too large. Maximum size is 10 MB.';
  const ext = extensionOf(file.name || '');
  if (!(ALLOWED_UPLOAD_EXTENSIONS as readonly string[]).includes(ext)) {
    return 'Unsupported file type. You can share images, PDF, text, CSV, Markdown, ZIP, Word, Excel or PowerPoint files.';
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export type AttachmentKind = 'image' | 'pdf' | 'doc' | 'sheet' | 'slides' | 'archive' | 'text' | 'file';

export function isImageAttachment(
  att: Pick<Attachment, 'contentType' | 'filename'> | null | undefined,
): boolean {
  if (!att) return false;
  const type = (att.contentType ?? '').toLowerCase();
  if (type.startsWith('image/')) return true;
  return ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(extensionOf(att.filename ?? ''));
}

export function attachmentKind(
  att: Pick<Attachment, 'contentType' | 'filename'> | null | undefined,
): AttachmentKind {
  if (!att) return 'file';
  if (isImageAttachment(att)) return 'image';
  const type = (att.contentType ?? '').toLowerCase();
  const ext = extensionOf(att.filename ?? '');
  if (type === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (ext === 'zip' || type.includes('zip')) return 'archive';
  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv' || type.includes('spreadsheet') || type === 'text/csv') {
    return 'sheet';
  }
  if (ext === 'pptx' || ext === 'ppt' || type.includes('presentation')) return 'slides';
  if (ext === 'doc' || ext === 'docx' || type.includes('word')) return 'doc';
  if (ext === 'txt' || ext === 'md' || type.startsWith('text/')) return 'text';
  return 'file';
}

/** Inline text for an attachment when a message has no caption. */
export function attachmentSummary(att: Attachment | null | undefined): string {
  if (!att) return '';
  return isImageAttachment(att) ? '[Image]' : `[File] ${att.filename}`;
}

/** One-line text preview for reply bars, quotes, pins and search results. */
export function messagePreview(message: {
  content?: string | null;
  attachment?: Attachment | null;
  deleted?: boolean;
}): string {
  if (message.deleted) return 'This message was deleted';
  const content = typeof message.content === 'string' ? message.content.trim() : '';
  if (content) return content;
  return message.attachment ? attachmentSummary(message.attachment) : '';
}

/* ── Authenticated blob URL cache ──
 * Attachments require the Authorization header, so <img src="/api/files/...">
 * cannot be used. Bytes are fetched once, turned into an object URL and reused.
 */

const attachmentUrls = new Map<string, string>();
const pendingLoads = new Map<string, Promise<string>>();

export function peekAttachmentUrl(attachmentId: string): string | null {
  return attachmentUrls.get(attachmentId) ?? null;
}

export function loadAttachmentUrl(
  token: string,
  attachmentId: string,
  signal?: AbortSignal,
): Promise<string> {
  const cached = attachmentUrls.get(attachmentId);
  if (cached) return Promise.resolve(cached);
  const pending = pendingLoads.get(attachmentId);
  if (pending) return pending;
  const load = api
    .fetchAttachmentBlob(token, attachmentId, signal)
    .then((blob) => {
      const existing = attachmentUrls.get(attachmentId);
      if (existing) return existing;
      const url = URL.createObjectURL(blob);
      attachmentUrls.set(attachmentId, url);
      return url;
    })
    .finally(() => {
      pendingLoads.delete(attachmentId);
    });
  pendingLoads.set(attachmentId, load);
  return load;
}

/** Fetches (or reuses) the blob and triggers a browser download with the original filename. */
export async function downloadAttachment(
  token: string,
  attachment: Pick<Attachment, 'id' | 'filename'>,
): Promise<void> {
  const url = await loadAttachmentUrl(token, attachment.id);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = attachment.filename || 'download';
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

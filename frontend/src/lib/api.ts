import type {
  Attachment,
  AuthResponse,
  PinEntry,
  RawMessage,
  RoomRead,
  RoomSummary,
  SavedEntry,
  SearchResultItem,
  User,
} from '../types';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

interface RequestOptions {
  method?: string;
  token?: string | null;
  body?: unknown;
  signal?: AbortSignal;
}

/** Pulls a readable message out of a plain-text or JSON error body. */
function extractErrorMessage(text: string, fallback: string): string {
  if (!text) return fallback;
  try {
    const data: unknown = JSON.parse(text);
    if (data && typeof data === 'object') {
      const record = data as Record<string, unknown>;
      for (const key of ['message', 'error', 'detail']) {
        if (typeof record[key] === 'string' && record[key]) return record[key];
      }
    }
  } catch {
    // Plain-text error body (the backend returns messages as text).
  }
  return text;
}

async function readErrorMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  return extractErrorMessage(text, res.statusText || `Request failed (${res.status})`);
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(path, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'Unable to reach the server. Check your connection and try again.');
  }

  if (!res.ok) {
    throw new ApiError(res.status, await readErrorMessage(res));
  }

  if (res.status === 204) return undefined as T;
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as T;
}

interface Credentials {
  email: string;
  password: string;
}

interface Registration extends Credentials {
  username: string;
}

export interface CreateRoomOptions {
  private?: boolean;
  topic?: string;
  memberIds?: number[];
}

export interface UpdateRoomPatch {
  name?: string;
  topic?: string;
}

export const api = {
  register: (payload: Registration): Promise<string> =>
    request<string>('/api/auth/register', { method: 'POST', body: payload }),

  login: (payload: Credentials): Promise<AuthResponse> =>
    request<AuthResponse>('/api/auth/login', { method: 'POST', body: payload }),

  getRoomSummaries: (token: string, signal?: AbortSignal): Promise<RoomSummary[]> =>
    request<RoomSummary[]>('/api/rooms/summary', { token, signal }),

  createRoom: (token: string, name: string, options: CreateRoomOptions = {}): Promise<RoomSummary> =>
    request<RoomSummary>('/api/rooms', {
      method: 'POST',
      token,
      body: {
        name,
        type: 'GROUP',
        private: options.private === true,
        topic: options.topic ?? '',
        memberIds: options.memberIds ?? [],
      },
    }),

  /** Opens (or reuses) a 1:1 direct message with another user. */
  openDm: (token: string, userId: number): Promise<RoomSummary> =>
    request<RoomSummary>('/api/dm', { method: 'POST', token, body: { userId } }),

  updateRoom: (token: string, roomId: number, patch: UpdateRoomPatch): Promise<RoomSummary> =>
    request<RoomSummary>(`/api/rooms/${roomId}`, { method: 'PATCH', token, body: patch }),

  deleteRoom: (token: string, roomId: number): Promise<string> =>
    request<string>(`/api/rooms/${roomId}`, { method: 'DELETE', token }),

  getRoomMembers: (token: string, roomId: number, signal?: AbortSignal): Promise<User[]> =>
    request<User[]>(`/api/rooms/${roomId}/members`, { token, signal }),

  addRoomMember: (token: string, roomId: number, userId: number): Promise<RoomSummary> =>
    request<RoomSummary>(`/api/rooms/${roomId}/members`, { method: 'POST', token, body: { userId } }),

  removeRoomMember: (token: string, roomId: number, userId: number): Promise<{ removed: number }> =>
    request<{ removed: number }>(`/api/rooms/${roomId}/members/${userId}`, { method: 'DELETE', token }),

  getMessages: (token: string, roomId: number, signal?: AbortSignal): Promise<RawMessage[]> =>
    request<RawMessage[]>(`/api/messages/${roomId}`, { token, signal }),

  getReads: (token: string, roomId: number, signal?: AbortSignal): Promise<RoomRead[]> =>
    request<RoomRead[]>(`/api/rooms/${roomId}/reads`, { token, signal }),

  markRead: (token: string, roomId: number, messageId: number): Promise<RoomRead> =>
    request<RoomRead>(`/api/rooms/${roomId}/read`, {
      method: 'POST',
      token,
      body: { messageId },
    }),

  getUsers: (token: string, signal?: AbortSignal): Promise<User[]> =>
    request<User[]>('/api/users', { token, signal }),

  setUserStatus: (token: string, userId: number, online: boolean): Promise<void> =>
    request<void>(`/api/users/${userId}/status?online=${online}`, { method: 'POST', token }),

  /* ── Uploads ── */

  /**
   * Uploads a file with progress reporting. Uses XHR because fetch has no
   * upload progress events. The browser sets the multipart boundary itself.
   */
  uploadFile: (
    token: string,
    file: File,
    onProgress?: (percent: number) => void,
    signal?: AbortSignal,
  ): Promise<Attachment> =>
    new Promise<Attachment>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/files');
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgress) {
          onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
        }
      };
      xhr.onerror = () =>
        reject(new ApiError(0, 'Unable to reach the server. Check your connection and try again.'));
      xhr.ontimeout = () => reject(new ApiError(0, 'Upload timed out. Please try again.'));
      xhr.onabort = () => reject(new DOMException('Aborted', 'AbortError'));
      xhr.onload = () => {
        const ok = xhr.status >= 200 && xhr.status < 300;
        let data: unknown = null;
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          data = null;
        }
        if (ok && data && typeof (data as Attachment).id === 'string') {
          onProgress?.(100);
          resolve(data as Attachment);
          return;
        }
        const message = extractErrorMessage(xhr.responseText, `Upload failed (${xhr.status})`);
        reject(new ApiError(xhr.status || 0, message));
      };
      if (signal) {
        if (signal.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        signal.addEventListener('abort', () => xhr.abort(), { once: true });
      }
      const form = new FormData();
      form.append('file', file, file.name);
      xhr.send(form);
    }),

  /** Downloads attachment bytes with the bearer token (required by /api/**). */
  fetchAttachmentBlob: async (token: string, attachmentId: string, signal?: AbortSignal): Promise<Blob> => {
    let res: Response;
    try {
      res = await fetch(`/api/files/${encodeURIComponent(attachmentId)}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw new ApiError(0, 'Unable to reach the server. Check your connection and try again.');
    }
    if (!res.ok) {
      throw new ApiError(res.status, await readErrorMessage(res));
    }
    return res.blob();
  },

  /* ── Search, pins, saved ── */

  searchMessages: (token: string, query: string, roomId?: number, signal?: AbortSignal): Promise<SearchResultItem[]> => {
    const params = new URLSearchParams({ q: query });
    if (roomId != null) params.set('roomId', String(roomId));
    return request<SearchResultItem[]>(`/api/search?${params.toString()}`, { token, signal });
  },

  getPins: (token: string, roomId: number, signal?: AbortSignal): Promise<PinEntry[]> =>
    request<PinEntry[]>(`/api/rooms/${roomId}/pins`, { token, signal }),

  pinMessage: (token: string, roomId: number, messageId: number): Promise<PinEntry[]> =>
    request<PinEntry[]>(`/api/rooms/${roomId}/pins`, { method: 'POST', token, body: { messageId } }),

  unpinMessage: (token: string, roomId: number, messageId: number): Promise<PinEntry[]> =>
    request<PinEntry[]>(`/api/rooms/${roomId}/pins/${messageId}`, { method: 'DELETE', token }),

  getSaved: (token: string, signal?: AbortSignal): Promise<SavedEntry[]> =>
    request<SavedEntry[]>('/api/saved', { token, signal }),

  saveMessage: (token: string, messageId: number): Promise<{ saved: boolean; messageId: number }> =>
    request<{ saved: boolean; messageId: number }>(`/api/messages/${messageId}/save`, {
      method: 'POST',
      token,
    }),

  unsaveMessage: (token: string, messageId: number): Promise<{ saved: boolean; messageId: number }> =>
    request<{ saved: boolean; messageId: number }>(`/api/messages/${messageId}/save`, {
      method: 'DELETE',
      token,
    }),
};

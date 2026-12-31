/** Local-time date helpers. Backend timestamps are timezone-less local date-times. */

export function parseTimestamp(iso?: string | null): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Message timestamps always render with a usable date, falling back to "now". */
export function messageDate(iso?: string | null): Date {
  return parseTimestamp(iso) ?? new Date();
}

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function dayLabel(date: Date): string {
  const now = new Date();
  const key = dayKey(date);
  if (key === dayKey(now)) return 'Today';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (key === dayKey(yesterday)) return 'Yesterday';
  const opts: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' };
  if (date.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return date.toLocaleDateString([], opts);
}

export function fullDayLabel(date: Date): string {
  return date.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

export function formatMessageTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatFullTimestamp(date: Date): string {
  return date.toLocaleString([], {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Compact timestamp for sidebar room rows. */
export function roomTimeLabel(iso?: string | null): string {
  const date = parseTimestamp(iso);
  if (!date) return '';
  const now = new Date();
  if (dayKey(date) === dayKey(now)) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayKey(date) === dayKey(yesterday)) return 'Yesterday';
  const opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit' };
  if (date.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return date.toLocaleDateString([], opts);
}

export function truncateQuote(text: string, max = 70): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

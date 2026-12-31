/** Helpers for @mention autocomplete and inline highlighting. */

export interface MentionQuery {
  /** Index of the '@' that starts the mention. */
  start: number;
  /** Caret index the query ends at. */
  end: number;
  /** Text typed after '@' (may be empty right after typing '@'). */
  query: string;
}

/**
 * Finds the mention being typed at the caret, if any. Matches after the start
 * of the input or whitespace so emails like name@example.com are ignored.
 */
export function findMentionQuery(text: string, caret: number): MentionQuery | null {
  const before = text.slice(0, caret);
  const match = /(?:^|\s)@([A-Za-z0-9_.-]{0,29})$/.exec(before);
  if (!match) return null;
  const query = match[1];
  const start = caret - query.length - 1;
  if (start < 0 || before[start] !== '@') return null;
  return { start, end: caret, query };
}

export interface MentionPart {
  text: string;
  mention: boolean;
  self: boolean;
}

/**
 * Splits message text into plain and @mention parts. Only handles that match a
 * known username are styled, so arbitrary @words stay plain text.
 */
export function splitMentions(
  content: string,
  knownLower: ReadonlySet<string>,
  selfLower?: string,
): MentionPart[] {
  if (!content || content.indexOf('@') === -1 || knownLower.size === 0) {
    return content ? [{ text: content, mention: false, self: false }] : [];
  }
  const parts: MentionPart[] = [];
  const regex = /@([A-Za-z0-9][A-Za-z0-9_.-]{0,29})/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    const at = match.index;
    const prev = at > 0 ? content[at - 1] : '';
    if (prev && !/[\s([]/.test(prev)) continue;
    let handle = match[1];
    let end = at + 1 + handle.length;
    while (handle.length > 0 && (handle.endsWith('.') || handle.endsWith('-'))) {
      handle = handle.slice(0, -1);
      end -= 1;
    }
    if (!handle) continue;
    const lower = handle.toLowerCase();
    if (!knownLower.has(lower)) continue;
    if (at > last) parts.push({ text: content.slice(last, at), mention: false, self: false });
    parts.push({
      text: `@${handle}`,
      mention: true,
      self: selfLower != null && lower === selfLower,
    });
    last = end;
    regex.lastIndex = end;
  }
  if (last < content.length) {
    parts.push({ text: content.slice(last), mention: false, self: false });
  }
  return parts;
}

/** Replaces the mention query at the caret with the picked username. */
export function applyMention(
  text: string,
  mention: MentionQuery,
  username: string,
): { value: string; caret: number } {
  const inserted = `@${username} `;
  const value = text.slice(0, mention.start) + inserted + text.slice(mention.end);
  return { value, caret: mention.start + inserted.length };
}

/** Filters candidates for the autocomplete list: prefix matches first, then contains. */
export function filterMentionCandidates<T extends { username: string }>(
  candidates: readonly T[],
  query: string,
  limit = 6,
): T[] {
  const q = query.toLowerCase();
  const prefix: T[] = [];
  const contains: T[] = [];
  for (const user of candidates) {
    const name = user.username.toLowerCase();
    if (!q || name.startsWith(q)) prefix.push(user);
    else if (name.includes(q)) contains.push(user);
  }
  return [...prefix, ...contains].slice(0, limit);
}

import type { ChatTheme, Reaction } from '../types';

export const MAX_MESSAGE_LENGTH = 2000;
export const MAX_ROOM_NAME_LENGTH = 100;
export const MAX_TOPIC_LENGTH = 200;

export const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉'] as const;

export interface ChatThemeOption {
  id: ChatTheme;
  name: string;
  swatch: string;
  /** Light swatches need a dark check mark when selected. */
  light?: boolean;
}

export const CHAT_THEMES: readonly ChatThemeOption[] = [
  { id: 'theme-whatsapp', name: 'Sand', swatch: '#e9e2d5', light: true },
  { id: 'theme-dark', name: 'Midnight', swatch: '#12141f' },
  {
    id: 'theme-gradient',
    name: 'Aurora',
    swatch: 'linear-gradient(135deg, #302b63, #0f0c29 55%, #24243e)',
  },
  { id: 'theme-minimal', name: 'Daylight', swatch: '#f6f7fb', light: true },
];

export const DEFAULT_CHAT_THEME: ChatTheme = 'theme-whatsapp';

export function isChatTheme(value: unknown): value is ChatTheme {
  return CHAT_THEMES.some((theme) => theme.id === value);
}

export interface ReactionGroup {
  emoji: string;
  count: number;
  mine: boolean;
  title: string;
}

/** Groups reactions by emoji, preserving first-seen order, with a tooltip of who reacted. */
export function groupReactions(
  reactions: Reaction[],
  currentUserId: number,
  usersById: Map<number, string>,
): ReactionGroup[] {
  const groups = new Map<string, { count: number; mine: boolean; names: string[] }>();
  for (const reaction of reactions) {
    if (!reaction || typeof reaction.emoji !== 'string') continue;
    let group = groups.get(reaction.emoji);
    if (!group) {
      group = { count: 0, mine: false, names: [] };
      groups.set(reaction.emoji, group);
    }
    group.count += 1;
    if (reaction.userId === currentUserId) group.mine = true;
    group.names.push(usersById.get(reaction.userId) ?? `User ${reaction.userId}`);
  }
  return Array.from(groups, ([emoji, group]) => ({
    emoji,
    count: group.count,
    mine: group.mine,
    title: `Reacted by ${group.names.join(', ')}`,
  }));
}

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
} from 'react';
import { Paperclip } from 'lucide-react';
import { useChatEngine } from '../chat/useChatEngine';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useToasts } from '../hooks/useToasts';
import { api, ApiError } from '../lib/api';
import { copyTextToClipboard } from '../lib/clipboard';
import { DEFAULT_CHAT_THEME, isChatTheme } from '../lib/constants';
import { isDmRoom, roomTitle } from '../lib/rooms';
import type {
  AuthSession,
  ChatNotification,
  ChatTheme,
  Message,
  PinEntry,
  RoomSummary,
  SavedEntry,
  SearchResultItem,
  User,
} from '../types';
import { ChatHeader } from './ChatHeader';
import { Composer, type IncomingFile } from './Composer';
import { ConfirmDialog, type ConfirmRequest } from './ConfirmDialog';
import { EditRoomModal } from './EditRoomModal';
import { MembersPanel } from './MembersPanel';
import { MessageActionsMenu, type MenuRequest } from './MessageActionsMenu';
import { MessageList } from './MessageList';
import { NewPrivateChannelModal } from './NewPrivateChannelModal';
import { NotificationsPanel } from './NotificationsPanel';
import { PinnedBar } from './PinnedBar';
import { SavedPanel } from './SavedPanel';
import { SearchPanel } from './SearchPanel';
import { Sidebar } from './Sidebar';
import { Toast } from './Toast';
import { TypingBar } from './TypingBar';
import { WelcomePanel } from './WelcomePanel';

interface ChatPageProps {
  session: AuthSession;
  onSessionExpired: (message: string) => void;
  onLogout: () => void;
}

interface ScopedMessageRef {
  roomId: number;
  messageId: number;
}

interface JumpTarget {
  roomId: number;
  messageId: number;
  seq: number;
}

const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please log in again.';

function readStoredTheme(): ChatTheme {
  try {
    const saved = localStorage.getItem('chatTheme');
    return isChatTheme(saved) ? saved : DEFAULT_CHAT_THEME;
  } catch {
    return DEFAULT_CHAT_THEME;
  }
}

function readStoredDarkMode(): boolean {
  try {
    return localStorage.getItem('darkMode') === 'true';
  } catch {
    return false;
  }
}

function focusQuietly(el: HTMLElement | null | undefined, preventScroll = true): void {
  if (!el || !document.contains(el)) return;
  try {
    el.focus({ preventScroll });
  } catch {
    el.focus();
  }
}

function hasDraggedFiles(event: ReactDragEvent<HTMLElement>): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  for (let i = 0; i < types.length; i += 1) {
    if (types[i] === 'Files') return true;
  }
  return false;
}

export function ChatPage({ session, onSessionExpired, onLogout }: ChatPageProps) {
  const { toast, showToast } = useToasts();

  const handleSessionExpired = useCallback(
    (message: string) => onSessionExpired(message),
    [onSessionExpired],
  );

  /* ── Feature state owned by the page (pins, saved, alerts, panels) ── */

  const [notifications, setNotifications] = useState<ChatNotification[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [pins, setPins] = useState<PinEntry[]>([]);
  const [savedEntries, setSavedEntries] = useState<SavedEntry[]>([]);
  const [savedLoaded, setSavedLoaded] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [privateChannelOpen, setPrivateChannelOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [editRoomOpen, setEditRoomOpen] = useState(false);

  const handlePinsUpdate = useCallback((_roomId: number, list: PinEntry[]) => {
    setPins(list);
  }, []);

  // Tracks the room on screen so live notifications for it can be skipped
  // (the message is already visible and gets marked read immediately).
  const activeRoomIdRef = useRef<number | null>(null);

  const handleNotification = useCallback(
    (notification: ChatNotification) => {
      if (
        notification.roomId === activeRoomIdRef.current &&
        document.visibilityState === 'visible'
      ) {
        return;
      }
      setNotifications((prev) => [notification, ...prev].slice(0, 40));
      setUnreadNotifications((count) => count + 1);
      const text =
        notification.type === 'mention'
          ? `${notification.from} mentioned you in #${notification.roomName}`
          : `New direct message from ${notification.from}`;
      showToast(text, notification.type === 'mention' ? 'info' : 'default');
    },
    [showToast],
  );

  const {
    rooms,
    roomsLoaded,
    users,
    activeRoomId,
    activeRoomName,
    historyLoaded,
    messages,
    reads,
    connection,
    typingUsers,
    selectRoom,
    uploadFile,
    createRoom,
    openDm,
    updateRoom,
    addRoomMember,
    removeRoomMember,
    deleteRoom,
    sendMessage,
    editMessage,
    deleteMessage,
    sendReaction,
    notifyTyping,
  } = useChatEngine(session, {
    onSessionExpired: handleSessionExpired,
    notify: showToast,
    onNotification: handleNotification,
    onPins: handlePinsUpdate,
  });

  /* ── Preferences: dark mode + chat theme (persisted like the vanilla app) ── */

  const [darkMode, setDarkMode] = useState(readStoredDarkMode);
  const [chatTheme, setChatTheme] = useState<ChatTheme>(readStoredTheme);

  useLayoutEffect(() => {
    document.body.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('darkMode', String(darkMode));
    } catch {
      // Storage may be unavailable; the in-memory preference still applies.
    }
    return () => {
      document.body.classList.remove('dark');
    };
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem('chatTheme', chatTheme);
    } catch {
      // Ignore storage errors.
    }
  }, [chatTheme]);

  useEffect(() => {
    document.body.classList.add('chat-open');
    return () => document.body.classList.remove('chat-open');
  }, []);

  const handleToggleDark = useCallback(() => setDarkMode((value) => !value), []);
  const handleChangeTheme = useCallback((theme: ChatTheme) => setChatTheme(theme), []);

  /* ── Mobile drawer ── */

  const isMobile = useMediaQuery('(max-width: 860px)');
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!isMobile) setMobileOpen(false);
  }, [isMobile]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  /* ── Derived lookups ── */

  const activeRoom = useMemo(
    () => (activeRoomId != null ? (rooms.find((room) => room.id === activeRoomId) ?? null) : null),
    [rooms, activeRoomId],
  );
  const isDm = isDmRoom(activeRoom);
  const activeTitle = activeRoom ? roomTitle(activeRoom) : (activeRoomName ?? '');

  const messagesById = useMemo(
    () => new Map<number, Message>(messages.map((message) => [message.id, message])),
    [messages],
  );

  const usersById = useMemo(() => {
    const map = new Map<number, string>();
    for (const user of users) map.set(user.id, user.username);
    return map;
  }, [users]);

  const knownLower = useMemo(
    () => new Set(users.map((user) => user.username.toLowerCase())),
    [users],
  );

  const mentionCandidates = useMemo<User[]>(() => {
    if (!activeRoom) return [];
    let list: User[];
    if (activeRoom.type === 'DM') {
      const otherId = activeRoom.memberIds?.find((id) => id !== session.id);
      list = users.filter((user) => user.id === otherId);
    } else if (activeRoom.privateRoom) {
      const memberIds = new Set(activeRoom.memberIds ?? []);
      list = users.filter((user) => user.id !== session.id && memberIds.has(user.id));
    } else {
      list = users.filter((user) => user.id !== session.id);
    }
    return [...list].sort(
      (a, b) =>
        Number(b.online) - Number(a.online) ||
        a.username.localeCompare(b.username, undefined, { sensitivity: 'base' }),
    );
  }, [activeRoom, users, session.id]);

  const maxOtherReadId = useMemo(() => {
    let max = 0;
    for (const [userId, lastRead] of Object.entries(reads)) {
      if (Number(userId) !== session.id && lastRead > max) max = lastRead;
    }
    return max;
  }, [reads, session.id]);

  const savedIds = useMemo(
    () => new Set(savedEntries.map((entry) => entry.messageId)),
    [savedEntries],
  );

  const totalUnread = useMemo(
    () => rooms.reduce((sum, room) => sum + (room.unreadCount || 0), 0),
    [rooms],
  );

  // Unread count in the browser tab title.
  useEffect(() => {
    document.title = totalUnread > 0 ? `(${totalUnread > 99 ? '99+' : totalUnread}) ChatApp` : 'ChatApp';
    return () => {
      document.title = 'ChatApp';
    };
  }, [totalUnread]);

  /* ── Composer / menu / dialog / feature panel state ── */

  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  const [reply, setReply] = useState<ScopedMessageRef | null>(null);
  const [editing, setEditing] = useState<ScopedMessageRef | null>(null);
  const [menu, setMenu] = useState<MenuRequest | null>(null);
  const menuRefState = useRef<MenuRequest | null>(null);
  menuRefState.current = menu;
  const menuSeqRef = useRef(0);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const [jumpTarget, setJumpTarget] = useState<JumpTarget | null>(null);
  const jumpSeqRef = useRef(0);
  activeRoomIdRef.current = activeRoomId;

  const [incomingFile, setIncomingFile] = useState<IncomingFile | null>(null);
  const incomingSeqRef = useRef(0);
  const [dropActive, setDropActive] = useState(false);
  const dragDepthRef = useRef(0);

  const activeReply = reply && reply.roomId === activeRoomId ? reply : null;
  const replyTarget = activeReply ? messagesById.get(activeReply.messageId) : null;
  const activeEditing = editing && editing.roomId === activeRoomId ? editing : null;
  const editingMessage = activeEditing ? (messagesById.get(activeEditing.messageId) ?? null) : null;

  const closeMenu = useCallback((restoreFocus: boolean) => {
    const current = menuRefState.current;
    if (!current) return;
    menuRefState.current = null;
    setMenu(null);
    if (restoreFocus && current.triggerEl) {
      const trigger = current.triggerEl;
      window.requestAnimationFrame(() => focusQuietly(trigger));
    }
  }, []);

  const reportFeatureError = useCallback(
    (err: unknown, fallback: string) => {
      if (err instanceof ApiError && err.status === 401) {
        handleSessionExpired(SESSION_EXPIRED_MESSAGE);
        return;
      }
      showToast(err instanceof Error && err.message ? err.message : fallback, 'error');
    },
    [handleSessionExpired, showToast],
  );

  /* ── Saved messages ── */

  const loadSaved = useCallback(async () => {
    try {
      const list = await api.getSaved(session.token);
      setSavedEntries(list);
      setSavedLoaded(true);
    } catch (err) {
      setSavedLoaded(true);
      if (err instanceof ApiError && err.status === 401) {
        handleSessionExpired(SESSION_EXPIRED_MESSAGE);
      }
    }
  }, [session.token, handleSessionExpired]);

  useEffect(() => {
    void loadSaved();
  }, [loadSaved]);

  const handleSetSaved = useCallback(
    async (messageId: number, save: boolean) => {
      try {
        if (save) await api.saveMessage(session.token, messageId);
        else await api.unsaveMessage(session.token, messageId);
        showToast(save ? 'Message saved' : 'Removed from saved', save ? 'success' : 'info');
        await loadSaved();
      } catch (err) {
        reportFeatureError(err, 'Could not update saved messages.');
      }
    },
    [session.token, showToast, loadSaved, reportFeatureError],
  );

  const handleUnsaveEntry = useCallback(
    async (messageId: number) => {
      try {
        await api.unsaveMessage(session.token, messageId);
        setSavedEntries((prev) => prev.filter((entry) => entry.messageId !== messageId));
        showToast('Removed from saved', 'info');
      } catch (err) {
        reportFeatureError(err, 'Could not remove saved message.');
      }
    },
    [session.token, showToast, reportFeatureError],
  );

  /* ── Pins ── */

  const handlePinMessage = useCallback(
    async (messageId: number) => {
      const roomId = activeRoomIdRef.current;
      if (roomId == null) return;
      try {
        const list = await api.pinMessage(session.token, roomId, messageId);
        if (activeRoomIdRef.current === roomId) setPins(list);
        showToast('Message pinned', 'success');
      } catch (err) {
        reportFeatureError(err, 'Could not pin message.');
      }
    },
    [session.token, showToast, reportFeatureError],
  );

  const handleUnpinMessage = useCallback(
    async (messageId: number) => {
      const roomId = activeRoomIdRef.current;
      if (roomId == null) return;
      try {
        const list = await api.unpinMessage(session.token, roomId, messageId);
        if (activeRoomIdRef.current === roomId) setPins(list);
        showToast('Message unpinned', 'info');
      } catch (err) {
        reportFeatureError(err, 'Could not unpin message.');
      }
    },
    [session.token, showToast, reportFeatureError],
  );

  /* ── Jump-to-message plumbing (search / pins / saved / notifications) ── */

  const queueJump = useCallback((roomId: number, messageId: number) => {
    jumpSeqRef.current += 1;
    setJumpTarget({ roomId, messageId, seq: jumpSeqRef.current });
  }, []);

  const handleJumpHandled = useCallback(() => setJumpTarget(null), []);

  useEffect(() => {
    if (jumpTarget && activeRoomId != null && jumpTarget.roomId !== activeRoomId) {
      setJumpTarget(null);
    }
  }, [activeRoomId, jumpTarget]);

  useEffect(() => {
    if (!jumpTarget) return;
    const seq = jumpTarget.seq;
    const timer = window.setTimeout(() => {
      setJumpTarget((prev) => (prev && prev.seq === seq ? null : prev));
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [jumpTarget]);

  // Leaving or switching rooms clears transient message actions and panel state.
  useEffect(() => {
    setReply(null);
    setEditing(null);
    closeMenu(false);
    setMembersOpen(false);
    setEditRoomOpen(false);
    setPins([]);
    setDropActive(false);
    setIncomingFile(null);
    dragDepthRef.current = 0;
  }, [activeRoomId, closeMenu]);

  // A message being edited that gets deleted (or vanishes) cancels the edit.
  useEffect(() => {
    if (!editing) return;
    if (editing.roomId !== activeRoomId) {
      setEditing(null);
      return;
    }
    const target = messagesById.get(editing.messageId);
    if (!target || target.deleted) setEditing(null);
  }, [editing, activeRoomId, messagesById]);

  // An open menu closes if its message is deleted by a live update.
  useEffect(() => {
    if (!menu) return;
    const target = messagesById.get(menu.messageId);
    if (activeRoomId == null || !target || target.deleted) {
      menuRefState.current = null;
      setMenu(null);
    }
  }, [menu, messagesById, activeRoomId]);

  /* ── Room actions ── */

  const handleLogout = useCallback(() => {
    api.setUserStatus(session.token, session.id, false).catch(() => {
      // Best-effort presence update; logout proceeds regardless.
    });
    onLogout();
  }, [session.token, session.id, onLogout]);

  const handleSelectRoom = useCallback(
    (room: RoomSummary) => {
      closeMenu(false);
      setJumpTarget(null);
      selectRoom(room.id, roomTitle(room));
      if (isMobile) setMobileOpen(false);
    },
    [closeMenu, selectRoom, isMobile],
  );

  const handleCreateRoom = useCallback(
    async (name: string): Promise<boolean> => {
      const created = await createRoom(name);
      if (created && isMobile) setMobileOpen(false);
      return created != null;
    },
    [createRoom, isMobile],
  );

  const handleCreatePrivate = useCallback(
    async (name: string, topic: string, memberIds: number[]): Promise<boolean> => {
      const created = await createRoom(name, { private: true, topic, memberIds });
      if (!created) return false;
      if (isMobile) setMobileOpen(false);
      return true;
    },
    [createRoom, isMobile],
  );

  const handleOpenDm = useCallback(
    async (userId: number) => {
      closeMenu(false);
      setJumpTarget(null);
      const dm = await openDm(userId);
      if (dm && isMobile) setMobileOpen(false);
    },
    [closeMenu, openDm, isMobile],
  );

  const handleUpdateRoom = useCallback(
    async (patch: { name: string; topic: string }): Promise<boolean> => {
      if (!activeRoom) return false;
      return updateRoom(activeRoom.id, patch);
    },
    [activeRoom, updateRoom],
  );

  const handleAddMember = useCallback(
    async (userId: number): Promise<boolean> => {
      if (activeRoomId == null) return false;
      return addRoomMember(activeRoomId, userId);
    },
    [activeRoomId, addRoomMember],
  );

  const handleRemoveMember = useCallback(
    async (userId: number): Promise<boolean> => {
      if (activeRoomId == null) return false;
      return removeRoomMember(activeRoomId, userId);
    },
    [activeRoomId, removeRoomMember],
  );

  const handleRequestDeleteRoom = useCallback(
    (room: RoomSummary) => {
      setMobileOpen(false);
      closeMenu(false);
      const dm = isDmRoom(room);
      const title = roomTitle(room);
      setConfirm({
        title: dm
          ? `Delete conversation with ${title}?`
          : room.privateRoom
            ? `Delete private channel “${title}”?`
            : `Delete #${room.name}?`,
        description: dm
          ? 'This permanently deletes the direct message history for both of you. This action cannot be undone.'
          : room.privateRoom
            ? 'This permanently deletes the private channel, its messages and removes every member. This action cannot be undone.'
            : 'This permanently deletes the channel and all of its messages for everyone. This action cannot be undone.',
        confirmLabel: dm ? 'Delete conversation' : 'Delete channel',
        tone: 'danger',
        onConfirm: () => {
          setConfirm(null);
          void deleteRoom(room.id, dm ? 'dm' : 'channel').then((ok) => {
            if (ok) void loadSaved();
          });
        },
      });
    },
    [closeMenu, deleteRoom, loadSaved],
  );

  /* ── Panel / notification actions ── */

  const openSearch = useCallback(() => {
    setMobileOpen(false);
    setSearchOpen(true);
  }, []);

  const openSaved = useCallback(() => {
    setMobileOpen(false);
    setSavedOpen(true);
  }, []);

  const openNotifications = useCallback(() => {
    setMobileOpen(false);
    setNotificationsOpen(true);
    setUnreadNotifications(0);
  }, []);

  const openPrivateChannel = useCallback(() => {
    setMobileOpen(false);
    setPrivateChannelOpen(true);
  }, []);

  const handleSearchUnauthorized = useCallback(() => {
    setSearchOpen(false);
    handleSessionExpired(SESSION_EXPIRED_MESSAGE);
  }, [handleSessionExpired]);

  const handleSearchSelect = useCallback(
    (result: SearchResultItem) => {
      setSearchOpen(false);
      const room = rooms.find((item) => item.id === result.roomId);
      closeMenu(false);
      selectRoom(result.roomId, room ? roomTitle(room) : result.roomName);
      queueJump(result.roomId, result.message.id);
      if (isMobile) setMobileOpen(false);
    },
    [rooms, closeMenu, selectRoom, queueJump, isMobile],
  );

  const handleSavedJump = useCallback(
    (entry: SavedEntry) => {
      setSavedOpen(false);
      const room = rooms.find((item) => item.id === entry.roomId);
      if (!room) {
        showToast('That conversation is no longer available.', 'info');
        void loadSaved();
        return;
      }
      closeMenu(false);
      selectRoom(room.id, roomTitle(room));
      queueJump(room.id, entry.messageId);
      if (isMobile) setMobileOpen(false);
    },
    [rooms, showToast, loadSaved, closeMenu, selectRoom, queueJump, isMobile],
  );

  const handleSelectNotification = useCallback(
    (notification: ChatNotification) => {
      setNotificationsOpen(false);
      const room = rooms.find((item) => item.id === notification.roomId);
      if (!room) {
        showToast('That conversation is no longer available.', 'info');
        return;
      }
      closeMenu(false);
      selectRoom(room.id, roomTitle(room));
      queueJump(room.id, notification.messageId);
      if (isMobile) setMobileOpen(false);
    },
    [rooms, showToast, closeMenu, selectRoom, queueJump, isMobile],
  );

  const handleClearNotifications = useCallback(() => setNotifications([]), []);

  /* ── Message actions ── */

  const handleOpenMenu = useCallback(
    (messageId: number, triggerEl: HTMLElement | null, point: { x: number; y: number } | null) => {
      const current = menuRefState.current;
      if (current && current.messageId === messageId) {
        // Clicking the same kebab toggles closed; context-menu / long-press
        // re-anchors the open menu at the new pointer position instead.
        if (!point) {
          closeMenu(true);
          return;
        }
      }
      const target = messagesById.get(messageId);
      if (!target || target.deleted) return;
      menuSeqRef.current += 1;
      const next: MenuRequest = {
        token: menuSeqRef.current,
        messageId,
        triggerEl,
        point,
      };
      menuRefState.current = next;
      setMenu(next);
    },
    [closeMenu, messagesById],
  );

  const handleReact = useCallback(
    (messageId: number, emoji: string) => sendReaction(messageId, emoji),
    [sendReaction],
  );

  const handleMenuReact = useCallback(
    (emoji: string) => {
      const current = menuRefState.current;
      closeMenu(false);
      if (current) sendReaction(current.messageId, emoji);
    },
    [closeMenu, sendReaction],
  );

  const handleMenuReply = useCallback(() => {
    const current = menuRefState.current;
    closeMenu(false);
    if (!current || activeRoomId == null) return;
    setEditing(null);
    setReply({ roomId: activeRoomId, messageId: current.messageId });
    window.requestAnimationFrame(() => {
      focusQuietly(composerInputRef.current, false);
    });
  }, [closeMenu, activeRoomId]);

  const handleMenuCopy = useCallback(() => {
    const current = menuRefState.current;
    closeMenu(false);
    const target = current ? messagesById.get(current.messageId) : null;
    if (!target) return;
    const text = target.content || target.attachment?.filename || '';
    if (!text) {
      showToast('Nothing to copy', 'info');
      return;
    }
    void (async () => {
      const ok = await copyTextToClipboard(text);
      showToast(ok ? 'Copied to clipboard' : 'Could not copy', ok ? 'success' : 'error');
    })();
  }, [closeMenu, messagesById, showToast]);

  const handleMenuPin = useCallback(() => {
    const current = menuRefState.current;
    if (!current) return;
    const messageId = current.messageId;
    closeMenu(false);
    if (pins.some((pin) => pin.messageId === messageId)) void handleUnpinMessage(messageId);
    else void handlePinMessage(messageId);
  }, [closeMenu, pins, handlePinMessage, handleUnpinMessage]);

  const handleMenuSave = useCallback(() => {
    const current = menuRefState.current;
    if (!current) return;
    const messageId = current.messageId;
    closeMenu(false);
    void handleSetSaved(messageId, !savedIds.has(messageId));
  }, [closeMenu, savedIds, handleSetSaved]);

  const handleMenuEdit = useCallback(() => {
    const current = menuRefState.current;
    closeMenu(false);
    if (!current || activeRoomId == null) return;
    const target = messagesById.get(current.messageId);
    if (!target || target.deleted) return;
    setReply(null);
    setEditing({ roomId: activeRoomId, messageId: current.messageId });
  }, [closeMenu, activeRoomId, messagesById]);

  const handleMenuDelete = useCallback(() => {
    const current = menuRefState.current;
    if (!current || activeRoomId == null) return;
    const trigger = current.triggerEl;
    const messageId = current.messageId;
    const roomId = activeRoomId;
    const target = messagesById.get(messageId);
    closeMenu(false);
    if (!target) return;
    setConfirm({
      title: 'Delete this message?',
      description:
        'It will be replaced with “This message was deleted” for everyone in the channel.',
      confirmLabel: 'Delete message',
      tone: 'danger',
      returnFocusEl: trigger,
      onConfirm: () => {
        setConfirm(null);
        deleteMessage(messageId);
        setEditing((prev) =>
          prev && prev.roomId === roomId && prev.messageId === messageId ? null : prev,
        );
      },
    });
  }, [activeRoomId, closeMenu, deleteMessage, messagesById]);

  const handleCancelReply = useCallback(() => {
    setReply(null);
    focusQuietly(composerInputRef.current, false);
  }, []);

  const handleCancelEdit = useCallback(() => setEditing(null), []);

  const handleSend = useCallback(
    (content: string, attachmentId: string | null): boolean => {
      if (activeRoomId == null) return false;
      const ok = sendMessage(content, activeReply ? activeReply.messageId : null, attachmentId);
      if (ok) setReply(null);
      return ok;
    },
    [activeRoomId, activeReply, sendMessage],
  );

  const handleSaveEdit = useCallback(
    (content: string): boolean => {
      if (!activeEditing) return false;
      const ok = editMessage(activeEditing.messageId, content);
      if (ok) {
        setEditing(null);
        window.requestAnimationFrame(() => {
          focusQuietly(composerInputRef.current, false);
        });
      }
      return ok;
    },
    [activeEditing, editMessage],
  );

  const handleCancelConfirm = useCallback(() => setConfirm(null), []);

  /* ── Drag & drop uploads onto the chat area ── */

  const handleDragEnter = useCallback(
    (event: ReactDragEvent<HTMLElement>) => {
      if (activeRoomId == null || !hasDraggedFiles(event)) return;
      event.preventDefault();
      dragDepthRef.current += 1;
      setDropActive(true);
    },
    [activeRoomId],
  );

  const handleDragOver = useCallback(
    (event: ReactDragEvent<HTMLElement>) => {
      if (activeRoomId == null || !hasDraggedFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    },
    [activeRoomId],
  );

  const handleDragLeave = useCallback(() => {
    if (activeRoomId == null) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDropActive(false);
  }, [activeRoomId]);

  const handleDrop = useCallback(
    (event: ReactDragEvent<HTMLElement>) => {
      if (activeRoomId == null) return;
      event.preventDefault();
      dragDepthRef.current = 0;
      setDropActive(false);
      const file = event.dataTransfer?.files?.[0];
      if (!file) return;
      incomingSeqRef.current += 1;
      setIncomingFile({ file, seq: incomingSeqRef.current });
    },
    [activeRoomId],
  );

  const handleIncomingConsumed = useCallback(() => setIncomingFile(null), []);

  const menuMessage = menu ? messagesById.get(menu.messageId) : undefined;
  const canEditRoom = Boolean(
    activeRoom && !isDm && (activeRoom.createdBy == null || activeRoom.createdBy === session.id),
  );

  return (
    <div className="chat-page">
      <div
        className={`sidebar-backdrop ${mobileOpen ? 'show' : ''}`.trim()}
        onClick={() => setMobileOpen(false)}
        aria-hidden="true"
      />

      <div className="chat-layout">
        <Sidebar
          session={session}
          connection={connection}
          rooms={rooms}
          roomsLoaded={roomsLoaded}
          activeRoomId={activeRoomId}
          users={users}
          darkMode={darkMode}
          isMobile={isMobile}
          mobileOpen={mobileOpen}
          savedCount={savedEntries.length}
          unreadNotifications={unreadNotifications}
          onToggleDark={handleToggleDark}
          onLogout={handleLogout}
          onSelectRoom={handleSelectRoom}
          onCreateRoom={handleCreateRoom}
          onRequestDeleteRoom={handleRequestDeleteRoom}
          onOpenDm={handleOpenDm}
          onOpenPrivateChannel={openPrivateChannel}
          onOpenSearch={openSearch}
          onOpenSaved={openSaved}
          onOpenNotifications={openNotifications}
          onCloseMobile={() => setMobileOpen(false)}
        />

        <main
          className="chat-main"
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {activeRoomId != null && activeTitle ? (
            <div className={`chat-room ${chatTheme}`} key={activeRoomId}>
              <ChatHeader
                room={activeRoom}
                roomName={activeTitle}
                users={users}
                sessionId={session.id}
                connection={connection}
                chatTheme={chatTheme}
                isMobile={isMobile}
                onOpenSidebar={() => setMobileOpen(true)}
                onChangeTheme={handleChangeTheme}
                onOpenSearch={openSearch}
                onOpenMembers={() => setMembersOpen(true)}
                onEditRoom={canEditRoom ? () => setEditRoomOpen(true) : undefined}
              />

              <PinnedBar
                pins={pins}
                onJump={(pin) => queueJump(activeRoomId, pin.messageId)}
                onUnpin={(messageId) => void handleUnpinMessage(messageId)}
              />

              <MessageList
                messages={messages}
                messagesById={messagesById}
                historyLoaded={historyLoaded}
                currentUserId={session.id}
                usersById={usersById}
                maxOtherReadId={maxOtherReadId}
                roomName={activeTitle}
                isDm={isDm}
                chatTheme={chatTheme}
                token={session.token}
                knownLower={knownLower}
                selfUsername={session.username}
                jumpMessageId={jumpTarget?.roomId === activeRoomId ? jumpTarget.messageId : null}
                jumpSeq={jumpTarget?.seq ?? 0}
                onJumpHandled={handleJumpHandled}
                menuMessageId={menu ? menu.messageId : null}
                onOpenMenu={handleOpenMenu}
                onReact={handleReact}
              />

              <div className="composer-shell">
                <TypingBar users={typingUsers} />
                <Composer
                  roomId={activeRoomId}
                  roomName={activeTitle}
                  isDm={isDm}
                  replyToId={activeReply ? activeReply.messageId : null}
                  replyTarget={replyTarget}
                  editingMessage={editingMessage}
                  inputRef={composerInputRef}
                  mentionCandidates={mentionCandidates}
                  incomingFile={incomingFile}
                  onIncomingFileConsumed={handleIncomingConsumed}
                  onUploadFile={uploadFile}
                  onSend={handleSend}
                  onCancelReply={handleCancelReply}
                  onSaveEdit={handleSaveEdit}
                  onCancelEdit={handleCancelEdit}
                  onTyping={notifyTyping}
                />
              </div>

              {dropActive && (
                <div className="drop-overlay" aria-hidden="true">
                  <div className="drop-card">
                    <span className="drop-icon" aria-hidden="true">
                      <Paperclip size={26} />
                    </span>
                    <strong>Drop to attach</strong>
                    <span>Images, PDF, text, CSV, ZIP and Office files up to 10 MB</span>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <WelcomePanel
              username={session.username}
              rooms={rooms}
              roomsLoaded={roomsLoaded}
              isMobile={isMobile}
              onOpenSidebar={() => setMobileOpen(true)}
              onSelectRoom={handleSelectRoom}
              onCreateRoom={handleCreateRoom}
            />
          )}
        </main>
      </div>

      {menu && menuMessage && !menuMessage.deleted && (
        <MessageActionsMenu
          key={menu.token}
          request={menu}
          message={menuMessage}
          own={menuMessage.sender?.id === session.id}
          currentUserId={session.id}
          dark={chatTheme === 'theme-dark' || chatTheme === 'theme-gradient'}
          pinned={pins.some((pin) => pin.messageId === menu.messageId)}
          saved={savedIds.has(menu.messageId)}
          onClose={closeMenu}
          onReact={handleMenuReact}
          onReply={handleMenuReply}
          onCopy={handleMenuCopy}
          onTogglePin={handleMenuPin}
          onToggleSave={handleMenuSave}
          onEdit={handleMenuEdit}
          onRequestDelete={handleMenuDelete}
        />
      )}

      {confirm && <ConfirmDialog request={confirm} onCancel={handleCancelConfirm} />}

      {privateChannelOpen && (
        <NewPrivateChannelModal
          currentUserId={session.id}
          users={users}
          onClose={() => setPrivateChannelOpen(false)}
          onCreate={handleCreatePrivate}
        />
      )}

      {editRoomOpen && activeRoom && !isDm && (
        <EditRoomModal
          room={activeRoom}
          onClose={() => setEditRoomOpen(false)}
          onSave={handleUpdateRoom}
        />
      )}

      {membersOpen && activeRoom && activeRoomId != null && (
        <MembersPanel
          token={session.token}
          room={activeRoom}
          users={users}
          currentUserId={session.id}
          onClose={() => setMembersOpen(false)}
          onAddMember={handleAddMember}
          onRemoveMember={handleRemoveMember}
        />
      )}

      {searchOpen && (
        <SearchPanel
          token={session.token}
          onClose={() => setSearchOpen(false)}
          onSelect={handleSearchSelect}
          onUnauthorized={handleSearchUnauthorized}
        />
      )}

      {savedOpen && (
        <SavedPanel
          entries={savedEntries}
          loaded={savedLoaded}
          onClose={() => setSavedOpen(false)}
          onJump={handleSavedJump}
          onUnsave={(messageId) => void handleUnsaveEntry(messageId)}
        />
      )}

      {notificationsOpen && (
        <NotificationsPanel
          notifications={notifications}
          onClose={() => setNotificationsOpen(false)}
          onSelect={handleSelectNotification}
          onClear={handleClearNotifications}
        />
      )}

      <Toast toast={toast} />
    </div>
  );
}

package com.chat.chat_app.service;

import com.chat.chat_app.model.ChatRoom;
import com.chat.chat_app.model.Message;
import com.chat.chat_app.model.PinnedMessage;
import com.chat.chat_app.model.SavedMessage;
import com.chat.chat_app.model.User;
import com.chat.chat_app.repository.ChatRoomRepository;
import com.chat.chat_app.repository.MessageRepository;
import com.chat.chat_app.repository.PinnedMessageRepository;
import com.chat.chat_app.repository.SavedMessageRepository;
import com.chat.chat_app.repository.UserRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Pinned messages (shared per room) and saved messages (private per user).
 * All reads filter through RoomAccessService so private channels and DMs never
 * leak message content to non-members.
 */
@Service
public class MessageFeatureService {

    @Autowired
    private PinnedMessageRepository pinnedMessageRepository;

    @Autowired
    private SavedMessageRepository savedMessageRepository;

    @Autowired
    private MessageRepository messageRepository;

    @Autowired
    private ChatRoomRepository chatRoomRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RoomAccessService roomAccessService;

    @Autowired
    private SimpMessagingTemplate messagingTemplate;

    /* ──────────────── Pins ──────────────── */

    @Transactional(readOnly = true)
    public List<Map<String, Object>> listPins(Long roomId) {
        List<PinnedMessage> pins = pinnedMessageRepository.findByRoomIdOrderByPinnedAtDesc(roomId);
        Map<Long, Message> messages = new HashMap<>();
        Map<Long, String> usernames = new HashMap<>();
        List<Map<String, Object>> result = new ArrayList<>();
        for (PinnedMessage pin : pins) {
            Message message = messages.computeIfAbsent(pin.getMessageId(),
                    id -> messageRepository.findById(id).orElse(null));
            if (message == null || message.isDeleted()) continue;
            if (message.getChatRoom() == null || !roomId.equals(message.getChatRoom().getId())) continue;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", pin.getId());
            item.put("roomId", pin.getRoomId());
            item.put("messageId", pin.getMessageId());
            item.put("pinnedBy", pin.getPinnedBy());
            String pinnedByUsername = null;
            if (pin.getPinnedBy() != null) {
                if (!usernames.containsKey(pin.getPinnedBy())) {
                    User u = userRepository.findById(pin.getPinnedBy()).orElse(null);
                    usernames.put(pin.getPinnedBy(), u == null ? null : u.getUsername());
                }
                pinnedByUsername = usernames.get(pin.getPinnedBy());
            }
            item.put("pinnedByUsername", pinnedByUsername);
            item.put("pinnedAt", pin.getPinnedAt());
            item.put("message", message);
            result.add(item);
        }
        return result;
    }

    /** Pins a message (idempotent). Caller is responsible for verifying room access. */
    @Transactional
    public List<Map<String, Object>> addPin(Long roomId, Long messageId, Long userId) {
        Message message = messageRepository.findById(messageId).orElse(null);
        if (message == null || message.isDeleted()
                || message.getChatRoom() == null || !roomId.equals(message.getChatRoom().getId())) {
            return null;
        }
        if (pinnedMessageRepository.findByRoomIdAndMessageId(roomId, messageId).isEmpty()) {
            pinnedMessageRepository.save(PinnedMessage.builder()
                    .roomId(roomId)
                    .messageId(messageId)
                    .pinnedBy(userId)
                    .pinnedAt(LocalDateTime.now())
                    .build());
        }
        return broadcastPins(roomId);
    }

    /** Unpins a message (idempotent). Caller is responsible for verifying room access. */
    @Transactional
    public List<Map<String, Object>> removePin(Long roomId, Long messageId) {
        if (pinnedMessageRepository.findByRoomIdAndMessageId(roomId, messageId).isPresent()) {
            pinnedMessageRepository.deleteByRoomIdAndMessageId(roomId, messageId);
        }
        return broadcastPins(roomId);
    }

    /** Called when a message is soft-deleted: drops the pin and tells open clients. */
    @Transactional
    public void removePinForDeletedMessage(Long roomId, Long messageId) {
        if (roomId == null || messageId == null) return;
        if (pinnedMessageRepository.findByRoomIdAndMessageId(roomId, messageId).isPresent()) {
            pinnedMessageRepository.deleteByRoomIdAndMessageId(roomId, messageId);
            broadcastPins(roomId);
        }
    }

    private List<Map<String, Object>> broadcastPins(Long roomId) {
        List<Map<String, Object>> pins = listPins(roomId);
        messagingTemplate.convertAndSend("/topic/room/" + roomId + "/pins", (Object) pins);
        return pins;
    }

    /* ──────────────── Saved messages (per user) ──────────────── */

    @Transactional(readOnly = true)
    public List<Map<String, Object>> listSaved(Long userId) {
        List<SavedMessage> saved = savedMessageRepository.findByUserIdOrderBySavedAtDesc(userId);
        List<Map<String, Object>> result = new ArrayList<>();
        for (SavedMessage item : saved) {
            if (item.getRoomId() == null || !roomAccessService.canAccessRoom(item.getRoomId(), userId)) continue;
            Message message = messageRepository.findById(item.getMessageId()).orElse(null);
            if (message == null) continue;
            ChatRoom room = chatRoomRepository.findById(item.getRoomId()).orElse(null);
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("id", item.getId());
            entry.put("messageId", item.getMessageId());
            entry.put("roomId", item.getRoomId());
            entry.put("roomName", room == null ? "channel" : roomAccessService.displayName(room, userId));
            entry.put("savedAt", item.getSavedAt());
            entry.put("message", message);
            result.add(entry);
        }
        return result;
    }

    /**
     * Saves a message for the user (idempotent). Returns null when the message
     * does not exist, is deleted, or the user cannot access its room.
     */
    @Transactional
    public SavedMessage saveMessage(Long userId, Long messageId) {
        Message message = messageRepository.findById(messageId).orElse(null);
        if (message == null || message.isDeleted()) return null;
        ChatRoom room = message.getChatRoom();
        if (room == null || !roomAccessService.canAccess(room, userId)) return null;
        return savedMessageRepository.findByUserIdAndMessageId(userId, messageId)
                .orElseGet(() -> savedMessageRepository.save(SavedMessage.builder()
                        .userId(userId)
                        .messageId(messageId)
                        .roomId(room.getId())
                        .savedAt(LocalDateTime.now())
                        .build()));
    }

    /** Removes a saved message for the user. Returns true when a row was removed. */
    @Transactional
    public boolean unsaveMessage(Long userId, Long messageId) {
        boolean exists = savedMessageRepository.findByUserIdAndMessageId(userId, messageId).isPresent();
        if (exists) {
            savedMessageRepository.deleteByUserIdAndMessageId(userId, messageId);
        }
        return exists;
    }

    @SuppressWarnings("unused")
    private static boolean sameId(Long a, Long b) {
        return Objects.equals(a, b);
    }
}

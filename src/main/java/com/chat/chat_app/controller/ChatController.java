package com.chat.chat_app.controller;

import com.chat.chat_app.model.ChatRoom;
import com.chat.chat_app.model.FileAttachment;
import com.chat.chat_app.model.Message;
import com.chat.chat_app.model.MessageReaction;
import com.chat.chat_app.model.User;
import com.chat.chat_app.repository.ChatRoomRepository;
import com.chat.chat_app.repository.FileAttachmentRepository;
import com.chat.chat_app.repository.MessageMentionRepository;
import com.chat.chat_app.repository.MessageRepository;
import com.chat.chat_app.repository.PinnedMessageRepository;
import com.chat.chat_app.repository.RoomReadRepository;
import com.chat.chat_app.repository.SavedMessageRepository;
import com.chat.chat_app.repository.UserRepository;
import com.chat.chat_app.security.AuthUser;
import com.chat.chat_app.service.FileStorageService;
import com.chat.chat_app.service.MentionService;
import com.chat.chat_app.service.RoomAccessService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
public class ChatController {

    private static final int MAX_MESSAGE_LENGTH = 2000;
    private static final int MAX_ROOM_NAME_LENGTH = 100;
    private static final int MAX_TOPIC_LENGTH = 200;
    private static final Set<String> ALLOWED_REACTIONS =
            Set.of("👍", "❤️", "😂", "😮", "😢", "🙏", "🔥", "🎉");

    @Autowired
    private SimpMessagingTemplate messagingTemplate;

    @Autowired
    private MessageRepository messageRepository;

    @Autowired
    private ChatRoomRepository chatRoomRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RoomReadRepository roomReadRepository;

    @Autowired
    private FileAttachmentRepository fileAttachmentRepository;

    @Autowired
    private MessageMentionRepository messageMentionRepository;

    @Autowired
    private PinnedMessageRepository pinnedMessageRepository;

    @Autowired
    private SavedMessageRepository savedMessageRepository;

    @Autowired
    private RoomAccessService roomAccessService;

    @Autowired
    private MentionService mentionService;

    @Autowired
    private FileStorageService fileStorageService;

    @Autowired
    private com.chat.chat_app.service.MessageFeatureService messageFeatureService;

    private Long toLong(Object value) {
        return value instanceof Number n ? n.longValue() : null;
    }

    /** Returns null when the value is present but not a list of numbers. */
    private List<Long> toLongList(Object value) {
        if (value == null) return List.of();
        if (!(value instanceof List<?> list)) return null;
        List<Long> ids = new ArrayList<>();
        for (Object item : list) {
            if (item instanceof Number n) {
                ids.add(n.longValue());
            } else {
                return null;
            }
        }
        return ids;
    }

    private AuthUser authUser(Principal principal) {
        return principal instanceof AuthUser au ? au : null;
    }

    private boolean isValidMessageContent(String content) {
        return content != null && !content.trim().isEmpty() && content.length() <= MAX_MESSAGE_LENGTH;
    }

    // ───────────────────────────── STOMP: messages ─────────────────────────────

    @MessageMapping("/chat/{roomId}")
    @Transactional
    public void sendMessage(
            @DestinationVariable Long roomId,
            @Payload Map<String, Object> payload,
            Principal principal) {
        try {
            AuthUser auth = authUser(principal);
            if (auth == null || payload == null) return;
            if (!roomAccessService.canAccessRoom(roomId, auth.id())) {
                return;
            }

            ChatRoom room = chatRoomRepository.findById(roomId).orElse(null);
            if (room == null) {
                return;
            }

            User sender = userRepository.findById(auth.id()).orElse(null);
            if (sender == null) {
                return;
            }

            String content = payload.get("content") == null ? "" : payload.get("content").toString().trim();

            // Optional attachment: must be an upload owned by the sender that has not been shared yet.
            String attachmentId = payload.get("attachmentId") == null ? null : payload.get("attachmentId").toString().trim();
            if (attachmentId != null && attachmentId.isEmpty()) attachmentId = null;
            FileAttachment attachment = null;
            if (attachmentId != null) {
                attachment = fileAttachmentRepository.findById(attachmentId).orElse(null);
                if (attachment == null) return;
                if (attachment.getUploadedBy() == null || !attachment.getUploadedBy().equals(auth.id())) return;
                if (!messageRepository.findByAttachmentId(attachmentId).isEmpty()) return;
            }

            // A message needs text, an attachment, or both.
            if (content.isEmpty() && attachment == null) return;
            if (content.length() > MAX_MESSAGE_LENGTH) return;

            Message message = new Message();
            message.setContent(content);
            message.setChatRoom(room);
            message.setSender(sender);
            message.setMessageType(Message.MessageType.CHAT);
            message.setAttachment(attachment);

            Long replyToId = toLong(payload.get("replyToId"));
            if (replyToId != null) {
                Message target = messageRepository.findById(replyToId).orElse(null);
                if (target != null && !target.isDeleted()
                        && target.getChatRoom() != null
                        && target.getChatRoom().getId().equals(roomId)) {
                    message.setReplyToId(replyToId);
                }
            }

            Message savedMessage = messageRepository.save(message);

            // Persist @mentions for badges and deliver real-time notifications (mentions + DMs).
            List<User> candidates = roomAccessService.usersWithAccess(room);
            Set<Long> mentionedIds = mentionService.replaceMentions(savedMessage, candidates, sender.getId());
            mentionService.notifyRecipients(room, savedMessage, sender, mentionedIds);

            messagingTemplate.convertAndSend("/topic/room/" + roomId, savedMessage);
            // Lightweight ping so sidebars of all clients refresh previews/unread badges
            messagingTemplate.convertAndSend("/topic/rooms", (Object) Map.of("roomId", roomId, "type", "message"));
        } catch (Exception e) {
            System.out.println("Error sending message: " + e.getMessage());
            e.printStackTrace();
        }
    }

    @MessageMapping("/chat/{roomId}/edit")
    @Transactional
    public void editMessage(
            @DestinationVariable Long roomId,
            @Payload Map<String, Object> payload,
            Principal principal) {
        try {
            AuthUser auth = authUser(principal);
            if (auth == null || payload == null) return;
            if (!roomAccessService.canAccessRoom(roomId, auth.id())) return;

            Long messageId = toLong(payload.get("messageId"));
            String content = payload.get("content") == null ? null : payload.get("content").toString().trim();
            if (messageId == null || !isValidMessageContent(content)) {
                return;
            }
            Message message = messageRepository.findById(messageId).orElse(null);
            if (message == null || message.isDeleted()) {
                return;
            }
            if (message.getSender() == null || !message.getSender().getId().equals(auth.id())) {
                return;
            }
            if (message.getChatRoom() == null || !message.getChatRoom().getId().equals(roomId)) {
                return;
            }
            message.setContent(content);
            message.setEdited(true);
            message.setEditedAt(LocalDateTime.now());
            Message saved = messageRepository.save(message);

            ChatRoom room = saved.getChatRoom();
            List<User> candidates = roomAccessService.usersWithAccess(room);
            Set<Long> newlyMentioned = mentionService.replaceMentions(saved, candidates, auth.id());
            if (!newlyMentioned.isEmpty()) {
                mentionService.notifyRecipients(room, saved, saved.getSender(), newlyMentioned);
            }

            messagingTemplate.convertAndSend("/topic/room/" + roomId + "/update", saved);
        } catch (Exception e) {
            System.out.println("Error editing message: " + e.getMessage());
        }
    }

    @MessageMapping("/chat/{roomId}/delete")
    @Transactional
    public void deleteMessage(
            @DestinationVariable Long roomId,
            @Payload Map<String, Object> payload,
            Principal principal) {
        try {
            AuthUser auth = authUser(principal);
            if (auth == null || payload == null) return;
            if (!roomAccessService.canAccessRoom(roomId, auth.id())) return;

            Long messageId = toLong(payload.get("messageId"));
            if (messageId == null) {
                return;
            }
            Message message = messageRepository.findById(messageId).orElse(null);
            if (message == null || message.isDeleted()) {
                return;
            }
            if (message.getSender() == null || !message.getSender().getId().equals(auth.id())) {
                return;
            }
            if (message.getChatRoom() == null || !message.getChatRoom().getId().equals(roomId)) {
                return;
            }

            FileAttachment attachment = message.getAttachment();
            message.setAttachment(null);
            message.setDeleted(true);
            message.setContent("");
            message.setEdited(false);
            message.setEditedAt(null);
            message.getReactions().clear();
            Message saved = messageRepository.saveAndFlush(message);

            // Drop mention rows, pin entries and the now-unreferenced upload.
            messageMentionRepository.deleteByMessageId(messageId);
            messageFeatureService.removePinForDeletedMessage(roomId, messageId);
            if (attachment != null && attachment.getId() != null) {
                fileAttachmentRepository.deleteById(attachment.getId());
                fileAttachmentRepository.flush();
                fileStorageService.delete(attachment);
            }

            messagingTemplate.convertAndSend("/topic/room/" + roomId + "/update", saved);
        } catch (Exception e) {
            System.out.println("Error deleting message: " + e.getMessage());
        }
    }

    @MessageMapping("/chat/{roomId}/react")
    @Transactional
    public void reactToMessage(
            @DestinationVariable Long roomId,
            @Payload Map<String, Object> payload,
            Principal principal) {
        try {
            AuthUser auth = authUser(principal);
            if (auth == null || payload == null) return;
            if (!roomAccessService.canAccessRoom(roomId, auth.id())) return;

            Long messageId = toLong(payload.get("messageId"));
            String emoji = payload.get("emoji") == null ? null : payload.get("emoji").toString();
            if (messageId == null || emoji == null || !ALLOWED_REACTIONS.contains(emoji)) {
                return;
            }
            Message message = messageRepository.findById(messageId).orElse(null);
            if (message == null || message.isDeleted()) {
                return;
            }
            if (message.getChatRoom() == null || !message.getChatRoom().getId().equals(roomId)) {
                return;
            }

            Long userId = auth.id();
            List<MessageReaction> reactions = message.getReactions();
            MessageReaction mine = reactions.stream()
                    .filter(r -> userId.equals(r.getUserId()))
                    .findFirst()
                    .orElse(null);
            if (mine != null && emoji.equals(mine.getEmoji())) {
                reactions.remove(mine);                 // toggle off (orphanRemoval deletes it)
            } else if (mine != null) {
                mine.setEmoji(emoji);                   // switch emoji
            } else {
                reactions.add(MessageReaction.builder()
                        .message(message)
                        .userId(userId)
                        .emoji(emoji)
                        .build());
            }
            Message saved = messageRepository.saveAndFlush(message);
            messagingTemplate.convertAndSend("/topic/room/" + roomId + "/reactions",
                    (Object) Map.of("messageId", messageId, "reactions", saved.getReactions()));
        } catch (Exception e) {
            System.out.println("Error reacting to message: " + e.getMessage());
        }
    }

    @MessageMapping("/typing/{roomId}")
    public void typing(
            @DestinationVariable Long roomId,
            @Payload Map<String, Object> payload,
            Principal principal) {
        AuthUser auth = authUser(principal);
        if (auth == null || payload == null || !roomAccessService.canAccessRoom(roomId, auth.id())) {
            return;
        }
        boolean typing = Boolean.TRUE.equals(payload.get("typing"));
        messagingTemplate.convertAndSend("/topic/typing/" + roomId,
                (Object) Map.of("username", auth.username(), "typing", typing));
    }

    // ───────────────────────────── REST: messages ─────────────────────────────

    @GetMapping("/api/messages/{roomId}")
    public ResponseEntity<?> getMessages(@PathVariable Long roomId,
                                         @AuthenticationPrincipal AuthUser currentUser) {
        if (currentUser == null || !roomAccessService.canAccessRoom(roomId, currentUser.id())) {
            return ResponseEntity.status(404).body("Room not found");
        }
        return ResponseEntity.ok(messageRepository.findByChatRoomIdOrderBySentAtAsc(roomId));
    }

    // ───────────────────────────── REST: rooms & DMs ─────────────────────────────

    /** Create a public channel, or a private channel when private=true (with optional memberIds). */
    @PostMapping("/api/rooms")
    @Transactional
    public ResponseEntity<?> createRoom(@RequestBody(required = false) Map<String, Object> payload,
                                        @AuthenticationPrincipal AuthUser currentUser) {
        if (payload == null) payload = Map.of();
        String name = payload.get("name") == null ? "" : payload.get("name").toString().trim();
        if (name.isEmpty() || name.length() > MAX_ROOM_NAME_LENGTH) {
            return ResponseEntity.badRequest()
                    .body("Room name must be between 1 and " + MAX_ROOM_NAME_LENGTH + " characters.");
        }
        if (payload.get("type") != null && "DM".equalsIgnoreCase(payload.get("type").toString())) {
            return ResponseEntity.badRequest().body("Use /api/dm to start a direct message.");
        }

        Object privateRaw = payload.containsKey("privateRoom") ? payload.get("privateRoom") : payload.get("private");
        if (privateRaw != null && !(privateRaw instanceof Boolean)) {
            return ResponseEntity.badRequest().body("private must be true or false.");
        }
        boolean privateRoom = Boolean.TRUE.equals(privateRaw);

        Object rawTopic = payload.get("topic");
        String topic = rawTopic == null ? "" : rawTopic.toString().trim();
        if (topic.length() > MAX_TOPIC_LENGTH) {
            return ResponseEntity.badRequest().body("Topic must be " + MAX_TOPIC_LENGTH + " characters or fewer.");
        }

        List<Long> memberIds = toLongList(payload.get("memberIds"));
        if (memberIds == null) {
            return ResponseEntity.badRequest().body("memberIds must be a list of user ids.");
        }

        User creator = userRepository.findById(currentUser.id()).orElse(null);
        if (creator == null) {
            return ResponseEntity.status(401).body("Unauthorized");
        }

        ChatRoom newRoom = new ChatRoom();
        newRoom.setName(name);
        newRoom.setType(ChatRoom.RoomType.GROUP);
        newRoom.setPrivateRoom(privateRoom);
        newRoom.setTopic(topic.isEmpty() ? null : topic);
        newRoom.setCreatedBy(creator);
        newRoom.getMembers().add(creator);

        if (memberIds != null) {
            for (Long memberId : memberIds) {
                if (memberId == null || memberId.equals(creator.getId())) continue;
                User member = userRepository.findById(memberId).orElse(null);
                if (member == null) {
                    return ResponseEntity.badRequest().body("One or more selected members do not exist.");
                }
                newRoom.getMembers().add(member);
            }
        }

        ChatRoom saved = chatRoomRepository.save(newRoom);
        messagingTemplate.convertAndSend("/topic/rooms", (Object) Map.of("roomId", saved.getId(), "type", "rooms"));
        return ResponseEntity.ok(roomAccessService.buildSummary(saved, creator.getId()));
    }

    /**
     * Start (or reopen) a 1:1 direct message with another user.
     * Only the two members can ever see the DM or its messages/files.
     */
    @PostMapping("/api/dm")
    @Transactional
    public ResponseEntity<?> openDirectMessage(@RequestBody(required = false) Map<String, Object> payload,
                                               @AuthenticationPrincipal AuthUser currentUser) {
        Long targetId = toLong(payload == null ? null : payload.get("userId"));
        if (targetId == null) {
            return ResponseEntity.badRequest().body("userId is required");
        }
        if (targetId.equals(currentUser.id())) {
            return ResponseEntity.badRequest().body("You cannot start a direct message with yourself.");
        }
        User me = userRepository.findById(currentUser.id()).orElse(null);
        if (me == null) {
            return ResponseEntity.status(401).body("Unauthorized");
        }
        User target = userRepository.findById(targetId).orElse(null);
        if (target == null) {
            return ResponseEntity.status(404).body("User not found");
        }

        // Reuse an existing 1:1 conversation between the same two people.
        for (ChatRoom room : chatRoomRepository.findByType(ChatRoom.RoomType.DM)) {
            Set<Long> memberIds = room.getMembers().stream()
                    .filter(Objects::nonNull)
                    .map(User::getId)
                    .collect(Collectors.toSet());
            if (memberIds.size() == 2 && memberIds.contains(me.getId()) && memberIds.contains(targetId)) {
                return ResponseEntity.ok(roomAccessService.buildSummary(room, me.getId()));
            }
        }

        long low = Math.min(me.getId(), target.getId());
        long high = Math.max(me.getId(), target.getId());
        ChatRoom dm = new ChatRoom();
        dm.setName("dm-" + low + "-" + high);
        dm.setType(ChatRoom.RoomType.DM);
        dm.setPrivateRoom(true);
        dm.setCreatedBy(me);
        dm.getMembers().add(me);
        dm.getMembers().add(target);
        ChatRoom saved = chatRoomRepository.save(dm);

        messagingTemplate.convertAndSend("/topic/rooms", (Object) Map.of("roomId", saved.getId(), "type", "rooms"));
        return ResponseEntity.ok(roomAccessService.buildSummary(saved, me.getId()));
    }

    /** Legacy endpoint: only rooms the caller may access are returned. */
    @GetMapping("/api/rooms")
    public List<Map<String, Object>> getRooms(@AuthenticationPrincipal AuthUser currentUser) {
        return roomAccessService.summariesFor(currentUser.id());
    }

    // Sidebar data: last message preview + unread/mention counts, scoped to rooms the caller may access
    @GetMapping("/api/rooms/summary")
    public List<Map<String, Object>> getRoomSummaries(@AuthenticationPrincipal AuthUser currentUser) {
        return roomAccessService.summariesFor(currentUser.id());
    }

    /** Rename a channel or change its topic (creator only; DMs are fixed). */
    @PatchMapping("/api/rooms/{roomId}")
    @Transactional
    public ResponseEntity<?> updateRoom(@PathVariable Long roomId,
                                        @RequestBody(required = false) Map<String, Object> payload,
                                        @AuthenticationPrincipal AuthUser currentUser) {
        ChatRoom room = roomAccessService.findAccessibleRoom(roomId, currentUser.id());
        if (room == null) {
            return ResponseEntity.status(404).body("Room not found");
        }
        if (room.getType() == ChatRoom.RoomType.DM) {
            return ResponseEntity.badRequest().body("Direct messages cannot be edited.");
        }
        if (room.getCreatedBy() != null && !room.getCreatedBy().getId().equals(currentUser.id())) {
            return ResponseEntity.status(403).body("Only the room creator can edit this room.");
        }
        if (payload == null) payload = Map.of();

        boolean changed = false;
        if (payload.containsKey("name")) {
            String name = payload.get("name") == null ? "" : payload.get("name").toString().trim();
            if (name.isEmpty() || name.length() > MAX_ROOM_NAME_LENGTH) {
                return ResponseEntity.badRequest()
                        .body("Room name must be between 1 and " + MAX_ROOM_NAME_LENGTH + " characters.");
            }
            room.setName(name);
            changed = true;
        }
        if (payload.containsKey("topic")) {
            Object rawTopic = payload.get("topic");
            String topic = rawTopic == null ? "" : rawTopic.toString().trim();
            if (topic.length() > MAX_TOPIC_LENGTH) {
                return ResponseEntity.badRequest().body("Topic must be " + MAX_TOPIC_LENGTH + " characters or fewer.");
            }
            room.setTopic(topic.isEmpty() ? null : topic);
            changed = true;
        }
        if (!changed) {
            return ResponseEntity.badRequest().body("Nothing to update.");
        }

        ChatRoom saved = chatRoomRepository.save(room);
        messagingTemplate.convertAndSend("/topic/rooms", (Object) Map.of("roomId", roomId, "type", "rooms"));
        return ResponseEntity.ok(roomAccessService.buildSummary(saved, currentUser.id()));
    }

    /** Members of a room the caller can access. */
    @GetMapping("/api/rooms/{roomId}/members")
    @Transactional(readOnly = true)
    public ResponseEntity<?> getRoomMembers(@PathVariable Long roomId,
                                            @AuthenticationPrincipal AuthUser currentUser) {
        ChatRoom room = roomAccessService.findAccessibleRoom(roomId, currentUser.id());
        if (room == null) {
            return ResponseEntity.status(404).body("Room not found");
        }
        List<Map<String, Object>> members = room.getMembers().stream()
                .filter(Objects::nonNull)
                .sorted(Comparator.comparing(User::getId))
                .map(u -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", u.getId());
                    m.put("username", u.getUsername());
                    m.put("online", u.isOnline());
                    return m;
                })
                .toList();
        return ResponseEntity.ok(members);
    }

    /** Add a member to a private channel (channel owner only). */
    @PostMapping("/api/rooms/{roomId}/members")
    @Transactional
    public ResponseEntity<?> addRoomMember(@PathVariable Long roomId,
                                           @RequestBody(required = false) Map<String, Object> payload,
                                           @AuthenticationPrincipal AuthUser currentUser) {
        ChatRoom room = roomAccessService.findAccessibleRoom(roomId, currentUser.id());
        if (room == null) {
            return ResponseEntity.status(404).body("Room not found");
        }
        if (room.getType() == ChatRoom.RoomType.DM) {
            return ResponseEntity.badRequest().body("Direct messages always have exactly two members.");
        }
        if (!roomAccessService.isRestricted(room)) {
            return ResponseEntity.badRequest().body("Only private channels manage members.");
        }
        if (room.getCreatedBy() != null && !room.getCreatedBy().getId().equals(currentUser.id())) {
            return ResponseEntity.status(403).body("Only the channel owner can add members.");
        }
        Long userId = toLong(payload == null ? null : payload.get("userId"));
        if (userId == null) {
            return ResponseEntity.badRequest().body("userId is required");
        }
        if (userId.equals(currentUser.id()) || roomAccessService.isExplicitMember(room, userId)) {
            return ResponseEntity.ok(roomAccessService.buildSummary(room, currentUser.id()));
        }
        User user = userRepository.findById(userId).orElse(null);
        if (user == null) {
            return ResponseEntity.status(404).body("User not found");
        }
        room.getMembers().add(user);
        ChatRoom saved = chatRoomRepository.save(room);
        messagingTemplate.convertAndSend("/topic/rooms", (Object) Map.of("roomId", roomId, "type", "rooms"));
        return ResponseEntity.ok(roomAccessService.buildSummary(saved, currentUser.id()));
    }

    /** Remove a member from a private channel (owner removes anyone; members may remove themselves). */
    @DeleteMapping("/api/rooms/{roomId}/members/{userId}")
    @Transactional
    public ResponseEntity<?> removeRoomMember(@PathVariable Long roomId,
                                              @PathVariable Long userId,
                                              @AuthenticationPrincipal AuthUser currentUser) {
        ChatRoom room = roomAccessService.findAccessibleRoom(roomId, currentUser.id());
        if (room == null) {
            return ResponseEntity.status(404).body("Room not found");
        }
        if (room.getType() == ChatRoom.RoomType.DM) {
            return ResponseEntity.badRequest().body("Direct messages always have exactly two members. Delete the conversation instead.");
        }
        if (!roomAccessService.isRestricted(room)) {
            return ResponseEntity.badRequest().body("Only private channels manage members.");
        }
        boolean self = currentUser.id().equals(userId);
        boolean owner = room.getCreatedBy() != null && room.getCreatedBy().getId().equals(currentUser.id());
        if (!self && !owner) {
            return ResponseEntity.status(403).body("Only the channel owner can remove other members.");
        }
        if (room.getCreatedBy() != null && room.getCreatedBy().getId().equals(userId)) {
            return ResponseEntity.badRequest().body("The channel owner cannot be removed.");
        }
        if (!roomAccessService.isExplicitMember(room, userId)) {
            return ResponseEntity.status(404).body("Member not found");
        }
        room.getMembers().removeIf(u -> u != null && userId.equals(u.getId()));
        chatRoomRepository.save(room);
        messagingTemplate.convertAndSend("/topic/rooms", (Object) Map.of("roomId", roomId, "type", "rooms"));
        return ResponseEntity.ok(Map.of("removed", userId));
    }

    @DeleteMapping("/api/rooms/{roomId}")
    @Transactional
    public ResponseEntity<?> deleteRoom(@PathVariable Long roomId,
                                        @AuthenticationPrincipal AuthUser currentUser) {
        ChatRoom room = chatRoomRepository.findById(roomId).orElse(null);
        if (room == null) {
            return ResponseEntity.notFound().build();
        }
        boolean isDm = room.getType() == ChatRoom.RoomType.DM;
        if (roomAccessService.isRestricted(room)) {
            // Non-members get 404 so private channels/DMs cannot be probed for existence.
            if (!roomAccessService.canAccess(room, currentUser.id())) {
                return ResponseEntity.notFound().build();
            }
            // DMs can be deleted by either participant; private channels only by their creator.
            if (!isDm && room.getCreatedBy() != null && !room.getCreatedBy().getId().equals(currentUser.id())) {
                return ResponseEntity.status(403).body("Only the room creator can delete this room.");
            }
        } else if (room.getCreatedBy() != null && !room.getCreatedBy().getId().equals(currentUser.id())) {
            return ResponseEntity.status(403).body("Only the room creator can delete this room.");
        }

        // Delete dependent rows in FK-safe order.
        List<Message> messages = messageRepository.findByChatRoomIdOrderBySentAtAsc(roomId);
        List<FileAttachment> attachments = new ArrayList<>();
        for (Message m : messages) {
            if (m.getAttachment() != null) attachments.add(m.getAttachment());
        }
        messageMentionRepository.deleteByRoomId(roomId);
        pinnedMessageRepository.deleteByRoomId(roomId);
        savedMessageRepository.deleteByRoomId(roomId);
        roomReadRepository.deleteByRoomId(roomId);
        if (!messages.isEmpty()) {
            messageRepository.deleteAll(messages);
            messageRepository.flush();
        }
        for (FileAttachment attachment : attachments) {
            if (attachment == null || attachment.getId() == null) continue;
            if (fileAttachmentRepository.existsById(attachment.getId())) {
                fileAttachmentRepository.deleteById(attachment.getId());
            }
        }
        fileAttachmentRepository.flush();
        chatRoomRepository.deleteById(roomId);
        chatRoomRepository.flush();
        for (FileAttachment attachment : attachments) {
            if (attachment != null) fileStorageService.delete(attachment);
        }

        messagingTemplate.convertAndSend("/topic/rooms", (Object) Map.of("roomId", roomId, "type", "rooms"));
        return ResponseEntity.ok("Room deleted successfully!");
    }
}

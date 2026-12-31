package com.chat.chat_app.service;

import com.chat.chat_app.model.ChatRoom;
import com.chat.chat_app.model.Message;
import com.chat.chat_app.model.RoomRead;
import com.chat.chat_app.model.User;
import com.chat.chat_app.repository.ChatRoomRepository;
import com.chat.chat_app.repository.MessageMentionRepository;
import com.chat.chat_app.repository.MessageRepository;
import com.chat.chat_app.repository.RoomReadRepository;
import com.chat.chat_app.repository.UserRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Single source of truth for room visibility and sidebar summaries.
 *
 * Visibility rules:
 *  - Public GROUP rooms: every authenticated user can read and post.
 *  - Private GROUP rooms and DMs: only explicit members of room_members.
 */
@Service
public class RoomAccessService {

    @Autowired
    private ChatRoomRepository chatRoomRepository;

    @Autowired
    private MessageRepository messageRepository;

    @Autowired
    private RoomReadRepository roomReadRepository;

    @Autowired
    private MessageMentionRepository messageMentionRepository;

    @Autowired
    private UserRepository userRepository;

    public boolean isExplicitMember(ChatRoom room, Long userId) {
        if (room == null || userId == null || room.getMembers() == null) return false;
        return room.getMembers().stream().anyMatch(u -> u != null && userId.equals(u.getId()));
    }

    public boolean isRestricted(ChatRoom room) {
        return room != null && (room.getType() == ChatRoom.RoomType.DM || room.isPrivateRoom());
    }

    public boolean canAccess(ChatRoom room, Long userId) {
        if (room == null || userId == null) return false;
        if (!isRestricted(room)) return true;
        return isExplicitMember(room, userId);
    }

    @Transactional(readOnly = true)
    public boolean canAccessRoom(Long roomId, Long userId) {
        if (roomId == null || userId == null) return false;
        ChatRoom room = chatRoomRepository.findById(roomId).orElse(null);
        return canAccess(room, userId);
    }

    @Transactional(readOnly = true)
    public ChatRoom findAccessibleRoom(Long roomId, Long userId) {
        if (roomId == null || userId == null) return null;
        ChatRoom room = chatRoomRepository.findById(roomId).orElse(null);
        return canAccess(room, userId) ? room : null;
    }

    @Transactional(readOnly = true)
    public List<ChatRoom> accessibleRooms(Long userId) {
        return chatRoomRepository.findAll().stream()
                .filter(room -> canAccess(room, userId))
                .toList();
    }

    /** Users who can see a room: explicit members when restricted, everyone otherwise. */
    @Transactional(readOnly = true)
    public List<User> usersWithAccess(ChatRoom room) {
        if (room == null) return List.of();
        if (isRestricted(room)) {
            if (room.getMembers() == null) return List.of();
            return room.getMembers().stream()
                    .filter(u -> u != null)
                    .sorted((a, b) -> Long.compare(a.getId(), b.getId()))
                    .toList();
        }
        return userRepository.findAll();
    }

    public List<Long> explicitMemberIds(ChatRoom room) {
        if (room == null || room.getMembers() == null) return List.of();
        return room.getMembers().stream()
                .filter(u -> u != null && u.getId() != null)
                .map(User::getId)
                .sorted()
                .toList();
    }

    /** Title shown for a room to a particular viewer: DMs use the other member's name. */
    public String displayName(ChatRoom room, Long viewerId) {
        if (room == null) return "channel";
        if (room.getType() == ChatRoom.RoomType.DM && room.getMembers() != null) {
            return room.getMembers().stream()
                    .filter(u -> u != null && !u.getId().equals(viewerId))
                    .map(User::getUsername)
                    .sorted(String.CASE_INSENSITIVE_ORDER)
                    .findFirst()
                    .orElse(room.getName());
        }
        return room.getName();
    }

    @Transactional(readOnly = true)
    public Map<String, Object> summaryById(Long roomId, Long userId) {
        ChatRoom room = findAccessibleRoom(roomId, userId);
        return room == null ? null : buildSummary(room, userId);
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> summariesFor(Long userId) {
        List<ChatRoom> rooms = chatRoomRepository.findAll();
        List<Map<String, Object>> result = new ArrayList<>();
        for (ChatRoom room : rooms) {
            if (canAccess(room, userId)) result.add(buildSummary(room, userId));
        }
        return result;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> buildSummary(ChatRoom room, Long userId) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", room.getId());
        map.put("name", room.getName());
        map.put("displayName", displayName(room, userId));
        map.put("type", room.getType());
        map.put("privateRoom", room.isPrivateRoom());
        map.put("topic", room.getTopic());
        map.put("createdBy", room.getCreatedBy() != null ? room.getCreatedBy().getId() : null);
        map.put("memberIds", explicitMemberIds(room));

        Optional<Message> lastOpt = messageRepository.findTopByChatRoom_IdOrderByIdDesc(room.getId());
        if (lastOpt.isPresent()) {
            Message lm = lastOpt.get();
            map.put("lastMessageContent", lm.isDeleted() ? null : lm.getContent());
            map.put("lastMessageDeleted", lm.isDeleted());
            map.put("lastMessageSender", lm.getSender() != null ? lm.getSender().getUsername() : null);
            map.put("lastMessageAt", lm.getSentAt());
            map.put("lastMessageAttachmentType",
                    !lm.isDeleted() && lm.getAttachment() != null ? lm.getAttachment().getContentType() : null);
        }

        long lastReadId = roomReadRepository.findByRoomIdAndUserId(room.getId(), userId)
                .map(RoomRead::getLastReadMessageId)
                .orElse(0L);
        map.put("unreadCount", messageRepository.countUnread(room.getId(), lastReadId, userId));
        map.put("mentionCount", messageMentionRepository.countUnreadMentions(room.getId(), userId, lastReadId));
        return map;
    }
}

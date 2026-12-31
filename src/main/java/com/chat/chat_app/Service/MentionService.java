package com.chat.chat_app.service;

import com.chat.chat_app.model.ChatRoom;
import com.chat.chat_app.model.FileAttachment;
import com.chat.chat_app.model.Message;
import com.chat.chat_app.model.MessageMention;
import com.chat.chat_app.model.User;
import com.chat.chat_app.repository.MessageMentionRepository;
import com.chat.chat_app.repository.UserRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.Resource;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Detects @username mentions in message text, persists them for unread badges
 * and delivers targeted real-time notifications (mentions + DMs) to the
 * recipient's private STOMP queue (/user/queue/notifications).
 */
@Service
public class MentionService {

    private static final Pattern MENTION_PATTERN =
            Pattern.compile("@([A-Za-z0-9][A-Za-z0-9_.-]{0,29})");

    @Autowired
    private MessageMentionRepository messageMentionRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RoomAccessService roomAccessService;

    @Autowired
    private SimpMessagingTemplate messagingTemplate;

    public String previewOf(Message message) {
        if (message == null) return "New message";
        String content = message.getContent() == null ? "" : message.getContent().trim();
        FileAttachment attachment = message.getAttachment();
        String text;
        if (!content.isEmpty()) {
            text = content;
        } else if (attachment != null) {
            text = attachment.getContentType() != null && attachment.getContentType().startsWith("image/")
                    ? "[Image]"
                    : "[File] " + attachment.getFilename();
        } else {
            text = "New message";
        }
        return text.length() > 140 ? text.substring(0, 137) + "…" : text;
    }

    /** Resolves @handles in content to accessible users, excluding the author. */
    public Set<Long> extractMentionedUserIds(String content, List<User> candidates, Long excludeUserId) {
        if (content == null || content.indexOf('@') < 0 || candidates == null || candidates.isEmpty()) {
            return Set.of();
        }
        Map<String, User> byName = new HashMap<>();
        for (User user : candidates) {
            if (user != null && user.getUsername() != null) {
                byName.putIfAbsent(user.getUsername().toLowerCase(Locale.ROOT), user);
            }
        }
        Set<Long> ids = new LinkedHashSet<>();
        Matcher matcher = MENTION_PATTERN.matcher(content);
        while (matcher.find()) {
            String handle = matcher.group(1);
            int end = handle.length();
            while (end > 0 && (handle.charAt(end - 1) == '.' || handle.charAt(end - 1) == '-')) {
                end--;
            }
            if (end == 0) continue;
            User user = byName.get(handle.substring(0, end).toLowerCase(Locale.ROOT));
            if (user != null && (excludeUserId == null || !excludeUserId.equals(user.getId()))) {
                ids.add(user.getId());
            }
        }
        return ids;
    }

    /**
     * Replaces stored mention rows for a message and returns the ids that are
     * newly mentioned (used to notify only new mentions on edits).
     */
    @Transactional
    public Set<Long> replaceMentions(Message message, List<User> candidates, Long authorId) {
        Set<Long> previous = new LinkedHashSet<>();
        for (MessageMention mention : messageMentionRepository.findByMessageId(message.getId())) {
            previous.add(mention.getMentionedUserId());
        }
        messageMentionRepository.deleteByMessageId(message.getId());
        Set<Long> current = extractMentionedUserIds(message.getContent(), candidates, authorId);
        for (Long userId : current) {
            messageMentionRepository.save(MessageMention.builder()
                    .messageId(message.getId())
                    .roomId(message.getChatRoom().getId())
                    .mentionedUserId(userId)
                    .build());
        }
        Set<Long> added = new LinkedHashSet<>(current);
        added.removeAll(previous);
        return added;
    }

    /**
     * Sends real-time notification events after a message is created:
     * DM members get a "dm" notification, @mentioned members a "mention" one.
     */
    @Transactional(readOnly = true)
    public void notifyRecipients(ChatRoom room, Message message, User sender, Set<Long> mentionedUserIds) {
        if (room == null || message == null || sender == null) return;
        String preview = previewOf(message);
        Set<Long> notified = new LinkedHashSet<>();

        if (room.getType() == ChatRoom.RoomType.DM) {
            List<User> members = roomAccessService.usersWithAccess(room);
            for (User member : members) {
                if (member.getId().equals(sender.getId())) continue;
                send(member, room, message, sender, preview, "dm");
                notified.add(member.getId());
            }
        }

        if (mentionedUserIds != null) {
            for (Long userId : mentionedUserIds) {
                if (userId == null || notified.contains(userId) || userId.equals(sender.getId())) continue;
                User target = userRepository.findById(userId).orElse(null);
                if (target == null) continue;
                send(target, room, message, sender, preview, "mention");
                notified.add(userId);
            }
        }
    }

    private void send(User recipient, ChatRoom room, Message message, User sender, String preview, String type) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("type", type);
        payload.put("roomId", room.getId());
        payload.put("roomName", roomAccessService.displayName(room, recipient.getId()));
        payload.put("messageId", message.getId());
        payload.put("from", sender.getUsername());
        payload.put("preview", preview);
        payload.put("sentAt", message.getSentAt());
        // AuthUser#getName() is the email, which is the STOMP principal name.
        messagingTemplate.convertAndSendToUser(recipient.getEmail(), "/queue/notifications", (Object) payload);
    }

    @SuppressWarnings("unused")
    private Resource unusedMarker() {
        return null;
    }
}

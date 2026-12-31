package com.chat.chat_app.controller;

import com.chat.chat_app.model.Message;
import com.chat.chat_app.model.RoomRead;
import com.chat.chat_app.repository.MessageRepository;
import com.chat.chat_app.repository.RoomReadRepository;
import com.chat.chat_app.security.AuthUser;
import com.chat.chat_app.service.RoomAccessService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDateTime;
import java.util.Map;

@RestController
public class RoomReadController {

    @Autowired
    private RoomReadRepository roomReadRepository;

    @Autowired
    private MessageRepository messageRepository;

    @Autowired
    private SimpMessagingTemplate messagingTemplate;

    @Autowired
    private RoomAccessService roomAccessService;

    // Current "last read" pointer for every user in a room (members only for private/DM rooms)
    @GetMapping("/api/rooms/{roomId}/reads")
    public ResponseEntity<?> getReads(@PathVariable Long roomId,
                                      @AuthenticationPrincipal AuthUser currentUser) {
        if (currentUser == null || !roomAccessService.canAccessRoom(roomId, currentUser.id())) {
            return ResponseEntity.status(404).body("Room not found");
        }
        return ResponseEntity.ok(roomReadRepository.findByRoomId(roomId));
    }

    // Advance the authenticated user's read pointer and broadcast it (read receipts)
    @PostMapping("/api/rooms/{roomId}/read")
    public ResponseEntity<?> markRead(@PathVariable Long roomId,
                                      @RequestBody Map<String, Object> payload,
                                      @AuthenticationPrincipal AuthUser currentUser) {
        if (currentUser == null) {
            return ResponseEntity.status(401).body("Unauthorized");
        }
        if (!roomAccessService.canAccessRoom(roomId, currentUser.id())) {
            return ResponseEntity.status(404).body("Room not found");
        }
        Object rawMessageId = payload == null ? null : payload.get("messageId");
        if (!(rawMessageId instanceof Number messageIdNumber)) {
            return ResponseEntity.badRequest().body("messageId is required");
        }
        Long messageId = messageIdNumber.longValue();

        Message message = messageRepository.findById(messageId).orElse(null);
        if (message == null || message.getChatRoom() == null
                || !message.getChatRoom().getId().equals(roomId)) {
            return ResponseEntity.badRequest().body("Message does not belong to this room");
        }

        Long userId = currentUser.id();
        RoomRead read = roomReadRepository.findByRoomIdAndUserId(roomId, userId)
                .orElseGet(() -> RoomRead.builder().roomId(roomId).userId(userId).build());

        if (read.getLastReadMessageId() == null || messageId > read.getLastReadMessageId()) {
            read.setLastReadMessageId(messageId);
            read.setLastReadAt(LocalDateTime.now());
            read = roomReadRepository.save(read);
            messagingTemplate.convertAndSend("/topic/room/" + roomId + "/reads", read);
        }
        return ResponseEntity.ok(read);
    }
}

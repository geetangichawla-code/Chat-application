package com.chat.chat_app.controller;

import com.chat.chat_app.security.AuthUser;
import com.chat.chat_app.service.MessageFeatureService;
import com.chat.chat_app.service.RoomAccessService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/** Pinned messages for a room: any member who can access the room may pin or unpin. */
@RestController
public class PinsController {

    @Autowired
    private MessageFeatureService messageFeatureService;

    @Autowired
    private RoomAccessService roomAccessService;

    @GetMapping("/api/rooms/{roomId}/pins")
    public ResponseEntity<?> getPins(@PathVariable Long roomId,
                                     @AuthenticationPrincipal AuthUser currentUser) {
        if (currentUser == null || !roomAccessService.canAccessRoom(roomId, currentUser.id())) {
            return ResponseEntity.status(404).body("Room not found");
        }
        return ResponseEntity.ok(messageFeatureService.listPins(roomId));
    }

    @PostMapping("/api/rooms/{roomId}/pins")
    public ResponseEntity<?> pinMessage(@PathVariable Long roomId,
                                        @RequestBody(required = false) Map<String, Object> payload,
                                        @AuthenticationPrincipal AuthUser currentUser) {
        if (currentUser == null || !roomAccessService.canAccessRoom(roomId, currentUser.id())) {
            return ResponseEntity.status(404).body("Room not found");
        }
        Object raw = payload == null ? null : payload.get("messageId");
        if (!(raw instanceof Number number)) {
            return ResponseEntity.badRequest().body("messageId is required");
        }
        var pins = messageFeatureService.addPin(roomId, number.longValue(), currentUser.id());
        if (pins == null) {
            return ResponseEntity.status(404).body("Message not found in this room");
        }
        return ResponseEntity.ok(pins);
    }

    @DeleteMapping("/api/rooms/{roomId}/pins/{messageId}")
    public ResponseEntity<?> unpinMessage(@PathVariable Long roomId,
                                          @PathVariable Long messageId,
                                          @AuthenticationPrincipal AuthUser currentUser) {
        if (currentUser == null || !roomAccessService.canAccessRoom(roomId, currentUser.id())) {
            return ResponseEntity.status(404).body("Room not found");
        }
        return ResponseEntity.ok(messageFeatureService.removePin(roomId, messageId));
    }
}

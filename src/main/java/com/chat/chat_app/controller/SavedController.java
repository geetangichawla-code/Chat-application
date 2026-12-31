package com.chat.chat_app.controller;

import com.chat.chat_app.security.AuthUser;
import com.chat.chat_app.service.MessageFeatureService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/** Per-user saved/bookmarked messages. Always scoped to the authenticated user. */
@RestController
public class SavedController {

    @Autowired
    private MessageFeatureService messageFeatureService;

    @GetMapping("/api/saved")
    public ResponseEntity<?> getSaved(@AuthenticationPrincipal AuthUser currentUser) {
        if (currentUser == null) {
            return ResponseEntity.status(401).body("Unauthorized");
        }
        return ResponseEntity.ok(messageFeatureService.listSaved(currentUser.id()));
    }

    @PostMapping("/api/messages/{messageId}/save")
    public ResponseEntity<?> saveMessage(@PathVariable Long messageId,
                                         @AuthenticationPrincipal AuthUser currentUser) {
        if (currentUser == null) {
            return ResponseEntity.status(401).body("Unauthorized");
        }
        var saved = messageFeatureService.saveMessage(currentUser.id(), messageId);
        if (saved == null) {
            // Same response for "does not exist", "deleted" and "no access" so private rooms cannot be probed.
            return ResponseEntity.status(404).body("Message not found");
        }
        return ResponseEntity.ok(Map.of("saved", true, "messageId", messageId));
    }

    @DeleteMapping("/api/messages/{messageId}/save")
    public ResponseEntity<?> unsaveMessage(@PathVariable Long messageId,
                                           @AuthenticationPrincipal AuthUser currentUser) {
        if (currentUser == null) {
            return ResponseEntity.status(401).body("Unauthorized");
        }
        messageFeatureService.unsaveMessage(currentUser.id(), messageId);
        return ResponseEntity.ok(Map.of("saved", false, "messageId", messageId));
    }
}

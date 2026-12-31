package com.chat.chat_app.controller;

import com.chat.chat_app.repository.UserRepository;
import com.chat.chat_app.security.AuthUser;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.stream.Collectors;

@RestController
public class PresenceController {

    @Autowired
    private SimpMessagingTemplate messagingTemplate;

    @Autowired
    private UserRepository userRepository;

    // Get all users with online status
    @GetMapping("/api/users")
    public List<UserStatusDTO> getAllUsers() {
        return userRepository.findAll().stream()
                .map(u -> new UserStatusDTO(u.getId(), u.getUsername(), u.isOnline()))
                .collect(Collectors.toList());
    }

    // Update own online status
    @PostMapping("/api/users/{userId}/status")
    public ResponseEntity<?> updateStatus(@PathVariable Long userId,
                                          @RequestParam boolean online,
                                          @AuthenticationPrincipal AuthUser currentUser) {
        if (!currentUser.id().equals(userId)) {
            return ResponseEntity.status(403).body("You can only update your own status.");
        }
        return userRepository.findById(userId).map(user -> {
            user.setOnline(online);
            userRepository.save(user);
            messagingTemplate.convertAndSend("/topic/presence",
                    new UserStatusDTO(user.getId(), user.getUsername(), online));
            return ResponseEntity.ok().build();
        }).orElseGet(() -> ResponseEntity.notFound().build());
    }

    // Simple DTO class for user status
    public static class UserStatusDTO {
        public Long id;
        public String username;
        public boolean online;

        public UserStatusDTO(Long id, String username, boolean online) {
            this.id = id;
            this.username = username;
            this.online = online;
        }
    }
}

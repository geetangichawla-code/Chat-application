package com.chat.chat_app.controller;

import com.chat.chat_app.model.ChatRoom;
import com.chat.chat_app.model.Message;
import com.chat.chat_app.repository.MessageRepository;
import com.chat.chat_app.security.AuthUser;
import com.chat.chat_app.service.RoomAccessService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Full-text-ish message search scoped to the rooms the caller may access.
 * Restricted rooms (DMs / private channels) the caller is not a member of are
 * excluded before the query runs, so they can never appear in results.
 */
@RestController
public class SearchController {

    private static final int MIN_QUERY_LENGTH = 2;
    private static final int MAX_QUERY_LENGTH = 100;
    private static final int MAX_RESULTS = 50;

    @Autowired
    private MessageRepository messageRepository;

    @Autowired
    private RoomAccessService roomAccessService;

    @GetMapping("/api/search")
    @Transactional(readOnly = true)
    public ResponseEntity<?> search(@RequestParam("q") String query,
                                    @RequestParam(value = "roomId", required = false) Long roomId,
                                    @AuthenticationPrincipal AuthUser currentUser) {
        if (currentUser == null) {
            return ResponseEntity.status(401).body("Unauthorized");
        }
        String q = query == null ? "" : query.trim();
        if (q.length() < MIN_QUERY_LENGTH) {
            return ResponseEntity.badRequest().body("Type at least " + MIN_QUERY_LENGTH + " characters to search.");
        }
        if (q.length() > MAX_QUERY_LENGTH) {
            return ResponseEntity.badRequest().body("Search is limited to " + MAX_QUERY_LENGTH + " characters.");
        }

        List<ChatRoom> rooms = roomAccessService.accessibleRooms(currentUser.id());
        if (roomId != null) {
            rooms = rooms.stream().filter(room -> roomId.equals(room.getId())).toList();
        }
        if (rooms.isEmpty()) {
            return ResponseEntity.ok(List.of());
        }
        List<Long> roomIds = rooms.stream().map(ChatRoom::getId).toList();
        Map<Long, ChatRoom> roomsById = rooms.stream().collect(Collectors.toMap(ChatRoom::getId, Function.identity()));

        List<Message> matches = messageRepository.searchInRooms(roomIds, q, PageRequest.of(0, MAX_RESULTS));
        List<Map<String, Object>> result = new ArrayList<>();
        for (Message message : matches) {
            if (message.getChatRoom() == null) continue;
            ChatRoom room = roomsById.get(message.getChatRoom().getId());
            if (room == null) continue;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("message", message);
            item.put("roomId", room.getId());
            item.put("roomName", roomAccessService.displayName(room, currentUser.id()));
            item.put("roomType", room.getType());
            item.put("privateRoom", room.isPrivateRoom());
            result.add(item);
        }
        return ResponseEntity.ok(result);
    }
}

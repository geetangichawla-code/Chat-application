package com.chat.chat_app.security;

import com.chat.chat_app.model.User;
import com.chat.chat_app.repository.UserRepository;
import com.chat.chat_app.service.RoomAccessService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessagingException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Authenticates STOMP CONNECT frames using the same JWT as the REST API and
 * attaches the derived AuthUser as the session principal. SEND/SUBSCRIBE
 * frames from unauthenticated sessions are rejected.
 */
@Component
public class StompAuthChannelInterceptor implements ChannelInterceptor {

    /** Room-scoped topic destinations: /topic/room/{id}[/update|/reactions|/reads|/pins] and /topic/typing/{id}. */
    private static final Pattern ROOM_TOPIC_PATTERN =
            Pattern.compile("^/topic/(?:room|typing)/(\\d+)(?:/(?:update|reactions|reads|pins))?$");

    @Autowired
    private JwtUtil jwtUtil;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RoomAccessService roomAccessService;

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null || accessor.getCommand() == null) {
            return message;
        }

        StompCommand command = accessor.getCommand();
        if (StompCommand.CONNECT.equals(command)) {
            String header = accessor.getFirstNativeHeader("Authorization");
            if (header == null) {
                header = accessor.getFirstNativeHeader("authorization");
            }
            if (header == null || !header.startsWith("Bearer ")) {
                throw new MessagingException("Missing Authorization header");
            }
            String token = header.substring(7);
            if (!jwtUtil.validateToken(token)) {
                throw new MessagingException("Invalid or expired token");
            }
            String email = jwtUtil.getEmailFromToken(token);
            Long userId = jwtUtil.getUserIdFromToken(token);
            User user = email == null ? null : userRepository.findByEmail(email).orElse(null);
            if (user == null || userId == null || !user.getId().equals(userId)) {
                throw new MessagingException("Invalid token user");
            }
            accessor.setUser(new AuthUser(user.getId(), user.getUsername(), user.getEmail()));
        } else {
            if (!StompCommand.DISCONNECT.equals(command) && accessor.getUser() == null) {
                throw new MessagingException("Unauthorized");
            }
            // Clients may only SEND to application endpoints (/app/**) handled by controllers.
            // Direct sends to broker destinations (/topic/**, /queue/**) would bypass all
            // server-side validation and let a user spoof broadcasts to other clients.
            if (StompCommand.SEND.equals(command)) {
                String destination = accessor.getDestination();
                if (destination == null || !destination.startsWith("/app/")) {
                    throw new MessagingException("Sending directly to broker destinations is not allowed");
                }
            }
            // Private channels and DMs: only members may subscribe to the room's topics.
            // Public channels are open to every authenticated user.
            if (StompCommand.SUBSCRIBE.equals(command)) {
                String destination = accessor.getDestination();
                if (destination != null) {
                    Matcher matcher = ROOM_TOPIC_PATTERN.matcher(destination);
                    if (matcher.matches()) {
                        Long roomId;
                        try {
                            roomId = Long.parseLong(matcher.group(1));
                        } catch (NumberFormatException e) {
                            throw new MessagingException("Invalid room destination");
                        }
                        AuthUser auth = accessor.getUser() instanceof AuthUser au ? au : null;
                        if (auth == null || !roomAccessService.canAccessRoom(roomId, auth.id())) {
                            throw new MessagingException("Not authorized to subscribe to this room");
                        }
                    }
                }
            }
        }
        return message;
    }
}

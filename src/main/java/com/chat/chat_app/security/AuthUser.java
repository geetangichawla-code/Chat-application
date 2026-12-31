package com.chat.chat_app.security;

import java.security.Principal;

/**
 * Authenticated user derived from a verified JWT. Used as the principal for
 * both HTTP requests and STOMP WebSocket sessions, so controllers never have
 * to trust a client-supplied user id.
 */
public record AuthUser(Long id, String username, String email) implements Principal {

    @Override
    public String getName() {
        return email;
    }
}

package com.chat.chat_app.service;

import com.chat.chat_app.dto.LoginRequest;
import com.chat.chat_app.dto.RegisterRequest;
import com.chat.chat_app.dto.AuthResponse;
import com.chat.chat_app.model.User;
import com.chat.chat_app.repository.UserRepository;
import com.chat.chat_app.security.JwtUtil;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.util.regex.Pattern;

@Service
public class AuthService {

    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JwtUtil jwtUtil;

    public String register(RegisterRequest request) {
        String username = request == null || request.getUsername() == null ? "" : request.getUsername().trim();
        String email = request == null || request.getEmail() == null ? "" : request.getEmail().trim();
        String password = request == null || request.getPassword() == null ? "" : request.getPassword();

        if (username.length() < 2 || username.length() > 30) {
            throw new RuntimeException("Username must be between 2 and 30 characters.");
        }
        if (username.chars().anyMatch(Character::isISOControl)) {
            throw new RuntimeException("Username contains invalid characters.");
        }
        if (email.length() > 254 || !EMAIL_PATTERN.matcher(email).matches()) {
            throw new RuntimeException("Please enter a valid email address.");
        }
        if (password.length() < 8 || password.length() > 72) {
            throw new RuntimeException("Password must be between 8 and 72 characters.");
        }

        if (userRepository.existsByEmail(email)) {
            throw new RuntimeException("Email already exists!");
        }
        if (userRepository.existsByUsername(username)) {
            throw new RuntimeException("Username already exists!");
        }

        User user = User.builder()
                .username(username)
                .email(email)
                .password(passwordEncoder.encode(password))
                .online(false)
                .build();

        userRepository.save(user);
        return "User registered successfully!";
    }

    public AuthResponse login(LoginRequest request) {
        String email = request == null || request.getEmail() == null ? "" : request.getEmail().trim();
        String password = request == null || request.getPassword() == null ? "" : request.getPassword();

        User user = userRepository.findByEmail(email)
                .orElseThrow(() -> new RuntimeException("Invalid email or password"));

        if (!passwordEncoder.matches(password, user.getPassword())) {
            throw new RuntimeException("Invalid email or password");
        }

        user.setOnline(true);
        userRepository.save(user);

        String token = jwtUtil.generateToken(user.getEmail(), user.getId());
        return new AuthResponse(token, user.getUsername(), user.getId());
    }
}

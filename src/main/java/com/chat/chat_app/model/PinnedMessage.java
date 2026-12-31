package com.chat.chat_app.model;

import jakarta.persistence.*;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Entity
@Table(name = "pinned_messages",
        uniqueConstraints = @UniqueConstraint(columnNames = {"room_id", "message_id"}))
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PinnedMessage {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "room_id", nullable = false)
    private Long roomId;

    @Column(name = "message_id", nullable = false)
    private Long messageId;

    @Column(name = "pinned_by")
    private Long pinnedBy;

    @Column(name = "pinned_at")
    private LocalDateTime pinnedAt;

    @PrePersist
    public void prePersist() {
        if (pinnedAt == null) pinnedAt = LocalDateTime.now();
    }
}

package com.chat.chat_app.model;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * Metadata for an uploaded file. Bytes live on disk (see FileStorageService),
 * never in the database; messages reference the attachment by id.
 */
@Entity
@Table(name = "file_attachments")
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class FileAttachment {

    /** Random UUID string; also the opaque id used by /api/files/{id}. */
    @Id
    @Column(length = 36)
    private String id;

    /** Display name only; never used as a filesystem path. */
    @Column(nullable = false, length = 255)
    private String filename;

    @Column(name = "content_type", nullable = false, length = 100)
    private String contentType;

    @Column(name = "size_bytes", nullable = false)
    private Long size;

    @JsonIgnore
    @Column(name = "storage_name", nullable = false, length = 120)
    private String storageName;

    @JsonIgnore
    @Column(name = "uploaded_by", nullable = false)
    private Long uploadedBy;

    @Column(name = "created_at")
    private LocalDateTime createdAt;

    @PrePersist
    public void prePersist() {
        if (createdAt == null) createdAt = LocalDateTime.now();
    }
}

package com.chat.chat_app.service;

import com.chat.chat_app.model.FileAttachment;
import com.chat.chat_app.repository.FileAttachmentRepository;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.time.LocalDateTime;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * Stores uploaded files on local disk under a random, server-generated name.
 *
 * Security notes:
 *  - The client filename is only kept as display metadata, never used as a path.
 *  - The content type is checked against a strict allow-list and, for binary
 *    formats, the file's magic bytes must agree with the declared type.
 *  - Stored files are always addressed by a random UUID, so paths cannot be
 *    guessed or traversed.
 */
@Service
public class FileStorageService {

    private static final Logger log = LoggerFactory.getLogger(FileStorageService.class);

    private static final long MAX_FILENAME_LENGTH = 180;

    /** Allowed content types mapped to the only extension we ever write to disk. */
    private static final Map<String, String> ALLOWED_TYPES = Map.ofEntries(
            Map.entry("image/png", "png"),
            Map.entry("image/jpeg", "jpg"),
            Map.entry("image/gif", "gif"),
            Map.entry("image/webp", "webp"),
            Map.entry("application/pdf", "pdf"),
            Map.entry("text/plain", "txt"),
            Map.entry("text/csv", "csv"),
            Map.entry("text/markdown", "md"),
            Map.entry("application/zip", "zip"),
            Map.entry("application/msword", "doc"),
            Map.entry("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"),
            Map.entry("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"),
            Map.entry("application/vnd.openxmlformats-officedocument.presentationml.presentation", "pptx")
    );

    private static final String UNSUPPORTED_TYPE_MESSAGE =
            "Unsupported file type. Allowed: images (PNG, JPG, GIF, WebP), PDF, text, CSV, Markdown, ZIP and Office documents.";

    @Value("${app.upload.dir:uploads}")
    private String uploadDirProperty;

    @Value("${app.upload.max-bytes:10485760}")
    private long maxBytes;

    @Autowired
    private FileAttachmentRepository fileAttachmentRepository;

    private Path storageDir;

    @PostConstruct
    public void init() {
        try {
            String configured = (uploadDirProperty == null || uploadDirProperty.isBlank()) ? "uploads" : uploadDirProperty.trim();
            storageDir = Paths.get(configured).toAbsolutePath().normalize();
            Files.createDirectories(storageDir);
            log.info("File uploads will be stored in {}", storageDir);
        } catch (IOException e) {
            throw new IllegalStateException("Could not create the upload directory", e);
        }
    }

    public Path getStorageDir() {
        return storageDir;
    }

    public long getMaxBytes() {
        return maxBytes;
    }

    /**
     * Validates and stores a multipart upload, then records its metadata.
     * Throws IllegalArgumentException with a user-safe message on invalid input.
     */
    public FileAttachment store(MultipartFile file, Long uploaderId) {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Please choose a file to upload.");
        }
        if (uploaderId == null) {
            throw new IllegalArgumentException("You must be signed in to upload files.");
        }
        if (file.getSize() > maxBytes) {
            throw new IllegalArgumentException("File is too large. Maximum size is " + describeMaxBytes() + ".");
        }

        String contentType = normalizeContentType(file.getContentType());
        String extension = ALLOWED_TYPES.get(contentType);
        if (extension == null) {
            throw new IllegalArgumentException(UNSUPPORTED_TYPE_MESSAGE);
        }

        try (InputStream in = file.getInputStream()) {
            byte[] prefix = in.readNBytes(16);
            if (!matchesMagic(contentType, prefix)) {
                throw new IllegalArgumentException("File contents do not match the declared file type.");
            }
        } catch (IOException e) {
            throw new IllegalStateException("Could not read the uploaded file.", e);
        }

        String id = UUID.randomUUID().toString();
        String storageName = id + "." + extension;
        Path target = storageDir.resolve(storageName).normalize();
        if (!target.startsWith(storageDir)) {
            throw new IllegalStateException("Invalid storage path.");
        }

        try (InputStream in = file.getInputStream()) {
            Files.copy(in, target, StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            throw new IllegalStateException("Could not store the uploaded file.", e);
        }

        FileAttachment attachment = FileAttachment.builder()
                .id(id)
                .filename(sanitizeFilename(file.getOriginalFilename()))
                .contentType(contentType)
                .size(file.getSize())
                .storageName(storageName)
                .uploadedBy(uploaderId)
                .createdAt(LocalDateTime.now())
                .build();
        try {
            return fileAttachmentRepository.save(attachment);
        } catch (RuntimeException e) {
            // Do not leave an orphan file on disk if the metadata insert fails.
            try {
                Files.deleteIfExists(target);
            } catch (IOException ignored) {
                // best effort
            }
            throw e;
        }
    }

    /** Returns the stored file or null when the bytes are missing (e.g. removed by an operator). */
    public Resource load(FileAttachment attachment) {
        Path path = resolveStoredPath(attachment);
        if (path == null || !Files.isRegularFile(path)) {
            return null;
        }
        return new FileSystemResource(path);
    }

    public void delete(FileAttachment attachment) {
        Path path = resolveStoredPath(attachment);
        if (path == null) return;
        try {
            Files.deleteIfExists(path);
        } catch (IOException e) {
            log.warn("Could not delete stored file {}: {}", attachment.getId(), e.getMessage());
        }
    }

    private Path resolveStoredPath(FileAttachment attachment) {
        if (attachment == null || attachment.getStorageName() == null) return null;
        Path base = storageDir;
        if (base == null) return null;
        Path path = base.resolve(attachment.getStorageName()).normalize();
        return path.startsWith(base) ? path : null;
    }

    private String describeMaxBytes() {
        if (maxBytes % (1024 * 1024) == 0) {
            return (maxBytes / (1024 * 1024)) + " MB";
        }
        if (maxBytes % 1024 == 0) {
            return (maxBytes / 1024) + " KB";
        }
        return maxBytes + " bytes";
    }

    private static String normalizeContentType(String raw) {
        if (raw == null) return "";
        String value = raw;
        int semi = value.indexOf(';');
        if (semi >= 0) value = value.substring(0, semi);
        value = value.trim().toLowerCase(Locale.ROOT);
        return switch (value) {
            case "image/jpg", "image/pjpeg", "image/jfif" -> "image/jpeg";
            case "application/x-zip-compressed", "application/x-zip" -> "application/zip";
            case "application/x-pdf" -> "application/pdf";
            default -> value;
        };
    }

    private static String sanitizeFilename(String raw) {
        if (raw == null) return "file";
        String name = raw.replace('\\', '/');
        int slash = name.lastIndexOf('/');
        if (slash >= 0) name = name.substring(slash + 1);
        // Remove control characters and any bidi/zero-width formatting characters.
        name = name.replaceAll("[\\p{Cntrl}\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069]", "").trim();
        if (name.isEmpty() || name.equals(".") || name.equals("..")) return "file";
        if (name.length() > MAX_FILENAME_LENGTH) {
            int dot = name.lastIndexOf('.');
            String ext = (dot > 0 && name.length() - dot <= 12) ? name.substring(dot) : "";
            int keep = (int) (MAX_FILENAME_LENGTH - ext.length());
            name = name.substring(0, Math.max(1, keep)) + ext;
        }
        return name;
    }

    private static boolean matchesMagic(String contentType, byte[] prefix) {
        return switch (contentType) {
            case "image/png" -> startsWith(prefix, 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A);
            case "image/jpeg" -> prefix.length >= 3
                    && (prefix[0] & 0xFF) == 0xFF && (prefix[1] & 0xFF) == 0xD8 && (prefix[2] & 0xFF) == 0xFF;
            case "image/gif" -> prefix.length >= 6 && startsWith(prefix, 'G', 'I', 'F', '8')
                    && (prefix[4] == '7' || prefix[4] == '9') && prefix[5] == 'a';
            case "image/webp" -> prefix.length >= 12 && startsWith(prefix, 'R', 'I', 'F', 'F')
                    && prefix[8] == 'W' && prefix[9] == 'E' && prefix[10] == 'B' && prefix[11] == 'P';
            case "application/pdf" -> startsWith(prefix, '%', 'P', 'D', 'F', '-');
            case "application/zip", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    "application/vnd.openxmlformats-officedocument.presentationml.presentation" ->
                    startsWith(prefix, 'P', 'K', 0x03, 0x04) || startsWith(prefix, 'P', 'K', 0x05, 0x06);
            case "application/msword" -> startsWith(prefix, 0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1);
            // Plain-text formats are only ever served as attachments with nosniff + CSP sandbox.
            default -> true;
        };
    }

    private static boolean startsWith(byte[] data, int... expected) {
        if (data == null || data.length < expected.length) return false;
        for (int i = 0; i < expected.length; i++) {
            if ((data[i] & 0xFF) != (expected[i] & 0xFF)) return false;
        }
        return true;
    }
}

package com.chat.chat_app.controller;

import com.chat.chat_app.model.FileAttachment;
import com.chat.chat_app.model.Message;
import com.chat.chat_app.repository.FileAttachmentRepository;
import com.chat.chat_app.repository.MessageRepository;
import com.chat.chat_app.security.AuthUser;
import com.chat.chat_app.service.FileStorageService;
import com.chat.chat_app.service.RoomAccessService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Pattern;

@RestController
@RequestMapping("/api/files")
public class FileController {

    private static final Pattern UUID_PATTERN =
            Pattern.compile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");

    @Autowired
    private FileStorageService fileStorageService;

    @Autowired
    private FileAttachmentRepository fileAttachmentRepository;

    @Autowired
    private MessageRepository messageRepository;

    @Autowired
    private RoomAccessService roomAccessService;

    /** Upload a single file. Returns attachment metadata that can be sent in a chat message. */
    @PostMapping
    public ResponseEntity<?> upload(@RequestParam("file") MultipartFile file,
                                    @AuthenticationPrincipal AuthUser currentUser) {
        if (currentUser == null) {
            return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        }
        try {
            FileAttachment saved = fileStorageService.store(file, currentUser.id());
            return ResponseEntity.ok(saved);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(500).body(Map.of("error", "Upload failed. Please try again."));
        }
    }

    /**
     * Download an attachment. Visible only to:
     *  - the uploader, while the file is not yet attached to any message; or
     *  - users who can access the room of the message the file is attached to.
     */
    @GetMapping("/{id}")
    public ResponseEntity<?> download(@PathVariable String id,
                                      @AuthenticationPrincipal AuthUser currentUser) {
        if (currentUser == null) {
            return ResponseEntity.status(401).build();
        }
        if (id == null || !UUID_PATTERN.matcher(id).matches()) {
            return ResponseEntity.notFound().build();
        }
        FileAttachment attachment = fileAttachmentRepository.findById(id).orElse(null);
        if (attachment == null) {
            return ResponseEntity.notFound().build();
        }

        List<Message> uses = messageRepository.findByAttachmentId(id);
        boolean allowed;
        if (uses.isEmpty()) {
            allowed = Objects.equals(attachment.getUploadedBy(), currentUser.id());
        } else {
            allowed = uses.stream().anyMatch(m ->
                    m.getChatRoom() != null
                            && roomAccessService.canAccessRoom(m.getChatRoom().getId(), currentUser.id()));
        }
        if (!allowed) {
            // 404 (not 403) so a non-member cannot probe whether a file exists.
            return ResponseEntity.notFound().build();
        }

        Resource resource = fileStorageService.load(attachment);
        if (resource == null) {
            return ResponseEntity.notFound().build();
        }

        MediaType mediaType;
        try {
            mediaType = MediaType.parseMediaType(attachment.getContentType());
        } catch (Exception e) {
            return ResponseEntity.notFound().build();
        }
        boolean inline = attachment.getContentType() != null && attachment.getContentType().startsWith("image/");
        ContentDisposition disposition = ContentDisposition
                .builder(inline ? "inline" : "attachment")
                .filename(attachment.getFilename() == null ? "file" : attachment.getFilename(), StandardCharsets.UTF_8)
                .build();

        return ResponseEntity.ok()
                .contentType(mediaType)
                .contentLength(attachment.getSize() == null ? 0L : attachment.getSize())
                .cacheControl(CacheControl.noCache().cachePrivate())
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .header("X-Content-Type-Options", "nosniff")
                .header("Content-Security-Policy", "default-src 'none'; sandbox")
                .body(resource);
    }
}

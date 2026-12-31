package com.chat.chat_app.repository;

import com.chat.chat_app.model.SavedMessage;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface SavedMessageRepository extends JpaRepository<SavedMessage, Long> {

    List<SavedMessage> findByUserIdOrderBySavedAtDesc(Long userId);

    Optional<SavedMessage> findByUserIdAndMessageId(Long userId, Long messageId);

    void deleteByUserIdAndMessageId(Long userId, Long messageId);

    void deleteByMessageId(Long messageId);

    void deleteByRoomId(Long roomId);
}

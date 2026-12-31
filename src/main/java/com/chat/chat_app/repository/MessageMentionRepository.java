package com.chat.chat_app.repository;

import com.chat.chat_app.model.MessageMention;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface MessageMentionRepository extends JpaRepository<MessageMention, Long> {

    List<MessageMention> findByMessageId(Long messageId);

    void deleteByMessageId(Long messageId);

    void deleteByRoomId(Long roomId);

    @Query("select count(mm) from MessageMention mm, Message m "
            + "where m.id = mm.messageId and mm.roomId = :roomId and mm.mentionedUserId = :userId "
            + "and m.deleted = false and m.id > :afterId")
    long countUnreadMentions(@Param("roomId") Long roomId,
                             @Param("userId") Long userId,
                             @Param("afterId") Long afterId);
}

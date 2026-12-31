package com.chat.chat_app.repository;

import com.chat.chat_app.model.ChatRoom;
import com.chat.chat_app.model.Message;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface MessageRepository extends JpaRepository<Message, Long> {

    List<Message> findByChatRoomOrderBySentAtAsc(ChatRoom chatRoom);

    List<Message> findByChatRoomIdOrderBySentAtAsc(Long roomId);

    List<Message> findByAttachmentId(String attachmentId);

    Optional<Message> findTopByChatRoom_IdOrderByIdDesc(Long roomId);

    @Query("select count(m) from Message m where m.chatRoom.id = :roomId and m.id > :afterId and m.sender.id <> :userId and m.deleted = false")
    long countUnread(@Param("roomId") Long roomId, @Param("afterId") Long afterId, @Param("userId") Long userId);

    /**
     * Case-insensitive substring search scoped to the rooms the caller may
     * access. Uses locate() instead of LIKE so user input cannot inject
     * wildcards (% / _).
     */
    @Query("select m from Message m join fetch m.sender join fetch m.chatRoom "
            + "where m.deleted = false and m.chatRoom.id in :roomIds "
            + "and locate(lower(:query), lower(m.content)) > 0 "
            + "order by m.id desc")
    List<Message> searchInRooms(@Param("roomIds") List<Long> roomIds,
                                @Param("query") String query,
                                Pageable pageable);
}

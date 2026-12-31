package com.chat.chat_app.repository;

import com.chat.chat_app.model.RoomRead;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface RoomReadRepository extends JpaRepository<RoomRead, Long> {

    Optional<RoomRead> findByRoomIdAndUserId(Long roomId, Long userId);

    List<RoomRead> findByRoomId(Long roomId);

    void deleteByRoomId(Long roomId);
}

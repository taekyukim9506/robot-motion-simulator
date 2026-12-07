package com.robofleet.robosim.repository;

import com.robofleet.robosim.model.MobileMovement;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

// Provide database operations for mobile movements.
public interface MobileMovementRepository extends JpaRepository<MobileMovement, Long> {

    java.util.Optional<MobileMovement> findByIdAndUser_Id(Long id, Long userId);
    
    // Read one user's movements from oldest to newest.
    List<MobileMovement> findByUser_IdOrderByIdAsc(Long userId);

    // Delete the movements that belong to the selected user.
    long deleteByUser_Id(Long userId);
}
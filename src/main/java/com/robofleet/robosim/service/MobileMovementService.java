package com.robofleet.robosim.service;

import com.robofleet.robosim.model.MobileMovement;
import com.robofleet.robosim.model.UserAccount;
import com.robofleet.robosim.repository.MobileMovementRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Objects;

// Check mobile commands and manage each user's movement history.
@Service
public class MobileMovementService {

    private static final int HISTORY_LIMIT = 50;

    private final MobileMovementRepository movementRepository;
    private final EntityManager entityManager;

    // Receive the database tools used to save movements and lock the account.
    public MobileMovementService(
            MobileMovementRepository movementRepository,
            EntityManager entityManager) {
        this.movementRepository = movementRepository;
        this.entityManager = entityManager;
    }

    // Use Double so the service can detect a missing coordinate or speed.
    public record MovementRequest(Double x, Double y, Double speed) {
    }

    // Return the fields that app.js needs to start the car animation.
    public record MovementResponse(Long id, double x, double y, double speed, Double durationSeconds) {
    }

    // Save a valid command and remove old entries in the same transaction.
    @Transactional
    public MovementResponse saveMovement(
            UserAccount account,
            MovementRequest request) {

        if (request == null) {
            throw invalidMovement("Enter the movement details.");
        }

        // Coordinates can be positive, negative or zero and may include decimals.
        double x = requireFinite(request.x(), "X");
        double y = requireFinite(request.y(), "Y");
        double speed = requireFinite(request.speed(), "Speed");

        if (speed <= 0) {
            throw invalidMovement("Speed must be greater than zero.");
        }

        // Make requests for the same account take turns when changing history.
        UserAccount owner = lockAccount(account);

        MobileMovement movement = new MobileMovement(owner, x, y, speed);
        MobileMovement saved = movementRepository.saveAndFlush(movement);

        trimHistory(owner);
        return toResponse(saved);
    }

    // Return only the signed-in user's movements, starting with the oldest.
    @Transactional(readOnly = true)
    public List<MovementResponse> getHistory(UserAccount account) {
        Long userId = Objects.requireNonNull(account.getId());

        return movementRepository.findByUser_IdOrderByIdAsc(userId)
                .stream()
                .map(this::toResponse)
                .toList();
    }

    // Clear this user's mobile history without affecting other accounts.
    @Transactional
    public void clearHistory(UserAccount account) {
        UserAccount owner = lockAccount(account);
        Long userId = Objects.requireNonNull(owner.getId());
        movementRepository.deleteByUser_Id(userId);
    }

    // Keep the account locked until the save or clear operation finishes.
    private UserAccount lockAccount(UserAccount account) {
        Long userId = Objects.requireNonNull(account.getId());

        UserAccount owner = entityManager.find(
                UserAccount.class,
                userId,
                LockModeType.PESSIMISTIC_WRITE
        );

        if (owner == null || !owner.isEnabled()) {
            throw new ResponseStatusException(
                    HttpStatus.UNAUTHORIZED,
                    "Please log in to continue."
            );
        }

        return owner;
    }

    // Once the history exceeds 50 entries, delete the oldest entries first.
    private void trimHistory(UserAccount owner) {
        Long userId = Objects.requireNonNull(owner.getId());

        List<MobileMovement> history =
                movementRepository.findByUser_IdOrderByIdAsc(userId);

        int excessCount = history.size() - HISTORY_LIMIT;

        if (excessCount > 0) {
            movementRepository.deleteAll(
                    Objects.requireNonNull(history.subList(0, excessCount))
            );
            movementRepository.flush();
        }
    }

    // Reject missing values and numbers that cannot be used on the grid.
    private double requireFinite(Double value, String field) {
        if (value == null || !Double.isFinite(value)) {
            throw invalidMovement(field + " must be a finite number.");
        }

        return value;
    }

    @Transactional
    public void completeMovement(UserAccount account, Long id, Double seconds) {
        if (seconds == null || !Double.isFinite(seconds) || seconds < 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Invalid movement duration."
            );
        }

        var owner = lockAccount(account);
        var movement = movementRepository.findByIdAndUser_Id(id, owner.getId())
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Movement not found."
                ));

        // Keep the first recorded finish time if the request is repeated.
        if (movement.getDurationSeconds() == null) {
            movement.setDurationSeconds(seconds);
        }
    }

    // Give the browser movement details without including the user's account.
    private MovementResponse toResponse(MobileMovement movement) {
        return new MovementResponse(
                movement.getId(),
                movement.getX(),
                movement.getY(),
                movement.getSpeed(),
                movement.getDurationSeconds()
        );
    }

    // Return HTTP 400 when the user submits an invalid command.
    private ResponseStatusException invalidMovement(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
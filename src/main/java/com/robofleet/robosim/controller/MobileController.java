package com.robofleet.robosim.controller;

import com.robofleet.robosim.model.UserAccount;
import com.robofleet.robosim.service.MobileMovementService;
import com.robofleet.robosim.service.MobileMovementService.MovementRequest;
import com.robofleet.robosim.service.MobileMovementService.MovementResponse;
import com.robofleet.robosim.service.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

// Handle requests from the mobile robot panel.
@RestController
@RequestMapping("/api/mobile")
public class MobileController {

    private final MobileMovementService movementService;
    private final SessionService sessionService;

    // Use the existing session service to check who sent each request.
    public MobileController(
            MobileMovementService movementService,
            SessionService sessionService) {
        this.movementService = movementService;
        this.sessionService = sessionService;
    }

    // Save the command and send the accepted target back to the car animation.
    @PostMapping(value = "/move", consumes = "application/json")
    public ResponseEntity<MovementResponse> move(
            @RequestBody MovementRequest movement,
            HttpServletRequest request,
            @RequestHeader(name = "X-CSRF-Token", required = false)
            String suppliedToken) {

        HttpSession session = request.getSession(false);
        UserAccount account = sessionService.requireAccount(session);
        sessionService.requireCsrfToken(session, suppliedToken);

        MovementResponse saved = movementService.saveMovement(account, movement);

        return ResponseEntity.status(HttpStatus.CREATED)
                .cacheControl(CacheControl.noStore())
                .body(saved);
    }

    public record CompletionRequest(Double durationSeconds) {}

    @PostMapping("/history/{id}/complete")
    public ResponseEntity<Void> completeMovement(
            @org.springframework.web.bind.annotation.PathVariable("id") Long id,
            @RequestBody CompletionRequest completion,
            HttpServletRequest request,
            @RequestHeader(name = "X-CSRF-Token", required = false) String token) {

        HttpSession session = request.getSession(false);
        UserAccount account = sessionService.requireAccount(session);
        sessionService.requireCsrfToken(session, token);

        movementService.completeMovement(account, id, completion.durationSeconds());
        return ResponseEntity.noContent().build();
    }

    // Read the movement history of the account in the current session.
    @GetMapping("/history")
    public ResponseEntity<List<MovementResponse>> history(
            HttpServletRequest request) {

        UserAccount account = sessionService.requireAccount(
                request.getSession(false)
        );

        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(movementService.getHistory(account));
    }

    // Check the session and request token before clearing mobile history.
    @DeleteMapping("/history")
    public ResponseEntity<Void> clearHistory(
            HttpServletRequest request,
            @RequestHeader(name = "X-CSRF-Token", required = false)
            String suppliedToken) {

        HttpSession session = request.getSession(false);
        UserAccount account = sessionService.requireAccount(session);
        sessionService.requireCsrfToken(session, suppliedToken);

        movementService.clearHistory(account);

        return ResponseEntity.noContent()
                .cacheControl(CacheControl.noStore())
                .build();
    }

    // Give app.js a readable message when a movement or access check fails.
    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, String>> handleMovementError(
            ResponseStatusException exception) {

        String reason = exception.getReason();
        String message = reason == null ? "Movement request failed." : reason;

        return ResponseEntity.status(exception.getStatusCode())
                .cacheControl(CacheControl.noStore())
                .body(Map.of("message", message));
    }
}
package com.robofleet.robosim.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

// Store one mobile movement and the account that requested it.
@Entity
@Table(name = "mobile_movements")
public class MobileMovement {

    // Give each saved movement its own database ID.
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    // Link the movement to its owner so each account has its own history.
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private UserAccount user;

    // Store the target position in grid units.
    @Column(nullable = false)
    private double x;

    @Column(nullable = false)
    private double y;

    // Store the requested speed in grid units per second.
    @Column(nullable = false)
    private double speed;

    // The duration is unknown until the animation finishes.
    private Double durationSeconds;

    public Double getDurationSeconds() {
        return durationSeconds;
    }

    public void setDurationSeconds(double durationSeconds) {
        this.durationSeconds = durationSeconds;
    }

    // JPA uses this constructor when reading a movement from the database.
    protected MobileMovement() {
    }

    // Create a movement after the service has checked the input.
    public MobileMovement(UserAccount user, double x, double y, double speed) {
        this.user = user;
        this.x = x;
        this.y = y;
        this.speed = speed;
    }

    // Return the ID, target and speed used in the movement response.
    public Long getId() {
        return id;
    }

    public double getX() {
        return x;
    }

    public double getY() {
        return y;
    }

    public double getSpeed() {
        return speed;
    }
}
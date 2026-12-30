package com.acme.tickets.model;

public enum TicketStatus {
    OPEN,
    WAITING,
    RESOLVED,
    CLOSED;

    public boolean isActive() {
        return this == OPEN || this == WAITING;
    }
}

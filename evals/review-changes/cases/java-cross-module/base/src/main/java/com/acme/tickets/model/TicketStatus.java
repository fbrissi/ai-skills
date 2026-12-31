package com.acme.tickets.model;

public enum TicketStatus {
    OPEN,
    RESOLVED,
    CLOSED;

    public boolean isActive() {
        return this == OPEN;
    }
}

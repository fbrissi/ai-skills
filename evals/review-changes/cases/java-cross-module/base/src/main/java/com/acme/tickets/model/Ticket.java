package com.acme.tickets.model;

public record Ticket(long id, String subject, TicketStatus status) {

    public Ticket withStatus(TicketStatus next) {
        return new Ticket(id, subject, next);
    }
}

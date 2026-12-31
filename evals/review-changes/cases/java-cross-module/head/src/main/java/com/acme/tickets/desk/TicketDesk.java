package com.acme.tickets.desk;

import com.acme.tickets.model.Ticket;
import com.acme.tickets.model.TicketStatus;

public final class TicketDesk {

    public Ticket waitForCustomer(Ticket ticket) {
        requireActive(ticket);
        return ticket.withStatus(TicketStatus.WAITING);
    }

    public Ticket resolve(Ticket ticket) {
        requireActive(ticket);
        return ticket.withStatus(TicketStatus.RESOLVED);
    }

    private static void requireActive(Ticket ticket) {
        if (!ticket.status().isActive()) {
            throw new IllegalStateException("Ticket " + ticket.id() + " is not active");
        }
    }
}

package com.acme.tickets.archive;

import com.acme.tickets.model.Ticket;
import com.acme.tickets.model.TicketStatus;
import java.util.List;

public final class TicketArchive {

    private final ArchiveTable table;

    public TicketArchive(ArchiveTable table) {
        this.table = table;
    }

    public void store(Ticket ticket) {
        table.insert(new ArchiveTable.Row(ticket.id(), ticket.subject(), ticket.status().ordinal()));
    }

    public List<Ticket> load() {
        return table.all().stream()
                .map(row -> new Ticket(row.ticketId(), row.subject(), TicketStatus.values()[row.status()]))
                .toList();
    }
}

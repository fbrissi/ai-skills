package com.acme.tickets.archive;

import java.util.List;

public interface ArchiveTable {

    record Row(long ticketId, String subject, int status) {
    }

    void insert(Row row);

    List<Row> all();
}

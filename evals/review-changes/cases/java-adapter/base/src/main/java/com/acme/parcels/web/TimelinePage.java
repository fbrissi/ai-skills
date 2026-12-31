package com.acme.parcels.web;

import com.acme.parcels.shipments.Scan;
import com.acme.parcels.shipments.ShipmentLog;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public final class TimelinePage {

    private final ShipmentLog log;

    public TimelinePage(ShipmentLog log) {
        this.log = log;
    }

    /** The lines of the page, the newest scan at the top. */
    public List<String> lines(String shipmentId) {
        List<Scan> scans = new ArrayList<>(log.history(shipmentId));
        Collections.reverse(scans);
        return scans.stream().map(TimelinePage::line).toList();
    }

    private static String line(Scan scan) {
        return scan.time() + " " + scan.place();
    }
}

package com.acme.parcels.shipments;

import java.util.Comparator;
import java.util.List;
import java.util.Map;

public final class ShipmentLog {

    private final Map<String, List<Scan>> scans;

    public ShipmentLog(Map<String, List<Scan>> scans) {
        this.scans = Map.copyOf(scans);
    }

    /** The scans of a shipment, the newest first. */
    public List<Scan> history(String shipmentId) {
        return scans.getOrDefault(shipmentId, List.of()).stream()
                .sorted(Comparator.comparing(Scan::time).reversed())
                .toList();
    }
}

package com.acme.parcels.app;

import com.acme.parcels.alerts.Movements;
import com.acme.parcels.alerts.StandstillAlert;
import com.acme.parcels.shipments.Scan;
import com.acme.parcels.shipments.ShipmentLog;
import com.acme.parcels.web.TimelinePage;
import java.time.Clock;

public final class Connections {

    private final ShipmentLog log;

    public Connections(ShipmentLog log) {
        this.log = log;
    }

    public TimelinePage timelinePage() {
        return new TimelinePage(log);
    }

    public StandstillAlert standstillAlert(Clock clock) {
        return new StandstillAlert(movements(), clock);
    }

    private Movements movements() {
        return parcel -> log.history(parcel).stream().map(Scan::time).toList();
    }
}

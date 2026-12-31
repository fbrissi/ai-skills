package com.acme.parcels.alerts;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;

public final class StandstillAlert {

    private static final Duration LIMIT = Duration.ofDays(2);

    private final Movements movements;
    private final Clock clock;

    public StandstillAlert(Movements movements, Clock clock) {
        this.movements = movements;
        this.clock = clock;
    }

    public boolean isDue(String parcel) {
        List<Instant> times = movements.of(parcel);
        if (times.isEmpty()) {
            return false;
        }
        Instant end = times.get(times.size() - 1);
        return Duration.between(end, clock.instant()).compareTo(LIMIT) > 0;
    }
}

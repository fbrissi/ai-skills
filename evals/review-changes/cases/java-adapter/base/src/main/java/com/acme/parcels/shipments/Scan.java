package com.acme.parcels.shipments;

import java.time.Instant;

public record Scan(Instant time, String place) {
}

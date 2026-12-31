package com.acme.parcels.alerts;

import java.time.Instant;
import java.util.List;

/** Where the alerts read the movements of a parcel from. */
public interface Movements {

    List<Instant> of(String parcel);
}

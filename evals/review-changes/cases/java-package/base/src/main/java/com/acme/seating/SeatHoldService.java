package com.acme.seating;

import com.lumenfield.lease.LeaseClient;
import java.time.Duration;
import java.util.List;

public final class SeatHoldService {

    private static final Duration HOLD = Duration.ofMinutes(45);

    private final LeaseClient leases;

    public SeatHoldService(LeaseClient leases) {
        this.leases = leases;
    }

    public void hold(String customerId, List<String> seatIds) {
        for (String seatId : seatIds) {
            leases.acquire("seat:" + seatId, customerId, HOLD);
        }
    }

    public void release(String customerId, List<String> seatIds) {
        for (String seatId : seatIds) {
            leases.release("seat:" + seatId, customerId);
        }
    }
}

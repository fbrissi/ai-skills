package com.acme.store.loyalty;

import java.util.HashMap;
import java.util.Map;

public final class LoyaltyProgram {

    private final Map<String, Long> points = new HashMap<>();

    public void credit(String loyaltyNumber, long amount) {
        if (loyaltyNumber.isEmpty()) {
            return;
        }
        points.merge(loyaltyNumber, amount, Long::sum);
    }

    public long balance(String loyaltyNumber) {
        return points.getOrDefault(loyaltyNumber, 0L);
    }
}

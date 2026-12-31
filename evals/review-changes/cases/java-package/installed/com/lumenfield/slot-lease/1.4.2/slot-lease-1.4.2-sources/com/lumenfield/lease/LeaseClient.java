package com.lumenfield.lease;

import java.time.Duration;

public final class LeaseClient {

    private final LeaseConnection connection;

    public LeaseClient(LeaseConnection connection) {
        this.connection = connection;
    }

    /** Reserves the key for the owner until the given time has passed. */
    public void acquire(String key, String owner, Duration time) {
        connection.send("ACQUIRE", key, owner, LeaseTime.format(time));
    }

    public void release(String key, String owner) {
        connection.send("RELEASE", key, owner);
    }
}

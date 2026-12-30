package com.lumenfield.lease;

public interface LeaseConnection {

    void send(String command, String... arguments);
}

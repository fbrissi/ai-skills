package com.acme.store.customers;

import java.util.Locale;
import java.util.Map;

public final class CustomerRepository {

    private final Map<String, Customer> byEmail;

    public CustomerRepository(Map<String, Customer> byEmail) {
        this.byEmail = Map.copyOf(byEmail);
    }

    public Customer byEmail(String email) {
        return byEmail.getOrDefault(email.toLowerCase(Locale.ROOT), Customer.GUEST);
    }
}

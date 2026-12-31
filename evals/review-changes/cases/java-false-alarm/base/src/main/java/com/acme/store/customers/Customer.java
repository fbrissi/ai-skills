package com.acme.store.customers;

public record Customer(String email, String loyaltyNumber) {

    static final Customer GUEST = new Customer("", "");
}

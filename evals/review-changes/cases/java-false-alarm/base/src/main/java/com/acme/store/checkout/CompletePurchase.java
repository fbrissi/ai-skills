package com.acme.store.checkout;

import com.acme.store.customers.Customer;
import com.acme.store.customers.CustomerRepository;
import com.acme.store.loyalty.LoyaltyProgram;

public final class CompletePurchase {

    private final CustomerRepository customers;
    private final LoyaltyProgram loyalty;

    public CompletePurchase(CustomerRepository customers, LoyaltyProgram loyalty) {
        this.customers = customers;
        this.loyalty = loyalty;
    }

    public void complete(String email, long totalCents) {
        Customer customer = customers.byEmail(email);
        if (customer == null) {
            return;
        }
        loyalty.credit(customer.loyaltyNumber(), totalCents / 100);
    }
}

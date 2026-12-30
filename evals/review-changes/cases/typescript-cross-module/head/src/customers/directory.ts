import type { Customer, CustomerStore } from "./types.ts";

export class CustomerNotFoundError extends Error {
  constructor() {
    super("Customer not found");
    this.name = "CustomerNotFoundError";
  }
}

export class CustomerDirectory {
  private readonly store: CustomerStore;

  constructor(store: CustomerStore) {
    this.store = store;
  }

  async findByEmail(email: string): Promise<Customer> {
    const customer = await this.store.get(email.trim().toLowerCase());
    if (customer === undefined) {
      throw new CustomerNotFoundError();
    }
    return customer;
  }
}

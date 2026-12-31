import type { Customer, CustomerStore } from "./types.ts";

export class CustomerDirectory {
  private readonly store: CustomerStore;

  constructor(store: CustomerStore) {
    this.store = store;
  }

  async findByEmail(email: string): Promise<Customer | null> {
    return (await this.store.get(email.trim().toLowerCase())) ?? null;
  }
}

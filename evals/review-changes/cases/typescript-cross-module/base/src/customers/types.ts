export interface Customer {
  id: string;
  email: string;
  billingAccountId: string;
}

export interface CustomerStore {
  get(email: string): Promise<Customer | undefined>;
  create(email: string, billingAccountId: string): Promise<Customer>;
}

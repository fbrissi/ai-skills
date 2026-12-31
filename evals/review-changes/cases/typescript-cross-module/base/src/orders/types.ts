export interface OrderSummary {
  id: string;
  total: number;
}

export interface OrderStore {
  listFor(customerId: string): Promise<OrderSummary[]>;
}

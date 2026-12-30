export interface Receipt {
  id: string;
  amountCents: number;
}

export interface Gateway {
  capture(input: { orderId: string; amountCents: number }): Promise<Receipt>;
  receipt(id: string): Promise<Receipt>;
}

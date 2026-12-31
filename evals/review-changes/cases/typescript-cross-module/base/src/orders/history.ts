import type { CustomerDirectory } from "../customers/directory.ts";
import type { OrderStore, OrderSummary } from "./types.ts";

export async function orderHistory(directory: CustomerDirectory, orders: OrderStore, email: string): Promise<OrderSummary[]> {
  const customer = await directory.findByEmail(email);
  if (customer === null) {
    throw new Error("Customer not found");
  }

  return orders.listFor(customer.id);
}

import type { CustomerDirectory } from "../customers/directory.ts";
import type { CustomerStore } from "../customers/types.ts";
import type { BillingGateway } from "./gateway.ts";

export async function billingAccountFor(
  email: string,
  directory: CustomerDirectory,
  store: CustomerStore,
  gateway: BillingGateway,
): Promise<string> {
  const address = email.trim().toLowerCase();
  const known = await directory.findByEmail(address);
  if (known) {
    return known.billingAccountId;
  }

  const accountId = await gateway.openAccount(address);
  await store.create(address, accountId);
  return accountId;
}

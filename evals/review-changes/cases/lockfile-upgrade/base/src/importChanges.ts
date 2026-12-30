import { formatBytes } from "@tidemark/bytes";

export interface Change {
  sku: string;
  difference: number;
}

export interface Services {
  supplier: { changesAfter(position: number): Promise<{ changes: Change[]; position: number; size: number }> };
  stock: { add(sku: string, difference: number): Promise<void> };
  positions: { read(): Promise<number>; save(position: number): Promise<void> };
  log: { info(text: string): void };
}

export async function importChanges({ supplier, stock, positions, log }: Services): Promise<void> {
  const { changes, position, size } = await supplier.changesAfter(await positions.read());
  for (const { sku, difference } of changes) {
    await stock.add(sku, difference);
  }
  await positions.save(position);
  log.info(`Applied ${changes.length} changes (${formatBytes(size)})`);
}

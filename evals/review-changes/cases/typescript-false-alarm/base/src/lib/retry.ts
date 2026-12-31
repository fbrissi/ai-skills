const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function retry<T>(task: () => Promise<T>, times: number, delayMs = 200): Promise<T> {
  for (let failures = 0; ; failures += 1) {
    try {
      return await task();
    } catch (error) {
      if (failures >= times) {
        throw error;
      }
      await wait(delayMs * 2 ** failures);
    }
  }
}

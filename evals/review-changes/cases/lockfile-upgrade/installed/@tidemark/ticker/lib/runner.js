export function createRunner(task, { overlap, onError }) {
  let active = 0;

  return async () => {
    if (active > 0 && !overlap) {
      return;
    }
    active += 1;
    try {
      await task();
    } catch (error) {
      onError(error);
    } finally {
      active -= 1;
    }
  };
}

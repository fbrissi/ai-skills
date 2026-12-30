from concurrent.futures import as_completed
from functools import partial


def _single(executor, function, items):
    futures = [executor.submit(function, item) for item in items]
    for future in futures:
        yield future.result()


def _batched(size, executor, function, items):
    batches = [items[start : start + size] for start in range(0, len(items), size)]
    futures = [executor.submit(lambda batch: [function(item) for item in batch], batch) for batch in batches]
    for future in as_completed(futures):
        yield from future.result()


def plan_for(size):
    return _single if size == 1 else partial(_batched, size)

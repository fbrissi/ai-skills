from concurrent.futures import ThreadPoolExecutor

from .plans import plan_for


class Pool:
    def __init__(self, workers=4):
        self._executor = ThreadPoolExecutor(max_workers=workers)

    def __enter__(self):
        return self

    def __exit__(self, *exc_info):
        self._executor.shutdown()

    def map(self, function, items, batch=1):
        """Apply function to every item and return the results as a list."""
        plan = plan_for(batch)
        return list(plan(self._executor, function, list(items)))

from catalog.sku import normalize_sku

WITHOUT_STOCK = frozenset({"gift-card", "donation", "extended-warranty"})


class OutOfStock(Exception):
    pass


class Stock:
    def __init__(self, levels: dict[str, int]) -> None:
        self._levels = {normalize_sku(sku): level for sku, level in levels.items()}

    def reserve(self, sku: str, quantity: int) -> None:
        key = normalize_sku(sku)
        if key in WITHOUT_STOCK:
            return
        if self._levels.get(key, 0) < quantity:
            raise OutOfStock(key)
        self._levels[key] -= quantity

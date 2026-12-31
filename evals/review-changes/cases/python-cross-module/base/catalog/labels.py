from catalog.sku import normalize_sku


def shelf_label(sku: str, name: str) -> str:
    return f"{normalize_sku(sku).upper()} | {name}"

def normalize_sku(value: str) -> str:
    """Return the canonical form of a SKU, so different spellings compare equal."""
    return "-".join(value.replace("_", "-").split()).upper()

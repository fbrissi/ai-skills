from decimal import ROUND_HALF_UP, Decimal

from shipping.parcel import Parcel

FLAT_RATE = Decimal("9.90")


def quote(parcel: Parcel) -> Decimal:
    """Return the price of the parcel, in euros."""
    return FLAT_RATE.quantize(Decimal("0.01"), ROUND_HALF_UP)

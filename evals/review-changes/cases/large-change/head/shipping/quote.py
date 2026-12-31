from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from shipping.carriers import CARRIERS
from shipping.carriers.base import UnsupportedParcel
from shipping.parcel import Parcel
from shipping.settings import Settings

CENT = Decimal("0.01")


@dataclass(frozen=True)
class Quote:
    carrier: str
    price: Decimal


def quotes(parcel: Parcel, settings: Settings) -> list[Quote]:
    """Return the offers of every enabled carrier that takes the parcel, the cheapest first."""
    offers = []
    for carrier in CARRIERS:
        if carrier.code in settings.disabled_carriers:
            continue
        try:
            price = carrier.price(parcel)
        except UnsupportedParcel:
            continue
        price *= 1 + settings.fuel_surcharge
        offers.append(Quote(carrier.code, price.quantize(CENT, ROUND_HALF_UP)))
    return sorted(offers, key=lambda offer: (offer.price, offer.carrier))


def quote(parcel: Parcel, settings: Settings | None = None) -> Decimal:
    """Return the lowest price for the parcel, in euros."""
    offers = quotes(parcel, settings or Settings.from_environment())
    if not offers:
        raise UnsupportedParcel("No carrier takes this parcel")
    return offers[0].price

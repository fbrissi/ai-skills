from decimal import ROUND_CEILING, Decimal

from shipping.carriers.base import Carrier, UnsupportedParcel
from shipping.parcel import Parcel

NEIGHBORS = frozenset({"AT", "BE", "CZ", "DK", "FR", "LU", "NL", "PL"})

BASE = {"domestic": Decimal("7.10"), "neighbor": Decimal("10.80"), "europe": Decimal("18.60")}
PER_KG = {"domestic": Decimal("1.05"), "neighbor": Decimal("1.40"), "europe": Decimal("2.45")}

INCLUDED_KG = 2
MAX_WEIGHT_KG = 30
VOLUME_DIVISOR = 5000

REMOTE_PREFIX = "77"
REMOTE_FEE = Decimal("4.50")


class Egret(Carrier):
    code = "egret"

    def price(self, parcel: Parcel) -> Decimal:
        weight = self._billable_weight(parcel)
        if weight > MAX_WEIGHT_KG:
            raise UnsupportedParcel(f"Egret takes up to {MAX_WEIGHT_KG} kg")

        zone = self._zone(parcel.country)
        extra_kg = max(weight - INCLUDED_KG, 0)
        price = BASE[zone] + PER_KG[zone] * extra_kg

        if zone == "domestic" and parcel.postcode.startswith(REMOTE_PREFIX):
            price += REMOTE_FEE
        return price

    @staticmethod
    def _billable_weight(parcel: Parcel) -> int:
        volume = parcel.length_cm * parcel.width_cm * parcel.height_cm
        weight = max(parcel.weight_kg, Decimal(volume) / VOLUME_DIVISOR)
        return int(weight.to_integral_value(ROUND_CEILING))

    @staticmethod
    def _zone(country: str) -> str:
        if country == "DE":
            return "domestic"
        return "neighbor" if country in NEIGHBORS else "europe"

from abc import ABC, abstractmethod
from decimal import Decimal

from shipping.parcel import Parcel


class UnsupportedParcel(Exception):
    """The carrier does not take this parcel."""


class Carrier(ABC):
    code: str

    @abstractmethod
    def price(self, parcel: Parcel) -> Decimal:
        """Return the price in euros before the fuel surcharge, or raise UnsupportedParcel."""

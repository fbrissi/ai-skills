import os
from dataclasses import dataclass
from decimal import Decimal


@dataclass(frozen=True)
class Settings:
    fuel_surcharge: Decimal = Decimal("0")
    disabled_carriers: frozenset[str] = frozenset()

    @classmethod
    def from_environment(cls) -> "Settings":
        disabled = os.environ.get("SHIPPING_DISABLED_CARRIERS", "")
        return cls(
            fuel_surcharge=Decimal(os.environ.get("SHIPPING_FUEL_SURCHARGE") or "0"),
            disabled_carriers=frozenset(code.strip() for code in disabled.split(",") if code.strip()),
        )

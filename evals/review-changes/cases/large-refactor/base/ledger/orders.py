import csv
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal


@dataclass(frozen=True)
class Order:
    day: date
    total: Decimal
    region: str
    channel: str
    customer: str
    product: str
    campaign: str | None
    refunded: bool


def read_orders(lines: Iterable[str]) -> list[Order]:
    return [
        Order(
            day=date.fromisoformat(row["day"]),
            total=Decimal(row["total"]),
            region=row["region"],
            channel=row["channel"],
            customer=row["customer"],
            product=row["product"],
            campaign=row["campaign"] or None,
            refunded=row["refunded"] == "yes",
        )
        for row in csv.DictReader(lines)
    ]

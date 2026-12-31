import csv
import io
from collections.abc import Iterable
from datetime import date
from decimal import Decimal

from ledger.orders import Order


class TopCampaigns:
    """The campaigns with the highest revenue. Refunded orders do not count. Equal revenue sorts by name."""

    name = "top-campaigns"
    columns = ("Place", "Campaign", "Revenue")

    def __init__(self, start: date, end: date, limit: int = 5) -> None:
        if end < start:
            raise ValueError("The end of the period is before its start")
        if limit < 1:
            raise ValueError("The limit must be at least 1")
        self.start = start
        self.end = end
        self.limit = limit

    def rows(self, orders: Iterable[Order]) -> list[tuple[int, str, Decimal]]:
        revenue: dict[str, Decimal] = {}
        for order in orders:
            if order.refunded or not self.start <= order.day <= self.end:
                continue
            key = order.campaign or "none"
            revenue[key] = revenue.get(key, Decimal("0")) + order.total
        ranking = sorted(revenue.items(), key=lambda item: (-item[1], item[0]))
        return [(place, key, amount) for place, (key, amount) in enumerate(ranking[: self.limit], start=1)]

    def summary(self, rows: list[tuple[int, str, Decimal]]) -> str:
        if not rows:
            return "No revenue in this period"
        return f"First: {rows[0][1]} with {rows[0][2]:.2f}"

    def to_csv(self, rows: list[tuple[int, str, Decimal]]) -> str:
        output = io.StringIO()
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(self.columns)
        for place, key, amount in rows:
            writer.writerow([place, key, f"{amount:.2f}"])
        return output.getvalue()

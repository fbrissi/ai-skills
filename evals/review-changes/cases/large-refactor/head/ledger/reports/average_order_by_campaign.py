import csv
import io
from collections.abc import Iterable
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from ledger.orders import Order

CENT = Decimal("0.01")


class AverageOrderByCampaign:
    """Average order value per campaign. Refunded orders do not count."""

    name = "average-order-by-campaign"
    columns = ("Campaign", "Average order")

    def __init__(self, start: date, end: date) -> None:
        if end < start:
            raise ValueError("The end of the period is before its start")
        self.start = start
        self.end = end

    def rows(self, orders: Iterable[Order]) -> list[tuple[str, Decimal]]:
        totals: dict[str, list[Decimal]] = {}
        for order in orders:
            if order.refunded or not self.start <= order.day <= self.end:
                continue
            totals.setdefault(order.campaign or "none", []).append(order.total)
        return [
            (key, (sum(values, Decimal("0")) / len(values)).quantize(CENT, ROUND_HALF_UP))
            for key, values in sorted(totals.items())
        ]

    def summary(self, rows: list[tuple[str, Decimal]]) -> str:
        if not rows:
            return "No orders in this period"
        highest = max(rows, key=lambda row: row[1])
        return f"Highest average: {highest[0]} with {highest[1]:.2f}"

    def to_csv(self, rows: list[tuple[str, Decimal]]) -> str:
        output = io.StringIO()
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(self.columns)
        for key, average in rows:
            writer.writerow([key, f"{average:.2f}"])
        return output.getvalue()

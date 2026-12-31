import csv
import io
from collections.abc import Iterable
from datetime import date
from decimal import Decimal

from ledger.orders import Order


class SalesByWeekday:
    """Orders and revenue per day of the week, from Monday (1) to Sunday (7). Refunded orders do not count."""

    name = "sales-by-weekday"
    columns = ("Weekday", "Orders", "Revenue")

    def __init__(self, start: date, end: date) -> None:
        if end < start:
            raise ValueError("The end of the period is before its start")
        self.start = start
        self.end = end

    def rows(self, orders: Iterable[Order]) -> list[tuple[str, int, Decimal]]:
        counts: dict[str, int] = {}
        revenue: dict[str, Decimal] = {}
        for order in orders:
            if order.refunded or not self.start <= order.day <= self.end:
                continue
            key = str(order.day.isoweekday())
            counts[key] = counts.get(key, 0) + 1
            revenue[key] = revenue.get(key, Decimal("0")) + order.total
        return [(key, counts[key], revenue[key]) for key in sorted(counts)]

    def summary(self, rows: list[tuple[str, int, Decimal]]) -> str:
        orders = sum(row[1] for row in rows)
        revenue = sum((row[2] for row in rows), Decimal("0"))
        return f"{orders} orders, {revenue:.2f} in total"

    def to_csv(self, rows: list[tuple[str, int, Decimal]]) -> str:
        output = io.StringIO()
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(self.columns)
        for key, count, amount in rows:
            writer.writerow([key, count, f"{amount:.2f}"])
        return output.getvalue()

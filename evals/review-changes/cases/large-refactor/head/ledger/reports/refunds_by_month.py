import csv
import io
from collections.abc import Iterable
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from ledger.orders import Order

TENTH = Decimal("0.1")


class RefundsByMonth:
    """Refunds per calendar month, with the share of orders they are."""

    name = "refunds-by-month"
    columns = ("Month", "Refunds", "Amount", "Share")

    def __init__(self, start: date, end: date) -> None:
        if end < start:
            raise ValueError("The end of the period is before its start")
        self.start = start
        self.end = end

    def rows(self, orders: Iterable[Order]) -> list[tuple[str, int, Decimal, Decimal]]:
        counts: dict[str, int] = {}
        refunds: dict[str, int] = {}
        amounts: dict[str, Decimal] = {}
        for order in orders:
            if not self.start <= order.day <= self.end:
                continue
            key = order.day.strftime("%Y-%m")
            counts[key] = counts.get(key, 0) + 1
            if order.refunded:
                refunds[key] = refunds.get(key, 0) + 1
                amounts[key] = amounts.get(key, Decimal("0")) + order.total
        return [
            (key, refunds[key], amounts[key], (Decimal(100 * refunds[key]) / counts[key]).quantize(TENTH, ROUND_HALF_UP))
            for key in sorted(refunds)
        ]

    def summary(self, rows: list[tuple[str, int, Decimal, Decimal]]) -> str:
        refunds = sum(row[1] for row in rows)
        amount = sum((row[2] for row in rows), Decimal("0"))
        return f"{refunds} refunds, {amount:.2f} in total"

    def to_csv(self, rows: list[tuple[str, int, Decimal, Decimal]]) -> str:
        output = io.StringIO()
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(self.columns)
        for key, count, amount, share in rows:
            writer.writerow([key, count, f"{amount:.2f}", f"{share}%"])
        return output.getvalue()

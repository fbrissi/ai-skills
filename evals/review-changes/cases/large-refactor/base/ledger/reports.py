"""The reports of the shop. The command line finds them by name in REPORTS."""

import csv
import io
from collections.abc import Iterable
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from ledger.orders import Order

CENT = Decimal("0.01")
TENTH = Decimal("0.1")


class SalesByRegion:
    """Orders and revenue per region. Refunded orders do not count."""

    name = "sales-by-region"
    columns = ("Region", "Orders", "Revenue")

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
            key = order.region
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


class SalesByChannel:
    """Orders and revenue per sales channel. Refunded orders do not count."""

    name = "sales-by-channel"
    columns = ("Channel", "Orders", "Revenue")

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
            key = order.channel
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


class SalesByMonth:
    """Orders and revenue per calendar month. Refunded orders do not count."""

    name = "sales-by-month"
    columns = ("Month", "Orders", "Revenue")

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
            key = order.day.strftime("%Y-%m")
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


class TopCustomers:
    """The customers with the highest revenue. Refunded orders do not count. Equal revenue sorts by name."""

    name = "top-customers"
    columns = ("Place", "Customer", "Revenue")

    def __init__(self, start: date, end: date, limit: int = 10) -> None:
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
            key = order.customer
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


class TopProducts:
    """The products with the highest revenue. Refunded orders do not count. Equal revenue sorts by name."""

    name = "top-products"
    columns = ("Place", "Product", "Revenue")

    def __init__(self, start: date, end: date, limit: int = 20) -> None:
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
            key = order.product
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


class AverageOrderByRegion:
    """Average order value per region. Refunded orders do not count."""

    name = "average-order-by-region"
    columns = ("Region", "Average order")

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
            totals.setdefault(order.region, []).append(order.total)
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


class AverageOrderByChannel:
    """Average order value per sales channel. Refunded orders do not count."""

    name = "average-order-by-channel"
    columns = ("Channel", "Average order")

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
            totals.setdefault(order.channel, []).append(order.total)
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


class RefundsByProduct:
    """Refunds per product, with the share of orders they are."""

    name = "refunds-by-product"
    columns = ("Product", "Refunds", "Amount", "Share")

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
            key = order.product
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


class RefundsByRegion:
    """Refunds per region, with the share of orders they are."""

    name = "refunds-by-region"
    columns = ("Region", "Refunds", "Amount", "Share")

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
            key = order.region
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


REPORTS = {
    report.name: report
    for report in (
        SalesByRegion,
        SalesByChannel,
        SalesByMonth,
        SalesByWeekday,
        TopCustomers,
        TopProducts,
        TopCampaigns,
        AverageOrderByRegion,
        AverageOrderByChannel,
        AverageOrderByCampaign,
        RefundsByProduct,
        RefundsByRegion,
        RefundsByMonth,
    )
}

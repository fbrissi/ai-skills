from datetime import date
from decimal import Decimal

import pytest

from ledger.orders import Order
from ledger.reports import REPORTS, AverageOrderByRegion, RefundsByProduct, SalesByMonth, SalesByRegion, TopCampaigns, TopCustomers

START, END = date(2026, 1, 1), date(2026, 2, 28)


def order(day, total, **values):
    defaults = {"region": "north", "channel": "web", "customer": "c1", "product": "lamp", "campaign": None, "refunded": False}
    return Order(day=day, total=Decimal(total), **{**defaults, **values})


ORDERS = [
    order(date(2025, 12, 31), "999"),
    order(date(2026, 1, 1), "10.00"),
    order(date(2026, 1, 20), "25.00", region="south", customer="c2"),
    order(date(2026, 2, 28), "5.01", campaign="spring"),
    order(date(2026, 2, 3), "40.00", refunded=True),
    order(date(2026, 3, 1), "999"),
]


def test_sales_by_region():
    assert SalesByRegion(START, END).rows(ORDERS) == [("north", 2, Decimal("15.01")), ("south", 1, Decimal("25.00"))]


def test_sales_by_month():
    assert SalesByMonth(START, END).rows(ORDERS) == [("2026-01", 2, Decimal("35.00")), ("2026-02", 1, Decimal("5.01"))]


def test_top_customers():
    assert TopCustomers(START, END, limit=1).rows(ORDERS) == [(1, "c2", Decimal("25.00"))]


def test_top_campaigns_shows_orders_without_one():
    assert TopCampaigns(START, END).rows(ORDERS) == [(1, "none", Decimal("35.00")), (2, "spring", Decimal("5.01"))]


def test_average_order_rounds_half_up():
    assert AverageOrderByRegion(START, END).rows(ORDERS)[0] == ("north", Decimal("7.51"))


def test_refunds_by_product():
    report = RefundsByProduct(START, END)
    rows = report.rows(ORDERS)

    assert rows == [("lamp", 1, Decimal("40.00"), Decimal("25.0"))]
    assert report.to_csv(rows) == "Product,Refunds,Amount,Share\nlamp,1,40.00,25.0%\n"


@pytest.mark.parametrize("report", REPORTS.values(), ids=REPORTS.keys())
def test_every_report(report):
    instance = report(START, END)
    rows = instance.rows(ORDERS)

    assert instance.to_csv(rows).splitlines()[0] == ",".join(report.columns)
    assert len(instance.to_csv(rows).splitlines()) == len(rows) + 1
    assert instance.summary(rows)
    assert instance.rows([]) == []
    with pytest.raises(ValueError):
        report(END, START)


def test_reports_have_unique_names():
    assert len(REPORTS) == 13

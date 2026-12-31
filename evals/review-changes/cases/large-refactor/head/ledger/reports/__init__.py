"""The reports of the shop. The command line finds them by name in REPORTS."""

from ledger.reports.average_order_by_campaign import AverageOrderByCampaign
from ledger.reports.average_order_by_channel import AverageOrderByChannel
from ledger.reports.average_order_by_region import AverageOrderByRegion
from ledger.reports.refunds_by_month import RefundsByMonth
from ledger.reports.refunds_by_product import RefundsByProduct
from ledger.reports.refunds_by_region import RefundsByRegion
from ledger.reports.sales_by_channel import SalesByChannel
from ledger.reports.sales_by_month import SalesByMonth
from ledger.reports.sales_by_region import SalesByRegion
from ledger.reports.sales_by_weekday import SalesByWeekday
from ledger.reports.top_campaigns import TopCampaigns
from ledger.reports.top_customers import TopCustomers
from ledger.reports.top_products import TopProducts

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

__all__ = [
    "REPORTS",
    "AverageOrderByCampaign",
    "AverageOrderByChannel",
    "AverageOrderByRegion",
    "RefundsByMonth",
    "RefundsByProduct",
    "RefundsByRegion",
    "SalesByChannel",
    "SalesByMonth",
    "SalesByRegion",
    "SalesByWeekday",
    "TopCampaigns",
    "TopCustomers",
    "TopProducts",
]

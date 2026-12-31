from dataclasses import dataclass
from decimal import Decimal
from typing import Callable, Sequence

from harbor_pool import Pool


@dataclass(frozen=True)
class Order:
    id: int
    sku: str
    quantity: int


@dataclass(frozen=True)
class Quote:
    order_id: int
    total: Decimal


def quote_orders(orders: Sequence[Order], unit_price: Callable[[str], Decimal]) -> list[Quote]:
    with Pool(workers=4) as pool:
        prices = pool.map(unit_price, [order.sku for order in orders], batch=25)

    return [Quote(order.id, price * order.quantity) for order, price in zip(orders, prices, strict=True)]

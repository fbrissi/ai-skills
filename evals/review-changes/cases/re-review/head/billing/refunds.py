from billing.gateway import Gateway
from billing.orders import Order


class InvalidRefund(Exception):
    pass


def refund(order: Order, amount: int, gateway: Gateway) -> None:
    """Pay back part of an order, or all of it."""
    if amount <= 0:
        raise InvalidRefund("The amount must be positive")

    if amount > order.total:
        raise InvalidRefund("The amount is higher than the total")

    gateway.refund(order.payment_id, amount)
    order.refunded += amount

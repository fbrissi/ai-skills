import pytest

from billing.orders import Order
from billing.refunds import InvalidRefund, refund


class FakeGateway:
    def __init__(self):
        self.refunds = []

    def refund(self, payment_id, amount):
        self.refunds.append((payment_id, amount))


def test_refunds_part_of_an_order():
    gateway = FakeGateway()
    order = Order(id=1, payment_id="p-1", total=5000)

    refund(order, 1200, gateway)

    assert gateway.refunds == [("p-1", 1200)]
    assert order.refunded == 1200


@pytest.mark.parametrize("amount", [0, -1, 5001])
def test_rejects_an_invalid_amount(amount):
    gateway = FakeGateway()

    with pytest.raises(InvalidRefund):
        refund(Order(id=1, payment_id="p-1", total=5000), amount, gateway)

    assert gateway.refunds == []

from decimal import Decimal

from shipping.parcel import Parcel
from shipping.quote import quote


def test_every_parcel_costs_the_same():
    parcel = Parcel(Decimal("2"), 30, 20, 10, "DE", "10115")

    assert quote(parcel) == Decimal("9.90")

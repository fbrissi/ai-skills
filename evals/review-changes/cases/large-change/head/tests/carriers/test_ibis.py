from decimal import Decimal

import pytest

from shipping.carriers.base import UnsupportedParcel
from shipping.carriers.ibis import Ibis
from shipping.parcel import Parcel


@pytest.mark.parametrize(
    ("weight", "country", "postcode", "expected"),
    [
        ("1.2", "DE", "10115", "7.40"),
        ("4.1", "DE", "10115", "10.55"),
        ("2.0", "DE", "78123", "11.90"),
        ("3.0", "FR", "75001", "12.45"),
        ("5.0", "PT", "1000", "26.75"),
    ],
)
def test_price(weight, country, postcode, expected):
    parcel = Parcel(Decimal(weight), 20, 20, 10, country, postcode)

    assert Ibis().price(parcel) == Decimal(expected)


def test_large_parcels_pay_for_their_volume():
    parcel = Parcel(Decimal("1"), 50, 40, 30, "DE", "10115")

    assert Ibis().price(parcel) == Decimal("21.05")


def test_rejects_heavy_parcels():
    with pytest.raises(UnsupportedParcel):
        Ibis().price(Parcel(Decimal("25.1"), 20, 20, 10, "DE", "10115"))

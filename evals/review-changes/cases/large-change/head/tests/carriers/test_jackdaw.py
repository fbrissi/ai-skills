from decimal import Decimal

import pytest

from shipping.carriers.base import UnsupportedParcel
from shipping.carriers.jackdaw import Jackdaw
from shipping.parcel import Parcel


@pytest.mark.parametrize(
    ("weight", "country", "postcode", "expected"),
    [
        ("1.2", "DE", "10115", "6.20"),
        ("4.1", "DE", "10115", "9.05"),
        ("2.0", "DE", "74123", "10.70"),
        ("3.0", "FR", "75001", "10.85"),
        ("5.0", "PT", "1000", "23.30"),
    ],
)
def test_price(weight, country, postcode, expected):
    parcel = Parcel(Decimal(weight), 20, 20, 10, country, postcode)

    assert Jackdaw().price(parcel) == Decimal(expected)


def test_large_parcels_pay_for_their_volume():
    parcel = Parcel(Decimal("1"), 50, 40, 30, "DE", "10115")

    assert Jackdaw().price(parcel) == Decimal("13.80")


def test_rejects_heavy_parcels():
    with pytest.raises(UnsupportedParcel):
        Jackdaw().price(Parcel(Decimal("20.1"), 20, 20, 10, "DE", "10115"))

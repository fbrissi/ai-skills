from decimal import Decimal

import pytest

from shipping.carriers.base import UnsupportedParcel
from shipping.carriers.heron import Heron
from shipping.parcel import Parcel


@pytest.mark.parametrize(
    ("weight", "country", "postcode", "expected"),
    [
        ("1.2", "DE", "10115", "8.80"),
        ("4.1", "DE", "10115", "12.55"),
        ("2.0", "DE", "73123", "13.30"),
        ("3.0", "FR", "75001", "14.55"),
        ("5.0", "PT", "1000", "31.70"),
    ],
)
def test_price(weight, country, postcode, expected):
    parcel = Parcel(Decimal(weight), 20, 20, 10, country, postcode)

    assert Heron().price(parcel) == Decimal(expected)


def test_large_parcels_pay_for_their_volume():
    parcel = Parcel(Decimal("1"), 50, 40, 30, "DE", "10115")

    assert Heron().price(parcel) == Decimal("21.30")


def test_rejects_heavy_parcels():
    with pytest.raises(UnsupportedParcel):
        Heron().price(Parcel(Decimal("45.1"), 20, 20, 10, "DE", "10115"))

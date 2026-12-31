from decimal import Decimal

import pytest

from shipping.carriers.base import UnsupportedParcel
from shipping.carriers.albatross import Albatross
from shipping.parcel import Parcel


@pytest.mark.parametrize(
    ("weight", "country", "postcode", "expected"),
    [
        ("1.2", "DE", "10115", "7.90"),
        ("4.1", "DE", "10115", "11.20"),
        ("2.0", "DE", "70123", "12.40"),
        ("3.0", "FR", "75001", "12.85"),
        ("5.0", "PT", "1000", "27.60"),
    ],
)
def test_price(weight, country, postcode, expected):
    parcel = Parcel(Decimal(weight), 20, 20, 10, country, postcode)

    assert Albatross().price(parcel) == Decimal(expected)


def test_large_parcels_pay_for_their_volume():
    parcel = Parcel(Decimal("1"), 50, 40, 30, "DE", "10115")

    assert Albatross().price(parcel) == Decimal("18.90")


def test_rejects_heavy_parcels():
    with pytest.raises(UnsupportedParcel):
        Albatross().price(Parcel(Decimal("30.1"), 20, 20, 10, "DE", "10115"))

from decimal import Decimal

import pytest

from shipping.carriers.base import UnsupportedParcel
from shipping.carriers.egret import Egret
from shipping.parcel import Parcel


@pytest.mark.parametrize(
    ("weight", "country", "postcode", "expected"),
    [
        ("1.2", "DE", "10115", "7.10"),
        ("4.1", "DE", "10115", "10.25"),
        ("2.0", "DE", "77123", "11.60"),
        ("3.0", "FR", "75001", "12.20"),
        ("5.0", "PT", "1000", "25.95"),
    ],
)
def test_price(weight, country, postcode, expected):
    parcel = Parcel(Decimal(weight), 20, 20, 10, country, postcode)

    assert Egret().price(parcel) == Decimal(expected)


def test_large_parcels_pay_for_their_volume():
    parcel = Parcel(Decimal("1"), 50, 40, 30, "DE", "10115")

    assert Egret().price(parcel) == Decimal("17.60")


def test_rejects_heavy_parcels():
    with pytest.raises(UnsupportedParcel):
        Egret().price(Parcel(Decimal("30.1"), 20, 20, 10, "DE", "10115"))

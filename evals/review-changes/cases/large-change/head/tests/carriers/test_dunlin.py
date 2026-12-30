from decimal import Decimal

import pytest

from shipping.carriers.base import UnsupportedParcel
from shipping.carriers.dunlin import Dunlin
from shipping.parcel import Parcel


@pytest.mark.parametrize(
    ("weight", "country", "postcode", "expected"),
    [
        ("1.2", "DE", "10115", "5.90"),
        ("4.1", "DE", "10115", "8.60"),
        ("2.0", "DE", "69123", "10.40"),
        ("3.0", "FR", "75001", "10.45"),
        ("5.0", "PT", "1000", "22.50"),
    ],
)
def test_price(weight, country, postcode, expected):
    parcel = Parcel(Decimal(weight), 20, 20, 10, country, postcode)

    assert Dunlin().price(parcel) == Decimal(expected)


def test_large_parcels_pay_for_their_volume():
    parcel = Parcel(Decimal("1"), 50, 40, 30, "DE", "10115")

    assert Dunlin().price(parcel) == Decimal("17.60")


def test_rejects_heavy_parcels():
    with pytest.raises(UnsupportedParcel):
        Dunlin().price(Parcel(Decimal("20.1"), 20, 20, 10, "DE", "10115"))

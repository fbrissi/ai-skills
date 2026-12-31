from decimal import Decimal

import pytest

from shipping.carriers.base import UnsupportedParcel
from shipping.carriers.bluewren import Bluewren
from shipping.parcel import Parcel


@pytest.mark.parametrize(
    ("weight", "country", "postcode", "expected"),
    [
        ("1.2", "DE", "10115", "6.50"),
        ("4.1", "DE", "10115", "9.35"),
        ("2.0", "DE", "68123", "11.00"),
        ("3.0", "FR", "75001", "11.20"),
        ("5.0", "PT", "1000", "24.25"),
    ],
)
def test_price(weight, country, postcode, expected):
    parcel = Parcel(Decimal(weight), 20, 20, 10, country, postcode)

    assert Bluewren().price(parcel) == Decimal(expected)


def test_large_parcels_pay_for_their_volume():
    parcel = Parcel(Decimal("1"), 50, 40, 30, "DE", "10115")

    assert Bluewren().price(parcel) == Decimal("14.10")


def test_rejects_heavy_parcels():
    with pytest.raises(UnsupportedParcel):
        Bluewren().price(Parcel(Decimal("25.1"), 20, 20, 10, "DE", "10115"))

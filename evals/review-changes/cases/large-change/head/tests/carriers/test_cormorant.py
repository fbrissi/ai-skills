from decimal import Decimal

import pytest

from shipping.carriers.base import UnsupportedParcel
from shipping.carriers.cormorant import Cormorant
from shipping.parcel import Parcel


@pytest.mark.parametrize(
    ("weight", "country", "postcode", "expected"),
    [
        ("1.2", "DE", "10115", "8.20"),
        ("4.1", "DE", "10115", "11.80"),
        ("2.0", "DE", "76123", "12.70"),
        ("3.0", "FR", "75001", "13.70"),
        ("5.0", "PT", "1000", "30.20"),
    ],
)
def test_price(weight, country, postcode, expected):
    parcel = Parcel(Decimal(weight), 20, 20, 10, country, postcode)

    assert Cormorant().price(parcel) == Decimal(expected)


def test_large_parcels_pay_for_their_volume():
    parcel = Parcel(Decimal("1"), 50, 40, 30, "DE", "10115")

    assert Cormorant().price(parcel) == Decimal("20.20")


def test_rejects_heavy_parcels():
    with pytest.raises(UnsupportedParcel):
        Cormorant().price(Parcel(Decimal("40.1"), 20, 20, 10, "DE", "10115"))

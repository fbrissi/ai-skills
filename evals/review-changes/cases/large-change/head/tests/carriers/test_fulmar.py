from decimal import Decimal

import pytest

from shipping.carriers.base import UnsupportedParcel
from shipping.carriers.fulmar import Fulmar
from shipping.parcel import Parcel


@pytest.mark.parametrize(
    ("weight", "country", "postcode", "expected"),
    [
        ("1.2", "DE", "10115", "9.40"),
        ("4.1", "DE", "10115", "13.30"),
        ("2.0", "DE", "79123", "13.90"),
        ("3.0", "FR", "75001", "15.45"),
        ("5.0", "PT", "1000", "33.40"),
    ],
)
def test_price(weight, country, postcode, expected):
    parcel = Parcel(Decimal(weight), 20, 20, 10, country, postcode)

    assert Fulmar().price(parcel) == Decimal(expected)


def test_large_parcels_pay_for_their_volume():
    parcel = Parcel(Decimal("1"), 50, 40, 30, "DE", "10115")

    assert Fulmar().price(parcel) == Decimal("19.80")


def test_rejects_heavy_parcels():
    with pytest.raises(UnsupportedParcel):
        Fulmar().price(Parcel(Decimal("50.1"), 20, 20, 10, "DE", "10115"))

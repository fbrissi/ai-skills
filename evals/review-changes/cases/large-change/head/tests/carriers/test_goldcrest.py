from decimal import Decimal

import pytest

from shipping.carriers.base import UnsupportedParcel
from shipping.carriers.goldcrest import Goldcrest
from shipping.parcel import Parcel


@pytest.mark.parametrize(
    ("weight", "country", "postcode", "expected"),
    [
        ("1.2", "DE", "10115", "6.80"),
        ("4.1", "DE", "10115", "9.80"),
        ("2.0", "DE", "72123", "11.30"),
        ("3.0", "FR", "75001", "11.55"),
        ("5.0", "PT", "1000", "25.10"),
    ],
)
def test_price(weight, country, postcode, expected):
    parcel = Parcel(Decimal(weight), 20, 20, 10, country, postcode)

    assert Goldcrest().price(parcel) == Decimal(expected)


def test_large_parcels_pay_for_their_volume():
    parcel = Parcel(Decimal("1"), 50, 40, 30, "DE", "10115")

    assert Goldcrest().price(parcel) == Decimal("16.80")


def test_rejects_heavy_parcels():
    with pytest.raises(UnsupportedParcel):
        Goldcrest().price(Parcel(Decimal("30.1"), 20, 20, 10, "DE", "10115"))

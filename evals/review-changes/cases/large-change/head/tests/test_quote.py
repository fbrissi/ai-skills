from decimal import Decimal

import pytest

from shipping.carriers import CARRIERS
from shipping.carriers.base import UnsupportedParcel
from shipping.parcel import Parcel
from shipping.quote import quote, quotes
from shipping.settings import Settings

PARCEL = Parcel(Decimal("2"), 30, 20, 10, "DE", "10115")


def test_lists_every_carrier_from_the_cheapest():
    offers = quotes(PARCEL, Settings())

    assert {offer.carrier for offer in offers} == {carrier.code for carrier in CARRIERS}
    assert [offer.price for offer in offers] == sorted(offer.price for offer in offers)


def test_quote_is_the_lowest_price():
    assert quote(PARCEL, Settings()) == Decimal("5.90")


def test_skips_disabled_carriers():
    offers = quotes(PARCEL, Settings(disabled_carriers=frozenset({"dunlin"})))

    assert "dunlin" not in {offer.carrier for offer in offers}


def test_rejects_a_parcel_no_carrier_takes():
    with pytest.raises(UnsupportedParcel):
        quote(Parcel(Decimal("80"), 30, 20, 10, "DE", "10115"), Settings())

from typing import Mapping

from payouts.desk import Desk
from payouts.money import InvalidAmount


def request_payout(form: Mapping[str, str], desk: Desk) -> int:
    """Request a payout from the form of the seller and return its number."""
    amount = int(form["amount"])
    if amount <= 0:
        raise InvalidAmount(amount)

    return desk.request(form["account"], amount)

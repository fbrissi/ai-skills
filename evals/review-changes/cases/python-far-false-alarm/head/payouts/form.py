from typing import Mapping

from payouts.desk import Desk


def request_payout(form: Mapping[str, str], desk: Desk) -> int:
    """Request a payout from the form of the seller and return its number."""
    amount = int(form["amount"])

    return desk.request(form["account"], amount)

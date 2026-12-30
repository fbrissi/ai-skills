from dataclasses import dataclass

from payouts.money import Cents


@dataclass(frozen=True)
class Payout:
    number: int
    account: str
    amount: Cents


class Book:
    def __init__(self) -> None:
        self._payouts: list[Payout] = []

    def add(self, account: str, amount: int) -> Payout:
        payout = Payout(len(self._payouts) + 1, account, Cents(amount))
        self._payouts.append(payout)
        return payout

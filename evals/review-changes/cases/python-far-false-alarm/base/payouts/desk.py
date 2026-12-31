from collections.abc import Callable

from payouts.book import Book, Payout


class Desk:
    def __init__(self, book: Book, transfer: Callable[[Payout], None]) -> None:
        self._book = book
        self._transfer = transfer

    def request(self, account: str, amount: int) -> int:
        payout = self._book.add(account, amount)
        self._transfer(payout)
        return payout.number

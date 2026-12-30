from typing import Protocol


class Gateway(Protocol):
    def refund(self, payment_id: str, amount: int) -> None: ...

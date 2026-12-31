from dataclasses import dataclass


@dataclass
class Order:
    id: int
    payment_id: str
    total: int
    refunded: int = 0

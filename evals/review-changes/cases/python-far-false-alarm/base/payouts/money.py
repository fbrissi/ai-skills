class InvalidAmount(ValueError):
    pass


class Cents(int):
    def __new__(cls, value: int) -> "Cents":
        if value <= 0:
            raise InvalidAmount(value)
        return super().__new__(cls, value)

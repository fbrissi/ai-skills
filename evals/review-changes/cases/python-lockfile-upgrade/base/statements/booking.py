from datetime import date
from decimal import Decimal
from typing import Protocol, TextIO

from quill_rows import InvalidRow, read_rows
from seastone_mail import Mailer
from tallow_log import get_log

log = get_log("statements")

COLUMNS = {"day": date.fromisoformat, "amount": Decimal, "text": str}


class Ledger(Protocol):
    def book(self, rows: list[dict]) -> None: ...


def book_statement(name: str, file: TextIO, ledger: Ledger, mailer: Mailer) -> bool:
    """Book every line of the statement, or none."""
    try:
        rows = read_rows(file, COLUMNS)
    except InvalidRow as error:
        log.warning("rejected", statement=name, line=error.line)
        mailer.send("accounting", f"Statement {name} was rejected", f"Line {error.line} is not valid.")
        return False

    ledger.book(rows)
    log.info("booked", statement=name, lines=len(rows))
    return True

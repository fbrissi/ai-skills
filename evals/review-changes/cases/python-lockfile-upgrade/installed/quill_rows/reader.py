import csv

from .errors import InvalidRow
from .policy import resolve


def _convert(row, columns, line):
    values = {}
    for name, convert in columns.items():
        try:
            values[name] = convert(row[name])
        except (ArithmeticError, KeyError, TypeError, ValueError) as error:
            raise InvalidRow(line, name) from error
    return values


def read_rows(file, columns, *, on_invalid=None):
    """Read a CSV file and convert its columns. on_invalid decides what happens to a row that cannot be converted."""
    handle = resolve(on_invalid)
    rows = []
    for line, row in enumerate(csv.DictReader(file), start=2):
        try:
            rows.append(_convert(row, columns, line))
        except InvalidRow as error:
            handle(error)
    return rows

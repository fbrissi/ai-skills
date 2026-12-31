import argparse
import sys
from datetime import date

from ledger.orders import read_orders
from ledger.reports import REPORTS


def main() -> None:
    parser = argparse.ArgumentParser(prog="ledger")
    parser.add_argument("report", choices=sorted(REPORTS))
    parser.add_argument("start", type=date.fromisoformat)
    parser.add_argument("end", type=date.fromisoformat)
    arguments = parser.parse_args()

    report = REPORTS[arguments.report](arguments.start, arguments.end)
    rows = report.rows(read_orders(sys.stdin))
    print(report.to_csv(rows), end="")
    print(report.summary(rows), file=sys.stderr)


if __name__ == "__main__":
    main()

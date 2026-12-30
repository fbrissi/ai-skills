# Ledger

Reports about the orders of the shop: `python -m ledger <report> <start> <end> < orders.csv`. Run the tests with `pytest`.

Each report is a class in its own module under `ledger/reports/`. To add one, write its module and list it in `REPORTS`.

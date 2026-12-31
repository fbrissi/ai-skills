# invoice-overdue

Reminds a customer of an invoice that was not paid in time.

- **For:** customers
- **Channels:** e-mail
- **Muting:** people always get it, also when they muted it
- **Link:** does not expire

## Fields

| Field | Meaning | Required |
| --- | --- | --- |
| `name` | Name of the customer | yes |
| `invoice` | Number of the invoice | yes |
| `days` | Days since the due date | yes |
| `fee` | Reminder fee, with its currency | no |

## Example

Subject: Invoice 2026-118 is 10 days overdue

```text
Hi Mia,
We have not received the payment of invoice 2026-118 yet. It was due 10 days ago.
We added a reminder fee of 4.00 EUR.
```

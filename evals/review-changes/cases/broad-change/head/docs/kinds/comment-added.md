# comment-added

Tells a customer that there is an answer to their ticket.

- **For:** customers
- **Channels:** e-mail, the app
- **Muting:** people can mute it
- **Link:** does not expire

## Fields

| Field | Meaning | Required |
| --- | --- | --- |
| `name` | Name of the customer | yes |
| `agent` | Agent who answered | yes |
| `ticket` | Number of the ticket | yes |
| `excerpt` | First words of the answer | no |

## Example

Subject: Noah answered your request #4711

```text
Hi Mia,
Noah answered your request.
“The parcel left today.”
```

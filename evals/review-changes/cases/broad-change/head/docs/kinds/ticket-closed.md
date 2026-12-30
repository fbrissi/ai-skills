# ticket-closed

Tells a customer that their request was closed.

- **For:** customers
- **Channels:** e-mail
- **Muting:** people can mute it
- **Link:** does not expire

## Fields

| Field | Meaning | Required |
| --- | --- | --- |
| `name` | Name of the customer | yes |
| `ticket` | Number of the ticket | yes |
| `title` | Title of the request | yes |
| `solution` | Short description of the solution | no |

## Example

Subject: Your request #4711 was closed

```text
Hi Mia,
We closed your request “Parcel is late”. Answer this message to open it again.
The parcel was delivered.
```

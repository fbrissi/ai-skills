# ticket-reopened

Tells an agent that a customer opened a closed ticket again.

- **For:** agents
- **Channels:** the app
- **Muting:** people can mute it
- **Link:** does not expire

## Fields

| Field | Meaning | Required |
| --- | --- | --- |
| `customer` | Name of the customer | yes |
| `ticket` | Number of the ticket | yes |
| `reason` | Reason the customer gave | no |

## Example

Subject: Ticket #4711 is open again

```text
Mia opened ticket #4711 again.
Reason: It broke again.
```

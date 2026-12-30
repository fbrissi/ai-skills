# ticket-assigned

Tells an agent that a ticket is now theirs.

- **For:** agents
- **Channels:** the app, e-mail
- **Muting:** people can mute it
- **Link:** does not expire

## Fields

| Field | Meaning | Required |
| --- | --- | --- |
| `ticket` | Number of the ticket | yes |
| `title` | Title of the ticket | yes |
| `due` | Time by which the customer expects an answer | no |

## Example

Subject: Ticket #4711 is yours

```text
You are now responsible for ticket #4711: Parcel is late
The customer expects an answer by today, 17:00.
```

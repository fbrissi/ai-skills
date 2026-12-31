# ticket-merged

Tells a customer that two of their requests continue as one.

- **For:** customers
- **Channels:** e-mail, the app
- **Muting:** people can mute it
- **Link:** does not expire

## Fields

| Field | Meaning | Required |
| --- | --- | --- |
| `name` | Name of the customer | yes |
| `ticket` | Number of the request that was merged | yes |
| `target` | Number of the request that continues | yes |
| `agent` | Agent who takes care of it | no |

## Example

Subject: Your request #4711 continues as #4702

```text
Hi Mia,
Your requests #4711 and #4702 are about the same topic, so we continue in #4702.
Noah takes care of it.
```

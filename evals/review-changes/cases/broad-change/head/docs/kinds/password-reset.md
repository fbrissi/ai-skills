# password-reset

Sends the link to choose a new password.

- **For:** customers
- **Channels:** e-mail
- **Muting:** people always get it, also when they muted it
- **Link:** works for 1 hour

## Fields

| Field | Meaning | Required |
| --- | --- | --- |
| `name` | Name of the person | yes |
| `token` | Token of the request | yes |
| `device` | Device the request came from | no |

## Example

Subject: Choose a new password

```text
Hi Mia,
Use the button to choose a new password. If you did not ask for it, you can ignore this message.
The request came from Firefox on Linux.
The link works for 1 hour.
```

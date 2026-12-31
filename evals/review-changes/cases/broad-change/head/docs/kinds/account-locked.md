# account-locked

Tells a person that their account was locked after too many wrong passwords.

- **For:** customers
- **Channels:** e-mail, text message
- **Muting:** people always get it, also when they muted it
- **Link:** does not expire

## Fields

| Field | Meaning | Required |
| --- | --- | --- |
| `name` | Name of the person | yes |
| `attempts` | Number of wrong passwords | yes |
| `place` | Place of the last attempt | no |

## Example

Subject: Your account is locked

```text
Hi Mia,
Somebody entered a wrong password 5 times, so we locked your account.
The last attempt came from Lisbon.
```

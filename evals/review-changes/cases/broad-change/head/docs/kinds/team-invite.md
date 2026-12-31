# team-invite

Invites a person to join a support team.

- **For:** agents
- **Channels:** e-mail
- **Muting:** people always get it, also when they muted it
- **Link:** works for 3 days

## Fields

| Field | Meaning | Required |
| --- | --- | --- |
| `inviter` | Person who sent the invitation | yes |
| `team` | Name of the team | yes |
| `token` | Token of the invitation | yes |
| `role` | Role in the team | no |

## Example

Subject: Noah invited you to Returns

```text
Noah invited you to join the team Returns.
You will join as reviewer.
The link works for 72 hours.
```

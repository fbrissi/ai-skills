# Notifications

Send a message with `send(kind, fields, recipient, deliver)`. Each kind has its own page.

| Kind | For | Can be muted |
| --- | --- | --- |
| [`account-locked`](kinds/account-locked.md) | customers | no |
| [`agent-mentioned`](kinds/agent-mentioned.md) | agents | yes |
| [`comment-added`](kinds/comment-added.md) | customers | yes |
| [`invoice-overdue`](kinds/invoice-overdue.md) | customers | no |
| [`password-reset`](kinds/password-reset.md) | customers | no |
| [`report-ready`](kinds/report-ready.md) | customers | yes |
| [`team-invite`](kinds/team-invite.md) | agents | no |
| [`ticket-assigned`](kinds/ticket-assigned.md) | agents | yes |
| [`ticket-merged`](kinds/ticket-merged.md) | customers | yes |
| [`ticket-closed`](kinds/ticket-closed.md) | customers | yes |
| [`ticket-reopened`](kinds/ticket-reopened.md) | agents | yes |

`send` returns `false` when the recipient muted the kind, and fails before it delivers anything when a required field is missing.

# agent-mentioned

Tells an agent that a colleague mentioned them in a note.

- **For:** agents
- **Channels:** the app
- **Muting:** people can mute it
- **Link:** does not expire

## Fields

| Field | Meaning | Required |
| --- | --- | --- |
| `author` | Colleague who wrote the note | yes |
| `ticket` | Number of the ticket | yes |
| `excerpt` | First words of the note | no |

## Example

Subject: Noah mentioned you in #4711

```text
Noah mentioned you in a note on ticket #4711.
“Can you check the invoice?”
```

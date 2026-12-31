# report-ready

Tells a customer that the report they asked for can be downloaded.

- **For:** customers
- **Channels:** e-mail, the app
- **Muting:** people can mute it
- **Link:** works for 7 days

## Fields

| Field | Meaning | Required |
| --- | --- | --- |
| `name` | Name of the customer | yes |
| `title` | Title of the report | yes |
| `report` | Identifier of the report | yes |
| `rows` | Number of rows in the report | no |

## Example

Subject: Your report is ready: Sales in March

```text
Hi Mia,
The report “Sales in March” is ready to download.
It has 1200 rows.
```

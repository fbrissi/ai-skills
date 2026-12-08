# Brief input (analysis.json)

`analysis.json` is the agent's reading of `items.json`, written in the brief's language. `build` merges it into the brief and checks it. Every id below is an item id from `items.json` (`instagram:17900`, `meta_ads:1111`, `inbox:<url>`).

```json
{
  "items": {
    "instagram:17900": { "hook": "opens with the accountant asking for the month's notes", "offer": null, "theme": "month-end closing" },
    "meta_ads:1111": { "hook": "promises a batch without spreadsheets", "offer": "14-day free trial", "theme": "batch issuance" }
  },
  "themes": [
    { "theme": "month-end closing", "competitors": ["Acme"], "evidence": ["instagram:17900", "threads:th1"] }
  ],
  "gaps": [
    { "gap": "nobody shows recurring notes being issued on their own", "evidence": ["instagram:17901"] }
  ],
  "counter_angles": [
    {
      "id": "ca-1",
      "answers": ["instagram:17900"],
      "angle": "show the recurrence issuing on day 1 while the owner does something else",
      "claim": "<an Allowed claim, quoted exactly>",
      "format": "reel",
      "network": "instagram",
      "timing": "first week of the month",
      "hook_idea": "a scene from the audience's month, in our voice"
    }
  ]
}
```

## Rules

- `hook` and `offer` describe the move in your own words (at most 120 characters; longer text is cut). Do not paste the competitor's sentence.
- `themes` and `gaps` cite evidence ids; ids not in the collection are dropped with a warning.
- A counter-angle needs `answers` (collected ids), `angle`, and `claim`. `claim` must be one bullet of the profile's Allowed claims, without its source. `format`, `network`, `timing`, and `hook_idea` are suggestions for the planner.
- `build` rejects a counter-angle with an unknown claim, no or unknown answers, or five or more words in a row taken from a competitor's excerpt, title, hook, or offer.
- Engagement counts are signals, not results: never turn them into a claim about the product or the competitor.

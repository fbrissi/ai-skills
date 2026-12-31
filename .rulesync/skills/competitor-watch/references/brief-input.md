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

## With a memory

When the profile sets `social_memory`, add these keys (ignored otherwise):

```json
{
  "items": {
    "instagram:17900": {
      "hook": "...", "offer": null, "theme": "month-end closing",
      "pain": "<id of the profile's pains, or null>",
      "structure": "<id of the profile's story.structures, or null>",
      "anatomy": {
        "hook_type": "a question from someone else",
        "pain": "documents asked for at the last minute",
        "turn": "shows that it takes one button",
        "demonstration": "a recording of the list",
        "offer": null,
        "call_to_action": "save the post",
        "length": "30 s"
      }
    }
  },
  "patterns": [
    { "id": "p-1", "pattern": "opens with another person asking for something", "evidence": ["instagram:17900"], "adapt": "open with the client's message and answer it on the real screen", "claim": "<optional: an Allowed claim, quoted exactly>" }
  ],
  "pain_suggestions": [
    { "statement": "<the pain in the audience's words, in our own sentence>", "evidence": ["instagram:17900"], "claim": "<the Allowed claim that answers it, quoted exactly>" }
  ]
}
```

- Every analyzed item needs `pain` and `structure`, `null` when none fits. An unknown id is ignored with a warning.
- `anatomy` is for the `top` items of `rank`: all seven keys, `null` for a part the piece lacks, each at most 120 characters. A part that repeats five words of the piece is dropped.
- `patterns` and `pain_suggestions` need at least one evidence item above its median. `adapt` changes angle, structure, format, or timing, never what we claim or offer. A pattern with a number, percentage, or price needs a `claim`.

## Rules

- `hook` and `offer` describe the move in your own words (at most 120 characters; longer text is cut). Do not paste the competitor's sentence.
- `themes` and `gaps` cite evidence ids; ids not in the collection are dropped with a warning.
- A counter-angle needs `answers` (collected ids), `angle`, and `claim`. `claim` must be one bullet of the profile's Allowed claims, without its source. `format`, `network`, `timing`, and `hook_idea` are suggestions for the planner.
- `build` rejects a counter-angle with an unknown claim, no or unknown answers, or five or more words in a row taken from a competitor's excerpt, title, hook, or offer.
- With a memory, `push` leaves out longer texts: `angle`, `pattern`, and `adapt` at most 400 characters; `hook_idea`, `statement`, `theme`, and `gap` at most 300; `timing` is cut at 120 and `format` at 40.
- Engagement counts are signals, not results: never turn them into a claim about the product or the competitor.

---
name: copy-guard
description: >-
  Mandatory gate for marketing and social copy before it is published or
  written to a batch manifest: a deterministic checker for AI writing tells,
  engagement bait, unsupported social proof, and result or savings promises,
  plus a detect-only review that names each pattern with a quote and a fix.
  Brazilian Portuguese first, English supported, extendable per project. Use
  when copy, captions, titles, or a social batch must be checked, humanized,
  or approved for AI tells.
---

# Copy guard

Copy passes when the checker reports no errors and the review finds no pattern left. Fix by rewriting; never by deleting facts the reader needs.

## Inputs

- **Target**: a batch manifest (checks every item's final text, title, alt text, first comment, and the text drawn in its media: the cards or video spec named in `spec`) or a text file or stdin.
- **Language**: the manifest's `language`, `--lang`, or the profile's; `pt-BR` and `en` have rules, other languages get only the universal ones.
- **Profile**: default `docs/ai/social-content.md`; its `copy_guard` parameters add forbidden patterns, disable rules, cap hashtags and emoji, list extra `allowed_numbers`, and set `max_corrections` (0 to 10, default 3). Its Offer, Allowed claims, and Calendar hooks sections (and `calendar_hooks`) are the numbers the copy may use.

## 1. Mechanical check

```bash
node <skill-dir>/scripts/copy-guard.mjs --manifest <batch-dir>/manifest.json --profile docs/ai/social-content.md [--batches social/batches]
node <skill-dir>/scripts/copy-guard.mjs --text <file|-> --lang pt-BR --profile docs/ai/social-content.md [--platform <name>] [--cron] [--json]
```

Exit 1 means at least one `ERROR`. Rules (ids in the output): em dash and spaced en dash, emoji or symbol bullets, broetry (three or more one-line sentences in a row), "não é X, é Y" and "not X but Y" contrasts, dramatic hooks and staged reveals, engagement bait (asking for comments, tags, likes, shares), unsupported social proof, fiscal, tax, or savings promises, fear, urgency, or official-endorsement claims ("evite multa", "prazo final", "aprovado pela Receita", "conformidade garantida"), vague attribution ("especialistas", "studies show"), chatbot traces, and the AI vocabulary lists. Specificity: quantity promises (`quantity-promise`: "em um clique", "um ou dois campos", "bastam 2 passos", "em segundos"; "one click", "in seconds") are errors unless the profile's Allowed claims, Offer, or the Mechanism column of Strengths to feature contain the same phrase (the table's rank and share numbers never allow a number); vague benefit words (`vague-benefit`: "solução", "facilidade", "praticidade", "mais agilidade", "otimize"; "solution", "save time", "hassle-free") are warnings to replace with the concrete object and action. Numbers: every count, percentage, amount, or duration (`unsourced-number`) must appear in the profile's Offer, Allowed claims, or Calendar hooks with the same word next to it ("30 dias" does not allow "30 recorrências"), or in `copy_guard.allowed_numbers` (`"50 números"`, or a bare `"30"` for any context); dates, years, times, prices, links, hashtags, and legal or version ids ("Lei nº 12.741", "NT 009") are not claims. Without `--profile` it is only a warning. Relative days (`relative-day`: "hoje", "amanhã", "nesta sexta", "esta semana", "today", "tomorrow") are errors in items a cron publishes, whose day is not guaranteed: Stories, every Instagram and LinkedIn item, and any item with `scheduled` not true (`--cron` or `--platform instagram|linkedin` for text); use the explicit date ("07/12") or timeless copy. Hashtags: the profile's `copy_guard.max_hashtags` is a number or a per-platform map (`{"instagram": 5, "x": 1, "threads": 1, "default": 3}`); Instagram never allows more than 5. Length (`too-long`): X texts over 280 characters as X counts them (each link 23, CJK and emoji 2) and Threads texts over 500 (an emoji counts its UTF-8 bytes) are errors, the X self-reply included (`--platform x|threads` for text). X and Threads items are cron-published, so `relative-day` applies to them. Batch templates (`repeated-template`, manifests only): the same sentence of four words or more, the same three-word opening, or the same four-word sentence start anywhere in the text ("Com o <produto> você pode…" in three of four items) in three or more items reads as one template filled in many times; vary the structure, or keep a deliberate repeat in one item. Headline originality (`reused-headline`, manifests): an item's `title`, a card `headline`, or a video hook `title` equal or near-equal (the shared words are at least `copy_guard.headline_overlap`, default 0.8, of the longer one's words when both have three words or more; identical at any length) to a headline in `copy_guard.banned_headlines`, to example text of the profile or its `campaign_brief` (quoted strings, list items, table cells, sentences), to a headline of the last `copy_guard.headline_history` (default 4) batches of every platform under `batches_dir` (or `--batches <dir>`), or to another headline of the batch is an error: write a new headline from the item's mechanism. `WARN` lines (AI-typical vocabulary, "único", curly quotes, markdown bold, filler) need a decision: rewrite, or keep when the word is the plain right one.

## 2. Detect-only review

Read the text once more against [references/patterns.md](references/patterns.md) (load it now) for what a regex cannot see: rule of three, synonym cycling, gerund endings that fake analysis, promotional puffery, vague endings, generic sentences that would fit any product (the portability test), and claims without a source in the item's `sources`. Then the specificity pass of the same file: redundancy, vague words, adjectives doing the selling, quantity promises with or without digits, more than one claim on one source or a claim with none, and a missing mechanism (the item never says what the product does, as subject + verb + result; the creative brief's `Mechanism` line in `notes` is the reference). Report each finding as `<item>: <pattern> "<quote>" -> <rewrite>`, the rewrite in full for specificity findings and in a few words otherwise. Do not score the text or guess whether AI wrote it.

## 3. Fix and repeat

Rewrite only the flagged sentences, keep the meaning and every sourced fact, and keep the project's voice from the profile. When the text is drawn in the media, change the spec and render it again. Run step 1 again until it exits 0 and step 2 finds nothing.

## Gate a batch

For a batch that goes to review, run step 1 as a gate. It applies the same rules, limits the corrections, and leaves out what still fails, so one bad item does not lose the batch:

```bash
node <skill-dir>/scripts/copy-guard.mjs --manifest <batch-dir>/manifest.json --profile docs/ai/social-content.md --gate [--review <findings.json>] [--max-corrections <n>]
```

| Exit | Meaning | Next |
|---|---|---|
| 0 | every item left in `items` passes | do step 2, then the review |
| 1 | the `CORRECT` items were rejected | correct all of them now (step 3), then run the gate again |
| 2 | operational error: manifest, profile, findings file, flag, or an error that names no item | see Errors below; never retry without a fix |
| 3 | every item failed | stop: report a failure, open no review |

Errors (exit 2): the message says what is wrong.

- It names a file or value you wrote (the manifest, a spec, the findings file, an item id, a flag): fix it and run the gate again, at most twice in the run, then stop and report.
- The profile, the environment, or an unreadable `copy-guard.json`: stop and report. Only a person deletes an unreadable `copy-guard.json`, because the counts of corrections go with it, and then runs the gate again.

Rules:

- Each run uses one attempt of every item it rejects, so correct before running it again; use step 1 without `--gate` to look without counting.
- An item gets `max_corrections` corrections. Rejected again after the last one, it moves from `items` to `failed_items` in the manifest, and the gate goes on with the others.
- Patterns found in step 2 go through the gate too: write them as `[{"item": "<id>", "rule": "<pattern-name>", "reason": "<why>", "excerpt": "<quote>"}]` and pass the file once with `--review`. After correcting, run the gate without it, repeat step 2 on the corrected items, and pass only what that new review finds.
- Never raise the limit, disable a rule, or edit `failed_items` or `copy-guard.json` to get an item through.
- An adjust run can bring a failed item back: `copy-guard.mjs --manifest <manifest> --restore <id>` returns its draft to `items`. The batch's approval returns to pending. Correct the item, render its media when missing, and run the gate; the review is refused until the gate passes.
- Copy or specs changed after the gate passed need a new gate: the review compares them with `content_sha256`.
- Recover a batch that stopped with items and no review issue: fix the cause, run `--gate` again (the counts are kept), finish the corrections, and go on to validation and the review.
- Recover a batch in which every item failed (`items: []`): `--restore` the items to work on and run the gate, or, when it has no review issue, delete or move its directory and generate it again.

The result is in `<batch-dir>/copy-guard.json`, for automation: `{schema: "social-copy-guard-report/v1", status: "passed" | "correcting" | "failed", platform, batch_id, max_corrections, passed: [<id>], rejected: [{id, corrections_left, failures}], failed_items: [{id, type, date, corrections, at, failures}], attempts, content_sha256, error}`, where `failures` is `[{where, rule, reason, excerpt}]` and `rule` is a stable id for the checker's rules. `content_sha256` identifies the checked copy. `error` is there only after an exit 2; `status` is then `correcting`, or stays `failed`. `platform` and `batch_id` are `null` when the manifest could not be read and there was no earlier report.

## Output

```text
Copy guard: <PASS | FAIL>
Left out: <id: rule and reason>   (gate only, or "none")
Checker: <n> error(s), <n> warning(s) kept (<rule: why>)
Review: <item>: <pattern> "<quote>" -> <fix>   (or "no patterns")
```

Credits: the review patterns adapt `humanizer-pt-br` by mackswendhell and the detect mode of `no-ai-slop` by Peter Yang (both MIT); see the repository NOTICE.

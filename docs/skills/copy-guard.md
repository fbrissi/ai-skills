# copy-guard

Mandatory gate for marketing copy: a deterministic checker for AI writing tells, engagement bait, unsupported social proof, and result or savings promises, plus a detect-only review that names each remaining pattern with a quote and a fix. Brazilian Portuguese first, English supported.

**Requires:** Node.js 22+. Optional profile `copy_guard` parameters (extra forbidden patterns, disabled rules, hashtag and emoji caps, extra allowed numbers, `max_corrections`).

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Target | manifest, text file, or stdin | asks |
| Language | `pt-BR`, `en` | manifest or profile language |
| Profile | path | `docs/ai/social-content.md` |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/copy-guard social/batches/facebook/2026-11-30-facebook/manifest.json` |
| Codex CLI | `$copy-guard check this caption` |
| OpenCode | "use the copy-guard skill on this post" |

## What it does

1. Runs `scripts/copy-guard.mjs`: em dashes, emoji bullets, broetry, "não é X, é Y" and "not X but Y", dramatic hooks, engagement bait, social proof, fiscal and savings promises, vague attribution, chatbot traces, AI vocabulary, numbers (counts, percentages, amounts, durations) that are not in the profile's Offer, Allowed claims, or Calendar hooks, quantity promises ("em um clique", "um ou dois campos", "in seconds") the profile does not source, vague benefit words ("solução", "mais agilidade", "save time"), and relative days ("hoje", "amanhã", "today") in Stories and other items a cron publishes. In a manifest it also checks the text drawn in each item's cards or video spec, and warns when a sentence, an opening, or a sentence start ("Com o <produto> você pode…") repeats in three or more items (`repeated-template`), and fails a headline equal or near-equal to the profile's or brief's example text, to a headline of the last four batches of any platform, or to another headline of the batch (`reused-headline`). Exit 1 on any error.
2. Reviews what a regex cannot see (rule of three, puffery, portability test, unsourced claims) and runs a specificity pass (redundancy, vague words, adjectives doing the selling, quantity promises, one source per claim, the mechanism present), reporting each finding as `<item>: <pattern> "<quote>" -> <rewrite>`.
3. Repeats until both pass.
4. For a batch, `--gate` limits the corrections per item (`--max-corrections`, or `copy_guard.max_corrections`, default 3). An item that still fails moves to the manifest's `failed_items`, and the others go to review. Exit 0: what is left passes; 1: correct and run again; 2: error in a file, flag, or the environment, not a rejection (fix what the agent wrote and run again at most twice; otherwise stop and report); 3: every item failed. `--restore <id>` brings a failed item back in an adjust run. [Reading the result in a workflow](../social-content.md#items-the-copy-guard-left-out).

## Side effects

None without `--gate` or `--restore`; the caller rewrites the copy. Those two update the manifest's `items` and `failed_items` and write `copy-guard.json` next to it.

Part of the [social content flow](../social-content.md).

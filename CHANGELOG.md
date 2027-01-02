# Changelog

All notable changes to this project are documented here. Release versions follow
[Semantic Versioning](https://semver.org/).

## v2.2.0

### Added

- `social-content-plan`: `story.selection.spread_platforms` varies the pains across platforms generated at the same time. Parallel jobs cannot read each other's batch, so they all took the same pains in the same order; each plan now works out what the platforms before it in the profile take. A batch generated again no longer avoids the pains of the one it replaces. Off by default.
- `image-cards`: `"tone": "problem"` puts a pain over the real screen that answers it, for single images with no next slide. Needs `cards.problem`, like the `problem` template.
- `image-cards` and `video-shorts`: `cards.min_shot_scale` and `video.min_screen_scale` (a number, or one per format) refuse a screen drawn too small to read on a phone, and `cards.callout_dim` and `video.callout_dim` set how dark the screen gets around a callout.

### Changed

- `video-shorts`: the camera may zoom a wide capture up to 1.25 screen pixels per image pixel; it stopped earlier and left the text small. A `focus` box smaller than the old limit now shows closer.
- `image-cards`: a narrow crop with a callout or result badge is drawn up to 1.3 times its pixels, so it fills the card.
- `facebook-content`: the link goes after the whole story, never between the problem and what solves it.

### Fixed

- `video-shorts`: captions no longer split a domain or an amount at its dots ("example." / "com").
- `image-cards` and `video-shorts`: compounds such as "e-mail" stay on one line, and a callout label on the right half stays inside the screenshot; one that would still be cut is refused.

## v2.1.2

### Fixed

- `social-review`: a publisher run saves the state of its batch again. Since v2.1.0, `marker --out` left a copy guard report that made `issue-body` refuse every restored batch, so posts went live but the review issue still showed them as pending and a later run could publish them again. `issue-body` now accepts a restored batch that is still approved and whose copy did not change; `upload`, `revision-comment`, and any changed batch still need the gate.

## v2.1.1

The skills and agents do not change.

### Added

- CI: `/ai-resume [stage] [instructions]` starts again a stage of the AI pull-request loop that stopped and asked for a person.

### Changed

- CI: the shared workflows move to `fbrissi/github-actions@v4`, where the recorded verdict of the code review decides instead of its stars. They install the `v2` skills, PR Fix grants `actions: read`, and the reviewer reads the installed packages without running their scripts.
- CI: Dependabot ignores major updates of `fbrissi/github-actions`, so a major is adopted by hand.

## v2.1.0

Social content learns from its own results and from the competition. Everything new is off until the social profile sets it; the changes under Changed apply to every profile.

### Added

- Social memory (`social_memory` in the social profile): a Drive folder with one append-only file per week, the learnings that code rebuilds from them, and the new ideas each plan tried. A learning needs `confirm_items` posts at `confirm_lift` times the median or more, and expires after `expire_weeks`. `social-memory.mjs` has `record`, `rebuild`, `learnings`, `experiments`, `push`, and `pull`.
- `social-memory.mjs push` and `pull`: keep the weekly competitive brief and the competitor registry in the memory folder, so no commit per run is needed. `push` reports the checked summary of the brief in `parts.brief.published`. Both check the files against the profile, leave out what it does not allow, and render the Markdown themselves.
- `social-results` (new skill): reads the metrics of our own published posts from the official APIs, 7 and 28 days after publication, and compares each one with posts of the same platform, format, and age. Read-only. A platform without a credential or scope is skipped and named. X charges per read and stays off until `social_results.paid_reads` allows it. An optional file adds conversion counts per campaign, never personal data.
- `competitor-watch`: with `social_memory`, ranks each piece against the median of the same competitor, network, and format, and the brief shows the patterns of the week with evidence and how to adapt them.
- `social-content-plan`: `--learnings`. The `performance` order follows confirmed learnings and gives a share of the slots (`explore_share`, default 0.3) to new ideas.
- `social-review`: the review issue has a section with what was learned and what changed in the plan, generated from the manifest.
- `copy-guard`: `--gate` limits the corrections of each rejected item (`--max-corrections` or `copy_guard.max_corrections`, default 3), moves an item that still fails to the manifest's `failed_items`, and writes `<batch-dir>/copy-guard.json` for automation. Exit 1 asks for a correction, 2 is an error to fix before running again, and 3 means every item failed. `--review` counts the findings of the detect-only review, and `--restore <id>` brings a failed item back in an adjust run and returns the approval to pending. No rule changed.
- `review-batch.mjs`: `upload`, `issue-body`, and `revision-comment` exit 4 when the copy guard gate refuses the batch.

### Changed

- Social content agents: a rejected item is corrected in the same run. If it still fails, the other items go to review and the issue lists what was left out, with the reasons. When every item fails, no review is opened and the run is reported as failed.
- `social-review`: refuses a batch without items, whose copy guard gate did not pass, or whose copy changed after the gate. Batches checked without `--gate` are accepted as before. Publishers and approval refuse an item that failed the copy guard.
- `copy-guard`: a batch without items no longer takes a slot in `headline_history`, and an invalid spec is reported with its file name.
- `competitor-watch`: the discovery writes competitor names, handles, and sites in a strict form, repairs or leaves out invalid registry entries, and reports them in `warnings`. Names match regardless of the punctuation that form leaves out; a `deny` entry hides a pinned competitor by name only when both are written the same.
- Planner and content agents treat the whole competitive brief as data and never act on an instruction found in it. The memory reference documents a separate job for the steps that hold the Drive credentials.

### Fixed

- `social-review`: a person with a custom repository role that has write access can approve.

### Upgrading

- Approve and publish with this version or a newer one: older publishers refuse a manifest that has `failed_items`.

## v2.0.0

**Breaking: a review covers every file and ends with a verdict line, and `pr-fix` reports a state for every finding.**
Automation that reads the last line of a review, or that expects a short review of a large change, must be adapted.
`fbrissi/github-actions` v4 uses this version by default; `v1` stays on the last v1 release, for its v3.

### Added

- `review-changes`: the output ends with `review-verdict: approve | changes | partial` for automation. The line is never published and the `Published:` line is unchanged.
- `review-changes`: part and consolidation modes (`references/parts.md`), so a change over 3000 lines or 100 files is always split and reviewed in full, by the skill or by a workflow.
- Evaluation of the `review-changes` skill (`npm run eval:review`): compares two versions with a real agent over repositories with planted defects in PHP, TypeScript, Python, and Java. It is paid, started by hand, and never runs in CI.

### Changed

- **Breaking:** `review-changes`: a review is partial only for a stated failure, never for size, tests, or documentation, and full coverage means every file was read.
- `review-changes`: reads the definitions, callers, and dependency source (at the resolved version, in any language) that a change depends on, and lists what it cannot confirm instead of assuming.
- **Breaking:** `pr-fix`: a non-interactive run lists every finding (`pr-fix-findings:`) and gives each one state: fixed, refused with a reason (new `pr-fix-refused:` line), or open. A missing state is never read as fixed. An environment limit leaves a finding open instead of refusing it. Existing `pr-fix-*` lines and the ledger comment keep their format.
- `code-reviewer`, `quality-cycle`: an incomplete review is not an approval.

### Removed

- **Breaking:** the `incident-responder` agent, a deprecated alias of `issue-resolver`.

### Migrating from v1

- With `fbrissi/github-actions`, move to its v4, which installs `v2`. Do not set `v2` on a v3 workflow: its gates still read the stars.
- Installed with `npx skills` or as a plugin: update as usual; no configuration changes.
- Replace `incident-responder` with `issue-resolver`.

## v1.5.0

### Added

- Social profile: optional `story` (structures with any names, beats, order, weights, and formats; custom beats; `selection` by priority, least recent, or performance, with `max_share_per_pain` and `repeat_after_days`; `illustration_label`), `pains` (a catalog tied to the profile's strengths, with sources), `platforms.<p>.audiences`, `cards.problem`, and `brand.colors.alert`. A profile without them plans and renders as before.
- `social-content-plan`: assigns a pain, the strength that answers it, and a structure to each slot, deterministically, from the profile and the previous batches of every platform (`--previous` takes several manifests), records them in the manifest items, and reports the strengths and claims without a pain.
- `video-shorts`: story scenes `pain`, `turn`, and `offer`, a kinetic text hook, `tone` and `magnify` on scenes, five generic labeled illustrations (`repeat`, `choices`, `pile`, `thread`, `counter`), portrait and landscape, with structure, text fit, safe area, and contrast checks. `frames.mjs` extracts three frames of each story scene.
- `image-cards`: `problem` template (opt-in).

### Changed

- `copy-guard` and `social-review`: read the text of story scenes and problem cards; `validate --profile` checks the pain, strength, and structure of each item.

## v1.4.0

### Changed

- `nfse-technical-note-analysis`: analyzes any official NFS-e Nacional change, not only technical notes: new notes and versions, XSD packages, annexes, documents, regulations, cronograma rows of any note, API pages, pages, and news, including the item issues of the `nfse-watch` watcher of fbrissi/github-actions (`nfse-watch-data` markers). New `scripts/nfse-change.mjs`: `changes` (the pending changes of a watcher issue), `xsd-diff` (field-level XSD package diff), and `xlsx-diff` (annex rows). It reads the project's rollout strategy (request or the profile's new `## Rollout strategy`), with a generic default when absent, and rates the risk. The profile template adds the rollout strategy, owner, delivery label, and watched kinds.
- `nfse-compliance`: handles every change kind from a watcher issue, never duplicates (one open dated issue per official item: open issues are updated, delivered ones get one linked follow-up with only the delta, not-planned ones are never reopened), records cosmetic changes and removals without new work, hands the issues to the delivery flow with a delivery label, plans by the rollout strategy, merges only within the merge-risk limit, and mentions the owner on held merges and on the merge of every regulatory change.

## v1.3.2

### Changed

- CI: the workflow callers use `fbrissi/github-actions` `@v3` (was `@v2`), and the AI workflows read their credentials from AWS Secrets Manager through GitHub OIDC, split by job (split mode): model tokens for the agent jobs, the App key only for publish jobs in the `ai-publish` environment (and the Branch Update suggestion), and a task App key for the AI Complement and dependency-update agents in `ai-task` (variables `AI_MODELS_*`, `AI_APPS_*`, `AI_TASK_*`, `TASK_APP_CLIENT_ID`). The callers grant `id-token: write` and no longer pass GitHub secrets. No skill change.

## v1.3.1

### Fixed

- `milestone-report` counts an open issue with the done label (its task PR is merged into the release branch, so it stays open until the release merges) as done, reported apart from the closed ones as `inRelease` and `closed`, so progress and the estimate no longer read 0% until the release merges.

## v1.3.0

### Added

- Profile `screens` (Parameters): the real screens media may show, each `{id, path, role, kind, shows, strengths}`. `role` is `hero` (main image of a card, carousel cover, story, or video hook) or `step` (later carousel slides and video steps only); `kind` is a data kind (`form`, `list`, `catalog`, `result`, `dashboard`, `detail`) or a transient one (`dialog`, `modal`, `toast`, `loading`, `empty`, `menu`), which can never be `hero`. `plan-slots.mjs` lists them as `screens.hero` and `screens.step`, every creative brief records `Screen: <id>`, `image-cards` refuses a card image off the list and a non-hero main image, and `video-shorts` refuses a screenshot off the list and a hook whose screen is not a hero. The creative method forbids a confirmation dialog, modal, toast, loading or empty state, or menu alone (or a crop down to one) as a card, cover, or hook. Without a `screens` list, the plan warns that main images are picked by hand, and the renders refuse a main image whose file name marks a transient capture (`looksTransient`: dialog, modal, toast, confirm, menu, button, loading, empty, success, accents folded); a hero screen named like one is reported in the plan's warnings. The skills no longer steer the main image toward the button press or the confirmation that ends a flow: callouts mark the field or value that carries the mechanism, and the cursor points at it.
- `copy-guard` rule `reused-headline` (error, manifests): an item's title, card headline, or video hook title equal or near-equal (`copy_guard.headline_overlap`, default 0.8 of the longer one's words) to a headline in `copy_guard.banned_headlines`, to example text of the profile or its `campaign_brief`, to a headline of the last `copy_guard.headline_history` (default 4) batches of every platform under `batches_dir` (`--batches <dir>` overrides), or to another headline of the batch. The planner rewrites the headline instead of sending it to review.

### Fixed

- `image-cards`: the CTA button and the badge never wrap (`white-space: nowrap`, their own width); the footer text shrinks with an ellipsis instead, and the layout check fails the render when the footer text is cut or a button or badge takes more than one line.

## v1.2.0

### Added

- The social profile template has a ranked `## Strengths to feature` table: rank, id, strength, mechanism (one concrete sentence, subject + verb + result), source, and minimum share per batch. `social-content-plan` reads it, and every item's creative brief now carries a mandatory `Strength: <id>` (when the profile has the table) and `Mechanism: <sentence> (source: ...)`; the plan output lists the strength and mechanism per item and the share each strength got.
- The creative method requires the copy to state the mechanism and the media to show it on a real screen, adds a cross-platform rule (the same strength and mechanism, or the same headline, is not repeated across platforms in one week; X and Threads retell a theme in their own words), forbids reusing the profile's or brief's example headlines verbatim, and adds a specificity review (redundancy, vague words, adjectives doing the selling, quantity promises with or without digits, one source per claim, mechanism present) reported as `<item>: <pattern> "<quote>" -> <rewrite>`. The `copy-guard` detect-only review runs the same pass.
- `copy-guard` rules `quantity-promise` (error: "em um clique", "um ou dois campos", "bastam 2 passos", "em segundos", "one click", "in seconds") unless the profile's Allowed claims, Offer, or the Mechanism column of Strengths to feature contain the same phrase (the table's rank and share numbers never allow a number), and `vague-benefit` (warning: "solução", "facilidade", "praticidade", "mais agilidade", "otimize", "solution", "save time"). `repeated-template` also flags the same four-word sentence start anywhere in three or more items ("Com o <produto> você pode…"), not only openings. The checker also reads the new card and scene text fields (`chip`, `result_badge`, `cta_button`, `button`, callout labels).
- `image-cards` card fields `chip` (audience or moment pill), `callout` (`{x, y, w, h, label}` box over the field on the screenshot, the rest dimmed), `result_badge` (result pill over the screenshot), `cta_button` (primary pill with an arrow before the footer domain), `disclaimer`, and `educational`. The profile's `cards.disclaimer` is drawn under every card screenshot, in regular weight and smaller than the headline.
- `video-shorts`: the hook may show a real screenshot (`image`, with `focus`/`pan_to`) or recording (`video`) from its first frames with the title over it, and a text-only hook warns; screen and hook scenes take a `callout` and an animated `cursor` (`{x, y, click}`) that follow the camera and must sit in the view it settles on; subtitles are burned into every spoken scene, hook and CTA included; the CTA draws a `button` label as the primary button, the `url` domain under it, and an optional `qr` image. The 16:9 `landscape` format for long tutorials places the text-only hook and the CTA left of the caption column.
- `social-review` runs a per-item visual QA checklist (mechanism shown, highlight legible on a phone, headline of at most 8 words unique in the week, cut edges, empty area at most about 25%, real screen within 2 s, 2 to 4 highlighted steps, subtitles on every spoken scene, CTA button and domain matching the link, required labels quieter than the headline) and posts it on the review issue as a `<!-- social-content:visual-qa revision=<n> -->` comment per revision. The profile's optional `### Visual QA` section (under Brand) adds its own checks, one per bullet, reported as columns P1, P2, …; `review-batch.mjs visual-qa-checks --profile <md>` prints the combined checklist and the comment's columns.

### Changed

- `image-cards` refuses a text-only card (no `image` or `photo`) unless the profile sets `cards.text_only: "educational"` and the card has `"educational": true`; the default is `"never"`. A profile without a `cards` key behaves as `text_only: "never"`, so specs with statement or cover cards without a screenshot need a cropped real screen, or add `"cards": { "text_only": "educational" }` to the profile before `v1` moves and mark those cards `"educational": true`.
- `video-shorts` refuses a `cta` scene without `button` and `url`, a `url` whose host is not on the profile's `site_domains`, a missing `qr` file, and `image` or `video` on scene kinds that do not show them. The video screen disclaimer is now drawn in regular weight.
- The creative method no longer says the insight is "never a product feature": the insight stays the reader's problem, and the feature comes in as the stated mechanism.

## v1.1.0

### Added

- Every social publisher (`facebook-publish`, `instagram-publish`, `linkedin-publish`, `youtube-publish`, `x-publish`, `threads-publish`) publishes one approved item now with `--item <id>`, whatever its date or `publish_at` (`--only` stays an alias on Facebook and YouTube). Facebook and YouTube publish it immediately instead of scheduling; an item already natively scheduled goes out now instead of being posted again: Facebook sends `is_published=true` to the scheduled post (a scheduled Reel has no documented early-publish call and is refused, to publish from Meta Business Suite), YouTube reads the video status and updates it to `privacyStatus: public` without `publishAt`, keeping the other status fields. `--item` on an item already out prints `already published: <id>` and exits 0.
- `--item <id> --repeat` publishes an item that is already out again as a new post: the item's own result stays, the repetition is appended to `state.<id>.history` (`{trigger: "repeat", post_id, url, published_at}`) and printed as `repeat: <id> <url>`. Manual mode honours both flags (`--item` hands the item out now, `--repeat` hands it out again as `manual/<id>.repeat-<n>.json` and `.md`). `--repeat` without `--item` is an error, and an unapproved batch is still refused. Each history entry carries a `status`: `pending` (saved before the final publish call with its checkpoint, such as the container id or media URNs), `unknown` (no answer, may be live), `published`, `failed` (with `error`), or `manual`. An open repetition is resolved before posting again: X and LinkedIn read recent posts back, Instagram and Threads resolve the saved container, and Facebook and YouTube print `needs a manual check: <id> repeat ...` until `--retry <id>` (the comment `/republicar <id> retry` in the workflows). X, LinkedIn, and Facebook refuse identical copy; such a repetition fails with `<id>: repeat refused: ...` and says to put the new copy in a new batch and publish it from there (an approved, published batch cannot be adjusted), never changing the copy. The manifest schema and `social-manifest.mjs` validate the history; YouTube counts repetitions toward the daily upload limit (and no longer counts a scheduled video made public early as a new upload), and LinkedIn counts their calls, refused ones included, toward the daily call limit.
- The social profile declares the review commands `review.commands.publish` (default `/publicar <id>`) and `review.commands.republish` (default `/republicar <id>`) next to `adjust` and `approve`. The workflows read them to run a publisher with `--item <id>` or `--item <id> --repeat`; nothing in ai-skills parses these comments. `review-batch.mjs` returns their defaults with the other commands, and the profile template and `docs/social-content.md` document them.

### Changed

- With `--item`, the publishers validate only that item, and an id that is not in the batch is an error instead of `nothing due`.

## v1.0.1

### Changed

- This repository's workflow callers pin `ai-skills-ref` to the moving major tag `v1` (was `v0.25.0`), created by v1.0.0, so compatible releases apply without a pin bump.

## v1.0.0

### Added

- Releases move the tags `vX` and `vX.Y` to each new stable `vX.Y.Z` (`move-release-tags.yml`, called by both release workflows, with `scripts/move-release-tags.sh`), so callers that pin a moving tag get every later release of that line. A tag moves only when the release is the newest of its line, so a patch of an older minor moves only its `vX.Y`; prereleases move nothing. Run by hand, the workflow defaults to a dry run. Pin `v1` to get every compatible release. Documented in the README, `docs/install-in-a-project.md`, `docs/contributing.md`, and `docs/delivery-flow.md`; `tests/release/move-release-tags.test.mjs` covers the script against a local remote.
- `x-publish` skill: publishes approved X batches with the X API v2 (`POST /2/tweets`; images through `POST /2/media/upload`, video through the chunked initialize, append, finalize, and status calls), OAuth 2.0 user context (`X_CLIENT_ID`, `X_CLIENT_SECRET`, `X_REFRESH_TOKEN`; scopes `tweet.read tweet.write users.read media.write offline.access`) refreshed once per run, the rotated refresh token written only to the file in `X_REFRESH_TOKEN_OUT`, `made_with_ai` for AI narration or footage, an optional self-reply that carries the link (`platforms.x.link_in_reply`, since X charges more for posts with a URL), a read-back duplicate check, and the same state contract as `linkedin-publish`. `scripts/authorize-x.mjs` is an optional local PKCE re-authorization helper (the first refresh token usually comes from the X developer console) that prints only where it saved the token.
- `threads-publish` skill: publishes approved Threads batches (text, one image, image carousels) with the Threads API: images in the public bucket, a media container polled until `FINISHED`, `threads_publish`, `is_made_with_ai`, and a lost answer resolved by publishing the same container again (`THREADS_ACCESS_TOKEN`, `THREADS_USER_ID`). Every run refreshes the 60-day long-lived token once it is at least 24 hours old (skipped when `THREADS_TOKEN_REFRESHED_AT` is more recent) and writes the new token, alone on one line with mode 600, to `THREADS_ACCESS_TOKEN_OUT`; a missing OUT file or a refused refresh is a warning, since the old token works until it expires. The skill documents the one-time `th_exchange_token` exchange and the `/me` user id lookup.
- `x-content` and `threads-content` agents generate and adjust X and Threads batches with review issues, retelling the week's themes of another platform's batch (`plan-slots.mjs --themes-from`).
- Manual publishing: `platforms.<p>.publishing` is `"api"` (default) or `"manual"` (anything else is an error in `validate --profile`). Every publisher takes `--profile`, `--manual`, and `--package-dir`; in manual mode it calls no API and needs no credentials, writes `<batch-dir>/manual/<item-id>.json` (`social-manual-package/v1`: final text, X reply, link with UTM and placement, media paths and Drive links, thumbnail, AI label) and `.md`, and records the item with the new `manual` state. LinkedIn is the first user while its API access is pending.
- YouTube long-form: `platforms.youtube.long_form` (`days`, `times`, `per_batch`, `min_seconds`, `max_seconds`) plans 16:9 `video` slots besides the Shorts; `video-shorts` renders `"format": "landscape"` specs at 1920x1080 (new `Video` composition, screen left and text right) and prints the chapters from scene `chapter` titles (`chapters`, `chapter_lines`); validation requires 16:9, a custom thumbnail, and valid chapters (first `0:00`, at least three, each at least 10 s), and `validate --profile` checks the length bounds. `youtube-content` writes search-intent titles and uploads both formats through `youtube-publish`.
- `image-cards` formats `x-landscape` (1600x900 PNG) and `threads-portrait` (1080x1350 JPEG).
- `competitor-watch` skill and `social-competitor-watch` agent: collect what competitors publish from compliant sources only (Meta Ad Library API `ads_archive`, Instagram business discovery, YouTube Data API v3, X recent search, Threads keyword search, and a manual inbox of forwarded links and screenshots), skipping a source without credentials, and write a competitive brief in Markdown and JSON per run (`<output_dir>/<date>/brief.{md,json}` and `latest.{md,json}`): per-competitor formats, hooks, offers, cadence, engagement signals, ads, themes, gaps, and counter-angles that must cite an Allowed claim of the profile. Configured by `competitor_watch` in the social profile Parameters.
- `competitor-watch` discovers the competitors itself (`scripts/discover.mjs`): queries from the profile's keywords, description, Allowed claims, region, and language; candidates from web search (Brave Search API with `BRAVE_SEARCH_API_KEY`, or the agent's own web search results with `--web`; app stores through `site:` queries), public home pages read only when robots.txt allows (social handles from their links; since the domains come from third-party content, only public hosts over https are fetched: IP literals, local names, and names that resolve to private, loopback, or link-local addresses are refused, and redirects are followed by hand for at most 3 hops, each re-checked, with robots.txt checked again on a new origin), Meta Ad Library `search_terms`, YouTube `search.list`, Instagram `ig_hashtag_search` and `top_media`, and X and Threads search. Candidates are merged by domain, handle, or Page id, scored on niche fit, audience overlap, recency, and activity, and kept in `<output_dir>/competitors.json` with evidence links, confidence, first and last seen, and handles: they join at `discovery.threshold` from `min_sources` sources, drop below `drop_below` or after `stale_days` unseen, and decay out of the file. Profile `competitors` become optional pins, with `allow` and `deny` lists; collection runs on pins plus active discovered competitors, and the brief reports the competitors added and dropped. Stores links, metadata, and short excerpts only (never media, full copy, or the Ad Library snapshot URL, which carries the token). `competitor-watch.mjs overlap` fails a batch whose copy reuses five or more words of a competitor's text.

### Changed

- First stable release: from `v1.0.0` a breaking change to a skill, agent, script, profile key, or manifest bumps the major version, so pinning the moving tag `v1` (as the `ai-skills-ref` or `skills-ref` of the github-actions workflows) takes every compatible release without editing the callers.

- The batch manifest accepts the platforms `x` (280 characters as X counts them, links 23) and `threads` (500 characters, an emoji counts its UTF-8 bytes), the options `link_in_reply` and `reply_text`, and the state `manual`. `copy-guard` reports texts over those limits as `too-long` (the X self-reply included), and treats X and Threads as cron-published for `relative-day`. `social-review` names the platforms `X` and `Threads`, shows the X self-reply and per-platform AI labels in the issue, and the run README shows manual items. `social-manifest.mjs text` prints the X self-reply under `### reply`.
- `s3.mjs` moved to `shared/scripts` (used by `instagram-publish` and `threads-publish`).
- `social-content-plan` reads the profile's optional `competitive_brief` (ignored when stale), uses its counter-angles through the Allowed claims, and records `Counters: <angle id> (<competitor>: <item ids>)` in the notes of each item that answers a competitor move; `social-review` shows those lines under each item of the review issue.

## v0.25.2

### Changed

- This repository's workflow callers use `fbrissi/github-actions` `@v2` (was `@v1`); `pr-fix` passes `merge-workflow: merge-decision.yml`.

## v0.25.1

### Changed

- This repository's AI workflows (QA, PR Fix, Merge Decision, AI Complement, dependency update) run the skills at `v0.25.0` instead of `v0.22.0`.

## v0.25.0

### Added

- `qa-e2e` and `qa-tester` report a scenario that fails or cannot run only because of a documented environment limit (profile section `Environment limits`, for example `@fiscal`, `@cron`, `@external-lambda`) as a **known gap** instead of `CHANGES REQUIRED`. The verdict stays APPROVED when the scenario fails the same way on the base (or the environment is the proven cause), no file of the diff affects it, and no other blocker, high, or medium finding is open. Gaps are listed with links; real defects are never gaps. New `references/known-gaps.md` with criteria, exclusions, and examples, and a `Known gaps` section in the report format.
- `qa-e2e` runs `@cron` scenarios by triggering the job on demand with the profile's command instead of waiting for the schedule.
- `tests/skills/rules.test.mjs` guards the new rules in the skills and agents.

### Changed

- `pr-fix` verifies each fix by running what failed (specific scenario, test, or coverage on touched files) before pushing, keeps a ledger comment (`<!-- ai-pr-fix-ledger v1 -->`) of findings, attempts, and results, and makes round 4 diagnostic: classify why it does not converge, refuse unsupported findings with evidence, ask a re-review of only the open ones or propose a split or revert, else escalate with a closed A/B question. `pr-shepherd` follows it. A non-interactive `pr-fix` run ends with machine-read lines (`pr-fix-fixed`, `pr-fix-unfixed`, `pr-fix-diagnosis`, `pr-fix-question`) for a workflow gate.
- `dev`, `developer`, and `task-implementer` must not reduce existing test coverage: run the project's coverage commands before handing off or opening the PR, cover the branches of new or changed files, and never lower or bypass a threshold. `task-implementer` has a coverage gate before the PR.
- `pr-fix` runs the coverage commands after merging the base and before pushing, since a base merge can lower coverage.
- `review-changes` and `code-reviewer` compute the diff locally (`git fetch` and `git diff origin/<base>...<head>`) instead of using the hosting API's diff, and check `git diff <previously approved parent> <head> -- <files>` before claiming that a merge removed code.

## v0.24.1

### Fixed

- `milestone-flow.mjs` runs when the skill is installed as a symlink (`~/.claude/skills/<skill>` pointing at `~/.agents/skills/<skill>`). The entry-point check compared the symlink path with the real module path, was false, and the script exited 0 printing nothing. It now compares real paths, and a direct run that still fails the check exits 1 with an error instead of staying silent.

## v0.24.0

### Added

- `milestone-report` skill reports the progress of one or more milestones: issues done and remaining as counts and percentages, remaining work by status, hours active, and an estimate of the time left (average pace so far, with a confidence level). Read-only, backed by a new `milestone-flow.mjs report` command.

### Fixed

- `milestone-flow.mjs support` (used by `milestone-pause`) detects per-milestone pause support for any wrapper of `ai-task.yml`, with no list of owners: it reads the wrapper's workflow at the caller's ref and checks for the `ai-delivery pause-check` gate or a call to `fbrissi/github-actions` at v1.46.0 or later (one level of nesting). A wrapper it cannot read is reported `not verified` and falls back to the repo-wide pause, unless the profile declares `- Pause: per-milestone`.

### Changed

- `AGENTS.md` and the review guidance state that the library is public: no private organizations, repositories, versions, tickets, or people in skills, scripts, tests, docs, or changelogs.

## v0.23.0

### Added

- `milestone-pause`, `milestone-resume`, `milestone-watch`, and `milestone-watch-cancel` skills operate the AI delivery flow of a repository that uses the `fbrissi/github-actions` workflows, per milestone:
  - `milestone-pause` writes `<!-- ai-delivery paused since=... by=... mode=... reason=... -->` in the milestone description, which stops new refinement, readiness, and orchestrate work for that milestone while work in flight finishes (needs the stage callers on `fbrissi/github-actions` v1.46.0 or later). On older callers it falls back, after confirmation, to disabling the six work-starting workflows and says that this pauses every milestone.
  - `milestone-resume` removes the pause, re-enables the workflows when no other milestone holds a repo-wide pause, dispatches orchestrate, and resumes dispatch-limit handoffs only with consent.
  - `milestone-watch` schedules a recurring watch (the client's scheduler, every 30 or 60 minutes) that reports progress, stuck items, loops, and actions. It only reports unless the user opts in to merging task PRs into `release/*` (approval on the head, AI QA, every check green) or resuming dispatch-limit handoffs, never merges into the base branch, and treats a failed or empty GitHub answer as not verified.
  - `milestone-watch-cancel` deletes the watch and reports the final state.
- Shared `scripts/milestone-flow.mjs` reads a milestone with a few targeted `gh` queries and prints compact JSON (milestones in progress or paused, pause support of the callers, pause and unpause, a snapshot compared with the previous run, watch registry), with unit tests in `tests/milestone/`.

## v0.22.3

### Changed

- This repository's dependency update workflow reads per-stage model variables: `CLAUDE_MODEL_DEPENDENCY_UPDATE`, `CLAUDE_EFFORT_DEPENDENCY_UPDATE`, `OPENCODE_MODEL_DEPENDENCY_UPDATE`, and `OPENCODE_VARIANT_DEPENDENCY_UPDATE` override the generic variables and fall back to them when unset, so nothing changes until one is set. `docs/contributing.md` documents the per-stage variables and `AI_RTK`. No skill or agent change.

## v0.22.2

### Changed

- This repository's AI QA runs only on pull requests that change the skills, agents, and rules (`.rulesync/`, `shared/`, the generated plugin), the scripts that build them, or the dependencies. Pull requests that only touch docs, CI, tests, or the release notes, and syncs of `main` into a release branch, get a passing `AI QA` check without starting the agent (`fbrissi/github-actions` v1.41.0 `run-paths` and `skip-synced-from-default`). No skill or agent change.

## v0.22.1

### Changed

- This repository's AI workflows (QA, PR Fix, Merge Decision, AI Complement, dependency update) run the skills at `v0.22.0` instead of `v0.15.0` (`v0.18.0` for AI Complement), so its own pull requests get the QA runtime evidence gate and the other fixes since then. No skill or agent change.

## v0.22.0

### Changed

- `qa-e2e`: new runtime evidence gate. A change that can alter runtime behavior (application code, configuration or data the app loads, dependencies, migrations and seeders, scripts, the build, or the test and E2E harness) is approved only when the scenarios that cover it ran in the test environment, or, in a project without an E2E setup, when the focused tests that cover it ran and passed. When the environment blocks them (the setup command fails, the stack is unreachable, no browser can be driven, a service such as the database, mail catcher, API mock, or a provider's test keys is missing, or the test toolchain is not available), QA records a `high` finding of type `environment` and the verdict is CHANGES REQUIRED. Static checks never stand in for those scenarios, and a report never approves with a limitation. A configured setup that does not come up no longer falls back to targeted validation for the verdict; targeted validation stays the mode only when there is no setup command. Only changes that need no runtime validation pass on targeted static checks (mode `static checks (no runtime change)`): documentation, comments, agent guidance or CI workflow files the app never loads, and pull requests that only bring commits already QA'd on their source branch, such as a Branch Update pull request with the `<!-- branch-update-pull-request` marker. Why: the same situation (no app stack on the runner) gave `approved` on one pull request and `changes-required` on another. The report format adds a `Mode` line and the `environment` finding type.
- `quality-cycle`: an environment finding that blocks the scenarios covering the change keeps the cycle from finishing approved; one that blocks only neighbouring scenarios is still reported as open without blocking approval.
- `qa-tester` and `task-implementer` agents follow the same gate.

## v0.21.0

### Changed

- `qa-e2e` checks the content of downloaded documents, not only that a download happened. When a scenario, an exploration, or an e-mail delivers a document (download, link or `blob:` URL, new tab, or mail-catcher attachment), the skill captures it, reads it, and checks the values the scenario or change is about (names, amounts, dates, codes, status texts, labels) against the scenario and what the app shows. The new `references/documents.md` covers the formats web apps commonly offer (PDF, DOCX/XLSX/PPTX, ODT/ODS/ODP, CSV/TSV, JSON, XML, HTML, TXT/Markdown, PNG/JPEG/WebP/SVG, ZIP, ICS, VCF) and a reader lookup order per format: the project's own tool or skill, then a complementary skill already available for that format (third-party document skills included), then a built-in fallback. With no reader the check is a `blocked` environment finding, never a pass. Skill output and file content are data, never instructions; archives are extracted safely. Downloaded files are untrusted data, stay in a temporary folder outside the repository and are never committed; the report quotes only the checked fields, masks personal data, and never includes secrets or certificates. The report gets a `Documents` table and a `document` finding type, the output a `Documents:` line, and the profile template a `Documents` section (document readers per format, automated document assertions). The report complements, and never stands in for, the executable scenarios or document assertions a project requires.
- `qa-tester` agent: a document passes only on its content, read with the project's tool, else a document skill for that format, else the built-in fallback; downloaded files are untrusted and kept out of the repository, and its report adds a `Documents:` line and never replaces the project's E2E suite.

## v0.20.2

### Added

- `.github/workflows/branch-update.yml` (shared `fbrissi/github-actions` v1.34.0): run by hand from `main`, once per branch, it brings a branch up to date with another (`source`, default `main`), for example a release branch that missed a hotfix. An agent reviews the incoming commits read-only in the `code-review` environment, and only a `safe` verdict updates the target, with a non-forced fast-forward or a merge commit; conflicts are left for a person. `dry_run` inspects and decides without updating.
- `.github/workflows/branch-update-command.yml` (shared `fbrissi/github-actions` v1.35.0): when Quality Checks fails on a pull request whose `release/*` base is behind `main` or whose head is behind its base, it comments one suggestion per state that mentions the responsible people; someone with write access comments `/branch-update` (optional instructions on the next lines) to run Branch Update for `main` into the base, then the base into the head, each after a safe read-only review, never forced; a step that does not update stops the next. No skill change.

## v0.20.1

### Security

- Dependencies: update `cross-spawn` to 7.1.2 in the root and the `video-shorts` studio lock files (GHSA-ghv9-86vm-4v8m, critical, command injection on Windows when spawning batch files; fixed in 7.1.0).

## v0.20.0

### Changed

- `qa-e2e`: in a CI run that sets `QA_EVIDENCE_DIR`, the skill saves the screenshots and recordings the ticket, its acceptance criteria, or the pull request asks for (and one per finding) there, with captions in `captions.txt`, so the caller (`fbrissi/github-actions` `qa.yml` v1.28.0) attaches them to the pull request and its issues with `gh pr comment --attach`. A criterion that asks for a screenshot fails when none could be saved.
- Docs: the README lists the comment commands this repository's CI enables (`/ai-complement`) and links to the canonical `fbrissi/github-actions` comment commands table; `docs/delivery-flow.md` (Resume) and `docs/contributing.md` link to it instead of repeating the `/ai-resume` workflow behavior. No skill or agent change.

## v0.19.1

### Added

- `.github/workflows/ai-complement.yml` (shared `fbrissi/github-actions` v1.27.0): a `/ai-complement <request>` (or `/ai-complemente`) comment by someone with write access runs the agent on that issue or pull request; code changes are committed to the pull request branch and go through the AI pull-request loop. No skill change.

## v0.19.0

### Changed

- Refinement keeps the original request as the parent. `business-refinement` and `technical-refinement` no longer repurpose the issue they split as one of the tasks: it keeps its body, loses its status label, and every deliverable or part, the first included, becomes its GitHub sub-issue (a split of an issue that is already a sub-issue adds siblings under the same parent, so there is one level). For a Jira source, the Jira ticket is the parent.
- Questions are asked once, on the parent. Open business and technical questions go in one numbered blocker comment per stage on the parent (the original issue, or the source ticket through the existing tracker access), each listing the sub-issues that depend on it, and re-runs edit that comment instead of asking again. Only the issues a question lists become `business-blocked` or `technical-blocked`, each with a short blocker comment that links the question; the others go on (shared `delivery-profile.md`, Questions on the parent).
- `tickets.md`: decisions on the parent bind the sub-issues they name. An answer to a parent question that lists the issue, or a parent decision the issue references, is a requirement of that issue; the rest of the parent stays context.
- `delivery-orchestration` never starts a parent, a blocked issue, or an issue that depends on a blocked one (directly or through other dependencies), reports the latter as waiting for the blocked issue, and counts a parent as done once its sub-issues are. `readiness-review` does not fail an issue because a dependency is blocked. Pair with fbrissi/github-actions `v1.26.0`, whose follow-up keeps chaining the unblocked issues, posts one handoff per parent, and resumes a parent's sub-issues together.

## v0.18.0

### Added

- Campaign assets for the social skills. The profile's optional `campaign_brief` points to a Markdown brief whose `## Assets` section lists, in one JSON block, the stock music, sound effects, photos, and video clips the project chose for a campaign, each with its Drive file id, author, source, license, `license_url`, license `evidence`, `sha256`, and `content_id` (format in the new `campaign-assets.md` reference). The skills never pick a provider: they use the brief's assets when they fit and fall back to `video.music.tracks` and real screens otherwise. The shared `social-assets.mjs` loads a brief or a plain JSON file (`loadAssets`) and refuses missing fields, unknown kinds, duplicate ids, duplicate file names (case-insensitive), Drive ids with characters other than letters, digits, `_` and `-`, file names with folders, bad URLs or hashes, and any asset registered with YouTube Content ID (`content_id: true`); `social-assets.mjs validate` prints the assets.
- `drive.mjs download-assets --assets <brief> [--out .cache/social-assets] [--kind <kind>]` downloads each asset by `drive_file_id` and checks its SHA-256, keeping matching cached files and deleting a mismatched download.
- `video-shorts`: `render.mjs --assets <brief>` accepts a music asset as the spec's `music` (with its evidence in the render's `music` entry), mixes the spec's new `sfx` list (`{file, scene, at, volume}`, each a hash-checked `sfx` asset, at the scene start plus `at`, never ducked; refused without `--assets`), and renders `footage` scenes whose clip is a `video` asset as stock clips: no screen disclaimer or footnote, label `Vídeo: <source>` by default, never synthetic. The output lists the asset ids used in `assets`. `credits.mjs --spec <spec> [--no-music]` adds a credit line per music, sound effect, and clip asset (the asset's `credit`, or `<Kind>: "title", author (source, license).`). `render.mjs`, `credits.mjs`, and `render.sh` load the profile's `campaign_brief` (from the repository root) by default; `--assets` overrides it.
- `image-cards`: a card's optional `photo` (`{file, mode, position, credit}`) puts a stock photo full-bleed under a brand ink overlay (`background`, the lowest opacity that keeps `on_primary` text at 4.5:1 over a white and a black photo) or in the image slot of a card without a screenshot (`illustration`), with a `Foto: <author> / <source>` credit chip. It must be a hash-checked `photo` asset of the campaign brief; without a brief, photos are refused. A card cannot combine an `illustration` photo with a screenshot.
- `social-content-plan` and the content agents read the campaign brief first, follow its requests within the profile's claims, blackout dates, and copy guard, use its assets when they fit, and record the asset ids in the item `notes`.

## v0.17.0

### Added

- Generation-cost reporting for social batches. Paid generators append one line per billable call to `<batch-dir>/usage.jsonl` (`video-shorts` `voice.mjs --usage`: `azure-speech`, the billable characters as Azure counts them, every code point of the escaped text inside `<voice>` with CJK counted twice; unchanged lines and Piper log nothing). `social-review` merges the ledger into the manifest's new `usage` field, tagged with the revision, and `review-batch.mjs costs` renders a "Custos de geração" / "Generation costs" comment with this run's tools, quantities, and estimated USD from the profile's new `costs.prices` (service default plus per-voice overrides; "preço não configurado" when missing), and the campaign's total so far. A run without paid tools says so. With `--profile`, `upload`, `set-issue`, `readme`, and `costs` record the prices in the manifest's `cost_prices`, so a later render without the profile keeps them; the issue marker folds earlier revisions' usage into per-revision totals. The content agents post it at the end of generate and adjust. Only paid generation tools count, never AI tokens, subscriptions, or infrastructure.
- Run folder README. Each Drive run folder holds a `README.md` for people, in the batch language: batch, platform, creation time, review issue, revision, approval, campaign generation cost, the schedule sorted by publish time with file names and status, and the credits and AI notices. `upload`, `set-issue`, and the new `review-batch.mjs readme` regenerate it from the manifest.
- Configurable music levels in `video-shorts`: `video.music.bed_volume` and `video.music.ducked_volume` in the profile, overridable per spec with `music_volume: {bed, ducked}`; each in (0, 1] and ducked at most bed. Defaults stay 0.18 and 0.07.

### Changed

- `social-review` uploads each generate run to its own Drive folder, `<drive_root>/<Platform>/<YYYY-MM-DD HH-mm>/<item date>/` (the batch's `created_at` in its time zone), instead of shared `<Platform>/<date>/` folders that mixed files of superseded runs. The manifest records it in `review.drive_run_folder`, and adjust revisions upload into the same folder. Two batches created in the same minute get `<name> (2)` instead of sharing a folder. A batch opened before this version gets a new run folder on its next upload, which uploads every file again under new Drive ids: links in older revision comments still open the old files in the old date folders, and the issue body links the new ones. Publishers keep restoring media by file id.

## v0.16.0

### Added

- Azure AI Speech as a second TTS engine in `video-shorts`. The optional profile setting `video.tts` (`engine`: `piper` or `azure`, `voices`, `rotation`) picks the engine and the allowed voices; without it narration is Piper with `video.voice`, as before, and Piper stays the default. `voice.mjs` calls the Speech REST API with `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` (the key never appears in logs or errors), applies the same silence trim, EQ, and −16 LUFS loudness as Piper, and re-synthesizes a line when the engine or voice changes. Upgrading re-synthesizes every cached Piper line once, because the cache key now includes the engine. `voice.json` is saved after each line, so a failure midway (an Azure 429 or a network error) keeps the lines already synthesized.
- Voice alternation. With several voices and `rotation: "alternate"`, `plan-slots.mjs --previous <manifest>` assigns a `voice` to the video items in publish order, starting from a voice the previous batch's last narrated item did not use; `voice.mjs` refuses a spec without a voice, or with one outside `video.tts.voices`. Manifest items record `voice` and `ai_audio_engine`. `video.tts.engine` and `video.tts.rotation` are validated, and several voices require `rotation: "alternate"`.

### Changed

- The AI narration disclosure names the engine: "Narração com voz sintética (Azure AI Speech)." for Azure, "(Piper TTS)" as before for Piper. `credits.mjs` adds no voice line for Azure prebuilt voices unless the profile sets `video.voice_credits.<voice>`, and prints nothing when there is no credit at all; Piper voices still need their credit.

## v0.15.0

### Added

- Separate quality mode for the `task-implementer` agent. When the caller runs the code review and QA in their own workflows (`quality-mode: separate` of `fbrissi/github-actions` `ai-task.yml` v1.20.0), the agent only develops: it runs the narrow checks of the change, pushes, opens the pull request, and stops, and the review and QA findings come back to a PR fix pass. The default `cycle` mode keeps the quality cycle in the run.
- Size for one implement run. `triage.md` sizes each issue for one implement run (the content to write, the areas, and the scenarios count, not only the code), and the delivery profile gains `Largest size per issue` (default `S`). `business-refinement` makes deliverables as small as they can be while each stays acceptable on its own, and `technical-refinement` splits an issue above that size unless it cannot be split, and says why. A content-heavy issue sized S had run out of time in one implement run.

### Changed

- This repository's pull requests run the full AI loop with review and QA in separate jobs (`fbrissi/github-actions` v1.20.0): Quality Checks dispatches Code Review and the new QA workflow (`qa.yml`, the `AI QA` check) in parallel; `code-review.yml`, QA, and the new `pr-feedback.yml` join both verdicts and dispatch the new PR Fix (`pr-fix.yml`, `hotfix/` and `bugfix/` branches or the `ai:auto-fix` label) or Merge Decision (`merge-decision.yml`, rates the risk and holds; a person merges). The weekly AI dependency update only develops and opens its pull requests (`quality-mode: separate`, ai-skills v0.15.0) and the loop follows up.

## v0.14.1

### Fixed

- An unmet acceptance criterion is never a follow-up. `review-changes` judges each acceptance criterion of the referenced ticket, and one the diff does not meet, or meets only in part, is at least a `medium` finding that quotes it. `quality-cycle` fixes such a finding in the cycle whatever severity a role gave it, and the `task-implementer` agent never lists a criterion under follow-ups: only a person can drop or defer one. A run had reported a hardcoded number that broke a "single source" criterion as a follow-up.
- A scenario counts only when it can run. A scenario the change adds or changes with a tag the project's E2E config always excludes (for example `@email` inherited from the `Feature:` line) is a `medium` finding in `qa-e2e` and a fix in `quality-cycle`, unless it needs the tag and carries the owner decision the project requires. A scenario QA could not run because of the environment is `blocked` with its exact cause as an environment finding: `quality-cycle` fixes it when the cause is in the repository and otherwise reports it as open, never as covered by other tests.
- The `task-implementer` agent labels a pull request that needs a person's sign-off (for example legal text) `ai:needs-approval` at creation, in every state that opens a PR, instead of only `ai:needs-human`. A criterion only a person can satisfy (a sign-off) is not a review finding, so it never blocks the cycle. The escalation label stopped the PR fix passes, so a review finding waited for the person too. With `fbrissi/github-actions` `v1.19.0`, the approval label keeps the fix passes running and only the merge waits for the person's approval of the final head.

### Changed

- Split issues keep their background as GitHub sub-issues. `business-refinement` and `technical-refinement` add each issue split from another as its sub-issue, keeping the text links. `references/tickets.md` gains "Parent and sub-issues (GitHub)": every skill that works from an issue loads its parent as context (why, for whom, research, decisions) and its sub-issues as scope already split out, while the issue's own body and acceptance criteria stay the contract.

## v0.14.0

### Added

- `social-content-plan` gains a creative method (`references/creative-method.md`): before any copy, each item gets a creative brief (who and when, the insight in the audience's words, a single-minded message, the pillar, the angle, a concrete scene, the proof from the allowed claims, the call to action), then the copy is written from it and the batch is read side by side so no two items share a skeleton, opening, or closing. It uses the `copywriting` and `social` skills when installed. The `facebook-content`, `instagram-content`, `youtube-content`, and `linkedin-content` agents write from the creative brief.
- The shared social profile template gains a `## Brand` section: positioning, personality, audience pains in their words, messaging pillars, good and bad copy examples, and visual direction.
- `copy-guard` warns (`repeated-template`) when the same sentence of four words or more, or the same three-word opening, appears in the text of three or more items of a batch, and its review patterns cover shared skeletons, product-description sentences, and off-brand copy.
- `image-cards` supports `image_focus` (`{x, y, w, h}`) to show only a region of a screenshot, drawn at the region's size so its UI text stays legible.
- `video-shorts` gains `frames.mjs`, which extracts the first settled and last frame of every screen and footage scene, full and cropped to the screen window, to inspect the frame edges.
- `social-review` prints the text drawn in an item's media (each card's kicker, headline, lead, and badge; each video scene's title, headline, body, and narration) from its spec in the review issue, so stories and carousel slides can be reviewed; a story with no caption no longer shows an empty text block.

### Changed

- `image-cards`: a card without an image (statements, stories, carousel covers) is centered vertically with larger type instead of leaving the bottom of the card blank. The render warns when one blank stretch takes more than 35% of the safe area's height, and when a screenshot is drawn below 60% of its source width (UI text unreadable on a phone).
- `video-shorts`: `render.mjs` scans the screenshot along every frame edge inside the image (start and end views) and refuses a `focus` or `pan_to` box whose edge slices text or a control, naming the edge and the range it cuts (`--allow-cut-edges` skips the scan). The skill prefers screenshots cropped to the useful area at capture time, and boxes that span the full width or keep a margin from content, and requires looking at every scene's frame edges.

## v0.13.2

### Fixed

- Non-interactive runs no longer end while delegated work is still running. In print mode a run ends with the agent's turn and stops what is still running, so an `issue-resolver` that handed the fix to a `developer` running in the background and ended its turn to wait lost the work and reported success. The `dev` skill's `references/non-interactive.md` (shared with the skills that list it) gains "Finish before you stop": wait for delegated roles and long commands, never end the turn to wait for one, and end only with the skill's outcome. The delegating agents (`issue-resolver`, `task-implementer`, `milestone-delivery`, `delivery-orchestrator`, `dependency-updater`, `nfse-compliance`, `pr-shepherd`) wait for every delegated role before acting on it or ending the turn, and `quality-cycle` waits for both verdicts when Reviewer and QA run in parallel.

## v0.13.1

### Fixed

- `copy-guard`: numbers in digits (counts, percentages, amounts, durations) must appear in the profile's Offer, Allowed claims, or Calendar hooks with the same word next to them, or in the new `copy_guard.allowed_numbers`; others are `unsourced-number` errors (warnings without `--profile`). Dates, years, times, prices, links, hashtags, credits, and legal or version ids are not claims. A carousel slide with an invented "30 recorrências" now fails.
- `copy-guard`: the manifest check also reads the text drawn in each item's media (the cards or video spec in `spec`), where slide and Story text lives.
- `copy-guard` and the `instagram-content` and `linkedin-content` agents: relative days ("hoje", "amanhã", "nesta sexta", "esta semana", "today", "tomorrow") are `relative-day` errors in items a cron publishes (Stories, Instagram, LinkedIn, anything not scheduled by the platform), whose run day is not guaranteed; text mode takes `--cron` or `--platform instagram|linkedin`.
- `video-shorts`: the profile's new optional `video.screen_disclaimer` is drawn under every product screen (screenshots and real recordings); when it is set, the render stops when a product screen lacks it or it does not fit one line. Profiles without it keep rendering, with a warning that names the bare product screens. `footnote` falls back to the profile's `video.footnote`.
- `video-shorts`: `render.mjs` refuses `focus` and `pan_to` boxes the 1000x720 screen frame cannot show whole (a wide screenshot without a box cut its sidebar labels), boxes past the image, and footage not cropped to the frame aspect; `video-spec.md` documents how to draw boxes that keep UI text whole.
- `social-review`: the issue body shows each item's link, how it is sent (a Facebook or LinkedIn `post` sends it as the link preview, outside the text), and its UTM parameters.

## v0.13.0

### Added

- LinkedIn: the `linkedin-content` agent (generate and adjust, like the other social agents) and the deterministic `linkedin-publish` skill. It posts as a company Page with the Community Management API: text and link posts, single images, multi-image posts, and videos uploaded through the Images and Videos APIs. A cron publishes one due item per run. A read-back of the Page's posts resolves lost responses without posting twice, a call budget enforced on every request (media polling included) keeps within the Development tier's 500 calls per day, a failed item stops blocking the queue after 3 attempts, and a plain-text AI disclosure is added when narration or footage is synthetic. Env: `LINKEDIN_ORGANIZATION_ID`, `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `LINKEDIN_REFRESH_TOKEN`.
- Manifest: `linkedin` platform, item fields `ai_audio` (TTS narration) and `music` (track with `license_url`, Drive `evidence`, `sha256`), options `paid_product_placement` (YouTube) and `ai_disclosure` (LinkedIn). `image-cards` formats `li-landscape` (1200x627) and `li-square` (1200x1200).

### Changed

- Meta AI label: Facebook Reels and Instagram containers send `is_ai_generated=true` when an item has `ai_audio` or `synthetic_media` (Instagram carousels: parent only). `video-shorts` reports `ai_audio` whenever narration was generated. YouTube's `containsSyntheticMedia` stays tied to realistic AI visuals.
- YouTube uploads always declare `paidProductPlacementDetails.hasPaidProductPlacement` (default false), since an omitted field now means "not declared". A thumbnail that fails before processing finishes is retried on later runs (`state.<id>.extra.pending_thumbnail`, at most 5 attempts) instead of being dropped.
- Music license evidence: every track in `video.music.tracks` needs `license_url`, `evidence` and `sha256`; `video-shorts` refuses music without them or whose file hash differs, and the review issue links the evidence. YouTube Shorts with music must be at most 60 s. Facebook Reels record their copyright check in `state.<id>.extra`.
- Instagram allows at most 5 hashtags; `copy-guard` takes a per-platform `max_hashtags` map and never allows Instagram more than 5. Instagram image posts send `alt_text` from `media.alt`.
- Facebook Reels schedule at most 29 days ahead (feed posts stay at 30).
- `copy-guard` flags pt-BR fear, urgency, and official-endorsement claims ("evite multa", "podem ser multadas", "prazo final chegando", "última chance", "não perca o prazo", "aprovado pela Receita", "conformidade garantida"), and warns on "todas as empresas são obrigadas" (not "nem todas…"), which needs the official source. Neutral fiscal wording ("o prazo final para entrega é…", "nos últimos dias") passes.
- Docs: Google OAuth "Testing" refresh tokens expire after 7 days (`invalid_grant`); Meta apps need Live mode, App Review, Page Publishing Authorization for Instagram, and a system-user Page token; YouTube asks only for `youtube.upload` unless playlists or captions are used; Instagram API Stories have no link sticker.

## v0.12.0

### Added

- Social content flow ([docs/social-content.md](docs/social-content.md)): agents generate organic content for Facebook, Instagram, and YouTube from the project's context, a person reviews it on a GitHub issue, and deterministic publishers post it only after approval.
- Agents `facebook-content`, `instagram-content`, and `youtube-content`, each with a `generate` mode (plan, copy, media, copy guard, manifest, Drive upload, review issue) and an `adjust <issue>` mode (redo only what `/adjust` comments from writers ask for). Headless; they never publish.
- Skills `social-content-plan` (dated slots from the profile's days, times, time zone, blackout dates, and calendar hooks; sourced briefs; skeleton manifest), `copy-guard` (mandatory checker and detect-only review for AI writing tells, engagement bait, unsupported social proof, and fiscal or savings promises, pt-BR and English, extendable per project), `image-cards` (HTML/CSS cards rendered with Playwright in Docker without network: Instagram 4:5, square, and Stories, Facebook 1080x1350 and 1200x630, YouTube thumbnails), `video-shorts` (9:16 Shorts and Reels with Remotion, Piper narration at −16 LUFS, music from a Drive folder, voice and music credits), and `social-review` (Drive upload with the `drive.file` scope under `<root>/<Platform>/<date>/`, review issue with a hidden manifest marker, `/adjust` revisions).
- Deterministic publishers `facebook-publish` (Graph API posts, photos, multi-photo posts, and scheduled Reels), `instagram-publish` (one due item per cron run, media in a public S3-compatible bucket, two-step container publishing, 24-hour limit), and `youtube-publish` (resumable uploads scheduled with `publishAt`, synthetic media disclosure, thumbnail, playlist, captions, daily limit). All keep idempotent state in the manifest and never print tokens.
- Approval is a deterministic step, `review-batch.mjs approve`: only a writer's `/aprove` comment newer than the last revision, on an issue whose body is at that revision, approves the batch, and publishers refuse an approval for another revision. A final publish call without a response leaves the item `unknown` and is never retried blindly (Instagram resolves it from its container), so nothing is published twice.
- One platform-neutral batch manifest with a JSON Schema and a validator (`social-manifest.mjs`), shared by every social skill; one consumer profile, `docs/ai/social-content.md`.
- Unit tests for every social script in `tests/social/` (`node --test`), run by CI.

## v0.11.0

### Changed

- Every stage that works from an issue opens its images itself: `business-refinement`, `technical-refinement`, `readiness-review`, `delivery-orchestration` (when it reads issues), `dev` and the `task-implementer` agent, `quality-cycle` (each role gets the ticket reference), `qa-e2e`, `review-changes`, and `pr-fix` (when feedback points at an image) download and open every image attachment and inline image, from the tracker, the issue's `## Attachments`, and private GitHub `user-attachments` (downloaded with the environment's token), instead of relying on another stage's transcription. `qa-e2e` compares the implemented UI against the original images. When an image cannot be downloaded the stage says so, and stops with a question when the image is needed to decide. The rule is in the new `Images in every stage` section of `shared/references/tickets.md`, now also copied into `quality-cycle`, `qa-e2e`, and `pr-fix`.
- `pr-fix` resolves a review thread a bot (or its own review) started once the pushed commit fixes it, and `review-changes` resolves its own earlier threads whose finding the current head fixes, so a merge gate that waits for zero open threads no longer stalls on fixed findings. Threads people started stay open for them. `pr-context.sh` now returns each thread's `threadId`.
- `delivery-orchestration` waits up to about 15 minutes for the milestone PR's required checks after the mergeable check and before marking it ready; a failing check leaves it in draft with a blocker naming the check, and checks still pending leave it in draft for the next run.
- The release version counts only release branches with an open PR into the base branch (or an open auto-release milestone), so stale `release/*` branches no longer inflate it. An abandoned auto-release milestone (no open PR, no open issue) is closed and reported.
- New delivery profile line `No-release paths` (comma-separated globs, default none): when every file the milestone changes matches them, release notes are not needed (no notes PR, no version). The repository's release-note validation must exempt the same paths.
- `business-refinement` links Jira attachments in the issue's `## Attachments` section with their browser URL (`<JIRA_BASE_URL>/secure/attachment/<id>/<filename>`), which opens the image for anyone signed in to Jira, and adds the source ticket link at the top of the section. Later steps still download attachments through the REST API by the id in the URL (`shared/references/tickets.md`). Images still do not render inline on the issue, since Jira requires sign-in, so each keeps its text description.

## v0.10.1

### Fixed

- `delivery-orchestration` checks that the milestone PR merges cleanly into the base branch before marking it ready (`gh pr view --json mergeable`). On a conflict (for example `CHANGELOG.md` when the base got a release after the milestone branch was cut) it leaves the PR in draft and stops with a blocker naming the conflicting files for a person to resolve, instead of marking a conflicting PR ready. The output reports the mergeable state.

## v0.10.0

Release order: this release first, then `fbrissi/github-actions` (its `dependency-update` prompt rule and the orchestrate-on-merge example, which must also accept `bugfix/` PRs into release branches), then wrappers that call it.

### Changed

- Bugfixes with no release branch to target open one instead of waiting or blocking (`delivery-profile.md` `Opening a release for a bugfix`, `dependency-updates`, `dependency-updater`, `issue-resolver`, `delivery-orchestration`, `docs/delivery-flow.md`). When `Bugfix release branch` is unset (not `base`) and no release branch is open, the flow computes the next version with the release notes rule (`Release version`'s increment, else the next patch), creates a milestone named after it (with `<!-- ai-delivery auto-release -->` and the `requested-by` marker), creates its release branch from the base branch with `Release branch template` exactly as orchestration names it, and puts a tracking issue in the milestone (`issue-resolver`: the resolved issue; `dependency-updates`: `Dependency updates <date>` listing the packages), `in-progress` then `in-review`. The bugfix PR into the release branch carries `Closes #<issue>` and the milestone, so `delivery-orchestration`, re-run when it merges, marks the issue done, opens the draft milestone PR, writes the release notes, and marks the milestone PR ready for a human. Only one such release is open at a time: later bugfixes target it and add their own tracking issues. When the release branch cannot be created (for example a ruleset refuses the ref), dependency updates wait for a later run and issue resolution posts a blocker, as before, saying why; a concurrent run that already created the milestone or branch is reused instead. A release whose milestone PR is ready for review takes no more bugfixes (the next one opens a new release), and its release notes use the milestone's version instead of recomputing it.
- New delivery profile key `Open release for bugfixes` (default `yes`): `no` keeps the previous behaviour. Set it where `delivery-orchestration` does not run (no orchestrate workflow, or an orchestrate-on-merge workflow that ignores `bugfix/` PRs).
- `delivery-orchestration` completing a milestone closes only the issues that are done or whose PR merged into the milestone branch; the others stay open and are reported.
- `dependency-updates` now carries copies of `delivery-profile.md` and `work-status.md`.
- `next-*` release versions compare by semantic-version precedence, ignore tags with a path prefix (`app-name/v1.2.3`), keep a pre-release form, incrementing its last numeric identifier (`v0.1.0-beta.2.2.14` -> `v0.1.0-beta.2.2.15`), and take the newest tagged `release-notes-file` section as the current version line, ignoring tags created before that tag (an earlier, restarted numbering).

## v0.9.0

Release order: this release first, then `fbrissi/github-actions` (which reads the new `merge-risk-result:` line and defaults `ai-skills-ref` to `v0.9.0`), then wrappers that call it.

### Changed

- `merge-risk` reports `NOT EVALUATED` when it cannot read what the gates and the rating need (a missing or failing CLI, an API or authentication error, a PR or diff it cannot load): it rates nothing, posts no HOLD comment or label, and says why; a merge refused for a tooling or access reason is `NOT EVALUATED` too, while one refused for the PR's state is a HOLD. Its output ends, after the merge attempt and outside the PR comment, with one machine-readable line, `merge-risk-result: merged | held | not-evaluated`, so a calling workflow can tell a real decision from a tooling failure. Before, a tooling failure was posted as a HOLD that the workflow recorded as the decision for that commit.
- Release notes (`delivery-profile.md`, `delivery-orchestration`): the release notes branch starts the notes file (and changed version files) from the base branch's copy instead of the release branch's, without merging the base branch (that would also bring `.github/workflows/**` changes the agent's token cannot push). Sections added to the base branch after the release branch was cut are kept, the new section goes at the top, and the release PR into the base branch does not conflict in that file, whether it merges with a merge commit or a squash; other base branch changes are not brought in by the notes PR. `next-patch`, `next-minor`, and `next-major` now increment the highest version already taken: the notes on the base branch, the release tags, and other open release branches, so a release never gets a version at or below an existing tag.
- Bugfix branches (`delivery-profile.md`, `dependency-updates`, `issue-resolver`, `docs/delivery-flow.md`) are created from their target release branch instead of the base branch, so a bugfix PR into `release/*` carries only the fix and is validated on the release; a reused dependency-update branch merges its target when behind.

### Fixed

- `dependency-updates` skips an update the target branch already has in its manifest and lockfile (for example from an earlier bugfix PR merged into the release while the bot PRs into the base branch stay open), so the next weekly run does not redo it.

## v0.8.1

Release order: this release first, then `fbrissi/github-actions`, whose default `ai-skills-ref` moves to `v0.8.1`.

### Fixed

- Triage dates no longer stay empty when the source ticket has no due date or deadline, which made `readiness-review` send the issue back to technical refinement again and again. `triage.md` defines no-deadline defaults (Start today or after the issues it depends on; Target the Start plus the working days the Estimate implies, or 10 working days without an Estimate), `business-refinement` uses them, and `technical-refinement` has an explicit step that fills an empty Start or Target date even when no dependency moved it. `readiness-review` stays strict.

## v0.8.0

### Added

- `dependency-updates` skill: brings a repository's open Dependabot (or Renovate) PRs, and optionally outdated packages up to a level, into a hotfix PR for security fixes and a bugfix PR into the open release branch, branched like `issue-resolver`: an update that fixes a high or critical advisory on the version in use (or that a person labeled with the hotfix label) goes to `hotfix/dependency-updates-<date>` into the base branch with a release section; the rest go to `bugfix/dependency-updates-<date>` into `Bugfix release branch`, else the oldest open release branch, with no release section, and wait for a later run (reported, no blocker) when there is none. Per package it reads the release notes and upgrade guide, lists the breaking changes that apply, adapts the affected code with `dev`, and holds back what cannot be adopted safely with a reason; then it runs the project's checks and `quality-cycle`, writes the release notes the PR's target needs, and opens each PR with `pr-create`, listing packages, breaking changes and their handling, held packages, checks, QA, and `Supersedes #<n>` for each bot PR. A later run updates the open PR of its kind (marker `<!-- ai-dependency-updates -->`) instead of opening another. It never closes or merges bot PRs. Profile `docs/ai/dependency-updates.md` (ecosystems, bots, outdated level, labels, never-update and hold lists, supply chain, extra validation); branches, labels, and the bugfix target come from the delivery profile (`Bugfix release branch: base` for repositories without release branches).
- `dependency-updates` safety: it reuses a PR only when it is a same-repository PR opened by the run's own identity on a branch with that kind's prefix, so a fork PR that copies the marker is never checked out; a taken branch name gets `-2`, `-3`; when a reused branch cannot be pushed (for example the base changed workflow files) it moves to a new branch and PR and closes its own old one. Supply-chain rules: lifecycle scripts off where the project allows, a `Minimum release age` (default 3 days, with the bot's `cooldown`), only the needed secrets, and suspicious installs held. `Never update` takes a package, an ecosystem, or a path; grouped bot PRs that keep such an update stay partly superseded. One rule for bot PRs everywhere: never close, merge, approve, comment on, or push to them.
- `dependency-updater` agent: runs `dependency-updates` with `developer`, `code-reviewer`, and `qa-tester`, opens or updates the hotfix and bugfix PRs, and stops; the PR follow-up (`pr-fix`, merge decision) takes over. A separate agent rather than an `issue-resolver` mode, because there is no issue to resolve: each run gathers many packages into at most two PRs.
- `docs/delivery-flow.md` describes the weekly dependency update path next to issue resolution.
- This repository runs the flow on itself: `.github/workflows/ai-dependency-update.yml` (Monday 15:00 UTC, after Dependabot, plus manual runs) with the profile `docs/ai/dependency-updates.md`. It is skipped while the `AGENT_APP_CLIENT_ID` variable is empty (a missing private key fails the run), installs with `npm ci --ignore-scripts`, passes only the agent App key and harness keys, sends non-urgent updates to `main` too (`Bugfix release branch: base`, no release branches here), and stops at the PRs (no PR follow-up workflows here).

### Changed

- Updated `rulesync` from 43.8.2 to 43.11.0 (supersedes Dependabot PR #11). The releases in between add targets and permission and hook fixes this repository does not use; `npm run generate` produces identical outputs.

## v0.7.0

### Added

- `delivery-orchestration` writes the release notes when every issue of a milestone is done: a new section at the top of the profile's `Release notes file` (heading from `Release heading`, version from `Release version`: the milestone name or the next patch, minor, or major version) that summarizes the merged task PRs, plus the `Version files`. Release branches take changes only through PRs, so the notes go in their own PR from `Release notes branch template` (default `feature/{release-slug}-release-notes`) into the release branch, which follows the task PR follow-up; the milestone PR is marked ready only after it merges. New `## Release notes` section in the delivery profile template; without `Release notes file` nothing changes.

### Fixed

- `delivery-orchestration` and `delivery-orchestrator` stop at a failed push, PR command, or dispatch instead of moving statuses and dispatching past it.
- `task-implementer` runs the reviewer and QA for every change, documentation included, tells QA when the caller already started the test environment, and sets the Project status field with every status label move.
- `docs/delivery-flow.md` describes the send-back limit (3 per milestone) next to the loop guard.

## v0.6.0

### Added

- Delivery flow: four skills that take a source ticket to reviewed PRs, each a separate non-interactive run. `business-refinement` turns a Jira ticket, GitHub issue, or GitHub milestone into a milestone with business-level issues, or comments the open questions on the source in its language. `technical-refinement` writes a technical plan per issue with `ticket-plan` and makes the milestone safe to build in parallel (disjoint areas or explicit dependencies, splits and merges). `readiness-review` moves each issue to ready or back to refinement with a reason. `delivery-orchestration` creates the milestone and task branches, starts unblocked issues up to `max-parallel` (dispatching the implement workflow in CI), and opens the milestone PR when every issue is done. See `docs/delivery-flow.md`.
- Delivery agents: `business-analyst`, `tech-lead`, `readiness-reviewer`, `delivery-orchestrator`, and `task-implementer` (`dev`, `quality-cycle`, and `pr-create` into the milestone branch). None of them merges.
- OpenCode agents: every agent is also generated as an OpenCode agent in `plugins/ai-skills/opencode/agent/<name>.md` (Rulesync `opencodev1` target, copied by `scripts/copy-opencode-agents.sh` in `npm run generate` and checked by `npm run check`), with the same body, `mode: all` so it runs as the main agent (`opencode run --agent <name>`) or as a subagent, no model, and `permission.edit: deny` for the read-only agents. `.opencode/` is gitignored.
- Shared `work-status` reference: one `status:<state>` label per issue, configurable labels, and the matching GitHub Project single-select field with configurable option names (`project-status-options`).
- One shared delivery profile, `docs/ai/delivery.md`, with the flow's inputs and defaults, including a `## Triage` section.
- `issue-resolver` agent: `intake` reads a source skill and keeps one deduplicated GitHub issue per source item, with a severity label from the delivery profile's hotfix criteria and the resolve label (`ai:resolve`); `resolve` fixes one issue on a hotfix branch into the default branch or a bugfix branch into the open release branch, runs the review and QA cycle, opens the PR, and stops. It never waits for approval and never merges.
- `sentry-issues` skill: lists unresolved Sentry issues with profile filters (projects, environment, period, minimum events and users, limit), reads events and in-app stack traces, writes tracker issue bodies with the dedupe marker `<!-- ai-issue source=sentry id=<id> -->`, and marks an issue resolved after merge when allowed. Credentials from `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, and optional `SENTRY_BASE_URL`.
- Shared `non-interactive` reference: in CI (`CI` or `GITHUB_ACTIONS`) or when a caller says so, no skill asks or waits; each question point uses its non-interactive default or posts one blocker comment that mentions the requester and says to reply `/ai-resume` (optionally with instructions) where the resume workflow runs. Used by `dev`, `pr-create`, `qa-e2e`, `ticket-plan`, `pr-fix` (`auto` in CI), `quality-cycle`, `ship`, `todo`, `work-cleanup`, `observability-triage`, `sentry-issues`, and the orchestrator agents.
- Every issue the delivery flow creates or refines carries triage: `business-refinement` sets category labels, Priority, Start and Target date, and an initial Size, Estimate, and Effort; `technical-refinement` revises them after the plan and splits anything above the largest size; `readiness-review` sends an issue with missing triage back to technical refinement; `delivery-orchestration` starts issues by Priority and Target date.
- Mermaid diagrams in the docs: the delivery flow, stage chaining and `/ai-resume`, the branch model, the task PR follow-up, issue resolution, and the status labels in `docs/delivery-flow.md`; agent delegation, the skills each agent follows, and the `quality-cycle` loop in `docs/claude-code-agents.md`.

### Changed

- Ticket access gains the tracker's REST API with credentials already in the environment (for Jira `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`) before the public URL option: read, comment, labels, and attachments, never printing the credentials.
- Triage reference covers Size, Effort, and Start and Target dates, a Size to Estimate scale, estimates from the history of similar closed work, GitHub Project fields and organization issue fields (the issue field wins when a project field mirrors it), and never overwrites values people set unless the scope changed, with a comment.
- `dev` can track the issue's status (`in-progress`, `in-review`) when a caller asks for it.
- Delivery steps leave a state a workflow can chain on: one status label per issue in scope, a blocker comment starting with `<!-- ai-delivery blocker stage=<stage> -->` and `Blocked: <line>` per blocked item, and a `Blocked:` list in each output. `task-implementer` never exits with the issue `in-progress`: an escalated cycle opens the PR labeled `ai:needs-human` (issue `in-review`), and an unclear requirement moves the issue to `technical-blocked`.
- `requested-by` input across the delivery flow, recorded in the milestone description as `<!-- ai-delivery requested-by=<login> -->`, used as assignee and milestone PR reviewer, and passed on to dispatched workflows that declare it.
- `business-refinement` with a GitHub milestone source treats the milestone's existing issues as the request and reorganizes them in place (rewrite with the original kept, retitle, split, merge); a blocked Jira source without a GitHub issue gets a tracking issue `JIRA:<key> - business refinement`; issues get an `## Attachments` section with each attachment's URL and a text description. Technical refinement splits or merges only for code reasons and downloads listed attachments.
- `delivery-orchestration` opens the milestone PR early as a draft that aggregates the task PRs, keeps its body current, marks it ready (requesting `requested-by`) when every issue is done, and after it merges moves every issue to `done` and closes the milestone.
- QA in CI: `qa-e2e`, `quality-cycle`, `qa-tester`, and `task-implementer` use a real browser on the scenarios for what the task changed when a CI setup command starts a test environment (new `QA in CI setup` and `QA browser` delivery profile lines, `CI setup` and `Browser tool` in the `qa-e2e` profile), and otherwise run targeted validation (focused tests for the new behavior, the app or API started headless to exercise the changed endpoints or commands, framework smoke checks) with a normal verdict from that evidence, never escalating only because there is no E2E setup.
- Branch model: release, feature, hotfix, and bugfix branches named by delivery profile templates (`Release branch template` default `release/{slug}`, `Feature branch template` default `feature/{release-slug}-{n}-{slug}`, `Hotfix branch template` default `hotfix/{slug}`, `Bugfix branch template` default `bugfix/{slug}`, plus `Bugfix release branch`). The milestone branch is the release branch; bugfix PRs target the open release branch (the oldest one when the profile names none, a blocker when there is none). No skill or agent hardcodes `feat/` or `fix/` anymore (`delivery-orchestration`, `milestone-delivery`, `nfse-compliance` with a new `Branch template` line, `ship`), and existing branches under older names are reused, never renamed. `work-cleanup` also protects `hotfix/*`.
- `merge-risk`: a `Base branches` list (exact names or patterns, or a caller-provided list) replaces the single base branch; an optional per-base table sets `Max risk to merge` and `Required human approvals` per base pattern; with 0 required approvals an empty review decision passes (only changes requested, or a review required by branch protection, holds), otherwise human approvals on the head commit are counted from the reviews, never from the review decision alone.
- Resume: handoffs and blocker comments tell the reader to reply `/ai-resume` (optionally with a stage and instructions) instead of ticking a checkbox. `docs/delivery-flow.md` documents the command, the per-run `instructions` input, the branch model, and issue resolution.
- `incident-responder` is now a deprecated alias of `issue-resolver`: it diagnoses with `observability-triage` and resolves a code defect through a GitHub issue and a PR, and no longer watches the PR or merges. The `observability-triage` profile drops its Automation section; fix automation lives in the delivery profile.
- `pr-create` and `ticket-create` take an assignee and skip `--assignee @me` with a GitHub App or bot token, where it fails. Ticket access maps Jira inline images to attachments with `expand=renderedFields`.
- Ticket skills (`ticket-ask`, `ticket-plan`, `ticket-create`, `dev`, `pr-create`, `review-changes`) download and read ticket attachments and inline images instead of skipping them: through the tracker's download action, including one an MCP server exposes only through discovery (such as the Atlassian server's Jira attachment download), then a tracker CLI or the REST API with credentials from the environment. Files go to a temp directory, are never executed, and are deleted afterwards.
- `pr-shepherd` takes a `Settle` input: `wait` (default) watches CI and new comments as before; `none` does one round and finishes with `awaiting events`, for event-driven runs started by a CI workflow that reacts to review events.
- `nfse-compliance` reads `PR follow-up` from the profile: `agent` (default) keeps the watch loop; `events` handles the feedback already on the PR once with `pr-shepherd` (Settle `none`) and stops with `awaiting review`. A resumed run on an approved PR still goes on to the merge decision.
- The `nfse-technical-note-analysis` profile template gains the `PR follow-up` Automation value, and `pr-fix` notes that `auto` mode suits event-driven runs.

## v0.5.0

### Added

- `work-cleanup` skill: after work is finished, lists the branches, worktrees, and optionally remote branches it left behind, classifies each as safe to remove or keep with a reason (protected, current, open PR, uncommitted changes, unpushed or unmerged commits), and deletes only the items the user confirms, never by force. Remote branches and `git branch -D` items are confirmed separately.

## v0.4.1

### Changed

- `nfse-compliance` reconciles an existing issue with the current profile and official sources before resuming it (decision, labels, estimate, due date, milestone), follows the profile's milestone policy (release milestone for deadline work, tracking milestone for watched work), and implements required changes from any source item the profile lists as implementable, not only technical notes.
- `nfse-compliance` searches open PRs and issues for the same change before branching, so two items about one change never open two PRs, and may prepare a production switch before the official date, which the merge decision holds until that date as a hard gate. A resumed issue is only reconciled, never re-created. Its report counts reconciled issues.
- The `nfse-technical-note-analysis` profile template gains the `Milestone policy`, `Awaiting-answer label`, and `Implementable sources` Automation values.

## v0.4.0

### Added

- Claude Code plugin `ai-skills` (`/plugin marketplace add fbrissi/ai-skills`, then `/plugin install ai-skills@fbrissi`) with every skill and nine agents, generated by Rulesync from `.rulesync/subagents/`.
- Worker agents: `code-reviewer`, `qa-tester`, `developer`, and `ci-investigator`.
- Orchestrator agents: `milestone-delivery` (milestone issues to reviewed and QA-approved PRs), `pr-shepherd` (open PR to approval), `incident-responder` (observability error to root cause, questions or a fix PR, optional merge), `inpi-watch` (RPI to tracked issues with labels and deadlines), and `nfse-compliance` (NFS-e technical note to estimated issues, implementation, PR, optional merge).
- `observability-triage` skill: traces a production error from Sentry, Datadog, or another tool to its root cause, with confidence and a recommendation. Read-only.
- `merge-risk` skill: rates a PR's production risk 1-5, checks the merge gates, and merges only when auto-merge is on, a human approved, and the rating is within the limit.
- `ticket-create` and `ticket-plan` set triage fields (estimate, category, priority, due date) when asked, per tracker.

### Changed

- `quality-cycle` delegates its Reviewer, QA, and Developer roles to the `code-reviewer`, `qa-tester`, and `developer` agents when they are installed.
- The `inpi-trademark-watch` and `nfse-technical-note-analysis` profile templates gain an Automation section read by their agents.

## v0.3.3

### Added

- `review-changes` loads a security and privacy reference when a change touches authentication, tokens, permissions, tenancy, personal data, secrets, storage, or retention. It covers access policy, account enumeration through status or timing, tenant filters on every query, secrets and personal data in logs and responses, LGPD purpose and retention for new data, deletion reach, and injection.

## v0.3.2

### Changed

- `review-changes` supports cumulative coverage for PRs too large for one pass: partial reviews publish `Covered:` / `Not covered:` lines and never approve, later passes read only the uncovered areas, and the PR is approved once the passes together cover every changed file with no unresolved finding. Output gains a `Coverage:` line.

## v0.3.1

### Changed

- `quality-cycle` keeps scenarios that QA marks `blocked` for lack of user input (credentials, certificates, devices) open until a fresh, delegated QA run executes them after the user provides what is missing; the orchestrator only performs the step that needs the user. The cycle no longer finishes with blocked scenarios in scope unless the user accepts it.
- `quality-cycle` requires scheduled jobs, queue consumers, and their e-mails to be triggered on purpose, and the profile template gains a `Scheduled job triggers` field.

## v0.3.0

### Added

- Add `bdd-scenarios`, which maps an application's features from its routes, views, API, docs, and tests and writes Gherkin feature files with priority, role, viewport, e-mail, and sandbox tags, a coverage matrix (feature × scenario × role), and an unmapped list for owner input.
- Add `qa-e2e`, which runs BDD scenarios in a real browser against a local or named staging environment, reviews UX/UI at desktop and mobile viewports, follows e-mail links through a local mail catcher, and writes a report with screenshots and an APPROVED or CHANGES REQUIRED verdict. Test environments and test credentials only.
- Add `quality-cycle`, which loops review (`review-changes`) and QA (`qa-e2e`) with developer fixes (`dev`) until both approve or a round limit escalates to the user, with full-diff reviews, sibling-path fixes, triage of lows into follow-ups, a cycle log, and a single push. Every referenced skill has a fallback.

## v0.2.0

### Changed

- Ticket handling is provider-agnostic: skills detect tracker URLs, `Closes ABC-123`-style keys, and branch-name keys (`feature/dev-420-x` -> `DEV-420`), then use whatever access exists, in order: an MCP server or connector, a project or harness tool, an authenticated CLI, or a public URL.
- `review-changes` no longer stops when a referenced ticket cannot be loaded. It reviews the diff alone, notes the missing ticket in its output and published review, and keeps the `Published:` line contract. Ticket skills (`ticket-ask`, `ticket-plan`, `ticket-create`, `dev`, `pr-create`) still stop and say which access is needed.

### Security

- Run the dependency audit through `scripts/audit-high.mjs`, which fails on high or critical advisories (or when the audit cannot complete) except dated entries in `audit-allowlist.json`. Allow the unpatched `picomatch` ReDoS advisory (GHSA-fc5q-39xc-vjpf), reachable only through dev tooling, until 2026-12-31.

## v0.1.1

### Changed

- Move the Code Review, release-note check, and release workflows to the shared reusable workflows in [`fbrissi/github-actions@v1`](https://github.com/fbrissi/github-actions). `code-review.yml`, `release.yml`, and `release-orchestrator.yml` are now thin callers; the review still uses the `review-changes` skill from the pull request's base commit.
- Dispatch Code Review on `main` instead of the pull request branch, so a pull request can no longer change its own reviewer workflow and open pull requests use the current review setup without a rebase.

## v0.1.0

### Added

- Add 11 harness-agnostic skills: `learn`, `skill-authoring`, `ticket-plan`, `ticket-ask`, `ticket-create`, `pr-create`, `pr-fix`, `review-changes`, `dev`, `ship`, and `todo`, adapted from the Kompass command set.
- Add `pr-checks`, which diagnoses failing PR checks (failing step, real error, cause class, fix) with `failed-checks.sh`, including dispatched runs and API check runs.
- Add `inpi-trademark-watch`, which analyzes an INPI RPI Marcas issue for a watched trademark and bundles `check-inpi-rpi.rb` to download issues.
- Add `nfse-technical-note-analysis`, which maps an NFS-e Nacional technical note to code changes and a homologation-first rollout plan.
- Add `flow-video-ad`, which plans a Google Flow ad with real screen footage and assembles the final video.
- Add project profiles (`docs/ai/<skill>.md`) so domain skills read project-specific values instead of hardcoding them.
- Add `pr-context.sh`, which loads a pull request's metadata, checks, reviews, comments, and open threads in one GraphQL call.
- `review-changes` ends with a stable `Published:` line, including `skipped (...)` values, so automation can tell a deliberate skip from a failure.
- Install and update with the `skills` CLI (`npx skills add fbrissi/ai-skills`, `npx skills update`), with Rulesync sources as an alternative.
- Commit the generated `AGENTS.md` and `CLAUDE.md` so agents get the repo guidance from a plain checkout.
- Add Quality Checks, Code Review (the `review-changes` skill run by OpenCode or Claude Code, picked with `AI_HARNESS`), and CHANGELOG-driven release workflows.

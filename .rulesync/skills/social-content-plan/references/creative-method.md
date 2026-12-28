# Creative method

Write like an advertising agency that studied the brand and the business: every post starts from something true about the reader's month, shows one concrete thing the product does about it, and sounds like the brand, not like a product sheet. The method adds craft; it never relaxes a rule. Claims still come only from the profile's sources, the `copy-guard` gate still decides, and the AI tells it lists stay out.

When the `copywriting` skill is installed, use it for the message and the headline; when the `social` skill is installed, use it for the platform's formats and hooks. Without them, this file is enough.

## Inputs from the profile

- **Brand**: positioning, personality, audience pains in the audience's own words, messaging pillars, and good and bad copy examples. Imitate the good examples' moves (concrete scene, plain verbs, one idea); never reuse their sentences across batches. When the profile has no Brand section, derive a short one from Audience, Goal, Offer, and Voice, say so in the output, and keep to it.
- **Strengths to feature**: the ranked list of the product's strengths, each with its mechanism sentence, source, and minimum share per batch. Plan the batch so every strength reaches its minimum share before a lower-ranked one repeats; without the section, take strengths from Allowed claims and say so in the output.
- **Audience**, **Calendar hooks**, **Allowed claims**, **Voice and style**, and the previous four batches (what was already said, opened, and closed), plus the same week's batches of the other platforms when they exist (their themes and headlines).

- **Pains** and **story structures** (Parameters `pains` and `story`, optional): the catalog of problems the product answers, and the orders in which the project tells a story. The plan assigns one of each to every item.

## Beats and structures

A structure is an ordered list of beats, and the project chooses its names, order, and length. A beat is a job in the story, not a fixed scene:

| Beat | Its job |
|---|---|
| `hook` | stop the reader: a question, a result, a number, or the pain itself |
| `pain` | make the problem visible, in the reader's words, with a generic illustration |
| `turn` | one line that changes the mood from the problem to the answer |
| `solution` | the mechanism, on the product's real screen |
| `proof` | the evidence: the result on a real screen, or a sourced fact |
| `offer` | what it costs or how long it is free, the conditions, and the button |
| `cta` | the next step, without an offer |

`problem-first` (hook, pain, turn, solution, offer) is only the default example; a project may open with the result, answer a question in two beats, or add beats of its own. Follow the item's structure in the media, and let the caption enter the same way. Write the pain from its `statement`, never exaggerated, never blaming the reader, and never naming who causes it. The answer is always the pain's `strength`: if that strength does not solve the pain as written, report it instead of stretching the copy. Vary the pains as the plan assigns them; do not go back to the easiest one.

## 1. Creative brief, per item, before any copy

Write it in the item's `notes` (a few short lines), before writing a word of the caption or the card:

- **Who and when**: the segment and the moment of their month or year (closing the month, a deadline from Calendar hooks, the recess, a new client).
- **Insight**: one sentence the reader would say about that moment, in their words ("todo fim de mês eu emito as mesmas notas de novo"), taken from the item's `pain` when it has one, else from the profile's audience pains. The insight is the reader's problem, not the product's feature; the feature comes in as the mechanism.
- **Strength** (mandatory when the profile has Strengths to feature): the id of the strength this item features, from that list.
- **Screen** (mandatory for items with media): the id of the profile screen that shows the mechanism's data (a form with filled fields, a list with values, a catalog, a generated result), from the plan's `screens.hero` for the main image of a card, cover, or hook and `screens.step` only for later steps of a carousel or video. A confirmation dialog, modal, toast, loading or empty state, or menu alone never carries a card, cover, or hook, and neither does a crop of a screen down to one. Without a `screens` list in the profile, apply the same rule by looking at the screenshot.
- **Mechanism** (mandatory): one concrete sentence of what the product does about the insight, as subject + verb + result ("a recorrência gera a nota do mês com o valor do contrato"), with its source (the strength's source or an allowed claim's). It names the product's real action and object, not a benefit ("mais agilidade" is not a mechanism). The item states it in the copy and shows it in the media (the field, button, or result on a real screen). No sourced mechanism, no item: pick another strength.
- **Single-minded message**: the one thing the reader should take away, in at most twelve words.
- **Pillar**: which of the profile's messaging pillars it serves; rotate pillars across the batch.
- **Angle**: how the post enters. Pick one and do not repeat it in more than two items of a batch: a scene from the reader's day, a question they ask themselves, a date from Calendar hooks, a small how-to, a rule and who it applies to, a before and after in their routine, a detail of the product shown on a real screen.
- **Scene**: one concrete example (who, which document, which day of the month) that makes the message visible. Fictitious names only, and numbers only when the profile allows them.
- **Proof**: the allowed claim and its source that make the message true, one source per claim. No proof, no message: pick another.
- **Call to action**: one, matched to the item (learn the step, see the screen, test in the free plan). The offer closes at most one or two items of a batch unless the profile says otherwise.

## 2. Copy, from the brief

- Open with the insight, the scene, or the date, in the reader's words, or with the mechanism's result. The product name comes in as the answer, not as the subject of the first sentence.
- State the brief's mechanism in the copy, in plain words: what the reader does or sees in the product and what comes out. The reader's moment may open the post, but a post that never says what the product does about it fails the brief.
- One idea per post. Cut every sentence that does not serve the single-minded message.
- Concrete nouns and verbs from the audience's vocabulary; no generic benefit ("mais agilidade", "simplifique sua rotina", "save time") that would fit any product (the portability test).
- No product-description sentences ("O <produto> permite que você…", "<Product> lets you…") and no feature lists: name one mechanism, inside the scene, with its concrete object (the field, the list, the document).
- Vary rhythm: mix a short sentence with a longer one; do not give every caption the same length or the same shape.
- Card and video text come from the same brief: the headline carries the message or the mechanism's result in at most eight words, the lead the scene or the proof, never the caption repeated. The media shows the mechanism: the real screen with its data (the filled field, the list, the result) highlighted, not the button press or the confirmation that ends the flow.
- Headlines and sentences given as examples in the profile or the campaign brief are models of a move, never text to reuse verbatim. Write each headline from the item's own mechanism and scene; `copy-guard`'s `reused-headline` rule fails a headline equal or near-equal (80% of the words) to an example, to a headline of the last four batches of any platform, or to another headline of the batch, and the item is rewritten before the batch goes to review.
- Keep the profile's voice and its rules (forbidden words, required lines, how to write dates).

## 3. Batch pass, before the guard

Read every caption and card headline of the batch side by side, with the same week's headlines of the other platforms, and rewrite until:

- No two items share a skeleton (for example "<fact>. <Product> <verb>… <offer>. <CTA>."), an opening, a closing, or a sentence start ("Com o <produto> você pode…").
- The same topic (strength and mechanism) and the same headline do not repeat across platforms in one week: the same strength may appear on two platforms only with a different mechanism, scene, or angle (an X or Threads item that retells another platform's theme counts as that theme, in its own words), and a headline is never reused. No headline or sentence copies an example from the profile or the brief verbatim.
- The strengths reach the minimum share per batch the profile gives them, in rank order.
- Angles and pillars are spread; at most two items per angle.
- The offer and the generic call to action ("link na bio", "link in bio") are phrased for each item or left out where the brief's CTA is another one.
- Each caption still passes the portability test and sounds like the profile's good examples, not its bad ones.

## 4. Specificity review

Read each item once more, caption and media text, and list every finding as `<item>: <pattern> "<quote>" -> <rewrite>`, the rewrite in full:

| Pattern | What it looks like | Rewrite |
|---|---|---|
| Redundancy | two sentences that say the same thing; a lead that repeats the headline | Keep one; use the space for the mechanism or the scene |
| Vague word | "solução", "facilidade", "praticidade", "mais agilidade", "otimize", "simplifique"; "solution", "ease", "save time" | The concrete object and action: which field, list, document, or step |
| Adjective doing the selling | "rápido", "fácil", "completo", "inteligente", "intuitive" carrying the claim | The fact that makes it so (what happens, in which step), or cut |
| Quantity promise | "um clique", "um ou dois campos", "em segundos", "poucos passos", "2 cliques"; "one click", "in seconds" | The real steps, or the claim's sourced number; cut it when the profile has no source |
| Claim without one source | a claim with no source, or two claims leaning on one vague source | One claim, one source from the item's `sources` |
| Mechanism missing | the item never says what the product does (subject + verb + result) | Add the brief's mechanism sentence in the reader's words |

Fix every finding before the guard; the review passes when the list is empty. Then run the `copy-guard` skill on the manifest; its `repeated-template` warning flags a sentence, an opening, or a sentence start repeated in three or more items, and its `vague-benefit` and `quantity-promise` rules catch the plain cases of this review mechanically.

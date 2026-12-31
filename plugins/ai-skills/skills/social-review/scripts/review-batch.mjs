#!/usr/bin/env node
// Review step of a social content batch: uploads media to Google Drive (<root>/<Platform>/<YYYY-MM-DD HH-mm>/<item
// date>/, one folder per generate run, with a README.md for people), renders the GitHub review issue body with a
// hidden machine-readable marker, reads the marker back, lists reviewer /adjust requests, and downloads approved
// media for the publishers.
// Usage:
//   review-batch.mjs upload <manifest.json> [--profile <md>] [--root <name>] [--no-share]
//   review-batch.mjs issue-body <manifest.json> [--profile <md>]
//   review-batch.mjs revision-comment <manifest.json> --changed <id,id> [--profile <md>]
//   review-batch.mjs bump <manifest.json> --changed <id,id> [--note <text>]
//   review-batch.mjs set-issue <manifest.json> --issue <n> --url <issue URL> [--profile <md>]
//   review-batch.mjs readme <manifest.json> [--profile <md>]
//   review-batch.mjs costs <manifest.json> [--profile <md>] [--usage <usage.jsonl>] [--revision <n>]
//   review-batch.mjs marker <issue-body.md|-> [--out <manifest.json>]
//   review-batch.mjs adjust-requests --issue <n> [--repo owner/name]
//   review-batch.mjs approve --issue <n> --comment-id <id> --out <manifest.json> [--repo owner/name] [--profile <md>]
//   review-batch.mjs fetch <manifest.json>
//   review-batch.mjs visual-qa-checks --profile <md> [--lang pt-BR|en]
// Exits 1 on an error, and 4 when upload, issue-body, or revision-comment is refused by the copy guard gate.
// Env: GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, GOOGLE_DRIVE_REFRESH_TOKEN (upload, fetch);
//      GH_TOKEN or GITHUB_TOKEN and GH_REPO or GITHUB_REPOSITORY (adjust-requests).
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { learnedLines } from "./social-learned.mjs";
import { Drive, fileUrl, folderUrl, md5 } from "./drive.mjs";
import { GUARD_REPORT, GUARD_REPORT_SCHEMA, approvalErrors, approveManifest, composeText, costSummary, failedItemErrors, guardedCopyHash, isMain, linkPlacement, loadManifest, priceErrors, readGuardReport, readProfileConfig, readUsage, replyText, resolveMediaPath, saveManifest } from "./social-manifest.mjs";

export const PLATFORM_NAMES = { facebook: "Facebook", instagram: "Instagram", youtube: "YouTube", linkedin: "LinkedIn", x: "X", threads: "Threads" };
import { MARKER, decodeMarker } from "./social-marker.mjs";

export { MARKER, decodeMarker };
export const MAX_BODY = 65000;

export class ReviewError extends Error {}

/** The copy guard gate refuses the batch. The CLI exits with this code, so a workflow can tell it from other errors. */
export class GateRefusal extends ReviewError {
  exitCode = 4;
}

const LABELS = {
  pt: { music: "Música", license: "licença", evidence: "evidência", ai: (item, platform) => `IA: ${[item.ai_audio ? "narração sintética" : null, item.synthetic_media ? "imagens geradas por IA" : null].filter(Boolean).join(" e ")} (${platform === "x" ? "made_with_ai no post do X" : platform === "threads" ? "rótulo de IA do Threads (is_made_with_ai)" : `rótulo de IA na Meta${item.synthetic_media ? ", containsSyntheticMedia no YouTube" : ""}, aviso no texto do LinkedIn`})`, title: (p, d, n) => `${p}: lote de ${d} (${n} ${n === 1 ? "item" : "itens"})`, date: "Data", type: "Tipo", text: "Texto", drive: "Drive", folder: "pasta", how: "Como revisar", howText: (adjust, approve) => `Comente \`${adjust} <id>: <o que mudar>\` (um ou mais itens) para refazer só o que pedir, ou \`${approve}\` para aprovar e publicar o lote. Só comentários de quem tem permissão de escrita contam.`, full: "Textos completos", sources: "Fontes", credits: "Créditos", next: "próxima execução", revision: (n) => `Revisão ${n}`, changed: "Itens refeitos", synthetic: "contém mídia sintética (IA)", link: "Link", sent: { preview: "prévia do link", text: "no fim do texto", inText: "no texto", reply: "numa resposta ao próprio post (o X cobra mais por post com link)", none: "não enviado: o Instagram não tem link clicável; use o link na bio" }, reply: "Resposta ao próprio post", noUtm: "nenhuma", inMedia: "Texto na mídia (do spec; revise como a legenda)", fields: { kicker: "Chamada", headline: "Título", title: "Título", lead: "Texto", body: "Texto", badge: "Selo", voice: "Narração", offer: "Oferta", illustration: "Ilustração" }, readme: { batch: "Lote", platform: "Plataforma", created: "Criado em", issue: "Issue de revisão", noIssue: "ainda não aberta", revision: "Revisão", approval: "Aprovação", schedule: "Agenda", time: "Horário", files: "Arquivos", status: "Situação", notes: "Créditos e avisos de IA", none: "Nenhum item com créditos, música ou IA.", generated: "Gerado a partir do manifest.json do lote a cada envio ou revisão. Não edite: a próxima atualização substitui este arquivo.", cost: "Custo de geração (campanha)", approvalStatus: { pending: "pendente", approved: "aprovado", rejected: "rejeitado" }, itemStatus: { review: "em revisão", approved: "aprovado", scheduled: "agendado", published: "publicado", failed: "falhou", unknown: "a verificar", skipped: "ignorado", manual: "publicação manual" } }, costs: { heading: "Custos de geração", thisRun: (n) => `Revisão ${n} (esta execução)`, tool: "Ferramenta", detail: "Detalhe", quantity: "Quantidade", cost: "Custo estimado (USD)", total: "Total", noPrice: "preço não configurado", unpriced: "sem os itens sem preço", none: "Nenhuma ferramenta paga usada nesta execução.", campaign: (n) => `Campanha até agora (revisões 1 a ${n})`, campaignNone: "nenhuma ferramenta paga", note: "Estimativas com os preços do perfil (`costs.prices`). Só ferramentas pagas usadas para gerar o conteúdo; sem tokens de IA, assinaturas ou infraestrutura.", units: { characters: "caracteres" } } },
  en: { music: "Music", license: "license", evidence: "evidence", ai: (item, platform) => `AI: ${[item.ai_audio ? "synthetic narration" : null, item.synthetic_media ? "AI-generated footage" : null].filter(Boolean).join(" and ")} (${platform === "x" ? "made_with_ai on the X post" : platform === "threads" ? "Threads AI label (is_made_with_ai)" : `Meta AI label${item.synthetic_media ? ", YouTube containsSyntheticMedia" : ""}, LinkedIn text disclosure`})`, title: (p, d, n) => `${p}: batch of ${d} (${n} ${n === 1 ? "item" : "items"})`, date: "Date", type: "Type", text: "Text", drive: "Drive", folder: "folder", how: "How to review", howText: (adjust, approve) => `Comment \`${adjust} <id>: <what to change>\` (one or more items) to redo only what you ask for, or \`${approve}\` to approve and publish the batch. Only comments from people with write access count.`, full: "Full copy", sources: "Sources", credits: "Credits", next: "next run", revision: (n) => `Revision ${n}`, changed: "Items redone", synthetic: "contains synthetic (AI) media", link: "Link", sent: { preview: "link preview", text: "at the end of the text", inText: "in the text", reply: "in a self-reply (X charges more for posts with a link)", none: "not sent: Instagram links are not clickable; use the link in bio" }, reply: "Self-reply", noUtm: "none", inMedia: "Text in the media (from the spec; review it like the caption)", fields: { kicker: "Kicker", headline: "Headline", title: "Title", lead: "Lead", body: "Body", badge: "Badge", voice: "Narration", offer: "Offer", illustration: "Illustration" }, readme: { batch: "Batch", platform: "Platform", created: "Created at", issue: "Review issue", noIssue: "not open yet", revision: "Revision", approval: "Approval", schedule: "Schedule", time: "Time", files: "Files", status: "Status", notes: "Credits and AI notices", none: "No item has credits, music, or AI.", generated: "Generated from the batch's manifest.json on every upload or revision. Do not edit: the next update replaces this file.", cost: "Generation cost (campaign)", approvalStatus: { pending: "pending", approved: "approved", rejected: "rejected" }, itemStatus: { review: "in review", approved: "approved", scheduled: "scheduled", published: "published", failed: "failed", unknown: "to check", skipped: "skipped", manual: "manual post" } }, costs: { heading: "Generation costs", thisRun: (n) => `Revision ${n} (this run)`, tool: "Tool", detail: "Detail", quantity: "Quantity", cost: "Estimated cost (USD)", total: "Total", noPrice: "price not configured", unpriced: "excluding unpriced rows", none: "No paid tool used in this run.", campaign: (n) => `Campaign so far (revisions 1 to ${n})`, campaignNone: "no paid tool", note: "Estimates from the profile prices (`costs.prices`). Only paid tools used to generate the content; no AI tokens, subscriptions, or infrastructure.", units: { characters: "characters" } } },
};

/** The built-in visual QA checks every item's media gets, in review order: [name, passes when]. */
export const VISUAL_QA = {
  pt: [
    ["Mecanismo", "a mídia mostra exatamente o mecanismo que o item afirma, na tela real dessa ação"],
    ["Destaque", "o campo, botão ou resultado do item está destacado (callout, cursor, zoom) e legível no celular"],
    ["Título", "no máximo 8 palavras, sem repetir outro item deste lote nem de outra plataforma na mesma semana"],
    ["Bordas", "nenhuma palavra, campo ou botão cortado nas bordas da imagem ou do quadro"],
    ["Vazio", "área vazia de no máximo cerca de 25% da imagem"],
    ["Gancho 2 s", "vídeo: tela real ou resultado visível nos primeiros 2 s"],
    ["Passos", "vídeo: 2 a 4 passos do mecanismo, cada um com zoom, callout ou cursor na área que cita"],
    ["Legendas", "vídeo: legenda gravada em toda cena falada, gancho e CTA incluídos"],
    ["CTA", "o texto do botão corresponde ao que o link faz e o domínio visível é o do link"],
    ["Rótulos", "os rótulos exigidos pelo perfil (por exemplo \"Tela real · dados fictícios\", o aviso da tela) presentes e mais discretos que o título"],
  ],
  en: [
    ["Mechanism", "the media shows exactly the mechanism the item states, on the real screen of that action"],
    ["Highlight", "the field, button, or result the item talks about is highlighted (callout, cursor, zoom) and legible on a phone"],
    ["Headline", "at most 8 words, not used by another item of this batch or another platform's batch of the same week"],
    ["Edges", "no word, field, or button cut at the image or frame edges"],
    ["Empty area", "blank space at most about 25% of the image"],
    ["Hook 2 s", "video: a real screen or result visible within the first 2 s"],
    ["Steps", "video: 2 to 4 steps of the mechanism, each with a zoom, callout, or cursor on the area it names"],
    ["Subtitles", "video: burned-in subtitles on every spoken scene, hook and CTA included"],
    ["CTA", "the button text matches what the link does, and the visible domain is the link's domain"],
    ["Labels", "the profile's required labels (for example \"Tela real · dados fictícios\", the screen disclaimer) present and quieter than the headline"],
  ],
};

/** The bullet items of the profile's `### Visual QA` section (under Brand), in order; [] without one. */
export function profileVisualQa(profileText) {
  const match = /^###\s+Visual QA\b[^\n]*\n([\s\S]*?)(?=^#{1,3}\s|(?![\s\S]))/im.exec(String(profileText ?? ""));
  if (!match) return [];
  return match[1].split("\n").map((line) => /^\s*[-*]\s+(.+?)\s*$/.exec(line)?.[1]).filter((item) => item && !/^<.*>$/.test(item));
}

/**
 * The visual QA checklist: the built-in checks, then the profile's own `### Visual QA` items as P1..Pn, each as
 * {id, name, passes, source}. The markdown output is what the agent fills per item for the review comment.
 */
export function visualQaChecklist(profileText, lang = "pt-BR") {
  const group = String(lang).toLowerCase().startsWith("pt") ? "pt" : "en";
  const builtIn = VISUAL_QA[group].map(([name, passes]) => ({ id: name, name, passes, source: "skill" }));
  const extra = profileVisualQa(profileText).map((passes, index) => ({ id: `P${index + 1}`, name: `P${index + 1}`, passes, source: "profile" }));
  return [...builtIn, ...extra];
}

export function visualQaMarkdown(checks, lang = "pt-BR") {
  const pt = String(lang).toLowerCase().startsWith("pt");
  const lines = [`| ${pt ? "Checagem" : "Check"} | ${pt ? "Passa quando" : "Passes when"} | ${pt ? "Origem" : "Source"} |`, "|---|---|---|"];
  for (const check of checks) lines.push(`| ${check.name} | ${check.passes.replace(/\|/g, "\\|")} | ${check.source === "profile" ? (pt ? "perfil" : "profile") : "skill"} |`);
  const columns = `| Item | ${checks.map((check) => check.name).join(" | ")} |`;
  return `${lines.join("\n")}\n\n${pt ? "Colunas do comentário" : "Comment columns"}:\n\n${columns}\n|${checks.map(() => "---|").join("")}---|\n`;
}

const COUNTERS = { pt: "Responde à concorrência", en: "Answers a competitor move" };
/** The item's `Counters: <angle> (<competitor>: <ids>)` notes lines (from a competitive brief), as one review line. */
const counterLine = (item, manifest) => {
  const counters = String(item.notes ?? "").split("\n").map((line) => line.match(/^\s*Counters:\s*(.+)$/i)?.[1]?.trim()).filter(Boolean);
  return counters.length ? `${String(manifest.language).toLowerCase().startsWith("pt") ? COUNTERS.pt : COUNTERS.en}: ${counters.map(cell).join("; ")}` : null;
};

const FAILED = {
  pt: { heading: "Itens fora do lote (não passaram no copy guard)", note: (adjust) => `Não entram na aprovação nem na publicação. Para tentar de novo, comente \`${adjust} <id>: <o que mudar>\`.`, corrections: "Correções", reason: "Motivo", orphans: (stories, id) => `Stories ${stories} ficaram no lote sem o post ${id} a que estavam ligados e saem sozinhos na data deles: confira se ainda fazem sentido.` },
  en: { heading: "Items left out of the batch (failed the copy guard)", note: (adjust) => `They are not part of the approval and are never published. To try again, comment \`${adjust} <id>: <what to change>\`.`, corrections: "Corrections", reason: "Reason", orphans: (stories, id) => `Stories ${stories} stay in the batch without the post ${id} they were attached to and go out alone on their own date: check that they still make sense.` },
};

/** Text inside a code span of a table cell, where HTML, links, and mentions are inert. */
const inert = (text) => `\`${cell(String(text ?? "").replace(/`/g, "'").replace(/\\+(?=\s*\|)/g, "")) || "-"}\``;

const plain = (text) => String(text ?? "").replace(/[^\w-]/g, "");

/** The failed_items section of the review issue and of a revision comment, or [] without any. */
export function failedLines(manifest, { adjust, labels }) {
  if (!manifest.failed_items?.length) return [];
  const f = String(manifest.language).toLowerCase().startsWith("pt") ? FAILED.pt : FAILED.en;
  const why = ({ rule, reason, excerpt }) => [rule, reason, excerpt].filter(Boolean).map(inert).join(": ");
  const attached = new Set(manifest.items.flatMap((item) => item.with_stories ?? []));
  const orphans = manifest.failed_items.map((entry) => [entry.id, (entry.item?.with_stories ?? []).filter((id) => !attached.has(id) && manifest.items.some((item) => item.id === id))]).filter(([, stories]) => stories.length);
  return [
    `### ${f.heading}`,
    "",
    `| ${labels.date} | ${labels.type} | id | ${f.corrections} | ${f.reason} |`,
    "|---|---|---|---:|---|",
    ...manifest.failed_items.map((entry) => `| ${plain(entry.date)} | ${plain(entry.type)} | ${inert(entry.id)} | ${entry.corrections} | ${entry.failures.map(why).join("<br>")} |`),
    "",
    f.note(adjust),
    "",
    ...orphans.flatMap(([id, stories]) => [f.orphans(stories.map(inert).join(", "), inert(id)), ""]),
  ];
}

/** Refuses a batch with nothing to review, or that lists a failed item among its items. */
function assertReviewable(manifest) {
  if (!manifest.items?.length) throw new ReviewError(`nothing to review: ${manifest.failed_items?.length ? "every item failed the copy guard" : "the batch has no items"}`);
  const errors = failedItemErrors(manifest);
  if (errors.length) throw new ReviewError(errors.join("; "));
}

/**
 * A batch restored from its issue whose copy is the one the reviewer approved: a publisher run, which changes only
 * `state`, renders the body again to save it. An adjust bumps the revision, which takes the approval back.
 */
const isApprovedRestore = (report, manifest, manifestDir) => report.status === "correcting" && Boolean(report.restored_sha256) && report.batch_id === manifest.batch_id && !approvalErrors(manifest).length && report.restored_sha256 === guardedCopyHash(manifest, manifestDir, { specs: false });

/**
 * Refuses a batch whose last copy guard gate did not pass, or whose copy changed since. Without --gate there is no
 * report. `allowRestored` lets an approved batch through right after its restore.
 */
function assertGatePassed(manifest, manifestDir, { allowRestored = false } = {}) {
  const path = join(manifestDir, GUARD_REPORT);
  if (!existsSync(path)) return;
  let report;
  try {
    report = readGuardReport(path);
  } catch (error) {
    throw new GateRefusal(error.message);
  }
  if (allowRestored && isApprovedRestore(report, manifest, manifestDir)) return;
  if (report.status !== "passed") throw new GateRefusal(`the copy guard gate is ${report.status} (${path}); run copy-guard.mjs --gate until it passes`);
  if (report.batch_id !== manifest.batch_id) throw new GateRefusal(`${path} belongs to another batch (${report.batch_id}); run copy-guard.mjs --gate`);
  if (report.content_sha256 !== guardedCopyHash(manifest, manifestDir)) throw new GateRefusal(`the copy changed after the copy guard gate (${path}); run copy-guard.mjs --gate again`);
}

const labelsFor = (manifest) => (String(manifest.language).toLowerCase().startsWith("pt") ? LABELS.pt : LABELS.en);
/** Review-issue commands from the profile (review.commands); publish and republish drive the publishers' --item and --item --repeat. */
export const commands = (review = {}) => ({ adjust: review.commands?.adjust ?? "/adjust", approve: review.commands?.approve ?? "/aprove", publish: review.commands?.publish ?? "/publicar", republish: review.commands?.republish ?? "/republicar" });

/**
 * Usage with the entries of revisions before `revision` folded into one aggregate per revision, service, voice,
 * detail, and unit (same quantities, so totals and costs stay identical); the current revision stays detailed.
 * Aggregates have deterministic ids and list the ledger ids they replace in `sources`, so folding again changes
 * nothing and mergeUsage never adds a folded entry twice.
 */
export function compactUsage(usage, revision) {
  const kept = [];
  const folded = new Map();
  for (const entry of usage ?? []) {
    const entryRevision = entry.revision ?? 1;
    if (entryRevision >= revision) { kept.push(entry); continue; }
    const key = JSON.stringify([entryRevision, entry.service, entry.voice ?? null, entry.detail ?? null, entry.unit]);
    const aggregate = folded.get(key) ?? { id: `r${entryRevision}:${entry.service}:${entry.voice ?? entry.detail ?? "-"}:${entry.unit}`, service: entry.service, unit: entry.unit, quantity: 0, revision: entryRevision, ...(entry.voice ? { voice: entry.voice } : {}), ...(entry.detail ? { detail: entry.detail } : {}), sources: [] };
    aggregate.quantity += entry.quantity;
    aggregate.sources.push(...(entry.sources ?? [entry.id]));
    folded.set(key, aggregate);
  }
  for (const aggregate of folded.values()) aggregate.sources = [...new Set(aggregate.sources)].sort();
  return [...folded.values(), ...kept];
}

/** The marker of a manifest; earlier revisions' usage is folded (compactUsage) so the marker does not grow per call. */
export function encodeMarker(manifest) {
  const compact = manifest.usage ? { ...manifest, usage: compactUsage(manifest.usage, manifest.review?.revision ?? 1) } : manifest;
  return `<!-- social-content-manifest:v1:${gzipSync(Buffer.from(JSON.stringify(compact))).toString("base64")} -->`;
}

const cell = (text) => String(text ?? "").replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
const firstLine = (text, max = 90) => {
  const line = cell(text);
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};
const when = (item, labels) => (item.publish_at ? item.publish_at.slice(0, 16).replace("T", " ") : `${item.date} (${labels.next})`);
const fence = (text) => {
  const longest = Math.max(2, ...[...String(text).matchAll(/`+/g)].map((match) => match[0].length));
  return "`".repeat(longest + 1);
};

function driveLinks(item, labels) {
  if (!item.drive?.folder_id) return "";
  const files = Object.entries(item.drive.files ?? {}).map(([path, file]) => `[${path.split("/").at(-1)}](${file.url ?? fileUrl(file.id)})`);
  return [`[${labels.folder}](${item.drive.folder_url ?? folderUrl(item.drive.folder_id)})`, ...files].join(" · ");
}

/** Music line with its license and the Drive evidence, so the reviewer can check the license before approving. */
export function musicLine(music, labels) {
  const who = [music.author, music.source].filter(Boolean).join(", ");
  return `${labels.music}: "${cell(music.title)}"${who ? `, ${cell(who)}` : ""} (${cell(music.license)}; [${labels.license}](${music.license_url}); [${labels.evidence}](${fileUrl(music.evidence)}); sha256 \`${music.sha256.slice(0, 12)}…\`)`;
}

/**
 * The item's link, how the publisher sends it (same rules as composeText), and its UTM parameters, so the reviewer
 * sees a link that does not appear in the text (a Facebook or LinkedIn post sends it as the link preview).
 */
export function linkLines(item, platform, labels) {
  if (!item.link) return [];
  const placement = linkPlacement(item, platform);
  const sent = placement === "in_text" ? "inText" : placement;
  let utm = [];
  try {
    utm = [...new URL(item.link).searchParams].filter(([key]) => key.startsWith("utm_")).map(([key, value]) => `${key}=${value}`);
  } catch {
    utm = [];
  }
  const reply = replyText(item, platform);
  return [`${labels.link} (${labels.sent[sent]}): ${item.link}`, "", `UTM: ${utm.length ? utm.join(" · ") : labels.noUtm}`, ...(reply ? ["", `${labels.reply}:`, "", `${fence(reply)}text`, reply, fence(reply)] : [])];
}

const CARD_FIELDS = ["kicker", "headline", "lead", "badge"];
const SCENE_FIELDS = ["title", "headline", "body", "voice"];

const strings = (value) => (typeof value === "string" ? [value] : value && typeof value === "object" ? Object.entries(value).filter(([key]) => key !== "type" && key !== "side").flatMap(([, entry]) => strings(entry)) : []);

/** Lines of the story parts of a card or scene: titles shown in turn, the offer with its conditions, the illustration. */
function storyLines(entry) {
  const parts = [["title", entry.lines], ["offer", [entry.offer, entry.price, entry.period, entry.conditions, entry.price || entry.period ? entry.button : undefined]], ["illustration", [entry.illustration, entry.illustration ? entry.label : undefined]]];
  return parts.map(([field, value]) => [field, strings(value).map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean).join(" · ")]).filter(([, text]) => text);
}

/**
 * Text drawn in an item's media, from its generation spec: the kicker, headline, lead, and badge of every card
 * (stories, carousel slides, feed images) and the on-screen text and narration of every video scene. Stories and
 * slides carry their copy only in the image, so the reviewer reads it here. Returns [{id, lines: [[field, text]]}].
 */
export function mediaTexts(spec) {
  const pick = (entry, fields) => fields.filter((field) => typeof entry[field] === "string" && entry[field].trim()).map((field) => [field, entry[field].replace(/\s+/g, " ").trim()]);
  const entries = Array.isArray(spec?.cards)
    ? spec.cards.map((card) => ({ id: `${card.id}${card.index ? ` (${card.index}${card.total ? `/${card.total}` : ""})` : ""}`, lines: [...pick(card, CARD_FIELDS), ...storyLines(card)] }))
    : Array.isArray(spec?.scenes)
      ? spec.scenes.map((scene) => ({ id: `${scene.id} (${scene.kind})`, lines: [...pick(scene, SCENE_FIELDS), ...storyLines(scene)] }))
      : [];
  return entries.filter((entry) => entry.lines.length);
}

function mediaTextBlock(entries, labels) {
  const text = entries.map((entry) => [entry.id, ...entry.lines.map(([field, value]) => `${labels.fields[field]}: ${value}`)].join("\n")).join("\n\n");
  const mark = fence(text);
  return [`${labels.inMedia}:`, "", `${mark}text`, text, mark];
}

export function issueBody(manifest, { review = {}, readSpec = () => null } = {}) {
  assertReviewable(manifest);
  const labels = labelsFor(manifest);
  const platform = PLATFORM_NAMES[manifest.platform];
  const { adjust, approve } = commands(review);
  const revision = manifest.review?.revision ?? 1;
  const lines = [
    `<!-- social-content:batch platform=${manifest.platform} batch=${manifest.batch_id} revision=${revision} -->`,
    `## ${labels.title(platform, manifest.publication_date, manifest.items.length)}`,
    "",
    `| ${labels.date} | ${labels.type} | id | ${labels.text} | ${labels.drive} |`,
    "|---|---|---|---|---|",
    ...manifest.items.map((item) => `| ${when(item, labels)} | ${item.type}${item.synthetic_media ? " ⚠" : ""} | \`${item.id}\` | ${firstLine(item.title ? `${item.title}: ${composeText(item, manifest.platform, manifest.language)}` : composeText(item, manifest.platform, manifest.language))} | ${driveLinks(item, labels)} |`),
    "",
    ...failedLines(manifest, { adjust, labels }),
    `### ${labels.how}`,
    "",
    labels.howText(adjust, approve),
    "",
    ...learnedLines(manifest),
    `### ${labels.full}`,
  ];
  for (const item of manifest.items) {
    const text = composeText(item, manifest.platform, manifest.language);
    const mark = fence(text);
    lines.push("", `#### \`${item.id}\` (${item.type}, ${when(item, labels)}, ${item.visibility}${item.synthetic_media ? `, ${labels.synthetic}` : ""})`, "");
    if (item.title) lines.push(`**${cell(item.title)}**`, "");
    const inMedia = item.spec ? mediaTexts(readSpec(item.spec)) : [];
    if (text.trim() || !inMedia.length) lines.push(`${mark}text`, text, mark, ...(inMedia.length ? [""] : []));
    if (inMedia.length) lines.push(...mediaTextBlock(inMedia, labels));
    if (item.link) lines.push("", ...linkLines(item, manifest.platform, labels));
    if (item.sources?.length) lines.push("", `${labels.sources}: ${item.sources.map(cell).join("; ")}`);
    if (counterLine(item, manifest)) lines.push("", counterLine(item, manifest));
    if (item.music) lines.push("", musicLine(item.music, labels));
    if (item.ai_audio || item.synthetic_media) lines.push("", labels.ai(item, manifest.platform));
  }
  lines.push("", encodeMarker(manifest), "");
  const body = lines.join("\n");
  if (body.length > MAX_BODY) throw new ReviewError(`issue body has ${body.length} characters (GitHub allows 65536); split the batch`);
  return body;
}

export function revisionComment(manifest, changed, { review = {}, note = null } = {}) {
  const labels = labelsFor(manifest);
  const { adjust, approve } = commands(review);
  const items = manifest.items.filter((item) => changed.includes(item.id));
  const lines = [`<!-- social-content:revision ${manifest.review?.revision ?? 1} -->`, `### ${labels.revision(manifest.review?.revision ?? 1)}`, ""];
  if (note) lines.push(note, "");
  if (items.length || !manifest.failed_items?.length) lines.push(`${labels.changed}:`, "");
  for (const item of items) lines.push(`- \`${item.id}\` (${item.type}, ${when(item, labels)}): ${firstLine(composeText(item, manifest.platform, manifest.language), 140)} ${driveLinks(item, labels)}`.trimEnd());
  const failed = failedLines(manifest, { adjust, labels });
  if (failed.length) lines.push("", ...failed.slice(0, -1));
  lines.push("", labels === LABELS.pt ? `O corpo da issue tem o lote atualizado. \`${approve}\` aprova esta revisão.` : `The issue body has the updated batch. \`${approve}\` approves this revision.`, "");
  return lines.join("\n");
}

export function bump(manifest, changed, { note = null, now = new Date() } = {}) {
  const review = manifest.review ?? { revision: 1, history: [] };
  review.history = [...(review.history ?? []), { revision: review.revision ?? 1, at: now.toISOString(), changed, note }];
  review.revision = (review.revision ?? 1) + 1;
  manifest.review = review;
  manifest.approval = { status: "pending", by: null, at: null, revision: null };
  return manifest;
}

/**
 * Adds ledger entries not yet in manifest.usage, tagging untagged ones with the current revision. An entry already
 * merged, directly (its id) or folded into an aggregate of the marker (its sources), is never added or tagged again.
 */
export function mergeUsage(manifest, entries) {
  const known = new Set((manifest.usage ?? []).flatMap((entry) => [entry.id, ...(entry.sources ?? [])]));
  const revision = manifest.review?.revision ?? 1;
  const added = entries.filter((entry) => !known.has(entry.id)).map((entry) => ({ ...entry, revision: entry.revision ?? revision }));
  if (added.length || manifest.usage) manifest.usage = [...(manifest.usage ?? []), ...added];
  return added.length;
}

function checkPrices(config, source = "the profile") {
  const errors = priceErrors(config);
  if (errors.length) throw new ReviewError(`invalid costs in ${source}:\n- ${errors.join("\n- ")}`);
}

/**
 * Records the profile's costs.prices in the manifest (cost_prices), so a later README or costs comment rendered
 * without --profile keeps the same prices. Returns true when the snapshot changed.
 */
export function snapshotPrices(manifest, config) {
  checkPrices(config);
  const prices = config?.costs?.prices;
  if (!prices || JSON.stringify(prices) === JSON.stringify(manifest.cost_prices ?? null)) return false;
  manifest.cost_prices = JSON.parse(JSON.stringify(prices));
  return true;
}

/** The prices to estimate with: the profile's when given, else the manifest's snapshot, else none. */
export function pricingConfig(manifest, config) {
  checkPrices(config);
  if (config?.costs?.prices) return config;
  if (!manifest.cost_prices) return config;
  const snapshot = { costs: { prices: manifest.cost_prices } };
  checkPrices(snapshot, "the manifest's cost_prices");
  return snapshot;
}

const money = (value, language) => new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value);
const count = (value, language) => new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(value);

function costLine(summary, manifest, labels) {
  const c = labels.costs;
  if (!summary.rows.length) return c.campaignNone;
  const parts = summary.rows.map((row) => `${row.service}${row.detail ? ` (${row.detail})` : ""}: ${count(row.quantity, manifest.language)} ${c.units[row.unit] ?? row.unit}, ${row.cost === null ? c.noPrice : `US$ ${money(row.cost, manifest.language)}`}`);
  const priced = summary.rows.some((row) => row.cost !== null);
  return `${priced ? `US$ ${money(summary.total, manifest.language)}${summary.unpriced ? ` (${c.unpriced})` : ""}` : "-"}; ${parts.join("; ")}`;
}

/**
 * The "Generation costs" comment of one run or revision: the paid generation calls tagged with that revision
 * (quantity, unit, estimated USD from the profile's costs.prices, "price not configured" when missing), and the
 * campaign's cumulative total across revisions. Says so when no paid tool was used, so the free path is visible.
 */
export function costsComment(manifest, profileConfig, { revision = manifest.review?.revision ?? 1 } = {}) {
  const config = pricingConfig(manifest, profileConfig);
  const labels = labelsFor(manifest);
  const c = labels.costs;
  const usage = manifest.usage ?? [];
  const run = costSummary(usage.filter((entry) => (entry.revision ?? 1) === revision), config);
  const campaign = costSummary(usage.filter((entry) => (entry.revision ?? 1) <= revision), config);
  const lines = [`<!-- social-content:costs revision=${revision} -->`, `### ${c.heading}`, "", `${c.thisRun(revision)}:`, ""];
  if (!run.rows.length) lines.push(c.none);
  else {
    lines.push(`| ${c.tool} | ${c.detail} | ${c.quantity} | ${c.cost} |`, "|---|---|---:|---:|");
    for (const row of run.rows) lines.push(`| ${cell(row.service)} | ${cell(row.detail ?? "-")} | ${count(row.quantity, manifest.language)} ${c.units[row.unit] ?? row.unit} | ${row.cost === null ? c.noPrice : money(row.cost, manifest.language)} |`);
    const total = run.rows.some((row) => row.cost !== null) ? `**${money(run.total, manifest.language)}**${run.unpriced ? ` (${c.unpriced})` : ""}` : "-";
    lines.push(`| **${c.total}** | | | ${total} |`);
  }
  lines.push("", `${c.campaign(revision)}: ${costLine(campaign, manifest, labels)}`, "", `_${c.note}_`, "");
  return lines.join("\n");
}

/** {date: "YYYY-MM-DD", time: "HH:mm"} of an instant in an IANA time zone. */
export function localStamp(instant, timeZone) {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) throw new ReviewError(`invalid date: ${instant}`);
  let parts;
  try {
    parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(date).map((part) => [part.type, part.value]));
  } catch {
    throw new ReviewError(`invalid time zone: ${timeZone}`);
  }
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** Run folder name: the batch's creation date and time in its time zone, "YYYY-MM-DD HH-mm" (sortable, no colon). */
export function runFolderName(createdAt, timeZone) {
  const { date, time } = localStamp(createdAt, timeZone);
  return `${date} ${time.replace(":", "-")}`;
}

export const README_BATCH = /^- (?:Lote|Batch): `([^`]+)`$/m;

/** Batch id in the README of a Drive folder, or null when it has none (an ownership check, not a data source). */
async function folderBatch(drive, folderId) {
  const readme = (await drive.children(folderId)).find((file) => file.name === "README.md");
  if (!readme) return null;
  const dir = mkdtempSync(join(tmpdir(), "social-readme-"));
  try {
    const path = join(dir, "README.md");
    await drive.download(readme.id, path);
    return README_BATCH.exec(readFileSync(path, "utf8"))?.[1] ?? null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The batch's run folder: the one recorded in review.drive_run_folder, or the runFolderName folder. A folder of that
 * name whose README names another batch belongs to it, so the batch gets "<name> (2)", "<name> (3)", and so on.
 */
export async function runFolder(manifest, { drive, root, share = true, now = new Date() }) {
  const recorded = manifest.review?.drive_run_folder;
  if (recorded?.id) return recorded;
  const base = runFolderName(manifest.created_at ?? now, manifest.timezone);
  const parent = await drive.ensurePath(`${root}/${PLATFORM_NAMES[manifest.platform]}`);
  let name;
  let folder;
  for (let n = 1; !folder; n += 1) {
    name = n === 1 ? base : `${base} (${n})`;
    const existing = await drive.findFolder(name, parent.id);
    if (!existing) folder = await drive.createFolder(name, parent.id);
    else {
      const owner = await folderBatch(drive, existing.id);
      if (!owner || owner === manifest.batch_id) folder = existing;
    }
  }
  if (share) await drive.share(folder.id);
  manifest.review = { revision: 1, history: [], ...(manifest.review ?? {}), drive_run_folder: { id: folder.id, name, url: folderUrl(folder.id) } };
  return manifest.review.drive_run_folder;
}

const scheduleKey = (item) => (item.publish_at ? item.publish_at.slice(0, 16) : `${item.date}T99`);
const driveName = (item, path) => `${item.id}--${path.split("/").at(-1)}`;

function itemStatus(manifest, item, labels) {
  const state = manifest.state?.[item.id]?.status;
  if (state) return labels.readme.itemStatus[state] ?? state;
  return manifest.approval?.status === "approved" ? labels.readme.itemStatus.approved : labels.readme.itemStatus.review;
}

/**
 * README.md of the run folder, for people browsing Drive: batch, platform, creation time, review issue, revision,
 * approval, the schedule sorted by publish time, and the credits and AI notices. Generated from the manifest; never
 * parsed back (the manifest stays the automation source).
 */
export function runReadme(manifest, { config: profileConfig = null } = {}) {
  const config = pricingConfig(manifest, profileConfig);
  const labels = labelsFor(manifest);
  const r = labels.readme;
  const platform = PLATFORM_NAMES[manifest.platform];
  const revision = manifest.review?.revision ?? 1;
  const created = manifest.created_at ? localStamp(manifest.created_at, manifest.timezone) : null;
  const issue = manifest.review?.issue_url ?? (manifest.review?.issue_number ? `#${manifest.review.issue_number}` : r.noIssue);
  const approval = r.approvalStatus[manifest.approval?.status ?? "pending"] ?? manifest.approval?.status;
  const items = manifest.items.map((item, index) => ({ item, index })).sort((a, b) => scheduleKey(a.item).localeCompare(scheduleKey(b.item)) || a.index - b.index).map(({ item }) => item);
  const lines = [
    `# ${labels.title(platform, manifest.publication_date, manifest.items.length)}`,
    "",
    `- ${r.batch}: \`${manifest.batch_id}\``,
    `- ${r.platform}: ${platform}`,
    `- ${r.created}: ${created ? `${created.date} ${created.time} (${manifest.timezone})` : "-"}`,
    `- ${r.issue}: ${issue}`,
    `- ${r.revision}: ${revision}`,
    `- ${r.approval}: ${approval}${manifest.approval?.status === "approved" && manifest.approval.revision ? ` (${r.revision.toLowerCase()} ${manifest.approval.revision})` : ""}`,
    `- ${r.cost}: ${costLine(costSummary(manifest.usage ?? [], config), manifest, labels)}`,
    "",
    `## ${r.schedule}`,
    "",
    `| ${labels.date} | ${r.time} | ${labels.type} | id | ${labels.text} | ${r.files} | ${r.status} |`,
    "|---|---|---|---|---|---|---|",
  ];
  for (const item of items) {
    const text = composeText(item, manifest.platform, manifest.language).split("\n").find((line) => line.trim()) ?? "";
    const summary = item.title ? `${item.title}${text ? `: ${text}` : ""}` : text;
    const files = Object.keys(item.drive?.files ?? {}).map((path) => `\`${driveName(item, path)}\``).join(", ");
    const date = item.publish_at ? item.publish_at.slice(0, 10) : item.date;
    const time = item.publish_at ? item.publish_at.slice(11, 16) : labels.next;
    lines.push(`| ${date} | ${time} | ${item.type} | \`${item.id}\` | ${firstLine(summary) || "-"} | ${files || "-"} | ${itemStatus(manifest, item, labels)} |`);
  }
  lines.push("", `## ${r.notes}`, "");
  const notes = items.filter((item) => item.credits || item.music || item.ai_audio || item.synthetic_media);
  if (!notes.length) lines.push(r.none);
  for (const item of notes) {
    lines.push(`- \`${item.id}\``);
    if (item.credits) lines.push(`  - ${cell(item.credits)}`);
    if (item.music) lines.push(`  - ${musicLine(item.music, labels)}`);
    if (item.ai_audio || item.synthetic_media) lines.push(`  - ${labels.ai(item, manifest.platform)}`);
  }
  lines.push("", `_${r.generated}_`, "");
  return lines.join("\n");
}

/** Writes runReadme to the run folder as README.md (replaced in place, so its link survives). */
export async function uploadReadme(manifest, { drive, config = null }) {
  pricingConfig(manifest, config);
  const folder = manifest.review?.drive_run_folder;
  if (!folder?.id) throw new ReviewError("the manifest has no review.drive_run_folder; run upload first");
  const dir = mkdtempSync(join(tmpdir(), "social-readme-"));
  try {
    const path = join(dir, "README.md");
    writeFileSync(path, runReadme(manifest, { config }));
    return await drive.upload(path, folder.id, { name: "README.md" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function upload(manifest, { manifestDir, drive, root, share = true, now = new Date(), config = null, usage = [] }) {
  if (!root) throw new ReviewError("set review.drive_root in the profile or pass --root");
  assertReviewable(manifest);
  snapshotPrices(manifest, config);
  mergeUsage(manifest, usage);
  const rootFolder = await drive.ensurePath(root);
  manifest.review = { revision: 1, history: [], ...(manifest.review ?? {}), drive_root_id: rootFolder.id };
  const run = await runFolder(manifest, { drive, root, share, now });
  const report = [`run folder: ${run.name}`];
  for (const item of manifest.items) {
    const folder = await drive.ensurePath(item.date, { parentId: run.id });
    if (share) await drive.share(folder.id);
    const files = { ...(item.drive?.files ?? {}) };
    const paths = [...item.media.map((media) => media.path), item.thumbnail, item.options?.captions, item.spec].filter(Boolean);
    for (const path of paths) {
      const full = resolveMediaPath(manifestDir, path);
      if (!full || !existsSync(full)) throw new ReviewError(`${item.id}: file not found: ${path}`);
      const name = driveName(item, path);
      const file = await drive.upload(full, folder.id, { name });
      files[path] = { id: file.id, url: fileUrl(file.id), md5: file.md5Checksum ?? md5(full) };
      report.push(`${file.unchanged ? "unchanged" : "uploaded"}: ${item.id} ${path}`);
    }
    for (const path of Object.keys(files)) if (!paths.includes(path)) delete files[path];
    item.drive = { folder_id: folder.id, folder_url: folderUrl(folder.id), files };
  }
  const readme = await uploadReadme(manifest, { drive, config });
  report.push(`${readme.unchanged ? "unchanged" : "uploaded"}: ${run.name}/README.md`);
  return report;
}

export async function fetchMedia(manifest, { manifestDir, drive }) {
  const report = [];
  for (const item of manifest.items) {
    for (const [path, file] of Object.entries(item.drive?.files ?? {})) {
      const full = resolveMediaPath(manifestDir, path);
      if (!full) throw new ReviewError(`${item.id}: unsafe path ${path}`);
      if (existsSync(full) && file.md5 && md5(full) === file.md5) { report.push(`present: ${path}`); continue; }
      await drive.download(file.id, full);
      if (file.md5 && md5(full) !== file.md5) throw new ReviewError(`${item.id}: checksum mismatch for ${path}`);
      report.push(`downloaded: ${path}`);
    }
  }
  return report;
}

async function github(fetchImpl, token, url) {
  const response = await fetchImpl(url, { headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" } });
  if (!response.ok) throw new ReviewError(`GitHub API ${response.status} for ${new URL(url).pathname}`);
  return response.json();
}

export const REVISION_MARK = /<!-- social-content:revision (\d+) -->/;

/** True when a comment body starts with the command followed by whitespace or the end. */
export function isCommand(body, command) {
  const text = (body ?? "").trim().toLowerCase();
  return text.startsWith(command.toLowerCase()) && (text.length === command.length || /\s/.test(text[command.length]));
}

async function listComments(fetchImpl, token, api, repo, issue) {
  const comments = [];
  for (let page = 1; ; page += 1) {
    const batch = await github(fetchImpl, token, `${api}/repos/${repo}/issues/${issue}/comments?per_page=100&page=${page}`);
    comments.push(...batch);
    if (batch.length < 100) break;
  }
  return comments;
}

function permissionChecker(fetchImpl, token, api, repo) {
  const cache = new Map();
  return async (user) => {
    const login = user?.login;
    if (!login) return false;
    if (!cache.has(login)) {
      const permission = await github(fetchImpl, token, `${api}/repos/${repo}/collaborators/${encodeURIComponent(login)}/permission`).catch(() => ({}));
      cache.set(login, ["admin", "write"].includes(permission.permission) || ["admin", "maintain", "write"].includes(permission.role_name));
    }
    return cache.get(login);
  };
}

/** Index and number of the last revision comment posted by a bot (the workflow) or a writer; others cannot fake one. */
async function lastRevision(comments, isWriter) {
  let found = { index: -1, revision: 1 };
  for (const [index, comment] of comments.entries()) {
    const match = REVISION_MARK.exec(comment.body ?? "");
    if (!match) continue;
    if (comment.user?.type === "Bot" || (await isWriter(comment.user))) found = { index, revision: Number(match[1]) };
  }
  return found;
}

/** /adjust comments after the latest revision comment, from users with write, maintain or admin access. */
export async function adjustRequests({ repo, issue, token, fetchImpl = fetch, command = "/adjust", api = "https://api.github.com" }) {
  const comments = await listComments(fetchImpl, token, api, repo, issue);
  const isWriter = permissionChecker(fetchImpl, token, api, repo);
  const { index } = await lastRevision(comments, isWriter);
  const requests = [];
  for (const comment of comments.slice(index + 1)) {
    if (!isCommand(comment.body, command) || comment.user?.type === "Bot") continue;
    if (await isWriter(comment.user)) requests.push({ id: comment.id, login: comment.user.login, created_at: comment.created_at, url: comment.html_url, body: comment.body.trim().slice(command.length).trim() });
  }
  return requests;
}

/**
 * Checks an approval comment and returns the approved manifest. The comment must be on this open issue, start with
 * the approve command, come from a writer (not a bot), and be newer than the last revision comment; the issue body's
 * header and marker must be at that same revision, so the approval covers exactly what the reviewer saw.
 */
export async function approveFromComment({ repo, issue, commentId, token, fetchImpl = fetch, command = "/aprove", api = "https://api.github.com" }) {
  const data = await github(fetchImpl, token, `${api}/repos/${repo}/issues/${issue}`);
  if (data.state !== "open") throw new ReviewError(`issue ${issue} is ${data.state}`);
  const header = /<!-- social-content:batch platform=(\S+) batch=(\S+) revision=(\d+) -->/.exec(data.body ?? "");
  if (!header) throw new ReviewError(`issue ${issue} is not a social content review issue`);
  const manifest = decodeMarker(data.body);
  if (!manifest) throw new ReviewError(`issue ${issue} has no manifest marker`);
  const revision = Number(header[3]);
  if (manifest.platform !== header[1] || manifest.batch_id !== header[2] || (manifest.review?.revision ?? 1) !== revision) throw new ReviewError("the issue header and the manifest marker disagree; wait for the running adjust to finish");
  const comments = await listComments(fetchImpl, token, api, repo, issue);
  const position = comments.findIndex((comment) => String(comment.id) === String(commentId));
  if (position < 0) throw new ReviewError(`comment ${commentId} is not on issue ${issue}`);
  const comment = comments[position];
  if (!isCommand(comment.body, command)) throw new ReviewError(`comment ${commentId} is not ${command}`);
  if (comment.user?.type === "Bot") throw new ReviewError("bots cannot approve");
  const isWriter = permissionChecker(fetchImpl, token, api, repo);
  if (!(await isWriter(comment.user))) throw new ReviewError(`${comment.user?.login} has no write access`);
  const last = await lastRevision(comments, isWriter);
  if (position < last.index) throw new ReviewError(`comment ${commentId} predates revision ${last.revision}; approve the current revision`);
  if (last.index >= 0 && last.revision !== revision) throw new ReviewError(`the last revision comment is ${last.revision} but the issue body is at ${revision}`);
  return approveManifest(manifest, { by: comment.user.login, at: new Date(comment.created_at) });
}

function args(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith("--")) positional.push(argv[i]);
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) flags[argv[i].slice(2)] = argv[++i];
    else flags[argv[i].slice(2)] = true;
  }
  return { positional, flags };
}

export async function main(argv, { env = process.env, fetchImpl = fetch, out = process.stdout, err = process.stderr, readStdin = () => readFileSync(0, "utf8"), driveFactory = () => Drive.fromEnv(env, fetchImpl) } = {}) {
  const { positional, flags } = args(argv);
  const [command, target] = positional;
  const config = flags.profile ? readProfileConfig(flags.profile) : null;
  const review = config?.review ?? {};
  if (command === "marker") {
    const manifest = decodeMarker(target === "-" || !target ? readStdin() : readFileSync(target, "utf8"));
    if (!manifest) throw new ReviewError("no social-content-manifest marker found");
    const json = `${JSON.stringify(manifest, null, 2)}\n`;
    if (flags.out) {
      writeFileSync(flags.out, json);
      // A restored batch starts a new run: earlier corrections do not count, and the review waits for a new gate.
      // The hash of the restored copy lets a publisher save the state of an approved batch it did not change.
      const report = { schema: GUARD_REPORT_SCHEMA, status: "correcting", platform: manifest.platform, batch_id: manifest.batch_id, passed: [], rejected: [], failed_items: [], attempts: {}, restored_sha256: guardedCopyHash(manifest, dirname(resolve(flags.out)), { specs: false }) };
      writeFileSync(join(dirname(resolve(flags.out)), GUARD_REPORT), `${JSON.stringify(report, null, 2)}\n`);
    }
    else out.write(json);
    return;
  }
  if (command === "approve") {
    const token = env.GH_TOKEN || env.GITHUB_TOKEN;
    const repo = flags.repo || env.GH_REPO || env.GITHUB_REPOSITORY;
    if (!token || !repo || !flags.issue || !flags["comment-id"] || !flags.out) throw new ReviewError("approve needs --issue, --comment-id, --out, GH_TOKEN (or GITHUB_TOKEN) and GH_REPO (or GITHUB_REPOSITORY or --repo)");
    const manifest = await approveFromComment({ repo, issue: flags.issue, commentId: flags["comment-id"], token, fetchImpl, command: commands(review).approve });
    saveManifest(flags.out, manifest);
    out.write(`${JSON.stringify({ approved: true, by: manifest.approval.by, revision: manifest.approval.revision, platform: manifest.platform, batch_id: manifest.batch_id })}\n`);
    return;
  }
  if (command === "adjust-requests") {
    const token = env.GH_TOKEN || env.GITHUB_TOKEN;
    const repo = flags.repo || env.GH_REPO || env.GITHUB_REPOSITORY;
    if (!token || !repo || !flags.issue) throw new ReviewError("adjust-requests needs --issue, GH_TOKEN (or GITHUB_TOKEN) and GH_REPO (or GITHUB_REPOSITORY or --repo)");
    out.write(`${JSON.stringify(await adjustRequests({ repo, issue: flags.issue, token, fetchImpl, command: commands(review).adjust }), null, 2)}\n`);
    return;
  }
  if (command === "visual-qa-checks") {
    const lang = flags.lang ?? config?.language ?? "pt-BR";
    const profileText = flags.profile ? readFileSync(flags.profile, "utf8") : "";
    out.write(flags.json ? `${JSON.stringify(visualQaChecklist(profileText, lang), null, 2)}\n` : visualQaMarkdown(visualQaChecklist(profileText, lang), lang));
    return;
  }
  if (!target) throw new ReviewError("usage: review-batch.mjs <upload|issue-body|revision-comment|bump|set-issue|readme|costs|marker|adjust-requests|approve|fetch|visual-qa-checks> ...");
  const manifest = loadManifest(target);
  const manifestDir = dirname(resolve(target));
  const changed = String(flags.changed ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  const readSpec = (path) => {
    const full = resolveMediaPath(manifestDir, path);
    if (!full || !existsSync(full)) return null;
    try {
      return JSON.parse(readFileSync(full, "utf8"));
    } catch {
      return null;
    }
  };
  if (["upload", "issue-body", "revision-comment"].includes(command)) assertGatePassed(manifest, manifestDir, { allowRestored: command === "issue-body" });
  if (command === "issue-body") return void out.write(issueBody(manifest, { review, readSpec }));
  if (command === "revision-comment") return void out.write(revisionComment(manifest, changed, { review, note: flags.note ?? null }));
  if (command === "set-issue") {
    if (!/^\d+$/.test(String(flags.issue ?? ""))) throw new ReviewError("set-issue needs --issue <number>");
    manifest.review = { revision: 1, history: [], ...(manifest.review ?? {}), issue_number: Number(flags.issue), issue_url: flags.url ?? null };
    snapshotPrices(manifest, config);
    saveManifest(target, manifest);
    out.write(`issue ${flags.issue} recorded\n`);
    // The README gets the issue link now; the issue is already recorded, so a Drive failure is only a warning.
    if (manifest.review.drive_run_folder?.id) {
      try {
        await uploadReadme(manifest, { drive: await driveFactory(), config });
      } catch (error) {
        err.write(`warning: README.md not updated (${error.message}); run review-batch.mjs readme ${target}\n`);
      }
    }
    return;
  }
  const usagePath = flags.usage ? resolve(flags.usage) : join(manifestDir, "usage.jsonl");
  if (command === "costs") {
    const revision = flags.revision !== undefined ? Number(flags.revision) : undefined;
    if (revision !== undefined && (!Number.isInteger(revision) || revision < 1)) throw new ReviewError("--revision must be an integer >= 1");
    const merged = mergeUsage(manifest, readUsage(usagePath));
    if (snapshotPrices(manifest, config) || merged) saveManifest(target, manifest);
    return void out.write(costsComment(manifest, config, { revision }));
  }
  if (command === "bump") {
    if (!changed.length) throw new ReviewError("bump needs --changed <id,id>");
    saveManifest(target, bump(manifest, changed, { note: flags.note ?? null }));
    return void out.write(`revision ${manifest.review.revision}: ${changed.join(", ")}\n`);
  }
  const drive = await driveFactory();
  if (command === "upload") {
    const report = await upload(manifest, { manifestDir, drive, root: flags.root ?? review.drive_root, share: !flags["no-share"] && review.drive_share !== false, config, usage: readUsage(usagePath) });
    saveManifest(target, manifest);
    return void out.write(`${report.join("\n")}\n`);
  }
  if (command === "readme") {
    if (snapshotPrices(manifest, config)) saveManifest(target, manifest);
    const file = await uploadReadme(manifest, { drive, config });
    return void out.write(`${file.unchanged ? "unchanged" : "uploaded"}: ${manifest.review.drive_run_folder.name}/README.md\n`);
  }
  if (command === "fetch") return void out.write(`${(await fetchMedia(manifest, { manifestDir, drive })).join("\n")}\n`);
  throw new ReviewError(`unknown command ${command}`);
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = error.exitCode ?? 1;
  });
}

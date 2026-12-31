#!/usr/bin/env node
// Deterministic checker for the mechanical rules of the copy guard: AI writing tells, engagement bait,
// unsupported social proof, result or savings promises, numbers without a source in the profile, quantity promises
// ("em um clique") the profile does not source, vague benefit words, and relative day words in items a cron publishes. Language-aware (pt-BR first, English supported) and extendable from the profile.
// Exits 1 when any error-level rule matches.
// Usage:
//   copy-guard.mjs --manifest <manifest.json> [--profile <profile.md>] [--lang pt-BR] [--json]
//   copy-guard.mjs --text <file|-> [--profile <profile.md>] [--lang en] [--platform <name>] [--cron] [--json]
//   copy-guard.mjs --manifest <manifest.json> --gate [--review <findings.json>] [--max-corrections <n>] [--profile <profile.md>] [--json]
//   copy-guard.mjs --manifest <manifest.json> --restore <item id>
// --gate counts each rejected item's corrections in <batch-dir>/copy-guard.json, and after the last one allowed
// (copy_guard.max_corrections, default 3) moves the item to the manifest's failed_items so the others go to review.
// It exits 0 when what is left in items passes, 1 when items need a correction, 3 when every item failed, and 2 on any
// operational error (manifest, profile, flags): stop then, running it again does not help.
// copy_guard.max_hashtags in the profile is a number or a per-platform map ({"instagram": 5, "default": 5}).
// copy_guard.allowed_numbers lists extra numeric claims ("50 números", or a bare "30" for any context).
// X (280) and Threads (500) texts longer than the platform allows, counted the platform's way, are errors.
// reused-headline (manifests): a title, card headline, or hook title equal or near-equal (copy_guard.headline_overlap,
// default 0.8 of the longer one's words) to copy_guard.banned_headlines, to example text of the profile or its campaign_brief, to a headline of the
// last copy_guard.headline_history (default 4) batches of every platform under batches_dir (or --batches), or to
// another headline of the batch is an error.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { GUARD_REPORT, TEXT_LIMITS, UNSCHEDULED_PLATFORMS, composeText, failedItemErrors, guardedCopyHash, isMain, loadManifest, readGuardReport, readProfileConfig, replyText, resolveMediaPath, saveManifest, textLength } from "./social-manifest.mjs";

const EMOJI = "\\p{Extended_Pictographic}";

/** Each rule: id, langs ("all", "pt", "en"), level, pattern (string, flags "giu" by default), reason. */
export const RULES = [
  { id: "em-dash", langs: "all", level: "error", pattern: "—", reason: "travessão/em dash: use vírgula, ponto ou parênteses" },
  { id: "spaced-en-dash", langs: "all", level: "error", pattern: "\\s–\\s", reason: "en dash used as a dash: use a comma or a period" },
  { id: "emoji-bullet", langs: "all", level: "error", pattern: `^\\s*(?:${EMOJI}|[✅✔☑➡▶►◆★✨🔹🔸👉])\\uFE0F?\\s`, flags: "gmu", reason: "emoji or symbol used as a bullet" },
  { id: "curly-quotes", langs: "all", level: "warn", pattern: "[“”‘’]", reason: "curly quotes: use straight quotes" },
  { id: "markdown-bold", langs: "all", level: "warn", pattern: "\\*\\*[^*\\n]+\\*\\*", reason: "markdown bold does not render on social platforms" },
  { id: "exclamations", langs: "all", level: "warn", pattern: "!{2,}", reason: "stacked exclamation marks" },

  // pt-BR: structure and rhetoric
  { id: "nao-e-x-e-y", langs: "pt", level: "error", pattern: "\\bnão (?:é|são|foi|era|se trata de) [^.!?\\n]{1,60}?(?:[,;:.]|\\s[-–]) ?(?:é|são|e sim|mas sim|mas)\\b", reason: "\"não é X, é Y\": afirme Y direto" },
  { id: "nao-apenas", langs: "pt", level: "error", pattern: "\\b(?:não (?:é|são|se trata) (?:só|apenas|somente|sobre)|não só [^.!?\\n]{1,60} mas (?:também)?)\\b", reason: "paralelismo negativo (\"não é apenas...\")" },
  { id: "gancho-dramatico", langs: "pt", level: "error", pattern: "\\b(?:e isso muda tudo|isso muda tudo|por que isso (?:muda tudo|importa)|é aqui que (?:tudo muda|as coisas)|o que ninguém te conta|mas aqui está|spoiler:|plot twist|e o melhor\\?|sabe o que (?:é|isso significa)\\?)", reason: "gancho dramático ou revelação encenada" },
  { id: "isca-de-engajamento", langs: "pt", level: "error", pattern: "\\b(?:coment[ea] (?:aqui|abaixo|ai|aí|sim|eu quero|\"[^\"]+\")|deix[ea] (?:nos comentários|seu comentário|um comentário|seu like)|marqu[ea] (?:um|uma|alguém|aquele|aquela|o seu|a sua|quem)|compartilh[ea] (?:com|se|esse|este)|curta se|d[êe] (?:um )?like|digit[ea] \\S+ nos comentários|manda (?:pra|para) (?:quem|aquele|aquela)|concorda\\?)", reason: "isca de engajamento (pedido de comentário, marcação, curtida ou compartilhamento)" },
  { id: "prova-social", langs: "pt", level: "error", pattern: "\\b(?:(?:milhares|centenas|milhões|dezenas) de (?:notas|clientes|usuários|empresas|pessoas|escritórios|contadores)|escritórios já usam|clientes confiam|depoimentos?|o mais (?:usado|vendido|completo|confiável)|líder (?:de|do|no) mercado|n[º°o]\\s?1\\b|número 1|o melhor (?:do|da) (?:brasil|mercado)|recomendado por especialistas)", reason: "prova social sem evidência" },
  { id: "promessa-fiscal", langs: "pt", level: "error", pattern: "\\b(?:nota sem erro|zero rejei[çc][ãa]o|sem (?:risco de )?multas?|nunca mais (?:erre|errar|multa|pague)|economi[az]\\w* (?:de |no |na |em )?(?:impostos?|tributos?)|pague menos (?:impostos?|tributos?)|reduz\\w* (?:seus |os |o )?(?:impostos?|tributos?)|garant\\w* (?:de )?(?:aprovação|resultado|economia|lucro)|100% (?:seguro|garantido|sem erro))", reason: "promessa de resultado fiscal ou de economia" },
  { id: "medo-urgencia", langs: "pt", level: "error", pattern: "\\b(?:evite (?:a |uma |as )?multas?|(?:pode|podem|vai|vão) (?:ser multad[oa]s?|levar (?:uma )?multas?|pagar (?:uma )?multas?)|prazo final (?:está )?(?:chegando|acabando|se aproxima(?:ndo)?)|últimos dias (?:para|pra) (?:aproveitar|garantir|assinar|contratar|evitar)|última chance|não perca o prazo|corra(?:!|,| antes)|(?:aprovad[oa]|credenciad[oa]|certificad[oa]|homologad[oa]|autorizad[oa]) (?:pela|pelo) (?:receita(?: federal)?|sefin|sefaz|prefeitura|gov\\.br|governo)|conformidade garantida|100% em conformidade)", reason: "medo, urgência ou aval oficial sem fonte: informe o fato e a data com a fonte oficial" },
  { id: "obrigacao-geral", langs: "pt", level: "warn", pattern: "(?<!nem )\\btodas as empresas (?:são|estão) obrigadas", reason: "obrigação generalizada: confirme na fonte oficial a quem se aplica (MEI, Simples, municípios) e cite-a" },
  { id: "atribuicao-vaga", langs: "pt", level: "error", pattern: "\\b(?:especialistas (?:dizem|afirmam|acreditam|recomendam)|estudos (?:mostram|comprovam|apontam|indicam)|pesquisas (?:mostram|comprovam|indicam)|segundo especialistas)\\b", reason: "atribuição vaga: cite a fonte ou corte" },
  { id: "rastro-de-chatbot", langs: "pt", level: "error", pattern: "(?:espero ter ajudado|^claro!|^com certeza!|ótima pergunta|como (?:uma|um) (?:ia|modelo de linguagem))", flags: "gimu", reason: "rastro de conversa com chatbot" },
  { id: "unico", langs: "pt", level: "warn", pattern: "\\b(?:únic[oa]s?|exclusiv[oa]s?)\\b", reason: "\"único\"/\"exclusivo\" pede evidência" },
  { id: "gerundio-raso", langs: "pt", level: "warn", pattern: ", (?:destacando|ressaltando|evidenciando|reforçando|garantindo|refletindo|simbolizando|demonstrando|consolidando|promovendo)\\b", reason: "análise rasa com gerúndio no fim da frase" },
  { id: "vocabulario-ia", langs: "pt", level: "warn", pattern: "\\b(?:além disso|crucial|fundamental|essencial|no cenário atual|no contexto atual|vale (?:destacar|ressaltar|lembrar)|é importante (?:notar|ressaltar|destacar|lembrar)|potencializ\\w*|alavanc\\w*|revolucion\\w*|jornada|transformador\\w*|inovador\\w*|de ponta|robust\\w*|ecossistema|sinergia|desbloqu\\w*|mergulh[eo] (?:fundo|de cabeça)|tapeçaria|um verdadeiro|imperdível|incrível|simplesmente|eleve|elevar)\\b", reason: "vocabulário típico de texto gerado por IA" },
  { id: "vague-benefit", langs: "pt", level: "warn", pattern: "\\b(?:solu[çc](?:ão|ões|ao|oes)|facilidades?|praticidade|(?:mais|ganhe|tenha) (?:agilidade|eficiência|produtividade|controle|tranquilidade)|com (?:mais )?(?:agilidade|eficiência|praticidade)|otimiz\\w*|simplifi(?:que|car|ca)\\w*|descomplic\\w*|sem complicação|sem burocracia|na palma da mão|tudo em um só lugar|de forma (?:fácil|simples|rápida|prática))\\b", reason: "palavra vaga que serve para qualquer produto: diga o objeto e a ação concretos (qual campo, lista, documento ou passo)" },
  { id: "quantity-promise", langs: "pt", level: "error", pattern: "\\b(?:(?:um|uma|dois|duas|três|poucos|poucas|alguns|algumas|\\d+)(?: ou (?:dois|duas|três|\\d+))? (?:cliques?|toques?)|(?:em|com|num|apenas|só|somente|bastam?) (?:um|uma|dois|duas|três|poucos|poucas|\\d+)(?: ou (?:dois|duas|três|\\d+))? (?:campos?|passos?|etapas?)|(?:um|uma|dois|duas|\\d+) ou (?:dois|duas|três|\\d+) (?:campos?|passos?|etapas?)|(?:em|com) (?:segundos|poucos segundos|minutos|poucos minutos|um minuto|instantes)|num piscar de olhos)\\b", reason: "promessa de quantidade (cliques, campos, passos, tempo) sem fonte no perfil: descreva os passos reais ou use a frase da fonte (Allowed claims, Offer ou a coluna Mechanism de Strengths to feature)" },
  { id: "preenchimento", langs: "pt", level: "warn", pattern: "\\b(?:com o objetivo de|devido ao fato de|no sentido de|tendo em vista que|de forma a|em virtude de|possui a capacidade de)\\b", reason: "frase de preenchimento" },

  // English
  { id: "not-x-but-y", langs: "en", level: "error", pattern: "\\b(?:(?:it|this|that)(?:'s| is| was) not (?:just |only |merely |about )?[^.!?\\n]{1,60}?[,;:.] ?(?:it|this|that)(?:'s| is)|not (?:just|only|merely) [^.!?\\n]{1,60}?,? but\\b|the (?:question|problem|point) isn'?t [^.!?\\n]{1,40}[,.] ?it'?s)", reason: "binary contrast (\"it's not X, it's Y\"): state Y directly" },
  { id: "throat-clearing", langs: "en", level: "error", pattern: "\\b(?:here'?s the thing|here'?s what (?:i mean|nobody tells you)|let me be clear|the uncomfortable truth|what most people get wrong|the part (?:everyone|most people) (?:misses|skip)|let'?s dive in|plot twist|what if i told you|this changes everything|in today'?s (?:fast-paced |digital )?world|in the age of)\\b", reason: "throat-clearing or staged reveal" },
  { id: "engagement-bait", langs: "en", level: "error", pattern: "\\b(?:comment (?:below|yes|\"[^\"]+\")|drop a comment|let me know in the comments|tag (?:a friend|someone|your)|share (?:this|if)|like if|smash (?:that|the) like|double tap|type \\S+ in the comments|agree\\?)", reason: "engagement bait (asking for comments, tags, likes or shares)" },
  { id: "social-proof", langs: "en", level: "error", pattern: "\\b(?:(?:thousands|millions|hundreds|dozens) of (?:customers|users|companies|businesses|teams|people)|trusted by|loved by|#1\\b|number one|market leader|industry[- ]leading|best[- ]in[- ]class|testimonials?)", reason: "social proof without evidence" },
  { id: "promise", langs: "en", level: "error", pattern: "\\b(?:guarantee[ds]?|(?:save|cut|lower) (?:\\w+ )?(?:on )?(?:your )?taxe?s|zero (?:errors|risk|rejections)|never (?:worry|again)|risk[- ]free|100% (?:safe|accurate|guaranteed))\\b", reason: "result, tax or savings promise" },
  { id: "weasel-attribution", langs: "en", level: "error", pattern: "\\b(?:experts (?:agree|say|believe)|studies show|research shows|industry reports suggest|many (?:argue|believe)|widely regarded as)\\b", reason: "vague attribution: name the source or cut it" },
  { id: "chatbot-trace", langs: "en", level: "error", pattern: "(?:i hope this helps|great question|as an ai\\b|^certainly!|^absolutely!)", flags: "gimu", reason: "chatbot conversation trace" },
  { id: "banned-words", langs: "en", level: "error", pattern: "\\b(?:delve|foster|leverag\\w*|utiliz\\w*|facilitat\\w*|empower\\w*|streamlin\\w*|robust|cutting-edge|paradigm shift|game[- ]changer|tapestry|realm|beacon|multifaceted|meticulous\\w*|intricate|paramount|transformative|elevate|embark|supercharg\\w*|harness|ever-evolving|seamless\\w*|unlock\\w*)\\b", reason: "AI-typical word: use a plain one" },
  { id: "vague-benefit", langs: "en", level: "warn", pattern: "\\b(?:solutions?|ease of use|hassle[- ]free|save (?:you )?time|(?:more|boost|increase) (?:agility|efficiency|productivity)|optimi[sz]\\w*|simplif(?:y|ies)|all in one place|at your fingertips|effortless\\w*)\\b", reason: "vague word that fits any product: name the concrete object and action (which field, list, document, or step)" },
  { id: "quantity-promise", langs: "en", level: "error", pattern: "\\b(?:(?:one|a single|two|three|a few|few|\\d+)(?: or (?:two|three|\\d+))? (?:clicks?|taps?)|(?:in|with|just|only) (?:one|a single|two|three|a few|few|\\d+)(?: or (?:two|three|\\d+))? (?:fields?|steps?)|(?:one|two|\\d+) or (?:two|three|\\d+) (?:fields?|steps?)|in (?:seconds|a few seconds|minutes|a few minutes|a minute|no time))\\b", reason: "quantity promise (clicks, fields, steps, time) without a source in the profile: describe the real steps or use the source's phrase (Allowed claims, Offer, or the Mechanism column of Strengths to feature)" },
  { id: "empty-phrase", langs: "en", level: "warn", pattern: "\\b(?:it'?s worth noting|it'?s important to note|at the end of the day|when it comes to|at its core|the reality is|the truth is|in terms of|with regard to|in order to|going forward)\\b", reason: "empty phrase" },
  { id: "empty-adverb", langs: "en", level: "warn", pattern: "\\b(?:literally|truly|fundamentally|crucially|inherently|inevitably)\\b", reason: "often-empty adverb" },

  // Items a cron publishes (Stories, Instagram, LinkedIn, anything not scheduled by the platform) go out on a run whose
  // day is not guaranteed, so words relative to the publication day can be wrong when the post is seen.
  { id: "relative-day", langs: "pt", when: "cron", level: "error", pattern: "\\b(?:hoje|amanhã|amanha|ontem|anteontem|n?(?:esta|essa) semana|n?(?:este|esse) (?:fim de semana|mês)|semana que vem|próxima semana|semana passada|mês que vem|próximo mês|mês passado|n?(?:esta|essa|próxima) (?:segunda|terça|quarta|quinta|sexta)(?:-feira)?|n?(?:este|esse|próximo) (?:sábado|domingo)|daqui a \\d+ dias?)\\b", reason: "dia relativo num item publicado pelo cron (Stories, Instagram, LinkedIn, item sem agendamento): o dia da publicação não é garantido; use a data explícita (07/12) ou um texto sem data" },
  { id: "relative-day", langs: "en", when: "cron", level: "error", pattern: "\\b(?:today|tonight|tomorrow|yesterday|(?:this|next|last) (?:week|weekend|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|in \\d+ days?)\\b", reason: "relative day in an item a cron publishes (Stories, Instagram, LinkedIn, unscheduled items): the publication day is not guaranteed; use an explicit date or timeless copy" },
];

/** True when the item goes out on a cron run (no platform scheduling), so its publication day is not guaranteed. */
export function cronPublished(item, platform) {
  return UNSCHEDULED_PLATFORMS.includes(platform) || item.type === "story" || item.scheduled !== true;
}

// ---------- numeric claims ----------

const MONTHS = "janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|january|february|march|april|may|june|july|august|september|october|november|december";

/** Numbers that are not claims: links, tags, dates, years, times, prices, and legal or version identifiers. */
const NOT_CLAIMS = [
  "https?://\\S+",
  "www\\.\\S+",
  "[#@][\\p{L}\\p{N}_]+",
  "\\b\\d{4}-\\d{2}-\\d{2}\\b",
  "\\b\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?\\b",
  `\\b\\d{1,2}[º°]?\\s+de\\s+(?:${MONTHS})(?:\\s+de\\s+\\d{4})?\\b`,
  `\\b(?:${MONTHS})(?:\\s+de)?\\s+\\d{4}\\b`,
  `\\b(?:${MONTHS})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?\\b`,
  `\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTHS})(?:,?\\s+\\d{4})?\\b`,
  "(?<!\\p{N}|\\p{N}[.,])(?:19|20)\\d{2}(?!\\p{N}|[.,]\\p{N}|\\s+(?!(?:de|do|da|em|e|a|o|and|to|in|on)\\b)\\p{Ll})",
  "\\b\\d{1,2}:\\d{2}(?::\\d{2})?\\b",
  "\\b\\d{1,2}h(?:\\d{2})?(?:min)?\\b",
  "\\b\\d{1,2}\\s?(?:am|pm)\\b",
  "(?:R\\$|US\\$|\\$|€|£)\\s?\\d[\\d.,]*",
  "\\b\\d[\\d.,]*\\s?(?:reais|real|dólares|dólar|dollars?|euros?|centavos|cents?)\\b",
  "(?:\\bn\\.?\\s?[º°]|\\b(?:lei|art\\.?|artigo|resolução|decreto|portaria|nt|release|versão|version|v\\.?)\\s*)\\s*\\d[\\d.,/-]*",
];
const NUMBER = /(?<![\p{L}\p{N}_])\d+(?:[.,]\d+)*(?:\s?%|[º°ª])?(?![\p{L}\p{N}_])/gu;
const STOPWORDS = new Set(["de", "da", "do", "das", "dos", "com", "em", "no", "na", "nos", "nas", "por", "para", "pra", "ate", "e", "a", "o", "as", "os", "um", "uma", "cerca", "mais", "menos", "apenas", "so", "the", "of", "for", "with", "to", "in", "on", "at", "by", "up", "and", "an", "about", "over", "under", "than", "only"]);

function fold4(text) {
  return String(text).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}/]+/gu, " ").trim();
}
const fold = (word) => (word ? word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/s$/, "") : null);
const sameWord = (a, b) => Boolean(a && b) && (a === b || (Math.min(a.length, b.length) >= 3 && Math.abs(a.length - b.length) <= 2 && (a.startsWith(b) || b.startsWith(a))));

/** Every numeric claim in a text: its value, the word after it ("%" for percentages) and the word before it. */
export function numericClaims(text, exclude = []) {
  let masked = String(text);
  const blank = (match) => " ".repeat(match.length);
  for (const literal of exclude.filter(Boolean)) masked = masked.split(literal).join(blank(literal));
  for (const pattern of NOT_CLAIMS) masked = masked.replace(compile({ pattern }), blank);
  const claims = [];
  for (const match of masked.matchAll(NUMBER)) {
    const percent = /%$/.test(match[0]);
    const value = match[0].replace(/\s?%$|[º°ª]$/u, "");
    const next = percent ? "%" : fold(masked.slice(match.index + match[0].length).match(/^\s*(\p{L}+)/u)?.[1]);
    const prev = fold(masked.slice(0, match.index).match(/(\p{L}+)\s*$/u)?.[1]);
    claims.push({ value, next, prev, index: match.index, length: match[0].length });
  }
  return claims;
}

/** Numbers the profile allows: its Offer, Allowed claims, and Calendar hooks sections, calendar_hooks, and copy_guard.allowed_numbers. */
/** Text of the profile sections that hold claims: Offer, Allowed claims, Calendar hooks (and calendar_hooks). */
function claimSections(profileText, config = null) {
  const sections = [];
  const text = String(profileText ?? "");
  for (const match of text.matchAll(/^##\s+(?:Offer|Allowed claims|Calendar hooks)\b[^\n]*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/gim)) sections.push(match[1]);
  for (const hook of config?.calendar_hooks ?? []) sections.push(hook.hook ?? "");
  return sections;
}

/**
 * The Mechanism cells of the profile's Strengths to feature table. Only they are claims: Rank and Min share per batch
 * are settings, so the table never allows a number; its mechanisms only lift a quantity-promise phrase.
 */
export function strengthMechanisms(profileText) {
  const section = /^##\s+Strengths to feature\b[^\n]*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(String(profileText ?? ""))?.[1] ?? "";
  const rows = section.split("\n").filter((line) => /^\s*\|/.test(line)).map((line) => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim()));
  const header = rows.findIndex((cells) => cells.some((cell) => /^mechanism$/i.test(cell)));
  if (header < 0) return [];
  const column = rows[header].findIndex((cell) => /^mechanism$/i.test(cell));
  return rows.slice(header + 1).filter((cells) => !cells.every((cell) => /^:?-+:?$/.test(cell))).map((cells) => cells[column] ?? "").filter(Boolean);
}

export function profileClaims(profileText, config = null) {
  const sections = claimSections(profileText, config);
  const claims = sections.flatMap((section) => numericClaims(section));
  for (const entry of config?.copy_guard?.allowed_numbers ?? []) {
    for (const claim of numericClaims(String(entry))) claims.push({ ...claim, bare: !claim.next && !claim.prev });
  }
  claims.phrases = [...sections, ...strengthMechanisms(profileText)].map(fold4).join(" | ");
  return claims;
}

/** Rules a sourced claim may lift: the match is allowed when the same words appear in the profile's claim sections. */
const SOURCEABLE = new Set(["quantity-promise"]);

function claimAllowed(claim, allowed) {
  const prev = claim.prev && !STOPWORDS.has(claim.prev) ? claim.prev : null;
  return allowed.some((entry) => entry.value === claim.value && (entry.bare || (!claim.next && !prev) || sameWord(entry.next, claim.next) || sameWord(entry.prev, prev)));
}

/** Numbers (counts, percentages, amounts, durations) not found in the profile's allowed claims. */
function unsourcedNumbers(text, { group, allowedClaims, exclude, where }) {
  const reason = allowedClaims
    ? group === "pt"
      ? "número sem fonte no perfil (Allowed claims, Offer, Calendar hooks ou copy_guard.allowed_numbers): use um número do perfil ou corte"
      : "number not in the profile (Allowed claims, Offer, Calendar hooks, or copy_guard.allowed_numbers): use a profile number or cut it"
    : "number not checked against a profile (pass --profile): confirm it is in the allowed claims";
  return numericClaims(text, exclude)
    .filter((claim) => !claimAllowed(claim, allowedClaims ?? []))
    .map((claim) => ({ where, rule: "unsourced-number", level: allowedClaims ? "error" : "warn", reason, excerpt: excerpt(text, claim.index, claim.length) }));
}

export function languageGroup(lang = "pt-BR") {
  const base = String(lang).toLowerCase().slice(0, 2);
  return base === "pt" ? "pt" : base === "en" ? "en" : "other";
}

// JavaScript's \b is ASCII-only even with the u flag, so "é" would not end a word. Use a Unicode boundary.
const WORD = "[\\p{L}\\p{N}_]";
const BOUNDARY = `(?:(?<!${WORD})(?=${WORD})|(?<=${WORD})(?!${WORD}))`;

export function compile(rule) {
  const flags = rule.flags ?? "giu";
  return new RegExp(rule.pattern.replaceAll("\\b", BOUNDARY), flags.includes("u") ? flags : `${flags}u`);
}

/** Broetry: three or more one-sentence paragraphs (or lines) in a row, each short. */
function broetry(text) {
  const blocks = text.split(/\n+/).map((line) => line.trim()).filter(Boolean).filter((line) => !/^#/.test(line) && !/^https?:\/\//.test(line));
  let run = 0;
  let longest = 0;
  for (const block of blocks) {
    const sentences = block.split(/(?<=[.!?])\s+/).filter(Boolean);
    const words = block.split(/\s+/).length;
    run = sentences.length === 1 && words <= 12 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return longest >= 3;
}

function excerpt(text, index, length) {
  const start = Math.max(0, index - 20);
  const end = Math.min(text.length, index + length + 20);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).replace(/\s+/g, " ").trim()}${end < text.length ? "…" : ""}`;
}

export function profileRules(config) {
  const guard = config?.copy_guard ?? {};
  const extra = (guard.forbidden ?? []).map((entry, index) => ({
    id: entry.id ?? `profile-${index + 1}`,
    langs: entry.langs ?? "all",
    level: entry.level ?? "error",
    pattern: entry.pattern,
    flags: entry.flags,
    reason: entry.reason ?? "forbidden by the project profile",
  }));
  return { extra, disabled: new Set(guard.disable ?? []), maxHashtags: guard.max_hashtags ?? null, maxEmoji: guard.max_emoji ?? 3 };
}

/** Platform caps that apply whatever the profile says (Instagram allows 5 hashtags since December 2025). */
export const PLATFORM_MAX_HASHTAGS = { instagram: 5 };

/** Effective hashtag cap: the profile's number, or its per-platform map, never above the platform's own cap. */
export function hashtagCap(maxHashtags, platform) {
  const fromProfile = maxHashtags !== null && typeof maxHashtags === "object" ? maxHashtags[platform] ?? maxHashtags.default ?? null : maxHashtags;
  const fromPlatform = PLATFORM_MAX_HASHTAGS[platform] ?? null;
  if (fromProfile === null || fromProfile === undefined) return fromPlatform;
  return fromPlatform === null ? fromProfile : Math.min(fromProfile, fromPlatform);
}

/** A text longer than its platform's post limit (X 280, Threads 500), counted the way the platform counts. */
export function lengthFinding(text, platform, where = "text") {
  const limit = TEXT_LIMITS[platform];
  if (!limit) return null;
  const length = textLength(text, platform);
  return length > limit ? { where, rule: "too-long", level: "error", reason: `${length} of ${limit} characters on ${platform}${platform === "x" ? " (each link counts 23)" : ""}: cut it`, excerpt: "" } : null;
}

export function checkText(text, { lang = "pt-BR", extra = [], disabled = new Set(), maxHashtags = null, maxEmoji = 3, where = "text", cron = false, allowedClaims = null, exclude = [], platform = null } = {}) {
  const group = languageGroup(lang);
  const findings = [];
  const tooLong = disabled.has("too-long") ? null : lengthFinding(text, platform, where);
  if (tooLong) findings.push(tooLong);
  for (const rule of [...RULES, ...extra]) {
    if (disabled.has(rule.id)) continue;
    if (rule.when === "cron" && !cron) continue;
    if (rule.langs !== "all" && rule.langs !== group) continue;
    for (const match of text.matchAll(compile(rule))) {
      if (SOURCEABLE.has(rule.id) && allowedClaims?.phrases && ` ${allowedClaims.phrases} `.includes(` ${fold4(match[0])} `)) continue;
      findings.push({ where, rule: rule.id, level: rule.level, reason: rule.reason, excerpt: excerpt(text, match.index, match[0].length) });
    }
  }
  if (!disabled.has("unsourced-number")) findings.push(...unsourcedNumbers(text, { group, allowedClaims, exclude, where }));
  if (!disabled.has("broetry") && broetry(text)) findings.push({ where, rule: "broetry", level: "error", reason: group === "pt" ? "broetry: frases soltas, uma por linha; junte em parágrafos" : "broetry: one short sentence per line; write paragraphs", excerpt: "" });
  const emoji = text.match(new RegExp(EMOJI, "gu")) ?? [];
  if (!disabled.has("emoji-count") && emoji.length > maxEmoji) findings.push({ where, rule: "emoji-count", level: "warn", reason: `more than ${maxEmoji} emoji`, excerpt: emoji.join(" ") });
  const hashtags = text.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? [];
  if (maxHashtags !== null && hashtags.length > maxHashtags) findings.push({ where, rule: "hashtag-count", level: "error", reason: `more than ${maxHashtags} hashtags`, excerpt: hashtags.join(" ").trim() });
  if (group === "other") findings.push({ where, rule: "language", level: "warn", reason: `no language-specific rules for ${lang}; only the universal ones ran`, excerpt: "" });
  return findings;
}

const CARD_FIELDS = ["chip", "kicker", "headline", "lead", "result_badge", "cta_button", "badge", "image_label", "alt", "footer", "label", "offer"];
const SCENE_FIELDS = ["title", "headline", "body", "voice", "label", "button", "url", "price", "period"];

/** Text of a generic illustration (story-visuals.mjs): any string in it but its type and the side of a message. Its data is fictitious and labeled so, and needs no source for its numbers. */
function illustrationFields(where, value) {
  if (typeof value === "string") return value ? [[where, value]] : [];
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).filter(([key]) => key !== "type" && key !== "side").flatMap(([key, entry]) => illustrationFields(Array.isArray(value) ? `${where}[${key}]` : `${where}.${key}`, entry));
}

/** Text drawn in an item's media: cards spec (cards[]) or video spec (scenes[] and footnote). Pronunciation (`say`) is not shown. */
export function specFields(spec) {
  const fields = [];
  (spec?.cards ?? []).forEach((card, index) => {
    for (const key of CARD_FIELDS) if (typeof card[key] === "string" && card[key]) fields.push([`spec:cards[${index}].${key}`, card[key]]);
    if (typeof card.callout?.label === "string" && card.callout.label) fields.push([`spec:cards[${index}].callout.label`, card.callout.label]);
    fields.push(...illustrationFields(`spec:cards[${index}].illustration`, card.illustration));
  });
  (spec?.scenes ?? []).forEach((scene, index) => {
    for (const key of SCENE_FIELDS) if (typeof scene[key] === "string" && scene[key]) fields.push([`spec:scenes[${index}].${key}`, scene[key]]);
    if (typeof scene.callout?.label === "string" && scene.callout.label) fields.push([`spec:scenes[${index}].callout.label`, scene.callout.label]);
    for (const key of ["lines", "conditions", "illustration"]) fields.push(...illustrationFields(`spec:scenes[${index}].${key}`, scene[key]));
  });
  if (typeof spec?.footnote === "string" && spec.footnote) fields.push(["spec:footnote", spec.footnote]);
  return fields;
}

function itemSpecFields(item, manifestDir) {
  if (!item.spec || !manifestDir) return [];
  const path = resolveMediaPath(manifestDir, item.spec);
  if (!path || !existsSync(path)) return [["spec", null]];
  return specFields(loadManifest(path));
}


/** Words a repeated sentence start is made of: the first four words of a sentence of five words or more. */
export const START_WORDS = 4;

/**
 * Batch-level template check: the same sentence (four words or more), the same three-word opening, or the same
 * four-word sentence start anywhere in the text ("Com o <produto> você pode…") in three or more items reads as one
 * template filled in many times. Warnings: vary them, or keep a deliberate one.
 */
export function repeatedTemplates(manifest, { lang = manifest.language, minItems = 3 } = {}) {
  const pt = languageGroup(lang) === "pt";
  const sentences = new Map();
  const openings = new Map();
  const starts = new Map();
  for (const item of manifest.items ?? []) {
    let text = composeText(item, manifest.platform, manifest.language);
    if (item.credits) text = text.replace(item.credits, "");
    const parts = text.split(/(?<=[.!?])\s+|\n+/).map((part) => part.trim()).filter((part) => part && !/^#/.test(part) && !/^https?:\/\//.test(part));
    for (const part of new Set(parts)) {
      const key = fold4(part);
      if (key.split(" ").length < 4) continue;
      if (!sentences.has(key)) sentences.set(key, { text: part, ids: new Set() });
      sentences.get(key).ids.add(item.id);
    }
    for (const part of parts) {
      const words = fold4(part).split(" ");
      if (words.length <= START_WORDS) continue;
      const key = words.slice(0, START_WORDS).join(" ");
      if (!starts.has(key)) starts.set(key, { text: part.split(/\s+/).slice(0, START_WORDS).join(" "), ids: new Set() });
      starts.get(key).ids.add(item.id);
    }
    const opening = fold4(parts[0] ?? "").split(" ").slice(0, 3).join(" ");
    if (opening.split(" ").length === 3) {
      if (!openings.has(opening)) openings.set(opening, { text: (parts[0] ?? "").split(/\s+/).slice(0, 3).join(" "), ids: new Set() });
      openings.get(opening).ids.add(item.id);
    }
  }
  const findings = [];
  for (const { text, ids } of sentences.values()) {
    if (ids.size >= minItems) findings.push({ where: "batch", rule: "repeated-template", level: "warn", reason: pt ? `a mesma frase em ${ids.size} itens (${[...ids].join(", ")}): varie a estrutura e o fechamento entre os posts, ou mantenha em um só` : `the same sentence in ${ids.size} items (${[...ids].join(", ")}): vary structure and closing across posts, or keep it in one`, excerpt: text });
  }
  const reported = [];
  const sameIds = (a, b) => a.size === b.size && [...a].every((id) => b.has(id));
  for (const [key, { text, ids }] of sentences) if (ids.size >= minItems) reported.push({ key, ids });
  for (const [key, { text, ids }] of openings) {
    if (ids.size < minItems) continue;
    reported.push({ key, ids });
    findings.push({ where: "batch", rule: "repeated-template", level: "warn", reason: pt ? `${ids.size} itens abrem do mesmo jeito (${[...ids].join(", ")}): varie o gancho` : `${ids.size} items open the same way (${[...ids].join(", ")}): vary the hook`, excerpt: text });
  }
  for (const [key, { text, ids }] of starts) {
    if (ids.size < minItems) continue;
    if (reported.some((done) => sameIds(done.ids, ids) && (done.key.startsWith(`${key} `) || key.startsWith(`${done.key} `) || done.key === key))) continue;
    findings.push({ where: "batch", rule: "repeated-template", level: "warn", reason: pt ? `${ids.size} itens têm frases que começam igual (${[...ids].join(", ")}): varie a estrutura` : `${ids.size} items have sentences that start the same way (${[...ids].join(", ")}): vary the structure`, excerpt: `${text}…` });
  }
  return findings;
}

// ---------- headline originality ----------

/** Near-equal when the shared words are at least this share of the longer headline's words. */
export const HEADLINE_OVERLAP = 0.8;
/** Earlier batches per platform whose headlines a new one may not repeat. */
export const HEADLINE_HISTORY = 4;

const headlineWords = (text) => new Set(fold4(text).split(" ").filter(Boolean));

/**
 * Shared words over the longer text's word count (0..1). The same word set is 1 at any length; otherwise texts under
 * three words are not compared (0), so a short headline is caught only when it is identical.
 */
export function headlineOverlap(a, b) {
  const [x, y] = [headlineWords(a), headlineWords(b)];
  if (x.size && x.size === y.size && [...x].every((word) => y.has(word))) return 1;
  if (x.size < 3 || y.size < 3) return 0;
  let shared = 0;
  for (const word of x) if (y.has(word)) shared += 1;
  return shared / Math.max(x.size, y.size);
}

/**
 * Example text in a profile or campaign brief a headline must not copy: quoted strings of two words or more, and list
 * items, table cells, and sentences of three words or more, with "(source: ...)" notes and markdown stripped.
 */
export function exampleSegments(text) {
  const segments = new Set();
  const add = (value, min = 3) => {
    const clean = String(value).replace(/\((?:source|fonte)[^)]*\)/gi, "").replace(/[*_`>#]+/g, " ").replace(/^\s*(?:[-+]|\d+\.)\s+/, "").replace(/\s+/g, " ").trim();
    if (headlineWords(clean).size >= min) segments.add(clean);
  };
  const body = String(text ?? "").replace(/```[\s\S]*?```/g, "");
  for (const match of body.matchAll(/["“]([^"”\n]{3,200})["”]/g)) add(match[1], 2);
  for (const line of body.split("\n")) {
    if (!line.trim()) continue;
    const cells = /^\s*\|/.test(line) ? line.split("|") : [line];
    for (const cell of cells) {
      add(cell);
      for (const part of cell.split(/(?<=[.!?:;])\s+|\s[-–]\s/)) add(part);
    }
  }
  return [...segments];
}

/** Headlines an item shows: its title, each card's headline, and the hook's title of its video. */
export function itemHeadlines(item, spec) {
  const list = [];
  if (item.title) list.push([`${item.id}.title`, item.title]);
  (spec?.cards ?? []).forEach((card, index) => card.headline && list.push([`${item.id}.spec:cards[${index}].headline`, card.headline]));
  (spec?.scenes ?? []).forEach((scene, index) => scene.kind === "hook" && scene.title && list.push([`${item.id}.spec:scenes[${index}].title`, scene.title]));
  return list;
}

function readSpec(item, manifestDir) {
  if (!item.spec || !manifestDir) return null;
  const path = resolveMediaPath(manifestDir, item.spec);
  if (!path || !existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Headlines of the last `perPlatform` batches of every platform under batchesDir (newest by folder name, which starts
 * with the publication date), skipping the batch being checked: [{text, source}].
 */
export function historyHeadlines(batchesDir, { exclude = null, perPlatform = HEADLINE_HISTORY } = {}) {
  if (!batchesDir || !existsSync(batchesDir)) return [];
  const skip = exclude ? resolve(exclude) : null;
  const list = [];
  for (const platform of readdirSync(batchesDir, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
    const root = join(batchesDir, platform.name);
    const batches = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, "manifest.json")) && resolve(root, entry.name) !== skip).map((entry) => entry.name).sort().reverse();
    let used = 0;
    for (const name of batches) {
      if (used >= perPlatform) break;
      const dir = join(root, name);
      let manifest;
      try {
        manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
      } catch {
        continue;
      }
      // A batch in which every item failed the guard published nothing.
      if (!manifest.items?.length) continue;
      used += 1;
      for (const item of manifest.items) for (const [, text] of itemHeadlines(item, readSpec(item, dir))) list.push({ text, source: `${platform.name}/${name}:${item.id}` });
    }
  }
  return list;
}

/**
 * reused-headline: a headline equal or near-equal (HEADLINE_OVERLAP) to example text of the profile or campaign brief,
 * to a headline of an earlier batch (any platform), or to another headline of this batch. Errors: write a new one.
 */
export function headlineFindings(manifest, { manifestDir = null, examples = [], history = [], threshold = HEADLINE_OVERLAP, lang = manifest.language } = {}) {
  const pt = languageGroup(lang) === "pt";
  const findings = [];
  const seen = [];
  for (const item of manifest.items ?? []) {
    for (const [where, headline] of itemHeadlines(item, readSpec(item, manifestDir))) {
      const example = examples.find((text) => headlineOverlap(headline, text) >= threshold);
      const earlier = example ? null : history.find((entry) => headlineOverlap(headline, entry.text) >= threshold);
      const sibling = example || earlier ? null : seen.find((entry) => entry.id !== item.id && headlineOverlap(headline, entry.text) >= threshold);
      if (example) findings.push({ item: item.id, where, rule: "reused-headline", level: "error", reason: pt ? `copia um exemplo do perfil ou do brief ("${example}"): escreva um título novo a partir do mecanismo do item` : `copies an example from the profile or brief ("${example}"): write a new headline from the item's mechanism`, excerpt: headline });
      else if (earlier) findings.push({ item: item.id, where, rule: "reused-headline", level: "error", reason: pt ? `repete o título de ${earlier.source} ("${earlier.text}"): escreva um título novo` : `repeats the headline of ${earlier.source} ("${earlier.text}"): write a new headline`, excerpt: headline });
      else if (sibling) findings.push({ item: item.id, where, rule: "reused-headline", level: "error", reason: pt ? `repete o título de ${sibling.id} neste lote: escreva um título novo` : `repeats the headline of ${sibling.id} in this batch: write a new headline`, excerpt: headline });
      seen.push({ id: item.id, text: headline });
    }
  }
  return findings;
}

export function checkManifest(manifest, options = {}) {
  const findings = [];
  const { manifestDir = null, ...rest } = options;
  options = rest;
  for (const item of manifest.items) {
    const own = [];
    const fields = [["text", composeText(item, manifest.platform, manifest.language)], ["title", item.title ?? ""], ["first_comment", item.options?.first_comment ?? ""], ["reply", replyText(item, manifest.platform) ?? ""]];
    for (const media of item.media ?? []) if (media.alt) fields.push([`alt:${media.path}`, media.alt]);
    for (const [field, text] of itemSpecFields(item, manifestDir)) {
      if (text === null) own.push({ where: `${item.id}.spec`, rule: "spec", level: "warn", reason: `spec not found: ${item.spec}; the text drawn in its media was not checked`, excerpt: "" });
      else fields.push([field, text]);
    }
    for (const [field, text] of fields) {
      if (!text) continue;
      const scoped = { ...options, lang: options.lang ?? manifest.language, where: `${item.id}.${field}`, maxHashtags: hashtagCap(options.maxHashtags ?? null, manifest.platform), cron: cronPublished(item, manifest.platform), exclude: [item.credits] };
      own.push(...checkText(text, field === "text" || field === "reply" ? { ...scoped, platform: manifest.platform, ...(field === "reply" ? { maxHashtags: null } : {}) } : { ...scoped, maxHashtags: null }).filter((f) => field === "text" || f.rule !== "broetry").filter((f) => f.rule !== "unsourced-number" || !field.includes("].illustration")));
    }
    findings.push(...own.map((finding) => ({ ...finding, item: item.id })));
  }
  if (!options.disabled?.has("repeated-template")) findings.push(...repeatedTemplates(manifest, { lang: options.lang ?? manifest.language }));
  if (!options.disabled?.has("reused-headline")) findings.push(...headlineFindings(manifest, { manifestDir, examples: options.examples ?? [], history: options.history ?? [], threshold: options.headlineOverlap ?? HEADLINE_OVERLAP, lang: options.lang ?? manifest.language }));
  return findings;
}

export function format(findings) {
  if (!findings.length) return "copy guard: no findings\n";
  const lines = findings.map((f) => `${f.level.toUpperCase()} ${f.where}: ${f.rule}${f.excerpt ? ` "${f.excerpt}"` : ""} (${f.reason})`);
  const errors = findings.filter((f) => f.level === "error").length;
  return `${lines.join("\n")}\ncopy guard: ${errors} error(s), ${findings.length - errors} warning(s)\n`;
}

// ---------- gate: bounded corrections ----------

/** Corrections an item gets in one run before it is left out of the batch. */
export const MAX_CORRECTIONS = 3;
export const GUARD_REPORT_SCHEMA = "social-copy-guard-report/v1";

export class GateError extends Error {}

/** The correction limit: --max-corrections, else the profile's copy_guard.max_corrections, else MAX_CORRECTIONS. */
export function correctionLimit(flag, config) {
  const value = flag !== undefined ? Number(flag.trim() || NaN) : config?.copy_guard?.max_corrections ?? MAX_CORRECTIONS;
  if (!Number.isInteger(value) || value < 0 || value > 10) throw new GateError(`max_corrections must be a whole number from 0 to 10 (got ${JSON.stringify(flag ?? value)})`);
  return value;
}

/** Findings of the detect-only review, [{item, rule, reason, excerpt?}], as errors of their items. */
export function reviewFindings(list, manifest) {
  if (!Array.isArray(list)) throw new GateError("--review needs a JSON list of {item, rule, reason, excerpt}");
  return list.map((entry, index) => {
    for (const key of ["item", "rule", "reason"]) if (typeof entry?.[key] !== "string" || !entry[key].trim()) throw new GateError(`--review entry ${index}: ${key} must be a non-empty string`);
    if (!manifest.items.some((item) => item.id === entry.item)) throw new GateError(`--review entry ${index}: unknown item ${entry.item}`);
    return { item: entry.item, where: `${entry.item}.review`, rule: entry.rule, level: "error", reason: entry.reason, excerpt: String(entry.excerpt ?? "") };
  });
}

/** The gate names items by id, so it needs ids it can trust: kebab-case, unique, and not already in failed_items. */
function assertItemIds(manifest) {
  if (!Array.isArray(manifest?.items)) throw new GateError("the manifest has no items list");
  const ids = manifest.items.map((item) => item?.id);
  for (const [index, id] of ids.entries()) {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new GateError(`items[${index}]: id must be kebab-case (got ${JSON.stringify(id ?? null)})`);
    if (ids.indexOf(id) !== index) throw new GateError(`duplicate item id: ${id}`);
  }
  const errors = failedItemErrors(manifest);
  if (errors.length) throw new GateError(errors.join("; "));
}

/** Error findings per item id. An error that names no item of the batch stops the gate instead of being dropped. */
function rejectedItems(manifest, findings) {
  const ids = new Set(manifest.items.map((item) => item.id));
  const rejected = new Map();
  for (const { item: id, where, rule, level, reason, excerpt } of findings) {
    if (level !== "error") continue;
    if (!ids.has(id)) throw new GateError(`${where}: ${rule} names no item of the batch`);
    rejected.set(id, [...(rejected.get(id) ?? []), { where, rule, reason, excerpt }]);
  }
  return rejected;
}

/** Moves an item from items to failed_items, and drops it from the with_stories of the items that name it. */
export function failItem(manifest, id, { failures, corrections, now = new Date() }) {
  const item = manifest.items.find((entry) => entry.id === id);
  const parents = manifest.items.filter((entry) => entry.with_stories?.includes(id));
  manifest.items = manifest.items.filter((entry) => entry !== item);
  for (const parent of parents) parent.with_stories = parent.with_stories.filter((story) => story !== id);
  manifest.failed_items = [...(manifest.failed_items ?? []), { id, type: item.type, date: item.date, corrections, at: now.toISOString(), failures, ...(parents.length ? { attached_to: parents.map((parent) => parent.id) } : {}), item }];
}

const withId = (list, id) => [...new Set([...(list ?? []), id])];

/**
 * Puts a failed item's draft back in items, in date order, to be corrected and checked again. Its story links come back
 * whichever side is restored first. The batch is no longer what was approved, so the approval returns to pending.
 */
export function restoreItem(manifest, id) {
  const entry = manifest.failed_items?.find((candidate) => candidate.id === id);
  if (!entry) throw new GateError(`${id} is not in failed_items`);
  if (manifest.items.some((item) => item.id === id)) throw new GateError(`${id} is already in items`);
  const day = (item) => item.publish_at ?? item.date;
  const next = manifest.items.findIndex((item) => day(item) > day(entry.item));
  manifest.items.splice(next < 0 ? manifest.items.length : next, 0, entry.item);
  const failed = manifest.failed_items.filter((candidate) => candidate !== entry);
  for (const parent of [...manifest.items, ...failed.map((candidate) => candidate.item)]) if (entry.attached_to?.includes(parent.id)) parent.with_stories = withId(parent.with_stories, id);
  for (const story of failed) {
    if (!entry.item.with_stories?.includes(story.id)) continue;
    entry.item.with_stories = entry.item.with_stories.filter((name) => name !== story.id);
    story.attached_to = withId(story.attached_to, id);
  }
  if (failed.length) manifest.failed_items = failed;
  else delete manifest.failed_items;
  manifest.approval = { status: "pending", by: null, at: null, revision: null };
  return entry;
}

function gateReport(manifest, { status, attempts, maxCorrections, rejected }) {
  return {
    schema: GUARD_REPORT_SCHEMA,
    status,
    platform: manifest.platform,
    batch_id: manifest.batch_id,
    max_corrections: maxCorrections,
    passed: manifest.items.map((item) => item.id).filter((id) => !rejected.has(id)),
    rejected: [...rejected].map(([id, failures]) => ({ id, corrections_left: maxCorrections + 1 - (attempts[id] ?? 0), failures })),
    failed_items: (manifest.failed_items ?? []).map(({ item, attached_to, ...entry }) => entry),
    attempts,
  };
}

/**
 * One gate pass over a batch. `check(manifest)` returns the findings; `review` adds the ones of the detect-only review.
 * Every rejected item uses one attempt, and an item rejected again after maxCorrections corrections moves to
 * failed_items. The rest is checked again after each move, since an error may exist only because of the item that left
 * (a headline repeated in the batch). Changes the manifest and returns the report and the last findings.
 */
export function gateManifest(manifest, { check, review = [], attempts: previous = {}, maxCorrections = MAX_CORRECTIONS, now = new Date() }) {
  assertItemIds(manifest);
  const attempts = Object.assign(Object.create(null), previous);
  const collect = () => [...check(manifest), ...review.filter((finding) => !manifest.failed_items?.some((entry) => entry.id === finding.item))];
  let findings = collect();
  let rejected = rejectedItems(manifest, findings);
  for (const id of rejected.keys()) attempts[id] = (attempts[id] ?? 0) + 1;
  for (;;) {
    const id = [...rejected.keys()].find((candidate) => attempts[candidate] > maxCorrections);
    if (!id) break;
    failItem(manifest, id, { failures: rejected.get(id), corrections: attempts[id] - 1, now });
    findings = collect();
    rejected = rejectedItems(manifest, findings);
  }
  const status = !manifest.items.length ? "failed" : rejected.size ? "correcting" : "passed";
  return { report: gateReport(manifest, { status, attempts, maxCorrections, rejected }), findings };
}

export function formatGate(report) {
  const lines = report.rejected.map((entry) => `CORRECT ${entry.id}: ${entry.corrections_left} correction(s) left`);
  for (const entry of report.failed_items) lines.push(`FAILED ${entry.id} after ${entry.corrections} correction(s): ${entry.failures.map((failure) => `${failure.rule}${failure.excerpt ? ` "${failure.excerpt}"` : ""}`).join("; ")}`);
  return `${lines.map((line) => `${line}\n`).join("")}copy guard gate: ${report.status} (${report.passed.length} passed, ${report.rejected.length} to correct, ${report.failed_items.length} failed)\n`;
}

const GATE_EXIT = { passed: 0, correcting: 1, failed: 3 };
const GATE_FLAGS = ["manifest", "profile", "review", "max-corrections", "restore", "batches", "lang"];

const flagValue = (argv, name) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
};
const emptyFlag = (value) => value === undefined || !value.trim() || value.startsWith("--");

/**
 * After an operational error the last report no longer describes the batch: keeps its counts, but as "correcting" and
 * with the error, so nothing reads an earlier "passed" as current. A "failed" batch stays "failed". A report that cannot
 * be read is left for a person.
 */
function recordGateError(argv, message) {
  const path = flagValue(argv, "manifest");
  if (emptyFlag(path) || !existsSync(dirname(path))) return;
  const reportPath = join(dirname(path), GUARD_REPORT);
  const read = (file) => {
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch {
      return null;
    }
  };
  const earlier = existsSync(reportPath) ? readGuardReport(reportPath) : {};
  const manifest = read(path);
  const { content_sha256, ...report } = { schema: GUARD_REPORT_SCHEMA, status: "correcting", platform: manifest?.platform ?? null, batch_id: manifest?.batch_id ?? null, max_corrections: MAX_CORRECTIONS, rejected: [], failed_items: [], attempts: {}, ...earlier };
  saveManifest(reportPath, { ...report, status: earlier.status === "failed" ? "failed" : "correcting", passed: [], error: message });
}

export function main(argv, io = {}) {
  if (!argv.includes("--gate") && !argv.includes("--restore")) return run(argv, io);
  try {
    for (const name of GATE_FLAGS) if (argv.includes(`--${name}`) && emptyFlag(flagValue(argv, name))) throw new GateError(`--${name} needs a value`);
    if (!argv.includes("--manifest")) throw new GateError("--gate and --restore need --manifest <file>");
    return run(argv, io);
  } catch (error) {
    process.stderr.write(`copy guard gate error: ${error.message}\n`);
    try {
      recordGateError(argv, error.message);
    } catch (failure) {
      process.stderr.write(`${GUARD_REPORT} not updated: ${failure.message}\n`);
    }
    return 2;
  }
}

function run(argv, { out = process.stdout, readStdin = () => readFileSync(0, "utf8") } = {}) {
  const value = (name) => flagValue(argv, name);
  const config = value("profile") ? readProfileConfig(value("profile")) : null;
  const { extra, disabled, maxHashtags, maxEmoji } = profileRules(config);
  const allowedClaims = config ? profileClaims(readFileSync(value("profile"), "utf8"), config) : null;
  const options = { lang: value("lang") ?? config?.language, extra, disabled, maxHashtags, maxEmoji, allowedClaims };
  let findings;
  if (argv.includes("--restore")) {
    const manifest = loadManifest(value("manifest"));
    const maxCorrections = correctionLimit(value("max-corrections"), config);
    assertItemIds(manifest);
    const entry = restoreItem(manifest, value("restore"));
    saveManifest(join(dirname(value("manifest")), GUARD_REPORT), gateReport(manifest, { status: "correcting", attempts: Object.create(null), maxCorrections, rejected: new Map([[entry.id, entry.failures]]) }));
    saveManifest(value("manifest"), manifest);
    out.write(`restored: ${entry.id}; the batch needs a new approval. Correct the item, then run --gate\n`);
    return 0;
  }
  if (value("manifest")) {
    const manifestDir = dirname(value("manifest"));
    const guard = config?.copy_guard ?? {};
    const sources = [value("profile") ? readFileSync(value("profile"), "utf8") : "", config?.campaign_brief && existsSync(config.campaign_brief) ? readFileSync(config.campaign_brief, "utf8") : ""];
    const examples = [...(guard.banned_headlines ?? []).map(String), ...sources.flatMap(exampleSegments)];
    const history = historyHeadlines(value("batches") ?? config?.batches_dir ?? (config ? "social/batches" : null), { exclude: manifestDir, perPlatform: guard.headline_history ?? HEADLINE_HISTORY });
    const manifest = JSON.parse(readFileSync(value("manifest"), "utf8"));
    const check = (batch) => checkManifest(batch, { ...options, manifestDir, examples, history, headlineOverlap: guard.headline_overlap ?? HEADLINE_OVERLAP });
    if (argv.includes("--gate")) {
      const reportPath = join(manifestDir, GUARD_REPORT);
      const earlier = existsSync(reportPath) ? readGuardReport(reportPath) : {};
      assertItemIds(manifest);
      const review = value("review") ? reviewFindings(loadManifest(value("review")), manifest) : [];
      const gate = gateManifest(manifest, { check, review, attempts: earlier.batch_id === manifest.batch_id ? earlier.attempts : {}, maxCorrections: correctionLimit(value("max-corrections"), config) });
      const report = { ...gate.report, content_sha256: guardedCopyHash(manifest, manifestDir) };
      saveManifest(value("manifest"), manifest);
      saveManifest(reportPath, report);
      out.write(argv.includes("--json") ? `${JSON.stringify(report, null, 2)}\n` : `${format(gate.findings)}${formatGate(report)}`);
      return GATE_EXIT[report.status];
    }
    findings = check(manifest);
  }
  else if (value("text")) {
    const cron = argv.includes("--cron") || UNSCHEDULED_PLATFORMS.includes(value("platform"));
    findings = checkText(value("text") === "-" ? readStdin() : readFileSync(value("text"), "utf8"), { ...options, lang: options.lang ?? "pt-BR", maxHashtags: hashtagCap(maxHashtags, value("platform") ?? null), cron, platform: value("platform") ?? null });
  } else {
    process.stderr.write("usage: copy-guard.mjs (--manifest <file> [--gate [--review <json>] [--max-corrections <n>] | --restore <id>] | --text <file|->) [--profile <md>] [--batches <dir>] [--lang <code>] [--platform <name>] [--cron] [--json]\n");
    return 2;
  }
  out.write(argv.includes("--json") ? `${JSON.stringify(findings, null, 2)}\n` : format(findings));
  return findings.some((f) => f.level === "error") ? 1 : 0;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  allowedClaims,
  briefMarkdown,
  buildBrief,
  collect,
  collectInbox,
  collectInstagram,
  collectMetaAds,
  collectThreads,
  collectX,
  collectYouTube,
  durationSeconds,
  excerpt,
  main,
  networkOf,
  overlaps,
  competitorPhrases,
  watchConfig,
} from "../../.rulesync/skills/competitor-watch/scripts/competitor-watch.mjs";
import { fakeFetch, json, NOW, sink, tempDir } from "./helpers.mjs";

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/competitor-watch/${name}.json`, import.meta.url), "utf8"));
const since = new Date(NOW.getTime() - 7 * 86400000);

const params = (overrides = {}) => ({
  language: "pt-BR",
  timezone: "America/Sao_Paulo",
  competitor_watch: {
    lookback_days: 7,
    networks: ["facebook", "instagram", "youtube", "threads", "x", "linkedin"],
    content_types: ["organic", "ads", "reels_shorts", "long_videos"],
    keywords: ["emissão de nfs-e"],
    competitors: [{ name: "Acme", site: "https://acme.example", meta_page_id: "900", handles: { instagram: "acmenotas", youtube: "@acme", x: "acmenotas", threads: "acmenotas" } }],
    ...overrides,
  },
});
const config = (overrides) => watchConfig(params(overrides));

const PROFILE = `# Social content: Example

## Allowed claims
- Emite notas recorrentes automaticamente (source: docs/product.md)
- Exporta o lote para o contador em um arquivo (fonte: https://example.com/export)
- <claim> (source: <path>)

## Forbidden claims
- savings

## Parameters

\`\`\`json
${JSON.stringify(params(), null, 2)}
\`\`\`
`;

test("config applies defaults and lists every problem", () => {
  const cfg = config();
  assert.equal(cfg.max_items, 200);
  assert.equal(cfg.excerpt_chars, 200);
  assert.equal(cfg.output_dir, "docs/ai/competitive");
  assert.deepEqual(cfg.ad_reached_countries, ["BR"]);
  assert.throws(() => watchConfig({}), /no "competitor_watch"/);
  assert.throws(
    () => watchConfig(params({ networks: ["tiktok"], lookback_days: 0, competitors: [{ handles: { myspace: "x" } }] })),
    (error) => /networks: unknown tiktok/.test(error.message) && /lookback_days/.test(error.message) && /name is required/.test(error.message) && /myspace: unknown network/.test(error.message),
  );
});

test("allowed claims drop their source and template placeholders", () => {
  assert.deepEqual(allowedClaims(PROFILE), ["Emite notas recorrentes automaticamente", "Exporta o lote para o contador em um arquivo"]);
});

test("helpers: excerpt, network, and ISO durations", () => {
  assert.equal(excerpt("  um   dois\ntrês ", 50), "um dois três");
  assert.ok(excerpt("palavra ".repeat(40), 40).length <= 40);
  assert.ok(excerpt("palavra ".repeat(40), 40).endsWith("…"));
  assert.equal(networkOf("https://www.instagram.com/p/x/"), "instagram");
  assert.equal(networkOf("https://youtu.be/x"), "youtube");
  assert.equal(networkOf("https://twitter.com/a/status/1"), "x");
  assert.equal(networkOf("https://www.threads.com/@a"), "threads");
  assert.equal(networkOf("not a url"), "web");
  assert.equal(durationSeconds("PT1M5S"), 65);
  assert.equal(durationSeconds("PT12M3S"), 723);
  assert.equal(durationSeconds("bad"), null);
});

test("meta ads: page ids and keywords, pagination, public library link, never the snapshot token", async () => {
  const fetchImpl = fakeFetch([
    [(url) => url.includes("after=abc"), () => fixture("meta-ads-page2")],
    [(url) => url.includes("search_page_ids"), () => fixture("meta-ads")],
    [(url) => url.includes("search_terms"), () => ({ data: [] })],
  ]);
  const result = await collectMetaAds(config(), { env: { META_AD_LIBRARY_TOKEN: "T" }, fetchImpl, since, now: NOW });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.items.map((item) => item.id), ["meta_ads:1111", "meta_ads:2222"]);
  const [first, second] = result.items;
  assert.equal(first.competitor, "Acme");
  assert.equal(first.format, "ad");
  assert.equal(first.content_type, "ads");
  assert.equal(first.url, "https://www.facebook.com/ads/library/?id=1111");
  assert.equal(first.meta.active, true);
  assert.equal(first.meta.variants, 2);
  assert.equal(second.meta.active, false);
  assert.ok(!JSON.stringify(result.items).includes("SECRET"));
  const request = new URL(fetchImpl.calls[0].url);
  assert.equal(request.pathname, "/v24.0/ads_archive");
  assert.equal(request.searchParams.get("ad_type"), "ALL");
  assert.equal(request.searchParams.get("ad_reached_countries"), '["BR"]');
  assert.equal(request.searchParams.get("publisher_platforms"), '["FACEBOOK","INSTAGRAM","THREADS"]');
  assert.equal(request.searchParams.get("search_page_ids"), '["900"]');
  assert.equal(request.searchParams.get("ad_delivery_date_min"), "2026-11-20");
  assert.ok(!request.searchParams.get("fields").includes("ad_snapshot_url"));
});

test("meta ads: skipped without a token or without ads; errors keep the API message but not the URL", async () => {
  assert.match((await collectMetaAds(config(), { env: {}, fetchImpl: fakeFetch([]), since, now: NOW })).skipped, /META_AD_LIBRARY_TOKEN/);
  assert.match((await collectMetaAds(config({ content_types: ["organic"] }), { env: { META_AD_LIBRARY_TOKEN: "T" }, fetchImpl: fakeFetch([]), since, now: NOW })).skipped, /no ads/);
  const fetchImpl = fakeFetch([[() => true, () => json({ error: { message: "Application does not have permission", code: 10 } }, 400)]]);
  const result = await collectMetaAds(config(), { env: { META_AD_LIBRARY_TOKEN: "SECRET" }, fetchImpl, since, now: NOW });
  assert.equal(result.items.length, 0);
  assert.match(result.errors[0], /HTTP 400: Application does not have permission/);
  assert.ok(!result.errors.join().includes("SECRET"));
});

test("instagram business discovery: recent media in the window, formats, metrics, account stats", async () => {
  const fetchImpl = fakeFetch([[(url) => url.includes("business_discovery"), () => fixture("instagram")]]);
  const result = await collectInstagram(config(), { env: { INSTAGRAM_USER_ID: "1784", INSTAGRAM_DISCOVERY_TOKEN: "T" }, fetchImpl, since });
  assert.deepEqual(result.items.map((item) => [item.id, item.format, item.content_type]), [["instagram:17900", "reel", "reels_shorts"], ["instagram:17901", "carousel", "organic"]]);
  assert.deepEqual(result.items[0].metrics, { likes: 140, comments: 12, views: 3200 });
  assert.deepEqual(result.accounts.Acme, { followers: 5400, media_count: 320 });
  const fields = new URL(fetchImpl.calls[0].url).searchParams.get("fields");
  assert.match(fields, /^business_discovery\.username\(acmenotas\)\{.*media\.limit\(50\)\{.*permalink,timestamp/);
  assert.match((await collectInstagram(config(), { env: {}, fetchImpl, since })).skipped, /INSTAGRAM_USER_ID/);
});

test("youtube: uploads by handle and keyword search, shorts by duration, quota-light calls", async () => {
  const fetchImpl = fakeFetch([
    [(url) => url.includes("/channels?"), () => fixture("youtube-channels")],
    [(url) => url.includes("/playlistItems?"), () => fixture("youtube-playlist")],
    [(url) => url.includes("/search?"), () => fixture("youtube-search")],
    [(url) => url.includes("/videos?"), () => fixture("youtube-videos")],
  ]);
  const result = await collectYouTube(config(), { env: { YOUTUBE_API_KEY: "K" }, fetchImpl, since });
  assert.deepEqual(result.items.map((item) => [item.id, item.format, item.content_type, item.competitor, item.query]), [
    ["youtube:vid1", "short", "reels_shorts", "Acme", null],
    ["youtube:vid2", "video", "long_videos", null, "emissão de nfs-e"],
  ]);
  assert.deepEqual(result.items[0].metrics, { views: 900, likes: 40, comments: 3 });
  assert.equal(result.accounts.Acme.subscribers, 8100);
  const channel = new URL(fetchImpl.calls[0].url);
  assert.equal(channel.searchParams.get("forHandle"), "@acme");
  const search = new URL(fetchImpl.calls.find((call) => call.url.includes("/search?")).url);
  assert.equal(search.searchParams.get("type"), "video");
  assert.equal(search.searchParams.get("publishedAfter"), since.toISOString());
  assert.equal(fetchImpl.calls.filter((call) => call.url.includes("/videos?")).length, 1);
  const onlyShorts = await collectYouTube(config({ content_types: ["reels_shorts"] }), { env: { GOOGLE_API_KEY: "K" }, fetchImpl, since });
  assert.deepEqual(onlyShorts.items.map((item) => item.id), ["youtube:vid1"]);
  assert.match((await collectYouTube(config(), { env: {}, fetchImpl, since })).skipped, /YOUTUBE_API_KEY/);
});

test("x recent search: bearer auth, handle and keyword queries, clamps the window to 7 days", async () => {
  const fetchImpl = fakeFetch([[(url) => url.startsWith("https://api.x.com/2/tweets/search/recent"), (url) => (url.includes("from%3Aacmenotas") ? fixture("x-search") : { meta: { result_count: 0 } })]]);
  const result = await collectX(config({ lookback_days: 14 }), { env: { X_BEARER_TOKEN: "B" }, fetchImpl, since: new Date(NOW.getTime() - 14 * 86400000), now: NOW });
  assert.equal(result.items.length, 1);
  const [post] = result.items;
  assert.equal(post.url, "https://x.com/acmenotas/status/1860000000000000001");
  assert.equal(post.competitor, "Acme");
  assert.deepEqual(post.metrics, { likes: 15, comments: 1, reposts: 2, quotes: 0, views: 800 });
  assert.equal(fetchImpl.calls[0].headers.authorization, "Bearer B");
  const request = new URL(fetchImpl.calls[0].url);
  assert.equal(request.searchParams.get("query"), "from:acmenotas -is:retweet");
  assert.equal(request.searchParams.get("tweet.fields"), "created_at,public_metrics,lang,author_id");
  assert.ok(new Date(request.searchParams.get("start_time")) > new Date(NOW.getTime() - 7 * 86400000));
  assert.match(result.warnings[0], /last 7 days/);
  assert.equal(new URL(fetchImpl.calls[1].url).searchParams.get("query"), '"emissão de nfs-e" -is:retweet lang:pt');
  assert.match((await collectX(config(), { env: {}, fetchImpl, since, now: NOW })).skipped, /X_BEARER_TOKEN/);
});

test("x: a 402 or 403 for the access tier is reported, not thrown", async () => {
  const fetchImpl = fakeFetch([[() => true, () => json({ title: "Client Forbidden", detail: "This endpoint requires a paid plan" }, 403)]]);
  const result = await collectX(config(), { env: { X_BEARER_TOKEN: "B" }, fetchImpl, since, now: NOW });
  assert.match(result.errors[0], /HTTP 403: This endpoint requires a paid plan/);
});

test("threads keyword search: author filter, replies dropped, topic tags", async () => {
  const fetchImpl = fakeFetch([[(url) => url.startsWith("https://graph.threads.com/v1.0/keyword_search"), (url) => (url.includes("author_username=acmenotas") ? fixture("threads-search") : { data: [] })]]);
  const result = await collectThreads(config({ hashtags: ["#nfse"] }), { env: { THREADS_ACCESS_TOKEN: "T" }, fetchImpl, since });
  assert.deepEqual(result.items.map((item) => [item.id, item.competitor, item.format]), [["threads:th1", "Acme", "post"]]);
  const first = new URL(fetchImpl.calls[0].url);
  assert.equal(first.searchParams.get("q"), "Acme");
  assert.equal(first.searchParams.get("search_type"), "RECENT");
  assert.equal(first.searchParams.get("since"), String(Math.floor(since.getTime() / 1000)));
  const tag = new URL(fetchImpl.calls.at(-1).url);
  assert.equal(tag.searchParams.get("search_mode"), "TAG");
  assert.equal(tag.searchParams.get("q"), "nfse");
  assert.match((await collectThreads(config(), { env: {}, fetchImpl, since })).skipped, /THREADS_ACCESS_TOKEN/);
});

test("inbox folder: links from notes and json, screenshots by path only, competitor from the subfolder", async () => {
  const root = tempDir({
    "docs/ai/competitive/inbox/acme/links.md": "- https://www.linkedin.com/posts/acme-123 | carrossel sobre fechamento\n- sem link aqui\n",
    "docs/ai/competitive/inbox/acme/story.png": "png",
    "docs/ai/competitive/inbox/forwarded.json": JSON.stringify([{ url: "https://www.facebook.com/acme/posts/9", competitor: "Acme", format: "post", note: "post orgânico", seen_at: "2026-11-25T10:00:00Z" }, { url: "https://old.example/x", seen_at: "2026-01-01T00:00:00Z" }, { note: "sem url" }]),
  });
  const result = collectInbox(config({ inbox: "docs/ai/competitive/inbox" }), { root, since });
  assert.deepEqual(result.items.map((item) => [item.network, item.competitor, item.format]).sort(), [["facebook", "Acme", "post"], ["linkedin", "Acme", "unknown"], ["web", "Acme", "screenshot"]]);
  const shot = result.items.find((item) => item.format === "screenshot");
  assert.equal(shot.meta.screenshot, "docs/ai/competitive/inbox/acme/story.png");
  assert.equal(shot.url, null);
  assert.equal(result.items.find((item) => item.network === "linkedin").excerpt, "carrossel sobre fechamento");
  assert.match(result.errors[0], /needs url or screenshot/);
  assert.match(collectInbox(config({ inbox: "missing" }), { root, since }).skipped, /does not exist/);
  const listed = collectInbox(config({ inbox: [{ url: "https://x.com/acmenotas/status/1", competitor: "acme" }] }), { root, since });
  assert.equal(listed.items[0].competitor, "Acme");
});

test("collect: skips sources without credentials, dedupes, caps max_items, never fails on one source", async () => {
  const fetchImpl = fakeFetch([
    [(url) => url.includes("business_discovery"), () => fixture("instagram")],
    [(url) => url.includes("ads_archive"), () => json({ error: { message: "boom" } }, 500)],
  ]);
  const cfg = config({ max_items: 1, inbox: [{ url: "https://www.instagram.com/reel/AAA/", competitor: "Acme", format: "reel" }] });
  const result = await collect(cfg, { env: { META_AD_LIBRARY_TOKEN: "T", INSTAGRAM_USER_ID: "1", INSTAGRAM_DISCOVERY_TOKEN: "T" }, fetchImpl, now: NOW, root: tempDir() });
  assert.equal(result.sources.meta_ads.status, "error");
  assert.equal(result.sources.instagram.status, "ok");
  assert.equal(result.sources.youtube.status, "skipped");
  assert.equal(result.sources.x.status, "skipped");
  assert.equal(result.sources.threads.status, "skipped");
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, "instagram:17900");
  assert.match(result.warnings.at(-1), /max_items/);
  assert.deepEqual(result.window, { since: since.toISOString(), until: NOW.toISOString(), lookback_days: 7 });
});

const collection = () => ({
  schema_version: 1,
  generated_at: NOW.toISOString(),
  window: { since: since.toISOString(), until: NOW.toISOString(), lookback_days: 7 },
  sources: { instagram: { status: "ok", count: 3 }, x: { status: "skipped", reason: "X_BEARER_TOKEN is not set", count: 0 } },
  accounts: { Acme: { instagram: { followers: 5400 } } },
  warnings: [],
  items: [
    { id: "instagram:1", source: "instagram", network: "instagram", competitor: "Acme", url: "https://www.instagram.com/reel/A/", published_at: "2026-11-25T15:00:00Z", format: "reel", content_type: "reels_shorts", title: null, excerpt: "Seu contador pediu as notas de novembro? Veja como exportar tudo", metrics: { likes: 100, comments: 10 }, meta: {} },
    { id: "instagram:2", source: "instagram", network: "instagram", competitor: "Acme", url: "https://www.instagram.com/p/B/", published_at: "2026-11-23T15:00:00Z", format: "carousel", content_type: "organic", title: null, excerpt: "Três erros na emissão", metrics: { likes: 50, comments: 2 }, meta: {} },
    { id: "meta_ads:3", source: "meta_ads", network: "facebook", competitor: "Acme", url: "https://www.facebook.com/ads/library/?id=3", published_at: "2026-11-24T00:00:00Z", format: "ad", content_type: "ads", title: "Teste grátis", excerpt: "Teste grátis por quatorze dias", metrics: {}, meta: { active: true } },
    { id: "youtube:4", source: "youtube", network: "youtube", competitor: null, query: "emissão de nfs-e", url: "https://www.youtube.com/watch?v=4", published_at: "2026-11-24T18:00:00Z", format: "video", content_type: "long_videos", title: "Como emitir NFS-e", excerpt: "Tutorial longo", metrics: { views: 5000 }, meta: {} },
  ],
});

const analysis = {
  items: { "instagram:1": { hook: "Seu contador pediu as notas?", theme: "fechamento" }, "meta_ads:3": { offer: "Teste grátis de 14 dias" }, "ghost:9": { hook: "x" } },
  themes: [{ theme: "fechamento do mês", competitors: ["Acme"], evidence: ["instagram:1", "ghost:9"] }],
  gaps: [{ gap: "Ninguém mostra a emissão recorrente", evidence: ["instagram:2"] }],
  counter_angles: [
    { id: "ca-1", angle: "Mostrar a recorrência rodando sozinha no dia 1", claim: "emite notas recorrentes automaticamente", answers: ["instagram:1"], format: "reel", network: "instagram", timing: "primeira semana do mês" },
    { id: "ca-2", angle: "Prometer economia de horas", claim: "Economiza 10 horas por mês", answers: ["instagram:2"] },
    { id: "ca-3", angle: "Seu contador pediu as notas de novembro? Exporte", claim: "Exporta o lote para o contador em um arquivo", answers: ["instagram:1"] },
    { id: "ca-4", angle: "Arquivo único para o contador", claim: "Exporta o lote para o contador em um arquivo", answers: ["nope:1"] },
  ],
};

test("brief builder: stats per competitor, cadence, engagement, hooks and offers", () => {
  const brief = buildBrief(collection(), analysis, { config: config(), claims: allowedClaims(PROFILE), now: NOW });
  assert.equal(brief.status, "analyzed");
  assert.equal(brief.valid_until, new Date(NOW.getTime() + 7 * 86400000).toISOString());
  const [acme] = brief.competitors;
  assert.deepEqual(acme.totals, { observations: 3, ads: 1, active_ads: 1 });
  assert.deepEqual(acme.formats, { reel: 1, carousel: 1, ad: 1 });
  assert.deepEqual(acme.cadence_per_week, { instagram: 2 });
  assert.deepEqual(acme.engagement, { likes: { average: 75, items: 2 }, comments: { average: 6, items: 2 } });
  assert.deepEqual(acme.hooks, [{ item: "instagram:1", hook: "Seu contador pediu as notas?" }]);
  assert.deepEqual(acme.offers, [{ item: "meta_ads:3", offer: "Teste grátis de 14 dias" }]);
  assert.deepEqual(acme.accounts, { instagram: { followers: 5400 } });
  assert.deepEqual(brief.unattributed.map((item) => item.id), ["youtube:4"]);
  assert.deepEqual(brief.themes[0].evidence, ["instagram:1"]);
  assert.match(brief.warnings[0], /ghost:9/);
});

test("brief builder: counter-angles only from Allowed claims, answering real items, without competitor phrases", () => {
  const brief = buildBrief(collection(), analysis, { config: config(), claims: allowedClaims(PROFILE), now: NOW });
  assert.deepEqual(brief.counter_angles.map((angle) => [angle.id, angle.claim, angle.competitors]), [["ca-1", "Emite notas recorrentes automaticamente", ["Acme"]]]);
  const rejected = Object.fromEntries(brief.rejected_angles.map((angle) => [angle.id, angle.reasons.join("; ")]));
  assert.match(rejected["ca-2"], /not an Allowed claim/);
  assert.match(rejected["ca-3"], /reuses competitor phrase "seu contador pediu as notas"/);
  assert.match(rejected["ca-4"], /unknown items nope:1/);
});

test("brief without analysis is stats-only; markdown has sources, competitors, keywords, counters", () => {
  const stats = buildBrief(collection(), null, { config: config(), claims: [], now: NOW });
  assert.equal(stats.status, "stats-only");
  assert.deepEqual(stats.counter_angles, []);
  const md = briefMarkdown(buildBrief(collection(), analysis, { config: config(), claims: allowedClaims(PROFILE), now: NOW }));
  assert.match(md, /^# Brief competitivo \(2026-11-27\)/);
  assert.match(md, /<!-- competitive-brief:v1 generated_at=2026-11-27T15:00:00.000Z valid_until=2026-12-04T15:00:00.000Z -->/);
  assert.match(md, /\| x \| skipped \| 0 \| X_BEARER_TOKEN is not set \|/);
  assert.match(md, /## Acme/);
  assert.match(md, /Cadência \(por semana\): instagram 2/);
  assert.match(md, /\| `youtube:4` \(emissão de nfs-e\) \|/);
  assert.match(md, /- `ca-1`: Mostrar a recorrência/);
  assert.match(md, /Responde a: Acme \(`instagram:1`\)/);
  assert.match(md, /## Ângulos rejeitados/);
  assert.match(md, /Nunca reutilize frases/);
});

test("overlap flags copy that reuses a competitor's five-word phrase", () => {
  const brief = buildBrief(collection(), analysis, { config: config(), claims: allowedClaims(PROFILE), now: NOW });
  const phrases = competitorPhrases(brief);
  assert.ok(phrases.includes("Teste grátis de 14 dias"));
  assert.deepEqual(overlaps(phrases, [{ where: "a.caption", text: "Seu CONTADOR pediu as notas de novembro, e agora?" }]).map((f) => f.phrase), ["seu contador pediu as notas", "contador pediu as notas de", "pediu as notas de novembro"]);
  assert.deepEqual(overlaps(phrases, [{ where: "b.caption", text: "A recorrência emite no dia 1, sem você abrir o sistema." }]), []);
});

test("cli: config, collect, build writes dated and latest files, overlap exit codes", async () => {
  const root = tempDir({ "docs/ai/social-content.md": PROFILE });
  const profile = join(root, "docs/ai/social-content.md");
  const out = sink();
  assert.equal(await main(["config", "--profile", profile], { out, root }), 0);
  assert.deepEqual(JSON.parse(out.text()).allowed_claims, ["Emite notas recorrentes automaticamente", "Exporta o lote para o contador em um arquivo"]);

  const fetchImpl = fakeFetch([[(url) => url.includes("business_discovery"), () => fixture("instagram")]]);
  assert.equal(await main(["collect", "--profile", profile, "--now", NOW.toISOString()], { out: sink(), env: { INSTAGRAM_USER_ID: "1", FACEBOOK_PAGE_ACCESS_TOKEN: "T" }, fetchImpl, root }), 0);
  const items = join(root, "docs/ai/competitive/2026-11-27/items.json");
  assert.ok(existsSync(items));
  assert.equal(await main(["collect", "--profile", profile], { out: sink(), err: sink(), env: {}, fetchImpl, root }), 1, "no source ran");

  const analysisPath = join(tempDir({ "a.json": JSON.stringify({ counter_angles: [{ id: "ca-1", angle: "Arquivo único para o contador", claim: "Exporta o lote para o contador em um arquivo", answers: ["instagram:17900"] }] }) }), "a.json");
  const built = sink();
  assert.equal(await main(["build", "--profile", profile, "--items", items, "--analysis", analysisPath, "--now", NOW.toISOString()], { out: built, root }), 0);
  assert.equal(JSON.parse(built.text()).counter_angles, 1);
  for (const file of ["2026-11-27/brief.json", "2026-11-27/brief.md", "latest.json", "latest.md"]) assert.ok(existsSync(join(root, "docs/ai/competitive", file)), file);

  const dir = tempDir({ "copy.txt": "Seu contador pediu as notas de novembro? Exportamos.", "ok.txt": "A recorrência emite no dia 1.", "m.json": JSON.stringify({ items: [{ id: "i1", caption: "veja como exportar tudo em um clique hoje" }] }) });
  const latest = join(root, "docs/ai/competitive/latest.json");
  const fail = sink();
  assert.equal(await main(["overlap", "--brief", latest, "--text", join(dir, "copy.txt")], { out: fail }), 1);
  assert.match(fail.text(), /ERROR competitor-phrase copy\.txt: "seu contador pediu as notas"/);
  assert.equal(await main(["overlap", "--brief", latest, "--text", join(dir, "ok.txt")], { out: sink() }), 0);
  const manifestOut = sink();
  assert.equal(await main(["overlap", "--brief", latest, "--manifest", join(dir, "m.json")], { out: manifestOut }), 1);
  assert.match(manifestOut.text(), /i1\.caption/);
  assert.equal(await main(["nope"], { err: sink() }), 2);
});

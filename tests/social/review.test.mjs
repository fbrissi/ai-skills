import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Drive } from "../../.rulesync/skills/social-review/scripts/drive.mjs";
import { composeText } from "../../.rulesync/skills/social-review/scripts/social-manifest.mjs";
import { adjustRequests, bump, compactUsage, costsComment, decodeMarker, encodeMarker, fetchMedia, issueBody, localStamp, mergeUsage, revisionComment, runFolderName, runReadme, upload } from "../../.rulesync/skills/social-review/scripts/review-batch.mjs";
import { fakeFetch, item, json, manifest, png, tempDir, writeManifest } from "./helpers.mjs";

const pending = (items) => manifest("facebook", items, { approval: { status: "pending", by: null, at: null, revision: null } });

test("the marker round-trips the manifest and the last marker wins", () => {
  const data = pending([item()]);
  assert.deepEqual(decodeMarker(`x ${encodeMarker({ old: true })} y ${encodeMarker(data)}`), data);
  assert.equal(decodeMarker("no marker"), null);
});

test("issue body has the table, how to review, the full copy and the marker", () => {
  const data = pending([item({ caption: "Texto com ``` crases" }), item({ id: "b", date: "2026-12-01", publish_at: "2026-12-01T12:30:00-03:00", drive: { folder_id: "F", folder_url: "https://drive/F", files: { "media/card.png": { id: "X", url: "https://drive/X" } } } })]);
  const body = issueBody(data, { review: { commands: { approve: "/aprove" } } });
  assert.match(body, /^<!-- social-content:batch platform=facebook batch=2026-11-30-facebook revision=1 -->/);
  assert.match(body, /\| 2026-11-30 12:30 \| photo \| `2026-11-30-facebook-1` \|/);
  assert.match(body, /\[pasta\]\(https:\/\/drive\/F\) · \[card.png\]\(https:\/\/drive\/X\)/);
  assert.match(body, /`\/adjust <id>: <o que mudar>`/);
  assert.match(body, /`\/aprove`/);
  assert.match(body, /````text\nTexto com ``` crases/);
  assert.deepEqual(decodeMarker(body), data);
});

test("English batches get English labels; huge batches are refused", () => {
  const data = pending([item()]);
  data.language = "en";
  assert.match(issueBody(data), /How to review/);
  const huge = pending(Array.from({ length: 60 }, (_, i) => item({ id: `i${i}`, caption: "x".repeat(2000) + Math.random() })));
  assert.throws(() => issueBody(huge), /split the batch/);
});

test("bump starts a new revision, resets approval, and the comment lists the items", () => {
  const data = bump(manifest("facebook", [item(), item({ id: "b" })]), ["b"], { note: "Trocado o gancho", now: new Date("2026-11-28T10:00:00Z") });
  assert.equal(data.review.revision, 2);
  assert.equal(data.approval.status, "pending");
  assert.deepEqual(data.review.history.at(-1), { revision: 1, at: "2026-11-28T10:00:00.000Z", changed: ["b"], note: "Trocado o gancho" });
  const comment = revisionComment(data, ["b"], { note: "Trocado o gancho" });
  assert.match(comment, /^<!-- social-content:revision 2 -->/);
  assert.match(comment, /- `b` \(photo/);
  assert.ok(!comment.includes("`2026-11-30-facebook-1`"));
});

test("adjust requests come only after the last revision, from writers, never bots", async () => {
  const comments = [
    { id: 1, body: "/adjust a: antigo", user: { login: "ana", type: "User" } },
    { id: 2, body: "<!-- social-content:revision 2 -->\n### Revisão 2", user: { login: "bot", type: "Bot" } },
    { id: 3, body: "/adjust b: troque a imagem", user: { login: "ana", type: "User" }, created_at: "t", html_url: "u" },
    { id: 4, body: "/adjust c: x", user: { login: "eve", type: "User" } },
    { id: 5, body: "/adjust d: y", user: { login: "helper[bot]", type: "Bot" } },
    { id: 6, body: "Looks good", user: { login: "ana", type: "User" } },
    { id: 7, body: "/adjusted the plan myself", user: { login: "ana", type: "User" } },
  ];
  const fetchImpl = fakeFetch([
    [(url) => url.includes("/issues/9/comments"), () => comments],
    [(url) => url.endsWith("/collaborators/ana/permission"), () => ({ permission: "write", role_name: "write" })],
    [(url) => url.endsWith("/collaborators/eve/permission"), () => ({ permission: "read", role_name: "read" })],
  ]);
  const requests = await adjustRequests({ repo: "o/r", issue: 9, token: "t", fetchImpl });
  assert.deepEqual(requests, [{ id: 3, login: "ana", created_at: "t", url: "u", body: "b: troque a imagem" }]);
});

test("upload creates <root>/<Platform>/<run>/<date>/, shares it, and records file ids", async () => {
  const dir = tempDir({ "media/card.png": png(10, 10) });
  const data = pending([item()]);
  const folders = new Map();
  let ids = 0;
  const fetchImpl = fakeFetch([
    [(url, call) => url.includes("/drive/v3/files?") && call.method === "GET", (url) => {
      const q = new URL(url).searchParams.get("q");
      const name = q.match(/name = '([^']+)'/)?.[1];
      const parent = q.match(/'([^']+)' in parents/)?.[1];
      const id = folders.get(`${parent}/${name}`);
      return { files: id ? [{ id, name }] : [] };
    }],
    [(url, call) => url.includes("/drive/v3/files?fields") && call.method === "POST", (_, call) => {
      const body = JSON.parse(call.body);
      const id = `fold${++ids}`;
      folders.set(`${body.parents[0]}/${body.name}`, id);
      return { id, name: body.name };
    }],
    [(url) => url.includes("/permissions"), () => ({ id: "perm" })],
    [(url) => url.includes("/upload/drive/v3/files?uploadType=resumable"), () => new Response("", { status: 200, headers: { location: "https://upload/session" } })],
    [(url) => url === "https://upload/session", () => ({ id: "file1", md5Checksum: "abc" })],
  ]);
  const drive = new Drive({ token: "t", fetchImpl });
  await upload(data, { manifestDir: dir, drive, root: "Projeto X" });
  assert.deepEqual([...folders.keys()], ["root/Projeto X", "fold1/Facebook", "fold2/2026-11-27 09-00", "fold3/2026-11-30"]);
  assert.equal(data.items[0].drive.folder_id, "fold4");
  assert.deepEqual(data.review.drive_run_folder, { id: "fold3", name: "2026-11-27 09-00", url: "https://drive.google.com/drive/folders/fold3" });
  assert.deepEqual(data.items[0].drive.files["media/card.png"], { id: "file1", url: "https://drive.google.com/file/d/file1/view", md5: "abc" });
  assert.equal(data.review.drive_root_id, "fold1");
  const start = fetchImpl.calls.find((call) => call.url.includes("uploadType=resumable"));
  assert.equal(JSON.parse(start.body).name, "2026-11-30-facebook-1--card.png");
  assert.equal(start.headers["x-upload-content-type"], "image/png");
});

test("Drive upload replaces an existing file in place and skips unchanged content", async () => {
  const dir = tempDir({ "a.png": png(1, 1) });
  const { md5 } = await import("../../.rulesync/skills/social-review/scripts/drive.mjs");
  const same = fakeFetch([[(url) => url.includes("/drive/v3/files?"), () => ({ files: [{ id: "old", md5Checksum: md5(join(dir, "a.png")) }] })]]);
  assert.equal((await new Drive({ token: "t", fetchImpl: same }).upload(join(dir, "a.png"), "F")).unchanged, true);
  const changed = fakeFetch([
    [(url) => url.includes("/drive/v3/files?"), () => ({ files: [{ id: "old", md5Checksum: "different" }] })],
    [(url) => url.includes("/upload/drive/v3/files/old?uploadType=resumable"), () => new Response("", { status: 200, headers: { location: "https://upload/s" } })],
    [(url) => url === "https://upload/s", () => ({ id: "old" })],
  ]);
  await new Drive({ token: "t", fetchImpl: changed }).upload(join(dir, "a.png"), "F");
  assert.equal(changed.calls[1].method, "PATCH");
});

test("fetch downloads approved media into place and checks the checksum", async () => {
  const dir = tempDir({});
  const data = manifest("facebook", [item({ drive: { folder_id: "F", files: { "media/card.png": { id: "X", md5: "900150983cd24fb0d6963f7d28e17f72" } } } })]);
  const path = writeManifest(dir, data);
  const fetchImpl = fakeFetch([[(url) => url.includes("/files/X?alt=media"), () => new Response("abc")]]);
  const report = await fetchMedia(JSON.parse(readFileSync(path, "utf8")), { manifestDir: dir, drive: new Drive({ token: "t", fetchImpl }) });
  assert.deepEqual(report, ["downloaded: media/card.png"]);
  assert.equal(readFileSync(join(dir, "media/card.png"), "utf8"), "abc");
  writeFileSync(join(dir, "media/card.png"), "tampered");
  const bad = fakeFetch([[() => true, () => new Response("zzz")]]);
  await assert.rejects(fetchMedia(data, { manifestDir: dir, drive: new Drive({ token: "t", fetchImpl: bad }) }), /checksum mismatch/);
});

test("set-issue records the issue in the manifest", async () => {
  const { main } = await import("../../.rulesync/skills/social-review/scripts/review-batch.mjs");
  const dir = tempDir({});
  const path = writeManifest(dir, pending([item()]));
  await main(["set-issue", path, "--issue", "12", "--url", "https://github.com/o/r/issues/12"], { out: { write() {} } });
  const saved = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(saved.review.issue_number, 12);
  assert.equal(saved.review.issue_url, "https://github.com/o/r/issues/12");
  await assert.rejects(main(["set-issue", path, "--issue", "x"], { out: { write() {} } }), /needs --issue/);
});

const header = (revision) => `<!-- social-content:batch platform=facebook batch=2026-11-30-facebook revision=${revision} -->`;

function approvalApi({ revision = 1, comments, state = "open", writers = ["ana"] }) {
  const data = pending([item()]);
  data.review.revision = revision;
  return fakeFetch([
    [(url) => url.endsWith("/repos/o/r/issues/9"), () => ({ state, body: `${header(revision)}\n${encodeMarker(data)}` })],
    [(url) => url.includes("/issues/9/comments"), () => comments],
    [(url) => url.includes("/collaborators/"), (url) => ({ role_name: writers.some((login) => url.endsWith(`/${login}/permission`)) ? "write" : "read" })],
  ]);
}

test("approve accepts a writer's /aprove after the last revision and stamps that revision", async () => {
  const { approveFromComment } = await import("../../.rulesync/skills/social-review/scripts/review-batch.mjs");
  const comments = [{ id: 1, body: "<!-- social-content:revision 2 -->", user: { login: "github-actions[bot]", type: "Bot" } }, { id: 2, body: "/aprove", user: { login: "ana", type: "User" }, created_at: "2026-11-28T10:00:00Z" }];
  const approved = await approveFromComment({ repo: "o/r", issue: 9, commentId: 2, token: "t", fetchImpl: approvalApi({ revision: 2, comments }) });
  assert.deepEqual(approved.approval, { status: "approved", by: "ana", at: "2026-11-28T10:00:00.000Z", revision: 2 });
});

test("approve refuses stale, unauthorized, bot, non-command and closed-issue approvals", async () => {
  const { approveFromComment } = await import("../../.rulesync/skills/social-review/scripts/review-batch.mjs");
  const call = (options, commentId) => approveFromComment({ repo: "o/r", issue: 9, commentId, token: "t", fetchImpl: approvalApi(options) });
  const revision = { id: 5, body: "<!-- social-content:revision 2 -->", user: { login: "github-actions[bot]", type: "Bot" } };
  await assert.rejects(call({ revision: 2, comments: [{ id: 1, body: "/aprove", user: { login: "ana", type: "User" } }, revision] }, 1), /predates revision 2/);
  await assert.rejects(call({ comments: [{ id: 1, body: "/aprove", user: { login: "eve", type: "User" } }] }, 1), /eve has no write access/);
  await assert.rejects(call({ comments: [{ id: 1, body: "/aprove", user: { login: "x[bot]", type: "Bot" } }] }, 1), /bots cannot approve/);
  await assert.rejects(call({ comments: [{ id: 1, body: "/aproved later", user: { login: "ana", type: "User" } }] }, 1), /is not \/aprove/);
  await assert.rejects(call({ comments: [], state: "closed" }, 1), /issue 9 is closed/);
  await assert.rejects(call({ revision: 1, comments: [revision, { id: 2, body: "/aprove", user: { login: "ana", type: "User" } }] }, 2), /last revision comment is 2 but the issue body is at 1/);
});

test("a revision comment from a non-writer does not hide earlier /adjust requests", async () => {
  const comments = [
    { id: 1, body: "/adjust a: mude", user: { login: "ana", type: "User" } },
    { id: 2, body: "<!-- social-content:revision 9 -->", user: { login: "eve", type: "User" } },
  ];
  const fetchImpl = fakeFetch([
    [(url) => url.includes("/issues/9/comments"), () => comments],
    [(url) => url.includes("/collaborators/"), (url) => ({ role_name: url.endsWith("/ana/permission") ? "write" : "read" })],
  ]);
  assert.deepEqual((await adjustRequests({ repo: "o/r", issue: 9, token: "t", fetchImpl })).map((r) => r.id), [1]);
});

test("download-folder keeps Drive file names inside the output directory", async () => {
  const { main } = await import("../../.rulesync/skills/social-review/scripts/drive.mjs");
  const dir = tempDir({});
  const fetchImpl = fakeFetch([
    [(url) => url.includes("/drive/v3/files?"), () => ({ files: [{ id: "A", name: "../../evil.mp3", mimeType: "audio/mpeg" }] })],
    [(url) => url.includes("/files/A?alt=media"), () => new Response("x")],
  ]);
  await main(["download-folder", "--folder", "F", "--out", join(dir, "music")], { env: { GOOGLE_API_KEY: "k" }, fetchImpl, out: { write() {} } });
  assert.equal(readFileSync(join(dir, "music", "evil.mp3"), "utf8"), "x");
});

test("the issue shows the music license evidence and the AI disclosure", () => {
  const music = { file: "city.mp3", title: "City Sunshine", author: "Kevin MacLeod", source: "FreePD", license: "CC0", license_url: "https://freepd.com/", evidence: "EVID", sha256: "a".repeat(64) };
  const body = issueBody(pending([item({ music, ai_audio: true })]));
  assert.match(body, /Música: "City Sunshine", Kevin MacLeod, FreePD \(CC0; \[licença\]\(https:\/\/freepd.com\/\); \[evidência\]\(https:\/\/drive.google.com\/file\/d\/EVID\/view\); sha256 `aaaaaaaaaaaa…`\)/);
  assert.match(body, /IA: narração sintética \(rótulo de IA na Meta, aviso no texto do LinkedIn\)/);
});

test("issue body shows each item's link and its UTM, even when the link is sent apart from the text", () => {
  const link = "https://example.com/?utm_source=facebook&utm_medium=social&utm_campaign=organic-lote#planos";
  const body = issueBody(pending([item({ type: "post", media: [], caption: "Texto do post.", link }), item({ id: "b", caption: "Sem link." })]));
  const section = body.slice(body.indexOf("#### `2026-11-30-facebook-1`"), body.indexOf("#### `b`"));
  assert.ok(!composeText(item({ type: "post", media: [], caption: "Texto do post.", link }), "facebook").includes(link));
  assert.match(section, /Link \(prévia do link\): https:\/\/example\.com\/\?utm_source=facebook&utm_medium=social&utm_campaign=organic-lote#planos/);
  assert.match(section, /UTM: utm_source=facebook · utm_medium=social · utm_campaign=organic-lote/);
  assert.ok(!body.slice(body.indexOf("#### `b`")).includes("Link"));
  const plain = pending([item({ type: "photo", link: "https://example.com/sem-utm" })]);
  plain.language = "en";
  assert.match(issueBody(plain), /Link \(at the end of the text\): https:\/\/example\.com\/sem-utm\n\nUTM: none/);
  const ig = manifest("instagram", [item({ publish_at: null, scheduled: false, link })], { approval: { status: "pending", by: null, at: null, revision: null } });
  assert.match(issueBody(ig), /Link \(não enviado: o Instagram não tem link clicável; use o link na bio\): https:\/\/example\.com/);
});

test("text drawn in the media (story and carousel cards, video scenes) is shown from the spec", async () => {
  const { main, mediaTexts } = await import("../../.rulesync/skills/social-review/scripts/review-batch.mjs");
  const { sink } = await import("./helpers.mjs");
  const story = { cards: [{ id: "nt009-story", template: "statement", formats: ["story"], kicker: "NFS-e Nacional", headline: "Em 07/12/2026, o layout nacional muda", lead: "Releases 1 a 3 entram em produção.\nLink na bio.", alt: "não aparece" }] };
  const carousel = { cards: [{ id: "lote-1", template: "slide", index: 1, total: 2, formats: ["ig-portrait"], headline: "No fechamento, emita o lote" }, { id: "lote-2", template: "slide", index: 2, total: 2, formats: ["ig-portrait"], headline: "Teste grátis", badge: "Beta grátis até 31/03/2027" }] };
  const reel = { id: "r", scenes: [{ id: "hook", kind: "hook", title: "Notas do recesso já programadas", voice: "Deixe as notas programadas." }, { id: "tela", kind: "screen", headline: "No dia programado", image: "x.png" }] };
  assert.deepEqual(mediaTexts(carousel), [{ id: "lote-1 (1/2)", lines: [["headline", "No fechamento, emita o lote"]] }, { id: "lote-2 (2/2)", lines: [["headline", "Teste grátis"], ["badge", "Beta grátis até 31/03/2027"]] }]);
  assert.deepEqual(mediaTexts(reel), [{ id: "hook (hook)", lines: [["title", "Notas do recesso já programadas"], ["voice", "Deixe as notas programadas."]] }, { id: "tela (screen)", lines: [["headline", "No dia programado"]] }]);
  assert.deepEqual(mediaTexts(null), []);
  const dir = tempDir({ "specs/story.cards.json": JSON.stringify(story), "specs/carousel.cards.json": JSON.stringify(carousel), "media/s.jpg": png(1080, 1920), "media/c.jpg": png(1080, 1350) });
  const data = manifest("instagram", [
    item({ id: "2026-12-07-story", type: "story", caption: null, hashtags: [], media: [{ path: "media/s.jpg", kind: "image", width: 1080, height: 1920 }], spec: "specs/story.cards.json" }),
    item({ id: "2026-12-07-carousel", type: "carousel", caption: "Legenda do carrossel", hashtags: [], spec: "specs/carousel.cards.json" }),
  ], { approval: { status: "pending", by: null, at: null, revision: null } });
  const out = sink();
  await main(["issue-body", writeManifest(dir, data)], { out });
  const body = out.text();
  assert.match(body, /Texto na mídia \(do spec; revise como a legenda\):\n\n```text\nnt009-story\nChamada: NFS-e Nacional\nTítulo: Em 07\/12\/2026, o layout nacional muda\nTexto: Releases 1 a 3 entram em produção\. Link na bio\.\n```/);
  assert.doesNotMatch(body, /#### `2026-12-07-story`[^#]*```text\n\n```/, "no empty caption block for a story");
  assert.match(body, /```text\nLegenda do carrossel\n```\n\nTexto na mídia[^`]*```text\nlote-1 \(1\/2\)\nTítulo: No fechamento, emita o lote\n\nlote-2 \(2\/2\)\nTítulo: Teste grátis\nSelo: Beta grátis até 31\/03\/2027\n```/);
  assert.doesNotMatch(body, /não aparece/);
});

/** In-memory Drive with the methods upload uses; records folders, shares, and uploaded files with their content. */
function memoryDrive() {
  const folders = new Map();
  const files = new Map();
  const shared = [];
  let ids = 0;
  return {
    folders, files, shared,
    async ensurePath(path, { parentId = "root" } = {}) {
      let parent = parentId;
      for (const name of path.split("/").filter(Boolean)) {
        const key = `${parent}/${name}`;
        if (!folders.has(key)) folders.set(key, `F${++ids}`);
        parent = folders.get(key);
      }
      return { id: parent };
    },
    async findFolder(name, parentId) {
      const id = folders.get(`${parentId}/${name}`);
      return id ? { id, name } : null;
    },
    async createFolder(name, parentId) {
      const id = `F${++ids}`;
      folders.set(`${parentId}/${name}`, id);
      return { id, name };
    },
    async children(folderId) {
      return [...files.entries()].filter(([key]) => key.startsWith(`${folderId}/`)).map(([key, file]) => ({ id: file.id, name: key.slice(folderId.length + 1) }));
    },
    async download(fileId, outPath) {
      const file = [...files.values()].find((entry) => entry.id === fileId);
      writeFileSync(outPath, file.content);
      return outPath;
    },
    async share(id) { shared.push(id); },
    async upload(localPath, folderId, { name }) {
      const key = `${folderId}/${name}`;
      const content = readFileSync(localPath, "utf8");
      const existing = files.get(key);
      if (existing?.content === content) return { id: existing.id, unchanged: true };
      const id = existing?.id ?? `file${++ids}`;
      files.set(key, { id, content });
      return { id, md5Checksum: `md5-${id}` };
    },
  };
}

test("run folder names use the batch's creation time in its time zone, sortable and without colons", () => {
  assert.equal(runFolderName("2026-11-28T07:47:12.000Z", "America/Sao_Paulo"), "2026-11-28 04-47");
  assert.equal(runFolderName("2026-11-28T02:05:00.000Z", "America/Sao_Paulo"), "2026-11-27 23-05");
  assert.equal(runFolderName("2026-11-28T02:05:00.000Z", "UTC"), "2026-11-28 02-05");
  assert.deepEqual(localStamp("2026-07-01T12:00:00Z", "Europe/Lisbon"), { date: "2026-07-01", time: "13:00" });
  assert.throws(() => runFolderName("2026-11-28T02:05:00Z", "Mars/Olympus"), /invalid time zone/);
});

test("each generate run gets its own folder; adjust uploads reuse the recorded one", async () => {
  const dir = tempDir({ "media/card.png": png(10, 10) });
  const drive = memoryDrive();
  const first = pending([item()]);
  first.created_at = "2026-11-28T07:47:00.000Z";
  await upload(first, { manifestDir: dir, drive, root: "Projeto X" });
  assert.equal(first.review.drive_run_folder.name, "2026-11-28 04-47");
  const runId = first.review.drive_run_folder.id;
  assert.ok(drive.shared.includes(runId));
  assert.ok(drive.files.has(`${runId}/README.md`));
  assert.equal(drive.folders.get(`${runId}/2026-11-30`), first.items[0].drive.folder_id);

  const adjusted = bump(JSON.parse(JSON.stringify(first)), [first.items[0].id], { now: new Date("2026-11-29T10:00:00Z") });
  writeFileSync(join(dir, "media/card.png"), png(20, 20));
  const before = drive.folders.size;
  await upload(adjusted, { manifestDir: dir, drive, root: "Projeto X", now: new Date("2026-11-29T10:00:00Z") });
  assert.equal(adjusted.review.drive_run_folder.id, runId);
  assert.equal(drive.folders.size, before);
  assert.match(drive.files.get(`${runId}/README.md`).content, /- Revisão: 2/);

  const second = pending([item()]);
  second.created_at = "2026-12-05T07:47:00.000Z";
  await upload(second, { manifestDir: dir, drive, root: "Projeto X" });
  assert.equal(second.review.drive_run_folder.name, "2026-12-05 04-47");
  assert.notEqual(second.review.drive_run_folder.id, runId);
});

test("the run README is in the batch language, sorted by publish time, with status, files, credits, and AI notes", () => {
  const data = pending([
    item({ id: "b-late", date: "2026-12-01", publish_at: "2026-12-01T18:00:00-03:00", caption: "Segundo post\nmais texto", drive: { folder_id: "F", files: { "media/b.png": { id: "1" } } } }),
    item({ id: "a-early", date: "2026-12-01", publish_at: "2026-12-01T09:00:00-03:00", caption: "Primeiro | post", credits: "Voz: Azure AI Speech", ai_audio: true, ai_audio_engine: "azure" }),
    item({ id: "c-next", type: "story", date: "2026-11-30", publish_at: null, scheduled: false, caption: "" }),
  ]);
  data.created_at = "2026-11-28T07:47:00.000Z";
  data.review = { ...data.review, revision: 3, issue_url: "https://github.com/o/r/issues/7" };
  data.state = { "b-late": { status: "published", at: "2026-12-01T21:00:00Z" } };
  const readme = runReadme(data);
  assert.match(readme, /^# Facebook: lote de 2026-11-30 \(3 itens\)/);
  assert.match(readme, /- Criado em: 2026-11-28 04:47 \(America\/Sao_Paulo\)/);
  assert.match(readme, /- Issue de revisão: https:\/\/github.com\/o\/r\/issues\/7/);
  assert.match(readme, /- Revisão: 3/);
  assert.match(readme, /- Aprovação: pendente/);
  assert.match(readme, /\| Data \| Horário \| Tipo \| id \| Texto \| Arquivos \| Situação \|/);
  const rows = readme.split("\n").filter((line) => /^\| 20/.test(line));
  assert.deepEqual(rows.map((row) => row.split("|")[4].trim()), ["`c-next`", "`a-early`", "`b-late`"]);
  assert.match(rows[0], /\| 2026-11-30 \| próxima execução \| story \|.*\| em revisão \|$/);
  assert.match(rows[1], /\| 09:00 \| photo \| `a-early` \| Primeiro \\\| post \|/);
  assert.match(rows[2], /\| Segundo post \| `b-late--b.png` \| publicado \|$/);
  assert.match(readme, /## Créditos e avisos de IA\n\n- `a-early`\n  - Voz: Azure AI Speech\n  - IA: narração sintética/);
  assert.ok(!readme.includes("social-content-manifest"));
  data.language = "en";
  data.approval = { status: "approved", by: "ana", at: "2026-11-29T00:00:00Z", revision: 3 };
  data.state = {};
  const en = runReadme(data);
  assert.match(en, /- Approval: approved \(revision 3\)/);
  assert.match(en, /\| next run \|/);
  assert.match(en, /\| approved \|$/m);
});

test("set-issue refreshes the README with the issue link; readme uploads it on demand", async () => {
  const { main } = await import("../../.rulesync/skills/social-review/scripts/review-batch.mjs");
  const dir = tempDir({});
  const drive = memoryDrive();
  const data = pending([item()]);
  data.review = { ...data.review, issue_number: null, drive_run_folder: { id: "RUN", name: "2026-11-27 09-00", url: "u" } };
  const path = writeManifest(dir, data);
  const out = { write: () => {} };
  await main(["set-issue", path, "--issue", "12", "--url", "https://github.com/o/r/issues/12"], { out, driveFactory: async () => drive });
  assert.match(drive.files.get("RUN/README.md").content, /issues\/12/);
  const lines = [];
  await main(["readme", path], { out: { write: (text) => lines.push(text) }, driveFactory: async () => drive });
  assert.deepEqual(lines, ["unchanged: 2026-11-27 09-00/README.md\n"]);
  const warnings = [];
  await main(["set-issue", path, "--issue", "13"], { out, err: { write: (text) => warnings.push(text) }, driveFactory: async () => { throw new Error("no Drive credentials"); } });
  assert.match(warnings.join(""), /README.md not updated \(no Drive credentials\)/);
  assert.equal(JSON.parse(readFileSync(path, "utf8")).review.issue_number, 13);
});

const PRICES = { costs: { prices: { "azure-speech": { unit: "characters", per_million_usd: 16, voices: { "pt-BR-Macerio:DragonHDLatestNeural": 30 } } } } };
const speech = (id, quantity, revision, voice = "pt-BR-FranciscaNeural") => ({ id, at: "2026-11-28T07:47:00.000Z", service: "azure-speech", unit: "characters", quantity, voice, revision });

test("generation price resolution: voice override, service default, missing price, and invalid prices", async () => {
  const { costSummary, priceErrors, unitPrice } = await import("../../.rulesync/skills/social-review/scripts/social-manifest.mjs");
  assert.equal(unitPrice(PRICES, speech("a", 1, 1)), 16);
  assert.equal(unitPrice(PRICES, speech("a", 1, 1, "pt-BR-Macerio:DragonHDLatestNeural")), 30);
  assert.equal(unitPrice(PRICES, { ...speech("a", 1, 1), unit: "requests" }), null);
  assert.equal(unitPrice(PRICES, { ...speech("a", 1, 1), service: "image-api" }), null);
  assert.equal(unitPrice(null, speech("a", 1, 1)), null);
  const summary = costSummary([speech("a", 500000, 1), speech("b", 500000, 2), { ...speech("c", 3, 1), service: "image-api", unit: "images", voice: undefined, detail: "flux" }], PRICES);
  assert.deepEqual(summary.rows, [{ service: "azure-speech", detail: "pt-BR-FranciscaNeural", unit: "characters", quantity: 1000000, cost: 16 }, { service: "image-api", detail: "flux", unit: "images", quantity: 3, cost: null }]);
  assert.equal(summary.total, 16);
  assert.equal(summary.unpriced, true);
  assert.deepEqual(priceErrors({}), []);
  assert.deepEqual(priceErrors({ costs: { prices: [] } }), ["costs.prices must be an object keyed by service"]);
  assert.deepEqual(priceErrors({ costs: { prices: { "azure-speech": { per_million_usd: -1, voices: { x: "1" }, extra: 1 } } } }), [
    'costs.prices.azure-speech.unit must name the billed unit (for example "characters")',
    "costs.prices.azure-speech.per_million_usd must be a number >= 0",
    "costs.prices.azure-speech.voices.x must be a number >= 0 (USD per million units)",
    "costs.prices.azure-speech: unknown property extra",
  ]);
  assert.deepEqual(priceErrors({ costs: { prices: { tts: { unit: "characters" } } } }), ["costs.prices.tts needs per_million_usd or voices"]);
});

test("billable characters count every code point sent inside <voice>, escapes included, CJK twice", async () => {
  const { billableCharacters } = await import("../../.rulesync/skills/social-review/scripts/social-manifest.mjs");
  assert.equal(billableCharacters("Olá, até já!"), 12);
  assert.equal(billableCharacters("A &amp; B &lt;c&gt;"), 19, "escapes sent inside <voice> count");
  assert.equal(billableCharacters("你好, ok"), 8, "CJK characters count twice");
  assert.equal(billableCharacters(""), 0);
});

test("the costs comment shows only this revision, the campaign total, missing prices, and pt-BR labels", () => {
  const data = pending([item()]);
  data.review.revision = 2;
  data.usage = [speech("a", 1000, 1), speech("b", 2000, 2, "pt-BR-Macerio:DragonHDLatestNeural"), speech("c", 500, 2)];
  const comment = costsComment(data, PRICES);
  assert.match(comment, /^<!-- social-content:costs revision=2 -->\n### Custos de geração\n\nRevisão 2 \(esta execução\):/);
  assert.match(comment, /\| Ferramenta \| Detalhe \| Quantidade \| Custo estimado \(USD\) \|/);
  assert.match(comment, /\| azure-speech \| pt-BR-FranciscaNeural \| 500 caracteres \| 0,008 \|/);
  assert.match(comment, /\| azure-speech \| pt-BR-Macerio:DragonHDLatestNeural \| 2\.000 caracteres \| 0,06 \|/);
  assert.match(comment, /\| \*\*Total\*\* \| \| \| \*\*0,068\*\* \|/);
  assert.ok(!comment.includes("1.000 caracteres |"), "revision 1 usage stays out of the run table");
  assert.match(comment, /Campanha até agora \(revisões 1 a 2\): US\$ 0,084; azure-speech \(pt-BR-FranciscaNeural\): 1\.500 caracteres, US\$ 0,024; azure-speech \(pt-BR-Macerio:DragonHDLatestNeural\): 2\.000 caracteres, US\$ 0,06/);
  assert.match(comment, /sem tokens de IA, assinaturas ou infraestrutura/);
  assert.match(costsComment(data, PRICES, { revision: 1 }), /Campanha até agora \(revisões 1 a 1\): US\$ 0,016;/);
  const unpriced = costsComment(data, null);
  assert.match(unpriced, /\| 500 caracteres \| preço não configurado \|/);
  assert.match(unpriced, /\| \*\*Total\*\* \| \| \| - \|/);
  assert.match(unpriced, /Campanha até agora \(revisões 1 a 2\): -; azure-speech \(pt-BR-FranciscaNeural\): 1\.500 caracteres, preço não configurado/);
  assert.throws(() => costsComment(data, { costs: { prices: { "azure-speech": {} } } }), /invalid costs in the profile/);
});

test("a run with no paid tool says so, and English batches get English labels", () => {
  const free = pending([item()]);
  const comment = costsComment(free, PRICES);
  assert.match(comment, /Revisão 1 \(esta execução\):\n\nNenhuma ferramenta paga usada nesta execução\.\n\nCampanha até agora \(revisões 1 a 1\): nenhuma ferramenta paga/);
  free.language = "en";
  free.review.revision = 3;
  free.usage = [speech("a", 1000, 1)];
  const en = costsComment(free, PRICES);
  assert.match(en, /### Generation costs\n\nRevision 3 \(this run\):\n\nNo paid tool used in this run\./);
  assert.match(en, /Campaign so far \(revisions 1 to 3\): US\$ 0\.016; azure-speech \(pt-BR-FranciscaNeural\): 1,000 characters, US\$ 0\.016/);
});

test("upload merges the ledger once, tags it with the revision, and the README shows the campaign cost", async () => {
  const dir = tempDir({ "media/card.png": png(10, 10) });
  const drive = memoryDrive();
  const data = pending([item()]);
  await upload(data, { manifestDir: dir, drive, root: "P", config: PRICES, usage: [{ ...speech("a", 1000, null), revision: undefined }] });
  assert.deepEqual(data.usage.map((entry) => [entry.id, entry.revision]), [["a", 1]]);
  bump(data, [data.items[0].id]);
  await upload(data, { manifestDir: dir, drive, root: "P", config: PRICES, usage: [{ ...speech("a", 1000, null), revision: undefined }, { ...speech("b", 1000, null), revision: undefined }] });
  assert.deepEqual(data.usage.map((entry) => [entry.id, entry.revision]), [["a", 1], ["b", 2]]);
  assert.equal(mergeUsage(data, [speech("b", 1000, 2)]), 0);
  const readme = drive.files.get(`${data.review.drive_run_folder.id}/README.md`).content;
  assert.match(readme, /- Custo de geração \(campanha\): US\$ 0,032; azure-speech \(pt-BR-FranciscaNeural\): 2\.000 caracteres, US\$ 0,032/);
  assert.match(runReadme(pending([item()])), /- Custo de geração \(campanha\): nenhuma ferramenta paga/);
  await assert.rejects(upload(pending([item()]), { manifestDir: dir, drive, root: "P", config: { costs: { prices: { x: 1 } } } }), /invalid costs in the profile/);
});

test("costs command reads <batch-dir>/usage.jsonl, records it in the manifest, and prints the comment", async () => {
  const { main } = await import("../../.rulesync/skills/social-review/scripts/review-batch.mjs");
  const { appendUsage } = await import("../../.rulesync/skills/social-review/scripts/social-manifest.mjs");
  const dir = tempDir({ "p.md": `## Parameters\n\n\`\`\`json\n${JSON.stringify(PRICES)}\n\`\`\`\n` });
  const path = writeManifest(dir, pending([item()]));
  appendUsage(join(dir, "usage.jsonl"), { service: "azure-speech", unit: "characters", quantity: 250, voice: "pt-BR-FranciscaNeural" }, { id: "u1" });
  const lines = [];
  await main(["costs", path, "--profile", join(dir, "p.md")], { out: { write: (text) => lines.push(text) } });
  assert.match(lines.join(""), /\| 250 caracteres \| 0,004 \|/);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")).usage.map((entry) => [entry.id, entry.revision]), [["u1", 1]]);
  await assert.rejects(main(["costs", path, "--revision", "x"], { out: { write: () => {} } }), /--revision must be an integer/);
});

test("README and costs keep the upload's prices when later rendered without --profile", async () => {
  const { main } = await import("../../.rulesync/skills/social-review/scripts/review-batch.mjs");
  const dir = tempDir({ "media/card.png": png(10, 10) });
  const drive = memoryDrive();
  const data = pending([item()]);
  await upload(data, { manifestDir: dir, drive, root: "P", config: PRICES, usage: [speech("a", 1000, 1)] });
  assert.deepEqual(data.cost_prices, PRICES.costs.prices);
  const path = writeManifest(dir, data);
  const out = { write: () => {} };
  await main(["set-issue", path, "--issue", "12", "--url", "https://github.com/o/r/issues/12"], { out, driveFactory: async () => drive });
  const readme = () => drive.files.get(`${data.review.drive_run_folder.id}/README.md`).content;
  assert.match(readme(), /- Custo de geração \(campanha\): US\$ 0,016; azure-speech \(pt-BR-FranciscaNeural\): 1\.000 caracteres, US\$ 0,016/);
  await main(["readme", path], { out, driveFactory: async () => drive });
  assert.match(readme(), /US\$ 0,016/);
  assert.ok(!readme().includes("preço não configurado"));
  const lines = [];
  await main(["costs", path, "--usage", join(dir, "none.jsonl")], { out: { write: (text) => lines.push(text) } });
  assert.match(lines.join(""), /\| 1\.000 caracteres \| 0,016 \|/);
  const bad = { ...data, cost_prices: { x: 1 } };
  assert.throws(() => runReadme(bad), /invalid costs in the manifest's cost_prices/);
});

test("a run folder of the same minute that belongs to another batch gets a numbered name", async () => {
  const dir = tempDir({ "media/card.png": png(10, 10) });
  const drive = memoryDrive();
  const first = pending([item()]);
  await upload(first, { manifestDir: dir, drive, root: "P" });
  assert.equal(first.review.drive_run_folder.name, "2026-11-27 09-00");
  assert.match(drive.files.get(`${first.review.drive_run_folder.id}/README.md`).content, /- Lote: `2026-11-30-facebook`/);
  const other = pending([item()], {});
  other.batch_id = "2026-12-07-facebook";
  await upload(other, { manifestDir: dir, drive, root: "P" });
  assert.equal(other.review.drive_run_folder.name, "2026-11-27 09-00 (2)");
  assert.notEqual(other.review.drive_run_folder.id, first.review.drive_run_folder.id);
  const third = pending([item()]);
  third.batch_id = "2026-12-14-facebook";
  await upload(third, { manifestDir: dir, drive, root: "P" });
  assert.equal(third.review.drive_run_folder.name, "2026-11-27 09-00 (3)");
  const retry = pending([item()]);
  await upload(retry, { manifestDir: dir, drive, root: "P" });
  assert.equal(retry.review.drive_run_folder.id, first.review.drive_run_folder.id, "the same batch without a recorded folder finds its own");
});

test("the marker folds earlier revisions' usage per revision and keeps the totals", () => {
  const data = pending([item()]);
  data.review.revision = 3;
  data.usage = [speech("a", 100, 1), speech("b", 200, 1), speech("c", 50, 1, "pt-BR-Macerio:DragonHDLatestNeural"), speech("d", 300, 2), speech("e", 10, 3), speech("f", 20, 3)];
  const decoded = decodeMarker(encodeMarker(data));
  assert.deepEqual(decoded.usage, [
    { id: "r1:azure-speech:pt-BR-FranciscaNeural:characters", service: "azure-speech", unit: "characters", quantity: 300, revision: 1, voice: "pt-BR-FranciscaNeural", sources: ["a", "b"] },
    { id: "r1:azure-speech:pt-BR-Macerio:DragonHDLatestNeural:characters", service: "azure-speech", unit: "characters", quantity: 50, revision: 1, voice: "pt-BR-Macerio:DragonHDLatestNeural", sources: ["c"] },
    { id: "r2:azure-speech:pt-BR-FranciscaNeural:characters", service: "azure-speech", unit: "characters", quantity: 300, revision: 2, voice: "pt-BR-FranciscaNeural", sources: ["d"] },
    speech("e", 10, 3),
    speech("f", 20, 3),
  ]);
  assert.deepEqual(compactUsage(decoded.usage, 3), decoded.usage, "folding again changes nothing");
  for (const revision of [1, 2, 3]) assert.equal(costsComment(decoded, PRICES, { revision }), costsComment(data, PRICES, { revision }));
  assert.equal(runReadme(decoded, { config: PRICES }), runReadme(data, { config: PRICES }));
  assert.equal(data.usage.length, 6, "the manifest itself keeps every entry");
});

test("re-merging the original ledger after a marker restore adds nothing and re-tags nothing", async () => {
  const { appendUsage, readUsage } = await import("../../.rulesync/skills/social-review/scripts/social-manifest.mjs");
  const dir = tempDir({ "media/card.png": png(10, 10) });
  const ledger = join(dir, "usage.jsonl");
  appendUsage(ledger, { service: "azure-speech", unit: "characters", quantity: 1000, voice: "pt-BR-FranciscaNeural" }, { id: "u1" });
  appendUsage(ledger, { service: "azure-speech", unit: "characters", quantity: 500, voice: "pt-BR-FranciscaNeural" }, { id: "u2" });
  const drive = memoryDrive();
  const data = pending([item()]);
  await upload(data, { manifestDir: dir, drive, root: "P", config: PRICES, usage: readUsage(ledger) });
  bump(data, [data.items[0].id]);
  appendUsage(ledger, { service: "azure-speech", unit: "characters", quantity: 200, voice: "pt-BR-FranciscaNeural" }, { id: "u3" });
  await upload(data, { manifestDir: dir, drive, root: "P", config: PRICES, usage: readUsage(ledger) });
  bump(data, [data.items[0].id]);
  const before = { comment: costsComment(data, PRICES, { revision: 3 }), readme: runReadme(data, { config: PRICES }) };
  const restored = decodeMarker(encodeMarker(data));
  assert.deepEqual(restored.usage.map((entry) => [entry.id, entry.revision, entry.quantity]), [["r1:azure-speech:pt-BR-FranciscaNeural:characters", 1, 1500], ["r2:azure-speech:pt-BR-FranciscaNeural:characters", 2, 200]]);
  assert.equal(mergeUsage(restored, readUsage(ledger)), 0);
  await upload(restored, { manifestDir: dir, drive, root: "P", config: PRICES, usage: readUsage(ledger) });
  assert.deepEqual(restored.usage.map((entry) => [entry.revision, entry.quantity]), [[1, 1500], [2, 200]]);
  assert.equal(costsComment(restored, PRICES, { revision: 3 }), before.comment);
  assert.equal(runReadme(restored, { config: PRICES }), before.readme);
  const again = decodeMarker(encodeMarker(restored));
  assert.equal(mergeUsage(again, readUsage(ledger)), 0, "a second round trip still skips the folded ids");
});

test("visual QA checks: the built-in list, then the profile's own Visual QA bullets as P1..Pn", async () => {
  const { main, profileVisualQa, visualQaChecklist, VISUAL_QA } = await import("../../.rulesync/skills/social-review/scripts/review-batch.mjs");
  const profile = "# P\n\n## Brand\n\n### Visual direction\nx\n\n### Visual QA\n- No real data and no AI-generated product UI\n- Headline not copied from the profile or brief\n- <placeholder>\n\n## Parameters\n\n```json\n{\"language\": \"en\"}\n```\n";
  assert.deepEqual(profileVisualQa(profile), ["No real data and no AI-generated product UI", "Headline not copied from the profile or brief"]);
  assert.deepEqual(profileVisualQa("# P\n\n## Brand\n"), []);
  const checks = visualQaChecklist(profile, "en");
  assert.equal(checks.length, VISUAL_QA.en.length + 2);
  assert.deepEqual(checks.slice(-2).map((check) => [check.id, check.source]), [["P1", "profile"], ["P2", "profile"]]);
  assert.ok(checks.some((check) => check.name === "Headline" && /at most 8 words/.test(check.passes)));
  assert.deepEqual(VISUAL_QA.pt.map(([name]) => name), ["Mecanismo", "Destaque", "Título", "Bordas", "Vazio", "Gancho 2 s", "Passos", "Legendas", "CTA", "Rótulos"]);
  const dir = tempDir({ "profile.md": profile });
  let text = "";
  await main(["visual-qa-checks", "--profile", join(dir, "profile.md")], { out: { write: (chunk) => { text += chunk; } } });
  assert.match(text, /\| P1 \| No real data and no AI-generated product UI \| profile \|/);
  assert.match(text, /\| Item \| Mechanism \| Highlight \| Headline \| Edges \| Empty area \| Hook 2 s \| Steps \| Subtitles \| CTA \| Labels \| P1 \| P2 \|/);
});

test("a custom role with write access approves by its base permission; one with read access does not", async () => {
  const roles = { ana: { permission: "write", role_name: "social-editor" }, eve: { permission: "read", role_name: "social-reader" } };
  const comment = (id, login) => ({ id, body: "/adjust shorter", user: { login, type: "User" }, created_at: "2026-11-01T00:00:00Z", html_url: "https://example.com" });
  const fetchImpl = fakeFetch([
    [(url) => url.includes("/comments"), () => [comment(1, "ana"), comment(2, "eve")]],
    [(url) => url.includes("/collaborators/"), (url) => roles[/collaborators\/(\w+)/.exec(url)[1]]],
  ]);
  const requests = await adjustRequests({ repo: "acme/site", issue: 1, token: "t", fetchImpl });
  assert.deepEqual(requests.map(({ login }) => login), ["ana"]);
});

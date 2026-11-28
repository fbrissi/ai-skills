import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { assetCredit, assetsErrors, findAsset, loadAssets, main as assetsMain, parseAssets, photoChip, verifyAsset, videoLabel } from "../../.rulesync/skills/video-shorts/scripts/social-assets.mjs";
import { downloadAssets, Drive, main as driveMain } from "../../.rulesync/skills/video-shorts/scripts/drive.mjs";
import { asset, brief, fakeFetch, sha, sink, tempDir } from "./helpers.mjs";

test("loadAssets reads the Assets json block of a brief, or a plain json file", () => {
  const dir = tempDir({ "brief.md": brief([asset()]), "assets.json": JSON.stringify({ version: 1, assets: [asset({ id: "other", file: "other.mp3" })] }) });
  const loaded = loadAssets(join(dir, "brief.md"));
  assert.equal(loaded.drive_folder_id, "FOLDER");
  assert.deepEqual(loaded.assets.map((entry) => entry.id), ["easy-baby"]);
  assert.equal(loadAssets(join(dir, "assets.json")).assets[0].id, "other");
  assert.throws(() => parseAssets("# x\n## Assets\nno block\n## Next\n```json\n{}\n```", "b.md"), /the Assets section needs a ```json block/);
  assert.throws(() => parseAssets("# x", "b.md"), /missing "## Assets" section/);
  assert.throws(() => parseAssets("{", "a.json"), /invalid JSON/);
  assert.throws(() => loadAssets(join(dir, "missing.md")), /assets file not found/);
});

test("assets validation lists every error, content_id true included", () => {
  assert.deepEqual(assetsErrors({ version: 1, assets: [asset()] }), []);
  assert.deepEqual(assetsErrors({ version: 2, assets: {} }), ["version must be 1 (got 2)", "assets must be an array"]);
  const cases = [
    [{ title: undefined, sha256: "" }, "asset easy-baby: missing title, sha256"],
    [{ id: "Easy Baby" }, "asset Easy Baby: id must be kebab-case"],
    [{ kind: "font" }, 'asset easy-baby: unknown kind "font" (music, sfx, photo, video)'],
    [{ file: "../x.mp3" }, "asset easy-baby: file must be a plain file name, without folders"],
    [{ license_url: "ftp://x" }, "asset easy-baby: license_url must be an http(s) URL"],
    [{ sha256: "ABC" }, "asset easy-baby: sha256 must be 64 lowercase hex characters"],
    [{ content_id: "no" }, "asset easy-baby: content_id must be true or false"],
    [{ content_id: true }, "asset easy-baby: content_id is true (registered with YouTube Content ID); it would claim the video, so it cannot be used"],
    [{ content_id: undefined }, "asset easy-baby: missing content_id"],
    [{ drive_file_id: "../x?y" }, "asset easy-baby: drive_file_id must be a Drive file id (letters, digits, _ and -)"],
    [{ evidence: "https://drive/x" }, "asset easy-baby: evidence must be a Drive file id (letters, digits, _ and -)"],
  ];
  for (const [overrides, message] of cases) assert.deepEqual(assetsErrors({ version: 1, assets: [asset(overrides)] }), [message], message);
  assert.deepEqual(assetsErrors({ version: 1, assets: [asset(), asset({ file: "b.mp3" })] }), ["asset easy-baby: duplicate id"]);
  assert.deepEqual(assetsErrors({ version: 1, assets: [asset(), asset({ id: "loud", kind: "sfx", file: "Easy-Baby.MP3" })] }), ["asset loud: duplicate file Easy-Baby.MP3 (also asset easy-baby)"]);
  const dir = tempDir({ "brief.md": brief([asset({ content_id: true })]) });
  assert.throws(() => loadAssets(join(dir, "brief.md")), /invalid assets in .*brief\.md:\n- asset easy-baby: content_id is true/);
});

test("assets are found by file name and kind, hash-checked, and credited", () => {
  const dir = tempDir({ "media/easy-baby.mp3": "music", "media/bad.mp3": "other" });
  const assets = { assets: [asset(), asset({ id: "whoosh", kind: "sfx", file: "whoosh.wav", title: "Whoosh", author: "Sound Guy" })] };
  assert.equal(findAsset(assets, "media/Easy-Baby.mp3").id, "easy-baby");
  assert.equal(findAsset(assets, "media/none.mp3"), null);
  assert.throws(() => findAsset(assets, "x/whoosh.wav", "music"), /whoosh\.wav is the sfx asset whoosh, not a music asset/);
  assert.equal(verifyAsset(assets.assets[0], join(dir, "media/easy-baby.mp3")).id, "easy-baby");
  assert.throws(() => verifyAsset({ ...assets.assets[0], file: "bad.mp3" }, join(dir, "media/bad.mp3")), /does not match the sha256 in the brief/);
  assert.equal(assetCredit(assets.assets[0]), 'Música: "Easy Baby", GreenRocketAudio (Pixabay, Pixabay Content License).');
  assert.equal(assetCredit(assets.assets[1], "en"), 'Sound effect: "Whoosh", Sound Guy (Pixabay, Pixabay Content License).');
  assert.equal(assetCredit(asset({ credit: "Trilha: Easy Baby" })), "Trilha: Easy Baby");
  assert.equal(photoChip(asset({ kind: "photo", author: "Ana" })), "Foto: Ana / Pixabay");
  assert.equal(videoLabel(asset({ kind: "video" }), "en"), "Video: Pixabay");
});

test("social-assets validate prints the assets of a kind", () => {
  const dir = tempDir({ "brief.md": brief([asset(), asset({ id: "whoosh", kind: "sfx", file: "whoosh.wav" })]) });
  const out = sink();
  assert.equal(assetsMain(["validate", "--assets", join(dir, "brief.md"), "--kind", "sfx"], { out }), 0);
  assert.deepEqual(JSON.parse(out.text()).assets, [{ id: "whoosh", kind: "sfx", file: "whoosh.wav", title: "Easy Baby", use: "bed under the whole video" }]);
  assert.equal(assetsMain(["validate"], { out, err: sink() }), 1);
});

test("download-assets saves each asset by drive_file_id and checks its sha256", async () => {
  const dir = tempDir({ "brief.md": brief([asset(), asset({ id: "whoosh", kind: "sfx", file: "whoosh.wav", drive_file_id: "DRV2", sha256: sha("whoosh") })]) });
  const fetchImpl = fakeFetch([
    [(url) => url.includes("/files/DRV1?alt=media"), () => new Response("music")],
    [(url) => url.includes("/files/DRV2?alt=media"), () => new Response("whoosh")],
  ]);
  const out = sink();
  await driveMain(["download-assets", "--assets", join(dir, "brief.md"), "--out", join(dir, "cache")], { env: { GOOGLE_API_KEY: "k" }, fetchImpl, out });
  assert.deepEqual(JSON.parse(out.text()).files.map((file) => [file.id, file.cached]), [["easy-baby", false], ["whoosh", false]]);
  assert.equal(readFileSync(join(dir, "cache", "whoosh.wav"), "utf8"), "whoosh");
  const drive = new Drive({ apiKey: "k", fetchImpl });
  const again = await downloadAssets(drive, join(dir, "brief.md"), join(dir, "cache"), { kind: "music" });
  assert.deepEqual(again.map((file) => [file.id, file.cached]), [["easy-baby", true]]);
  assert.equal(fetchImpl.calls.length, 2);
});

test("Drive ids are URL-encoded in download, share, and update paths", async () => {
  const dir = tempDir({});
  const fetchImpl = fakeFetch([[(url) => url.includes("/files/a%2F..%3Fb?alt=media"), () => new Response("x")], [(url) => url.includes("/files/a%2Fb/permissions"), () => ({ id: "p" })]]);
  const drive = new Drive({ apiKey: "k", fetchImpl });
  await drive.download("a/..?b", join(dir, "out.bin"));
  await drive.share("a/b");
  assert.equal(readFileSync(join(dir, "out.bin"), "utf8"), "x");
});

test("download-assets deletes a download whose sha256 differs and fails", async () => {
  const dir = tempDir({ "brief.md": brief([asset()]) });
  const fetchImpl = fakeFetch([[(url) => url.includes("/files/DRV1?alt=media"), () => new Response("tampered")]]);
  await assert.rejects(downloadAssets(new Drive({ apiKey: "k", fetchImpl }), join(dir, "brief.md"), join(dir, "cache")), /asset easy-baby: downloaded easy-baby\.mp3 has sha256 [0-9a-f]{64}, the brief records/);
  assert.equal(existsSync(join(dir, "cache", "easy-baby.mp3")), false);
  await assert.rejects(downloadAssets(new Drive({ apiKey: "k", fetchImpl }), join(dir, "brief.md"), join(dir, "cache"), { kind: "font" }), /unknown kind font/);
});

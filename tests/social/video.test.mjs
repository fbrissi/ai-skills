import assert from "node:assert/strict";
import { test } from "node:test";
import { credits, findTrack, main as creditsMain, musicEntry, specAssets } from "../../.rulesync/skills/video-shorts/scripts/credits.mjs";
import { buildProps, DEFAULT_MUSIC_VOLUME, DEFAULT_SFX_VOLUME, loadInputs, musicVolume, disclaimerErrors, edgeCuts, footageFitError, narrationInfo, specErrors, specWarnings, undisclaimedScreens, urlHost, visibleRect } from "../../.rulesync/skills/video-shorts/scripts/render.mjs";
import { sceneFrames } from "../../.rulesync/skills/video-shorts/scripts/frames.mjs";
import { sceneTiming } from "../../.rulesync/skills/video-shorts/scripts/timing.mjs";
import { azureRequest, escapeXml, main as voiceMain, sceneKey, synthesizeAzure, voiceSettings } from "../../.rulesync/skills/video-shorts/scripts/voice.mjs";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { asset, brief, png, sha, tempDir } from "./helpers.mjs";

const config = { language: "pt-BR", video: { music: { tracks: [{ file: "city-sunshine.mp3", title: "City Sunshine", author: "Kevin MacLeod", source: "FreePD", license: "CC0", license_url: "https://freepd.com/", evidence: "DRIVEID", sha256: "d".repeat(64) }] } } };
const noEvidence = { video: { music: { tracks: [{ file: "city-sunshine.mp3", title: "City Sunshine", author: "Kevin MacLeod", source: "FreePD", license: "CC0" }] } } };

test("timing: minimums, voice lead and tail, CTA hold, footage at most 2x", () => {
  assert.deepEqual(sceneTiming({ id: "h", kind: "hook", voice: "" }), { durationInFrames: 72, voiceFrom: 3, voiceFrames: 0, playbackRate: 1 });
  assert.equal(sceneTiming({ id: "s", kind: "screen", voice: "x" }, { voiceSeconds: 6 }).durationInFrames, Math.round((0.25 + 6 + 0.5) * 30));
  assert.equal(sceneTiming({ id: "c", kind: "cta", voice: "x" }, { voiceSeconds: 2 }).durationInFrames, Math.round((5.5 + 0.6) * 30));
  const clip = sceneTiming({ id: "f", kind: "footage", voice: "x" }, { voiceSeconds: 2, clipSeconds: 20 });
  assert.equal(clip.durationInFrames, 300);
  assert.equal(clip.playbackRate, 2);
  assert.throws(() => sceneTiming({ id: "x", kind: "avatar" }), /unknown scene kind/);
});

test("credits keep the Piper license chain and the music credit", () => {
  const text = credits({ config, music: "media/city-sunshine.mp3" });
  assert.match(text, /^Créditos\nLocução: voz sintética gerada com Piper TTS/);
  assert.match(text, /CC BY 4\.0 \(https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/\)/);
  assert.match(text, /\nMúsica: "City Sunshine", Kevin MacLeod \(FreePD, CC0\)\.$/);
  assert.match(credits({ config, lang: "en", music: "City Sunshine" }), /^Credits\nVoice-over: synthetic voice/);
  assert.throws(() => findTrack(config, "unknown.mp3"), /not listed in video.music.tracks/);
  assert.throws(() => credits({ config, voice: "en_US-other-medium" }), /no credit text for voice/);
});

test("specs need real screens: no image, no recording, or generated UI is refused", () => {
  const root = tempDir({ "shot.png": "x" });
  const errors = specErrors({ id: "v", scenes: [{ id: "a", kind: "screen" }, { id: "b", kind: "footage" }, { id: "c", kind: "screen", image: "shot.png", generated_ui: true }, { id: "d", kind: "screen", image: "missing.png" }], music: "nope.mp3" }, root);
  assert.deepEqual(errors, [
    "scene a: screen scenes need an image (a real screenshot the project provides)",
    "scene b: footage scenes need a video (a real recording or a supplied clip)",
    "scene c: AI-generated product UI is not allowed; use a real screenshot or recording",
    "scene d: file not found: missing.png",
    "music not found: nope.mp3 (download it with drive.mjs download-folder)",
  ]);
});

test("voice settings come from spec, profile, then defaults; the cache key changes with them", () => {
  assert.deepEqual(voiceSettings({}, null, {}), { engine: "piper", voice: "pt_BR-faber-medium", lengthScale: "0.92" });
  assert.deepEqual(voiceSettings({ length_scale: 1 }, { video: { voice: "en_US-x" } }, {}), { engine: "piper", voice: "en_US-x", lengthScale: "1" });
  assert.notEqual(sceneKey("a", { voice: "v", lengthScale: "1" }), sceneKey("a", { voice: "v", lengthScale: "0.9" }));
});

const AZURE = { video: { tts: { engine: "azure", voices: ["pt-BR-Macerio:DragonHDLatestNeural", "pt-BR-FranciscaNeural"], rotation: "alternate" } } };
const KEY = "secret-key-123";
const ENV = { AZURE_SPEECH_KEY: KEY, AZURE_SPEECH_REGION: "brazilsouth" };

test("video.tts voices: the spec's voice must be listed, and several voices need one in the spec", () => {
  assert.deepEqual(voiceSettings({ voice: "pt-BR-FranciscaNeural" }, AZURE, {}), { engine: "azure", voice: "pt-BR-FranciscaNeural", lengthScale: null });
  assert.throws(() => voiceSettings({ voice: "pt-BR-AntonioNeural" }, AZURE, {}), /voice pt-BR-AntonioNeural is not in video\.tts\.voices/);
  assert.throws(() => voiceSettings({ id: "v1" }, AZURE, {}), /several voices in video\.tts\.voices.*set "voice" in the spec v1/);
  assert.equal(voiceSettings({}, { video: { tts: { engine: "azure", voices: ["pt-BR-FranciscaNeural"] } } }, {}).voice, "pt-BR-FranciscaNeural");
  assert.deepEqual(voiceSettings({}, { video: { voice: "pt_BR-x", tts: { engine: "piper", voices: ["pt_BR-faber-medium"] } } }, {}), { engine: "piper", voice: "pt_BR-faber-medium", lengthScale: "0.92" });
  assert.throws(() => voiceSettings({}, { video: { tts: { engine: "azure" } } }, {}), /needs a voice/);
  assert.throws(() => voiceSettings({}, { video: { tts: { engine: "polly" } } }, {}), /video\.tts\.engine must be one of piper, azure/);
});

test("the cache key changes with the engine and the voice", () => {
  const piper = { engine: "piper", voice: "v", lengthScale: "1" };
  assert.notEqual(sceneKey("a", piper), sceneKey("a", { ...piper, engine: "azure" }));
  assert.notEqual(sceneKey("a", { engine: "azure", voice: "pt-BR-A-Neural", lengthScale: null }), sceneKey("a", { engine: "azure", voice: "pt-BR-B-Neural", lengthScale: null }));
});

test("azure requests: region URL, headers, and escaped SSML in the voice's language", () => {
  const { url, init } = azureRequest(`Notas & "recorrências" <já> d'água`, "pt-BR-Macerio:DragonHDLatestNeural", { region: "brazilsouth", key: KEY });
  assert.equal(url, "https://brazilsouth.tts.speech.microsoft.com/cognitiveservices/v1");
  assert.equal(init.method, "POST");
  assert.equal(init.headers["Ocp-Apim-Subscription-Key"], KEY);
  assert.equal(init.headers["Content-Type"], "application/ssml+xml");
  assert.equal(init.headers["X-Microsoft-OutputFormat"], "riff-48khz-16bit-mono-pcm");
  assert.ok(init.headers["User-Agent"]);
  assert.equal(init.body, '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="pt-BR"><voice name="pt-BR-Macerio:DragonHDLatestNeural">Notas &amp; &quot;recorrências&quot; &lt;já&gt; d&apos;água</voice></speak>');
  assert.equal(escapeXml("a<b"), "a&lt;b");
  assert.throws(() => azureRequest("x", "Francisca", { region: "r", key: KEY }), /no locale prefix/);
});

test("azure synthesis returns the WAV bytes and never puts the key in errors", async () => {
  const calls = [];
  const ok = async (url, init) => { calls.push({ url, init }); return new Response(new Uint8Array([82, 73, 70, 70]), { status: 200 }); };
  const wav = await synthesizeAzure("Olá", "pt-BR-FranciscaNeural", { env: ENV, fetch: ok });
  assert.deepEqual([...wav], [82, 73, 70, 70]);
  assert.equal(calls.length, 1);
  assert.match(calls[0].init.body, /<voice name="pt-BR-FranciscaNeural">Olá<\/voice>/);
  const denied = async () => new Response(`invalid subscription key ${KEY} ${"x".repeat(500)}`, { status: 401, statusText: "Unauthorized" });
  const error = await synthesizeAzure("Olá", "pt-BR-FranciscaNeural", { env: ENV, fetch: denied }).catch((caught) => caught);
  assert.match(error.message, /^Azure Speech returned 401 Unauthorized for voice pt-BR-FranciscaNeural: invalid subscription key \*\*\*/);
  assert.ok(!error.message.includes(KEY));
  assert.ok(error.message.length < 320);
  const offline = async () => { throw new Error(`connect failed with ${KEY}`); };
  const network = await synthesizeAzure("Olá", "pt-BR-FranciscaNeural", { env: ENV, fetch: offline }).catch((caught) => caught);
  assert.ok(!network.message.includes(KEY));
  await assert.rejects(synthesizeAzure("Olá", "pt-BR-FranciscaNeural", { env: {}, fetch: ok }), /needs AZURE_SPEECH_KEY and AZURE_SPEECH_REGION/);
  await assert.rejects(synthesizeAzure("Olá", "pt-BR-FranciscaNeural", { env: { AZURE_SPEECH_KEY: KEY }, fetch: ok }), (caught) => /needs AZURE_SPEECH_REGION/.test(caught.message) && !caught.message.includes(KEY));
  assert.equal(calls.length, 1);
});

test("credits: azure voices get no voice line unless the profile has one; piper is unchanged", () => {
  const voice = "pt-BR-FranciscaNeural";
  assert.equal(credits({ config: AZURE, voice }), "");
  assert.equal(credits({ config: { ...AZURE, video: { ...AZURE.video, music: config.video.music } }, voice, music: "city-sunshine.mp3" }), 'Créditos\nMúsica: "City Sunshine", Kevin MacLeod (FreePD, CC0).');
  assert.equal(credits({ config: { video: { ...AZURE.video, voice_credits: { [voice]: { pt: "Voz: Azure AI Speech." } } } }, voice }), "Créditos\nVoz: Azure AI Speech.");
  assert.throws(() => credits({ config: AZURE }), /pass --voice/);
  assert.throws(() => credits({ config: AZURE, voice: "pt-BR-AntonioNeural" }), /not in video\.tts\.voices/);
  assert.match(credits({ config: { video: { tts: { engine: "piper", voices: ["pt_BR-faber-medium"] } } } }), /Piper TTS/);
  assert.throws(() => credits({ config: { video: { tts: { engine: "piper", voices: ["en_US-other-medium"] } } } }), /no credit text for voice en_US-other-medium/);
});

test("the render output carries the narration engine and voice from voice.json", () => {
  const scenes = [{ id: "a", voiceFile: null }, { id: "b", voiceFile: "job/v/b.wav" }];
  assert.deepEqual(narrationInfo(scenes, { b: { engine: "azure", voice: "pt-BR-FranciscaNeural" } }), { ai_audio: true, ai_audio_engine: "azure", voice: "pt-BR-FranciscaNeural" });
  assert.deepEqual(narrationInfo(scenes, { b: { duration: 1 } }), { ai_audio: true, ai_audio_engine: "piper", voice: null });
  assert.deepEqual(narrationInfo([{ id: "a", voiceFile: null }], {}), { ai_audio: false, ai_audio_engine: null, voice: null });
});

test("music needs license evidence and must match its recorded sha256", async () => {
  const { musicEntry, sha256File } = await import("../../.rulesync/skills/video-shorts/scripts/credits.mjs");
  const { join } = await import("node:path");
  const root = tempDir({ "city-sunshine.mp3": "mp3-bytes" });
  const file = join(root, "city-sunshine.mp3");
  const track = { file: "city-sunshine.mp3", title: "City Sunshine", author: "Kevin MacLeod", source: "FreePD", license: "CC0", license_url: "https://freepd.com/", evidence: "DRIVEID", sha256: sha256File(file) };
  assert.deepEqual(musicEntry({ video: { music: { tracks: [track] } } }, file), track);
  assert.throws(() => musicEntry({ video: { music: { tracks: [{ ...track, sha256: "b".repeat(64) }] } } }, file), /does not match the sha256/);
  assert.throws(() => musicEntry(noEvidence, file), /needs license_url, evidence, sha256/);
});

const DISCLAIMER = "Alíquotas e tributação: informadas por você ou pelo seu contador.";
const screenProfile = { video: { screen_disclaimer: DISCLAIMER, footnote: "Telas reais com dados fictícios" } };

test("product screens always carry the profile's screen disclaimer; the footnote falls back to the profile", () => {
  const root = tempDir({ "shot.png": png(1000, 720) });
  const spec = { id: "v", scenes: [{ id: "hook", kind: "hook", title: "Todo mês?", voice: "Todo mês?" }, { id: "tela", kind: "screen", image: "shot.png", voice: "Configure uma vez." }, { id: "cta", kind: "cta", title: "Teste", voice: "Teste." }] };
  const props = buildProps(spec, { config: screenProfile, root, jobDir: join(root, "job"), jobPublic: "job/v", voice: {}, music: null });
  assert.deepEqual(props.scenes.map((scene) => [scene.id, scene.disclaimer ?? null]), [["hook", null], ["tela", DISCLAIMER], ["cta", null]]);
  assert.equal(props.footnote, "Telas reais com dados fictícios");
  assert.deepEqual(disclaimerErrors(props, screenProfile), []);
  const bare = buildProps(spec, { config: null, root, jobDir: join(root, "job2"), jobPublic: "job/v", voice: {}, music: null });
  assert.equal(bare.scenes[1].disclaimer, undefined);
  assert.deepEqual(disclaimerErrors(bare, screenProfile), ["scene tela: shows a product screen without the profile's video.screen_disclaimer"]);
  const synthetic = { ...bare, scenes: [{ id: "clip", kind: "footage", synthetic: true }] };
  assert.deepEqual(disclaimerErrors(synthetic, screenProfile), []);
  assert.deepEqual(disclaimerErrors({ scenes: [{ id: "rec", kind: "footage" }] }, screenProfile), ["scene rec: shows a product screen without the profile's video.screen_disclaimer"]);
});

test("a screen disclaimer that cannot fit one line under the screen is refused", () => {
  const root = tempDir({ "shot.png": png(1000, 720) });
  const spec = { id: "v", scenes: [{ id: "tela", kind: "screen", image: "shot.png" }] };
  assert.deepEqual(specErrors(spec, root, screenProfile), []);
  assert.deepEqual(specErrors(spec, root, { video: { screen_disclaimer: "x".repeat(81) } }), ["video.screen_disclaimer has 81 characters; keep it within 80 so it fits one line under the screen"]);
});

test("zoom boxes must fit the screen frame so their edges never cut UI text", () => {
  const root = tempDir({ "wide.png": png(1440, 900), "exact.png": png(1440, 1037) });
  const scene = (extra) => ({ id: "tela", kind: "screen", image: "wide.png", ...extra });
  assert.deepEqual(specErrors({ id: "v", scenes: [scene({})] }, root), ["scene tela: focus box 1440x900 does not fit the 1000x720 screen frame: the camera shows at most 1250x900 image pixels at that zoom, so the box edges (labels, sidebar items, buttons) would be cut; use a box with the frame's 1000:720 aspect inside the image"]);
  assert.deepEqual(specErrors({ id: "v", scenes: [scene({ focus: { x: 0, y: 100, w: 700, h: 504 } })] }, root), []);
  assert.deepEqual(specErrors({ id: "v", scenes: [scene({ focus: { x: 0, y: 0, w: 700, h: 504 }, pan_to: { x: 0, y: 0, w: 1440, h: 600 } })] }, root), ["scene tela: pan_to box 1440x600 does not fit the 1000x720 screen frame: the camera shows at most 1250x900 image pixels at that zoom, so the box edges (labels, sidebar items, buttons) would be cut; use a box with the frame's 1000:720 aspect inside the image"]);
  assert.deepEqual(specErrors({ id: "v", scenes: [scene({ focus: { x: 1000, y: 0, w: 700, h: 504 } })] }, root), ["scene tela: focus box goes past the image (1440x900)"]);
  assert.deepEqual(specErrors({ id: "v", scenes: [{ id: "tela", kind: "screen", image: "exact.png" }] }, root), []);
});

test("footage must be cropped to the frame aspect, or the frame cuts its sides", () => {
  const root = tempDir({ "rec.mp4": "x" });
  assert.deepEqual(specErrors({ id: "v", scenes: [{ id: "f", kind: "footage", video: "rec.mp4", crop: "1000:720:0:0" }] }, root), []);
  assert.deepEqual(specErrors({ id: "v", scenes: [{ id: "f", kind: "footage", video: "rec.mp4", crop: "1920:1080:0:0" }] }, root), ["scene f: footage 1920x1080 is cut to the 1000:720 screen frame (22% of its width is lost); crop it to that aspect (for example 1500:1080:x:y)"]);
  assert.equal(footageFitError("f", 1386, 1000), null);
});

test("without a profile disclaimer, product screens render bare and are reported for a warning", () => {
  const props = { scenes: [{ id: "hook", kind: "hook" }, { id: "tela", kind: "screen" }, { id: "rec", kind: "footage" }, { id: "fake", kind: "footage", synthetic: true }] };
  assert.deepEqual(disclaimerErrors(props, { video: {} }), []);
  assert.deepEqual(undisclaimedScreens(props, { video: {} }), ["tela", "rec"]);
  assert.deepEqual(undisclaimedScreens(props, null), ["tela", "rec"]);
  assert.deepEqual(undisclaimedScreens(props, screenProfile), []);
});

/** Light screenshot (245) with dark text blocks (40) and a full-width divider line, as {width, height, data}. */
function screenshot(width, height, blocks, dividers = []) {
  const data = Buffer.alloc(width * height, 245);
  for (const [x, y, w, h] of blocks) {
    for (let row = y; row < y + h; row += 1) for (let col = x; col < x + w; col += 1) if ((col + row) % 3) data[row * width + col] = 40;
  }
  for (const row of dividers) data.fill(200, row * width, (row + 1) * width);
  return { width, height, data };
}

test("frame edges that slice UI text are refused; flat dividers and full-width boxes pass", () => {
  // A "Período" label at x 1290-1400 on a 1440x1037 screenshot, like the filter the reel cut to "Perí".
  const gray = screenshot(1440, 1037, [[40, 60, 400, 24], [1290, 60, 110, 24], [40, 400, 600, 24]], [300]);
  const cutting = { x: 0, y: 0, w: 1340, h: 965 };
  assert.deepEqual(Object.values(visibleRect(cutting, gray)).map(Math.round), [0, 0, 1340, 965]);
  assert.deepEqual(edgeCuts(gray, visibleRect(cutting, gray)).map((cut) => [cut.edge, cut.at, cut.from, cut.to]), [["right", 1339, 60, 83]]);
  assert.deepEqual(edgeCuts(gray, { x: 0, y: 0, w: 1250, h: 900 }), []);
  assert.deepEqual(edgeCuts(gray, { x: 0, y: 0, w: 1440, h: 1037 }), []);
  assert.deepEqual(edgeCuts(gray, { x: 0, y: 200, w: 1250, h: 400 }), [], "a divider crossing the edge is not content");
  assert.deepEqual(edgeCuts(gray, { x: 0, y: 410, w: 1250, h: 400 }).map((cut) => cut.edge), ["top"]);
  const root = tempDir({ "shot.png": png(1440, 1037) });
  const spec = { id: "v", scenes: [{ id: "tela", kind: "screen", image: "shot.png", focus: { x: 0, y: 0, w: 1340, h: 965 }, pan_to: { x: 0, y: 0, w: 1250, h: 900 } }] };
  assert.deepEqual(specErrors(spec, root, null, { pixels: () => gray }), ["scene tela: focus frame right edge (x=1339) cuts UI content between y=60 and 83; move or resize the box so the edge falls on empty background with a margin, make it span the full screenshot width, or crop the screenshot to the useful area when capturing it"]);
  assert.deepEqual(specErrors(spec, root, null, { pixels: () => null }), []);
  assert.deepEqual(specErrors(spec, root), []);
});

test("frames: first settled and last frame of each screen and footage scene", () => {
  const props = { scenes: [{ id: "hook", kind: "hook", durationInFrames: 72 }, { id: "tela", kind: "screen", durationInFrames: 120 }, { id: "rec", kind: "footage", durationInFrames: 105 }, { id: "cta", kind: "cta", durationInFrames: 183 }] };
  assert.deepEqual(sceneFrames(props), [{ id: "tela", kind: "screen", first: 3, last: 6.333 }, { id: "rec", kind: "footage", first: 7, last: 9.833 }]);
});

test("voice.json is saved after each line, so an Azure failure midway keeps the lines already synthesized", async () => {
  const dir = tempDir({ "p.md": `## Parameters\n\n\`\`\`json\n${JSON.stringify({ video: { tts: { engine: "azure", voices: ["pt-BR-FranciscaNeural"] } } })}\n\`\`\`\n` });
  const spec = join(dir, "spec.json");
  writeFileSync(spec, JSON.stringify({ id: "v", scenes: [{ id: "a", kind: "hook", voice: "Primeira." }, { id: "b", kind: "cta", voice: "Segunda." }] }));
  let calls = 0;
  const fetch = async () => (++calls === 1 ? new Response(new Uint8Array([1]), { status: 200 }) : new Response("Too many requests", { status: 429 }));
  const exec = (command, args) => { if (command === "ffmpeg") writeFileSync(args.at(-1), "wav"); return command === "ffprobe" ? "1.5\n" : ""; };
  const stderr = process.stderr.write;
  process.stderr.write = () => true;
  try {
    await assert.rejects(voiceMain(["--spec", spec, "--profile", join(dir, "p.md"), "--work", join(dir, "work")], { env: ENV, fetch, exec }), /Azure Speech returned 429/);
  } finally {
    process.stderr.write = stderr;
  }
  const saved = JSON.parse(readFileSync(join(dir, "work", "voice", "v", "voice.json"), "utf8"));
  assert.deepEqual(Object.keys(saved), ["a"]);
  assert.equal(saved.a.engine, "azure");
  assert.equal(saved.a.voice, "pt-BR-FranciscaNeural");
  assert.ok(existsSync(join(dir, "work", "voice", "v", "a.wav")));
});

test("music volume: defaults stay 0.18 and 0.07; the profile and then the spec override them", () => {
  assert.deepEqual(DEFAULT_MUSIC_VOLUME, { bed: 0.18, ducked: 0.07 });
  assert.deepEqual(musicVolume({}, null), { volume: { bed: 0.18, ducked: 0.07 }, errors: [] });
  const profile = { video: { music: { bed_volume: 0.25, ducked_volume: 0.1 } } };
  assert.deepEqual(musicVolume({}, profile).volume, { bed: 0.25, ducked: 0.1 });
  assert.deepEqual(musicVolume({ music_volume: { ducked: 0.05 } }, profile).volume, { bed: 0.25, ducked: 0.05 });
  assert.deepEqual(musicVolume({ music_volume: { bed: 1, ducked: 1 } }, null), { volume: { bed: 1, ducked: 1 }, errors: [] });
});

test("music volume: out of (0, 1], not a number, or ducked louder than the bed is refused with the key", () => {
  assert.deepEqual(musicVolume({}, { video: { music: { bed_volume: 0 } } }).errors, ["video.music.bed_volume must be a number greater than 0 and at most 1 (got 0)"]);
  assert.deepEqual(musicVolume({ music_volume: { ducked: 1.5 } }, null).errors, ["music_volume.ducked must be a number greater than 0 and at most 1 (got 1.5)"]);
  assert.deepEqual(musicVolume({}, { video: { music: { ducked_volume: "0.1" } } }).errors, ['video.music.ducked_volume must be a number greater than 0 and at most 1 (got "0.1")']);
  assert.deepEqual(musicVolume({}, { video: { music: { ducked_volume: 0.3 } } }).errors, ["video.music.ducked_volume (0.3) must not be louder than the default bed volume (0.18): the music ducks under the voice"]);
  assert.deepEqual(musicVolume({ music_volume: 0.2 }, null).errors, ["music_volume must be an object {bed, ducked}"]);
  assert.deepEqual(specErrors({ id: "v", scenes: [{ id: "a", kind: "hook" }], music_volume: { bed: 0.1, ducked: 0.2 } }, tempDir({})), ["music_volume.ducked (0.2) must not be louder than music_volume.bed (0.1): the music ducks under the voice"]);
});

test("buildProps passes the music volume to the Remotion props and refuses an invalid one", () => {
  const root = tempDir({});
  const spec = { id: "v", scenes: [{ id: "hook", kind: "hook", title: "Oi" }] };
  const base = { root, jobPublic: "job/v", voice: {}, music: null };
  assert.deepEqual(buildProps(spec, { ...base, config: null, jobDir: join(root, "a") }).musicVolume, { bed: 0.18, ducked: 0.07 });
  assert.deepEqual(buildProps({ ...spec, music_volume: { bed: 0.3 } }, { ...base, config: { video: { music: { ducked_volume: 0.12 } } }, jobDir: join(root, "b") }).musicVolume, { bed: 0.3, ducked: 0.12 });
  assert.throws(() => buildProps({ ...spec, music_volume: { bed: 2 } }, { ...base, config: null, jobDir: join(root, "c") }), /invalid music volume/);
});

test("the studio reads the music volume from props, with the old levels as Root defaults", () => {
  const studio = ".rulesync/skills/video-shorts/assets/studio/src";
  const short = readFileSync(`${studio}/Short.tsx`, "utf8");
  assert.ok(!/BED_VOLUME|DUCKED_VOLUME/.test(short));
  assert.match(short, /\[volume\.ducked, volume\.bed\]/);
  assert.match(readFileSync(`${studio}/schema.ts`, "utf8"), /musicVolume: z\.object\(\{ bed: z\.number\(\)\.gt\(0\)\.lte\(1\), ducked: z\.number\(\)\.gt\(0\)\.lte\(1\) \}\)/);
  assert.match(readFileSync(`${studio}/Root.tsx`, "utf8"), /musicVolume: \{ bed: 0\.18, ducked: 0\.07 \}/);
});

test("voice.mjs logs one azure-speech ledger line per synthesized line, nothing for unchanged lines or Piper", async () => {
  const { readUsage } = await import("../../.rulesync/skills/video-shorts/scripts/social-manifest.mjs");
  const profile = (tts) => `## Parameters\n\n\`\`\`json\n${JSON.stringify({ video: { tts } })}\n\`\`\`\n`;
  const dir = tempDir({ "azure.md": profile({ engine: "azure", voices: ["pt-BR-FranciscaNeural"] }), "piper.md": profile({ engine: "piper", voices: ["pt_BR-faber-medium"] }), "models/pt_BR-faber-medium.onnx": "m", "models/pt_BR-faber-medium.onnx.json": "{}" });
  const spec = join(dir, "spec.json");
  writeFileSync(spec, JSON.stringify({ id: "v", scenes: [{ id: "a", kind: "hook", voice: "Olá & até já", say: "Olá & até já!" }, { id: "b", kind: "cta", voice: "Teste <grátis>." }, { id: "c", kind: "screen", image: "x.png" }] }));
  const fetch = async () => new Response(new Uint8Array([1]), { status: 200 });
  const exec = (command, args) => { if (command === "ffmpeg") writeFileSync(args.at(-1), "wav"); return command === "ffprobe" ? "1.5\n" : ""; };
  const usage = join(dir, "batch", "usage.jsonl");
  const run = (args) => voiceMain(["--spec", spec, "--work", join(dir, "work"), "--usage", usage, ...args], { env: ENV, fetch, exec, now: () => new Date("2026-11-28T07:47:00Z") });
  const stdout = process.stdout.write;
  const stderr = process.stderr.write;
  process.stdout.write = () => true;
  process.stderr.write = () => true;
  try {
    await run(["--profile", join(dir, "azure.md"), "--item", "2026-12-03-v", "--revision", "2"]);
    await run(["--profile", join(dir, "azure.md")]);
    writeFileSync(spec, JSON.stringify({ id: "p", scenes: [{ id: "a", kind: "hook", voice: "Piper é local." }] }));
    await voiceMain(["--spec", spec, "--profile", join(dir, "piper.md"), "--work", join(dir, "work"), "--usage", usage], { env: { PIPER_MODEL_DIR: join(dir, "models") }, exec });
  } finally {
    process.stdout.write = stdout;
    process.stderr.write = stderr;
  }
  const entries = readUsage(usage);
  assert.deepEqual(entries.map(({ id, ...rest }) => rest), [
    { at: "2026-11-28T07:47:00.000Z", service: "azure-speech", unit: "characters", quantity: 17, voice: "pt-BR-FranciscaNeural", spec: "v", scene: "a", item: "2026-12-03-v", revision: 2 },
    { at: "2026-11-28T07:47:00.000Z", service: "azure-speech", unit: "characters", quantity: 21, voice: "pt-BR-FranciscaNeural", spec: "v", scene: "b", item: "2026-12-03-v", revision: 2 },
  ]);
  assert.ok(entries.every((entry) => typeof entry.id === "string" && entry.id.length > 8));
  await assert.rejects(voiceMain(["--spec", spec, "--usage", usage, "--revision", "0"]), /--revision must be an integer >= 1/);
});

const assetsOf = (...list) => ({ path: "brief.md", assets: list });
const sfxAsset = asset({ id: "whoosh", kind: "sfx", file: "whoosh.wav", title: "Whoosh", author: "Sound Guy", sha256: sha("whoosh") });
const clipAsset = asset({ id: "city-clip", kind: "video", file: "city.mp4", title: "City", author: "Film Co", sha256: sha("clip") });

test("music may be a music asset of the campaign brief, checked against its sha256", () => {
  const root = tempDir({ "easy-baby.mp3": "music", "other.mp3": "x" });
  const assets = assetsOf(asset());
  assert.deepEqual(musicEntry(null, join(root, "easy-baby.mp3"), assets), { file: "easy-baby.mp3", title: "Easy Baby", author: "GreenRocketAudio", source: "Pixabay", license: "Pixabay Content License", license_url: "https://pixabay.com/service/license-summary/", evidence: "EVID1", sha256: sha("music") });
  assert.throws(() => musicEntry(null, join(root, "other.mp3"), assetsOf(asset({ file: "other.mp3" }))), /does not match the sha256 in the campaign brief/);
  assert.throws(() => findTrack(config, "easy-baby.mp3"), /not listed in video\.music\.tracks of the profile;/);
  assert.equal(findTrack(config, "city-sunshine.mp3", assets).title, "City Sunshine");
  assert.throws(() => findTrack(config, "whoosh.wav", assetsOf(sfxAsset)), /whoosh\.wav is the sfx asset whoosh, not a music asset/);
});

test("sound effects need the campaign brief, a sfx asset with a matching hash, and a scene of the spec", () => {
  const root = tempDir({ "whoosh.wav": "whoosh", "bad.wav": "tampered", "easy-baby.mp3": "music" });
  const scenes = [{ id: "hook", kind: "hook", title: "Oi" }, { id: "fim", kind: "statement", title: "Fim" }];
  assert.deepEqual(specErrors({ id: "v", scenes, sfx: [{ file: "whoosh.wav", scene: "fim" }] }, root), ["sfx need --assets: every sound effect must be a sfx asset of the campaign brief, with its license evidence"]);
  assert.deepEqual(specErrors({ id: "v", scenes, sfx: [{ file: "whoosh.wav", scene: "fim", at: 0.5, volume: 0.4 }] }, root, null, { assets: assetsOf(sfxAsset) }), []);
  assert.deepEqual(specErrors({ id: "v", scenes, sfx: [{ file: "bad.wav", scene: "nope", at: -1, volume: 2 }, { file: "easy-baby.mp3", scene: "fim" }, { file: "missing.wav", scene: "fim" }] }, root, null, { assets: assetsOf(sfxAsset, asset(), asset({ id: "bad", kind: "sfx", file: "bad.wav" })) }), [
    'sfx #1: scene "nope" is not a scene id of the spec',
    "sfx #1: at must be seconds from the scene start, 0 or more",
    "sfx #1: volume must be a number greater than 0 and at most 1",
    `asset bad: bad.wav does not match the sha256 in the campaign brief (got ${sha("tampered")}); download it again with drive.mjs download-assets`,
    "easy-baby.mp3 is the music asset easy-baby, not a sfx asset",
    "sfx #3: file not found: missing.wav (download it with drive.mjs download-assets)",
  ]);
  assert.deepEqual(specErrors({ id: "v", scenes, sfx: [{ file: "whoosh.wav", scene: "fim" }] }, tempDir({ "whoosh.wav": "whoosh" }), null, { assets: assetsOf(asset({ id: "x", kind: "sfx", file: "other.wav" })) }), ["sfx #1: whoosh.wav is not a sfx asset of the campaign brief"]);
});

test("buildProps places each sound effect at its scene start plus at, at full or given volume, never ducked", () => {
  const root = tempDir({ "whoosh.wav": "whoosh" });
  const spec = { id: "v", scenes: [{ id: "hook", kind: "hook", title: "Oi" }, { id: "fim", kind: "statement", title: "Fim" }], sfx: [{ file: "whoosh.wav", scene: "hook" }, { file: "whoosh.wav", scene: "fim", at: 0.5, volume: 0.3 }] };
  const base = { config: null, root, jobPublic: "job/v", voice: {}, music: null };
  const props = buildProps(spec, { ...base, jobDir: join(root, "a"), assets: assetsOf(sfxAsset) });
  assert.equal(props.scenes[0].durationInFrames, 72);
  assert.deepEqual(props.sfx, [{ src: "job/v/sfx-0-whoosh.wav", from: 0, volume: DEFAULT_SFX_VOLUME }, { src: "job/v/sfx-1-whoosh.wav", from: 72 + 15, volume: 0.3 }]);
  assert.equal(DEFAULT_SFX_VOLUME, 0.6);
  assert.ok(existsSync(join(root, "a", "sfx-1-whoosh.wav")));
  assert.deepEqual(buildProps({ ...spec, sfx: undefined }, { ...base, jobDir: join(root, "b") }).sfx, []);
  assert.throws(() => buildProps(spec, { ...base, jobDir: join(root, "c") }), /sfx need --assets/);
  assert.throws(() => buildProps({ ...spec, sfx: [{ file: "whoosh.wav", scene: "hook", at: 3 }] }, { ...base, jobDir: join(root, "d"), assets: assetsOf(sfxAsset) }), /sfx #1: at 3 s is past the end of scene hook \(2\.40 s\)/);
  const studio = ".rulesync/skills/video-shorts/assets/studio/src";
  const short = readFileSync(`${studio}/Short.tsx`, "utf8");
  assert.match(short, /<Sequence key=\{`sfx-\$\{index\}`\} from=\{effect\.from\}[^>]*>\s*<Audio src=\{staticFile\(effect\.src\)\} volume=\{effect\.volume\} \/>/);
  assert.match(readFileSync(`${studio}/schema.ts`, "utf8"), /sfx: z\.array\(z\.object\(\{ src: z\.string\(\), from: z\.number\(\)\.int\(\)\.nonnegative\(\), volume: z\.number\(\)\.gt\(0\)\.lte\(1\) \}\)\)/);
  assert.match(readFileSync(`${studio}/Root.tsx`, "utf8"), /sfx: \[\]/);
});

test("a stock clip footage scene gets a source label, no screen disclaimer, and stays non-synthetic", () => {
  const root = tempDir({ "city.mp4": "clip", "lote.mp4": "rec" });
  const profile = { language: "pt-BR", video: { screen_disclaimer: DISCLAIMER } };
  const spec = { id: "v", scenes: [{ id: "rua", kind: "footage", video: "city.mp4" }, { id: "lote", kind: "footage", video: "lote.mp4", label: "Tela real" }, { id: "rua2", kind: "footage", video: "city.mp4", label: "Cena de abertura" }] };
  const cut = () => 4;
  const props = buildProps(spec, { config: profile, root, jobDir: join(root, "a"), jobPublic: "job/v", voice: {}, music: null, assets: assetsOf(clipAsset), cut });
  assert.deepEqual(props.scenes.map((scene) => [scene.id, scene.label, scene.stock ?? false, scene.synthetic ?? false, scene.disclaimer ?? null]), [["rua", "Vídeo: Pixabay", true, false, null], ["lote", "Tela real", false, false, DISCLAIMER], ["rua2", "Cena de abertura", true, false, null]]);
  assert.deepEqual(disclaimerErrors(props, profile), []);
  assert.equal(buildProps(spec, { config: { language: "en" }, root, jobDir: join(root, "b"), jobPublic: "job/v", voice: {}, music: null, assets: assetsOf(clipAsset), cut }).scenes[0].label, "Video: Pixabay");
  assert.equal(buildProps(spec, { config: profile, root, jobDir: join(root, "c"), jobPublic: "job/v", voice: {}, music: null, cut }).scenes[0].disclaimer, DISCLAIMER);
  assert.deepEqual(specErrors(spec, tempDir({ "city.mp4": "other", "lote.mp4": "rec" }), null, { assets: assetsOf(clipAsset) }), [`asset city-clip: city.mp4 does not match the sha256 in the campaign brief (got ${sha("other")}); download it again with drive.mjs download-assets`, `asset city-clip: city.mp4 does not match the sha256 in the campaign brief (got ${sha("other")}); download it again with drive.mjs download-assets`]);
  assert.match(readFileSync(".rulesync/skills/video-shorts/assets/studio/src/Short.tsx", "utf8"), /\(scene\.video && !scene\.stock\)/);
});

test("credits list the music asset, each sound effect, and each stock clip the spec uses", () => {
  const assets = assetsOf(asset(), sfxAsset, clipAsset, asset({ id: "unused", kind: "sfx", file: "unused.wav" }));
  const spec = { id: "v", music: "media/easy-baby.mp3", sfx: [{ file: "a/whoosh.wav", scene: "x" }, { file: "whoosh.wav", scene: "y" }], scenes: [{ id: "x", kind: "footage", video: "city.mp4" }, { id: "y", kind: "footage", video: "lote.mp4" }] };
  assert.deepEqual(specAssets(spec, assets).map((entry) => entry.id), ["easy-baby", "whoosh", "city-clip"]);
  assert.deepEqual(specAssets(spec, null), []);
  assert.equal(credits({ config: { video: { tts: { engine: "azure", voices: ["pt-BR-FranciscaNeural"] } } }, assets, spec }), 'Créditos\nMúsica: "Easy Baby", GreenRocketAudio (Pixabay, Pixabay Content License).\nEfeito sonoro: "Whoosh", Sound Guy (Pixabay, Pixabay Content License).\nVídeo: "City", Film Co (Pixabay, Pixabay Content License).');
  const custom = assetsOf(asset({ credit: "Trilha: Easy Baby (Pixabay)" }));
  assert.equal(credits({ config, voice: false, music: "easy-baby.mp3", assets: custom, lang: "en" }), "Credits\nTrilha: Easy Baby (Pixabay)");
  assert.equal(credits({ config, voice: false, music: "city-sunshine.mp3" }), 'Créditos\nMúsica: "City Sunshine", Kevin MacLeod (FreePD, CC0).');
});

test("render and credits load the profile's campaign_brief when --assets is absent; --assets overrides it", () => {
  const profileText = (params) => `# P\n\n## Parameters\n\n\`\`\`json\n${JSON.stringify(params)}\n\`\`\`\n`;
  const root = tempDir({
    "a/city.mp4": "clip",
    "a/easy-baby.mp3": "music",
    "docs/brief.md": brief([clipAsset, asset()]),
    "docs/tampered.json": JSON.stringify({ version: 1, assets: [{ ...clipAsset, sha256: sha("other") }] }),
    "docs/profile.md": profileText({ language: "pt-BR", campaign_brief: "docs/brief.md", video: { screen_disclaimer: DISCLAIMER, tts: { engine: "azure", voices: ["pt-BR-FranciscaNeural"] } } }),
    "spec.json": JSON.stringify({ id: "v", music: "a/easy-baby.mp3", scenes: [{ id: "rua", kind: "footage", video: "a/city.mp4" }] }),
  });
  const args = ["--spec", join(root, "spec.json"), "--out", "x.mp4", "--profile", join(root, "docs/profile.md")];
  const { spec, config, assets, errors } = loadInputs(args, root);
  assert.deepEqual(errors, []);
  assert.deepEqual(assets.assets.map((entry) => entry.id), ["city-clip", "easy-baby"]);
  const props = buildProps(spec, { config, root, jobDir: join(root, "job"), jobPublic: "job/v", voice: {}, music: null, assets, cut: () => 4 });
  assert.deepEqual([props.scenes[0].stock, props.scenes[0].disclaimer, props.scenes[0].label], [true, undefined, "Vídeo: Pixabay"]);
  assert.deepEqual(loadInputs([...args, "--assets", "docs/tampered.json"], root).errors, [`asset city-clip: a/city.mp4 does not match the sha256 in the campaign brief (got ${sha("clip")}); download it again with drive.mjs download-assets`]);
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const out = { lines: [], write(text) { this.lines.push(text); } };
    assert.equal(creditsMain(["--profile", "docs/profile.md", "--spec", "spec.json"], { out }), 0);
    assert.equal(out.lines.join(""), 'Créditos\nMúsica: "Easy Baby", GreenRocketAudio (Pixabay, Pixabay Content License).\nVídeo: "City", Film Co (Pixabay, Pixabay Content License).\n');
    out.lines = [];
    assert.equal(creditsMain(["--profile", "docs/profile.md", "--spec", "spec.json", "--no-music"], { out }), 0);
    assert.equal(out.lines.join(""), 'Créditos\nVídeo: "City", Film Co (Pixabay, Pixabay Content License).\n');
  } finally {
    process.chdir(cwd);
  }
});

const cta = { id: "cta", kind: "cta", title: "Teste grátis", button: "Criar conta", url: "example.com", voice: "Crie sua conta em example ponto com." };

test("the hook shows a real screen with its title over it, gets the disclaimer, and a text-only hook warns", () => {
  const root = tempDir({ "shot.png": png(1440, 1037) });
  const hook = { id: "hook", kind: "hook", title: "A nota do mês já saiu", image: "shot.png", focus: { x: 0, y: 0, w: 700, h: 504 }, voice: "A nota do mês já saiu." };
  const spec = { id: "v", scenes: [hook, cta] };
  assert.deepEqual(specErrors(spec, root, screenProfile), []);
  assert.deepEqual(specWarnings(spec), []);
  assert.deepEqual(specErrors({ id: "v", scenes: [{ ...hook, focus: { x: 1000, y: 0, w: 700, h: 504 } }, cta] }, root), ["scene hook: focus box goes past the image (1440x1037)"]);
  assert.deepEqual(specErrors({ id: "v", scenes: [{ ...hook, video: "shot.png" }, cta] }, root), ["scene hook: a hook shows an image or a video, not both"]);
  assert.deepEqual(specErrors({ id: "v", scenes: [{ id: "s", kind: "statement", title: "t", image: "shot.png" }] }, root), ["scene s: image is for screen and hook scenes"]);
  const props = buildProps(spec, { config: screenProfile, root, jobDir: join(root, "job"), jobPublic: "job/v", voice: {}, music: null });
  assert.equal(props.scenes[0].disclaimer, DISCLAIMER);
  assert.equal(props.scenes[0].image, "job/v/0-shot.png");
  assert.deepEqual(disclaimerErrors(props, screenProfile), []);
  assert.deepEqual(specWarnings({ id: "v", scenes: [{ id: "hook", kind: "hook", title: "Todo mês?" }, cta] }), ["scene hook: the hook shows only text; show a real screen or result in the first 2 s (hook image or video, with the title over it)"]);
  assert.deepEqual(sceneFrames({ scenes: [{ ...props.scenes[0], durationInFrames: 72 }] }), [{ id: "hook", kind: "hook", first: 0.6, last: 2.333 }]);
});

test("callouts and cursors point at a field of the screenshot that stays in view once the camera settles", () => {
  const root = tempDir({ "shot.png": png(1440, 1037) });
  const screen = (extra) => ({ id: "tela", kind: "screen", image: "shot.png", focus: { x: 0, y: 0, w: 700, h: 504 }, ...extra });
  assert.deepEqual(specErrors({ id: "v", scenes: [screen({ callout: { x: 100, y: 200, w: 300, h: 60, label: "Valor do contrato" }, cursor: { x: 250, y: 230, click: true } })] }, root), []);
  assert.deepEqual(specErrors({ id: "v", scenes: [screen({ callout: { x: 900, y: 200, w: 300, h: 60 } })] }, root), ["scene tela: callout 300x60 at 900,200 is not inside the view the camera settles on (0,0 700x504); move pan_to or focus so the highlighted field shows whole"]);
  assert.deepEqual(specErrors({ id: "v", scenes: [screen({ pan_to: { x: 700, y: 0, w: 700, h: 504 }, callout: { x: 900, y: 200, w: 300, h: 60 }, cursor: { x: 100, y: 100 } })] }, root), ["scene tela: cursor point 100,100 is not inside the view the camera settles on"]);
  assert.deepEqual(specErrors({ id: "v", scenes: [screen({ callout: { x: 1, y: 1, w: 0, h: 5 }, cursor: { x: 1, y: 1, click: "yes" } })] }, root), ["scene tela: callout must be {x, y, w, h, label} in image pixels", "scene tela: cursor must be {x, y, click} in image pixels"]);
  assert.deepEqual(specErrors({ id: "v", scenes: [{ id: "st", kind: "statement", title: "t", callout: { x: 0, y: 0, w: 1, h: 1 } }] }, root), ["scene st: callout and cursor point at a screenshot and need an image"]);
  const props = buildProps({ id: "v", scenes: [screen({ callout: { x: 100, y: 200, w: 300, h: 60, label: "Valor" }, cursor: { x: 250, y: 230, click: true } })] }, { config: null, root, jobDir: join(root, "job"), jobPublic: "job/v", voice: {}, music: null });
  assert.deepEqual([props.scenes[0].callout, props.scenes[0].cursor], [{ x: 100, y: 200, w: 300, h: 60, label: "Valor" }, { x: 250, y: 230, click: true }]);
});

test("the CTA needs a button label and the domain of the item's link, with an optional QR file", () => {
  const root = tempDir({ "qr.png": png(300, 300) });
  const profile = { site_domains: ["example.com"] };
  assert.deepEqual(specErrors({ id: "v", scenes: [cta] }, root, profile), []);
  assert.deepEqual(specErrors({ id: "v", scenes: [{ ...cta, url: "https://www.example.com/teste?x=1", qr: "qr.png" }] }, root, profile), []);
  assert.deepEqual(specErrors({ id: "v", scenes: [{ id: "cta", kind: "cta", title: "Teste" }] }, root, profile), ["scene cta: cta needs a button (the call to action label drawn as the primary button)", "scene cta: cta needs a url (the domain shown under the button)"]);
  assert.deepEqual(specErrors({ id: "v", scenes: [{ ...cta, url: "other.com", qr: "missing.png" }] }, root, profile), ["scene cta: cta url other.com is not on the profile's site_domains (example.com); show the domain the item's link goes to", "scene cta: qr file not found: missing.png (a QR image of the item's link the project generates)"]);
  assert.deepEqual(["https://www.example.com/a", "app.example.com", "EXAMPLE.com#x"].map(urlHost), ["example.com", "app.example.com", "example.com"]);
  const props = buildProps({ id: "v", scenes: [{ ...cta, qr: "qr.png" }] }, { config: null, root, jobDir: join(root, "job"), jobPublic: "job/v", voice: {}, music: null });
  assert.deepEqual([props.scenes[0].button, props.scenes[0].url, props.scenes[0].qr], ["Criar conta", "example.com", "job/v/0-qr.png"]);
});

test("the studio burns captions into every spoken scene, hook and CTA included, and keeps labels quiet", () => {
  const studio = ".rulesync/skills/video-shorts/assets/studio/src";
  const short = readFileSync(`${studio}/Short.tsx`, "utf8");
  assert.match(short, /\{scene\.caption && <Captions /);
  assert.doesNotMatch(short, /scene\.kind !== "hook" && scene\.kind !== "cta" && scene\.caption/);
  assert.match(short, /fontSize: L\.disclaimer\.fontSize, lineHeight: 1\.2, fontWeight: 400/);
  assert.match(short, /hook: \{ fontSize: 108, titleSize: 84, box: \{ top: 250, bottom: 620, left: 80, right: 80 \} \}/, "the portrait hook title ends above the captions at y 1330");
  assert.match(short, /cta: \{ box: \{ top: 100, bottom: 100, left: 100, right: 820 \}, gap: 28, qr: 180 \}/, "the landscape CTA stays left of the caption column");
  const schema = readFileSync(`${studio}/schema.ts`, "utf8");
  for (const field of ["button: z.string().optional()", "qr: z.string().optional()", "callout: callout.optional()", "cursor: cursor.optional()"]) assert.ok(schema.includes(field), field);
});

test("with a profile screens list, the hook shows a hero screen and every screenshot is listed", () => {
  const root = tempDir({ "docs/form.png": png(1000, 720), "docs/dialog.png": png(1000, 720) });
  const profile = { screens: [{ id: "form", path: "docs/form.png", role: "hero", kind: "form", shows: "filled form" }, { id: "dialog", path: "docs/dialog.png", role: "step", kind: "dialog", shows: "confirmation" }] };
  const spec = (hookImage, stepImage) => ({ id: "v", scenes: [{ id: "hook", kind: "hook", title: "A nota saiu", image: hookImage }, { id: "passo", kind: "screen", image: stepImage }, cta] });
  assert.deepEqual(specErrors(spec("docs/form.png", "docs/dialog.png"), root, profile), []);
  assert.deepEqual(specErrors(spec("docs/dialog.png", "docs/form.png"), root, profile), ["scene hook: docs/dialog.png is screen dialog (role step, dialog); the main image of a card, cover, or hook must be a hero screen that shows the mechanism's data"]);
  assert.deepEqual(specErrors(spec("docs/form.png", "shot.png"), tempDir({ "docs/form.png": png(1000, 720), "shot.png": png(1000, 720) }), profile), ["scene passo: shot.png is not in the profile's screens list; use a listed screen that shows the mechanism's data"]);
  assert.deepEqual(specErrors(spec("docs/form.png", "docs/dialog.png"), root, null), [], "without a list a step may show a dialog");
  assert.deepEqual(specErrors(spec("docs/dialog.png", "docs/form.png"), root, null), ["scene hook: docs/dialog.png is named like a transient capture (dialog, toast, menu, lone button) and the profile lists no screens with roles; use a screen that shows the mechanism's data, or list this one in screens as role step"]);
});

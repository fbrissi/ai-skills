import { loadFont } from "@remotion/fonts";
import { Audio, Video } from "@remotion/media";
import { createContext, useContext } from "react";
import { AbsoluteFill, Easing, Img, Sequence, Series, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { Brand, Palette, SceneProps, ShortProps, TextBox } from "./schema";
import { Kinetic, Magnified, StoryScene, ToneBackground } from "./Story";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) } as const;

type Layout = {
    width: number;
    side: number;
    logo: { y: number; height: number; left: number | null };
    headline: { y: number; left: number; right: number; fontSize: number; align: "center" | "left" };
    screen: { y: number; left: number | null; width: number; maxHeight: number };
    disclaimer: { gap: number; fontSize: number };
    caption: { y: number; left: number; right: number; fontSize: number; align: "center" | "left" };
    footnote: { y: number; left: number; width: number; fontSize: number };
    hook: { fontSize: number; titleSize: number; box: Box };
    statement: { y: number };
    cta: { box: Box; gap: number; qr: number };
};

// Where full-scene text sits (hook without a screen, CTA): clear of the captions, which every spoken scene shows.
type Box = { top: number; bottom: number; left: number; right: number };

// 1080x1920 (Shorts, Reels). Keep text out of the top 250 px and bottom 400 px, where Shorts and Reels draw their UI.
const PORTRAIT: Layout = {
    width: 1080,
    side: 80,
    logo: { y: 130, height: 52, left: null },
    headline: { y: 260, left: 80, right: 80, fontSize: 72, align: "center" },
    screen: { y: 560, left: null, width: 1000, maxHeight: 720 },
    disclaimer: { gap: 12, fontSize: 24 },
    caption: { y: 1330, left: 80, right: 80, fontSize: 50, align: "center" },
    footnote: { y: 1490, left: 0, width: 1080, fontSize: 26 },
    hook: { fontSize: 108, titleSize: 84, box: { top: 250, bottom: 620, left: 80, right: 80 } },
    statement: { y: 420 },
    cta: { box: { top: 250, bottom: 620, left: 80, right: 80 }, gap: 40, qr: 220 },
};

// 1920x1080 (long-form YouTube): the screen on the left, headline and captions in the right column. The screen window
// keeps the 1000x720 frame of the portrait layout, so camera boxes and crops work the same in both.
const LANDSCAPE: Layout = {
    width: 1920,
    side: 100,
    logo: { y: 110, height: 52, left: 1180 },
    headline: { y: 230, left: 1180, right: 100, fontSize: 60, align: "left" },
    screen: { y: 180, left: 100, width: 1000, maxHeight: 720 },
    disclaimer: { gap: 12, fontSize: 24 },
    caption: { y: 640, left: 1180, right: 100, fontSize: 44, align: "left" },
    footnote: { y: 1000, left: 100, width: 1000, fontSize: 22 },
    hook: { fontSize: 100, titleSize: 68, box: { top: 100, bottom: 100, left: 100, right: 820 } },
    statement: { y: 300 },
    cta: { box: { top: 100, bottom: 100, left: 100, right: 820 }, gap: 28, qr: 180 },
};

const LayoutContext = createContext<Layout>(PORTRAIT);
const useLayout = () => useContext(LayoutContext);

const DUCK_RAMP_FRAMES = 8;
const MAX_WORDS = 7;

/** Music bed at volume.bed between lines (default 0.18), ducked to volume.ducked under the voice (default 0.07), with short ramps and a fade in and out. */
const Music = ({ src, scenes, volume }: { src: string; scenes: SceneProps[]; volume: ShortProps["musicVolume"] }) => {
    const { durationInFrames, fps } = useVideoConfig();
    const voice: Array<[number, number]> = [];
    let offset = 0;
    for (const scene of scenes) {
        if (scene.voiceFile) voice.push([offset + scene.voiceFrom, offset + scene.voiceFrom + scene.voiceFrames]);
        offset += scene.durationInFrames;
    }
    const level = (frame: number) => {
        const distance = Math.min(...voice.map(([start, end]) => (frame < start ? start - frame : frame > end ? frame - end : 0)), DUCK_RAMP_FRAMES);
        return interpolate(distance, [0, DUCK_RAMP_FRAMES], [volume.ducked, volume.bed]);
    };
    const fade = (frame: number) => interpolate(frame, [0, fps * 0.6, durationInFrames - fps * 1.5, durationInFrames - 1], [0, 1, 1, 0], clamp);
    return <Audio src={staticFile(src)} volume={(frame) => level(frame) * fade(frame)} />;
};

/** Same as keepCompounds in story-visuals.mjs: "NFS-e" and "e-mail" stay on one line. */
const keepCompounds = (text: string) => text.replace(/(?<=\p{L})-(?=\p{L}{1,2}(?!\p{L}))|(?<=(?<!\p{L})\p{L}{1,2})-(?=\p{L})/gu, "-\u2060");

/** Splits a line into short caption chunks, breaking first at punctuation that ends a word, never inside "example.com". */
export function chunkCaption(text: string): string[] {
    const phrases = text.split(/(?<=[,.;:?!])\s+/).map((phrase) => phrase.trim()).filter(Boolean);
    const chunks: string[] = [];
    for (const phrase of phrases) {
        const words = phrase.split(/\s+/);
        const size = Math.ceil(words.length / Math.ceil(words.length / MAX_WORDS));
        for (let index = 0; index < words.length; index += size) chunks.push(words.slice(index, index + size).join(" "));
    }
    return chunks;
}

const Captions = ({ text, from, frames, brand, area, line }: { text: string; from: number; frames: number; brand: Brand; area?: TextBox; line?: string }) => {
    const frame = useCurrentFrame();
    const { caption, width } = useLayout();
    const L = { caption: area ? { y: area.y, left: area.x, right: width - area.x - area.w, fontSize: area.fontSize ?? caption.fontSize, align: area.align } : caption };
    const chunks = chunkCaption(text);
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0) || 1;
    const spans = chunks.reduce<{ chunk: string; start: number; end: number }[]>((acc, chunk) => {
        const start = acc.length ? acc[acc.length - 1].end : from;
        return [...acc, { chunk, start, end: start + Math.max(8, Math.round((chunk.length / total) * frames)) }];
    }, []);
    const last = spans[spans.length - 1];
    const active = spans.find((span) => frame >= span.start && frame < span.end) ?? (frame >= (last?.end ?? 0) ? last : spans[0]);
    if (!active || frame < from - 3) return null;
    const local = frame - active.start;
    return (
        <div style={{ position: "absolute", left: L.caption.left, right: L.caption.right, top: L.caption.y, display: "flex", justifyContent: L.caption.align === "left" ? "flex-start" : "center" }}>
            <span
                style={{
                    fontSize: L.caption.fontSize,
                    fontWeight: 700,
                    lineHeight: 1.25,
                    textAlign: L.caption.align,
                    color: brand.colors.on_primary,
                    backgroundColor: brand.colors.ink,
                    padding: "0.18em 0.5em",
                    borderRadius: 14,
                    ...(line ? { boxShadow: `0 0 0 2px ${line}` } : {}),
                    boxDecorationBreak: "clone",
                    WebkitBoxDecorationBreak: "clone",
                    opacity: interpolate(local, [0, 4], [0.4, 1], clamp),
                    translate: `0 ${interpolate(local, [0, 5], [8, 0], clamp)}px`,
                }}
            >
                {keepCompounds(active.chunk)}
            </span>
        </div>
    );
};

const Logo = ({ brand }: { brand: Brand }) => {
    const L = useLayout();
    const { y: top, height, left } = L.logo;
    if (!brand.logo) return null;
    return <Img src={staticFile(brand.logo)} style={{ position: "absolute", top: top - height / 2, height, ...(left === null ? { left: "50%", translate: "-50% 0" } : { left }) }} />;
};

/** The title with its highlight (last occurrence) in the accent color. */
const Highlighted = ({ text, highlight, color }: { text: string; highlight?: string; color: string }) => {
    const at = highlight ? text.lastIndexOf(highlight) : -1;
    return (
        <>
            {keepCompounds(at >= 0 ? text.slice(0, at) : text)}
            {at >= 0 && <span style={{ color }}>{keepCompounds(text.slice(at))}</span>}
        </>
    );
};

const Headline = ({ text, highlight, fontSize, brand }: { text: string; highlight?: string; fontSize?: number; brand: Brand }) => {
    const frame = useCurrentFrame();
    const L = useLayout();
    return (
        <div
            style={{
                position: "absolute",
                left: L.headline.left,
                right: L.headline.right,
                top: L.headline.y,
                fontSize: fontSize ?? L.headline.fontSize,
                fontWeight: 800,
                lineHeight: 1.08,
                letterSpacing: "-0.02em",
                textAlign: L.headline.align,
                textWrap: "balance",
                color: brand.colors.ink,
                opacity: interpolate(frame, [0, 12], [0, 1], ease),
                translate: `0 ${interpolate(frame, [0, 14], [24, 0], ease)}px`,
            }}
        >
            <Highlighted text={text} highlight={highlight} color={brand.colors.primary} />
        </div>
    );
};

/** The brand with the colors of a scene's tone, for the text drawn straight on the background. */
const tonedBrand = (brand: Brand, palette?: Palette): Brand =>
    palette ? { ...brand, colors: { ...brand.colors, background: palette.background, ink: palette.text, muted: palette.muted, primary: palette.button, on_primary: palette.on_button, accent: palette.highlight } } : brand;

/** The headline over a screen: words landing one by one at the tone's pace when the scene has a tone. */
const SceneHeadline = ({ scene, text, fontSize, brand }: { scene: SceneProps; text: string; fontSize?: number; brand: Brand }) =>
    scene.palette && scene.layout ? <Kinetic text={text} highlight={scene.highlight} area={scene.layout.headline} palette={scene.palette} start={-8} /> : <Headline text={text} highlight={scene.kind === "hook" ? scene.highlight : undefined} fontSize={fontSize} brand={brand} />;

/** Window around a real product screen or recording, with its source label and the profile's required disclaimer under it. */
const ScreenFrame = ({ aspect, label, disclaimer, brand, early, children }: { aspect: number; label?: string; disclaimer?: string; brand: Brand; early?: boolean; children: React.ReactNode }) => {
    const frame = useCurrentFrame() + (early ? 9 : 0);
    const L = useLayout();
    const width = Math.min(L.screen.width, L.screen.maxHeight * aspect);
    const height = width / aspect;
    const left = L.screen.left === null ? (L.width - width) / 2 : L.screen.left + (L.screen.width - width) / 2;
    return (
        <div style={{ position: "absolute", left, top: L.screen.y + (L.screen.maxHeight - height) / 2, width, opacity: interpolate(frame, [2, 14], [0, 1], ease), scale: interpolate(frame, [2, 18], [0.96, 1], ease) }}>
            {label && (
                <div style={{ position: "absolute", top: -50, left: 0, display: "flex", alignItems: "center", gap: 10, fontSize: 24, fontWeight: 700, color: brand.colors.accent }}>
                    <span style={{ width: 14, height: 14, borderRadius: 999, backgroundColor: brand.colors.accent }} />
                    {label}
                </div>
            )}
            <div style={{ position: "relative", width, height, overflow: "hidden", borderRadius: 22, backgroundColor: "#fff", boxShadow: "0 30px 70px rgba(0,0,0,0.18)" }}>{children}</div>
            {disclaimer && (
                <div style={{ position: "absolute", top: height + L.disclaimer.gap, left: 0, right: 0, textAlign: "center", fontSize: L.disclaimer.fontSize, lineHeight: 1.2, fontWeight: 400, color: brand.colors.ink }}>{disclaimer}</div>
            )}
        </div>
    );
};

type Camera = { scale: number; x: number; y: number };

/** A box over the field the scene talks about, the rest of the screen dimmed, with its label; it follows the camera. */
const Callout = ({ callout, camera, frameWidth, dim, brand }: { callout: NonNullable<SceneProps["callout"]>; camera: Camera; frameWidth: number; dim: number; brand: Brand }) => {
    const frame = useCurrentFrame();
    const { durationInFrames } = useVideoConfig();
    const start = Math.round(durationInFrames * 0.3);
    const shown = interpolate(frame, [start, start + 10], [0, 1], ease);
    const top = camera.y + callout.y * camera.scale;
    // On the right half the label ends at the box, so the window never cuts it.
    const end = camera.x + (callout.x + callout.w / 2) * camera.scale > frameWidth / 2;
    return (
        <div
            style={{
                position: "absolute",
                left: camera.x + callout.x * camera.scale,
                top,
                width: callout.w * camera.scale,
                height: callout.h * camera.scale,
                border: `6px solid ${brand.colors.accent}`,
                borderRadius: 14,
                boxShadow: `0 0 0 2400px rgba(0,0,0,${dim * shown})`,
                opacity: shown,
                scale: interpolate(shown, [0, 1], [1.08, 1]),
            }}
        >
            {callout.label && (
                <div style={{ position: "absolute", ...(end ? { right: -6 } : { left: -6 }), ...(top > 70 ? { bottom: "calc(100% + 10px)" } : { top: "calc(100% + 10px)" }), backgroundColor: brand.colors.accent, color: "#fff", borderRadius: 999, padding: "6px 18px", fontSize: 26, fontWeight: 700, whiteSpace: "nowrap" }}>
                    {callout.label}
                </div>
            )}
        </div>
    );
};

/** A pointer that moves from the lower right to the target and clicks it when cursor.click is set; it follows the camera. */
const Cursor = ({ cursor, camera, frameWidth, frameHeight, brand }: { cursor: NonNullable<SceneProps["cursor"]>; camera: Camera; frameWidth: number; frameHeight: number; brand: Brand }) => {
    const frame = useCurrentFrame();
    const { durationInFrames } = useVideoConfig();
    const [from, to] = [Math.round(durationInFrames * 0.2), Math.round(durationInFrames * 0.5)];
    const move = interpolate(frame, [from, to], [0, 1], { ...clamp, easing: Easing.bezier(0.45, 0, 0.2, 1) });
    const target = { x: camera.x + cursor.x * camera.scale, y: camera.y + cursor.y * camera.scale };
    const origin = { x: frameWidth * 0.9, y: frameHeight * 0.92 };
    const x = origin.x + (target.x - origin.x) * move;
    const y = origin.y + (target.y - origin.y) * move;
    const ripple = cursor.click ? interpolate(frame, [to + 2, to + 18], [0, 1], clamp) : 0;
    const pressed = cursor.click ? interpolate(frame, [to, to + 3, to + 7], [1, 0.86, 1], clamp) : 1;
    return (
        <>
            {ripple > 0 && ripple < 1 && <div style={{ position: "absolute", left: target.x - 14 - 40 * ripple, top: target.y - 14 - 40 * ripple, width: 28 + 80 * ripple, height: 28 + 80 * ripple, borderRadius: 999, border: `5px solid ${brand.colors.accent}`, opacity: 1 - ripple }} />}
            <svg width={46} height={46} viewBox="0 0 24 24" style={{ position: "absolute", left: x - 6, top: y - 3, scale: pressed, opacity: interpolate(frame, [from - 6, from], [0, 1], clamp), filter: "drop-shadow(0 4px 8px rgba(0,0,0,.35))" }}>
                <path d="M5 2.5l13.5 12.2-6.2.6 3.6 7.1-2.9 1.4-3.5-7.2-4.5 4.3z" fill="#fff" stroke={brand.colors.ink} strokeWidth={1.4} strokeLinejoin="round" />
            </svg>
        </>
    );
};

/** Pans and zooms from the focus box to panTo (both in image pixels), never showing past the image edges. */
const ScreenImage = ({ scene, frameWidth, frameHeight, brand }: { scene: SceneProps; frameWidth: number; frameHeight: number; brand: Brand }) => {
    const frame = useCurrentFrame();
    const { durationInFrames } = useVideoConfig();
    const w = scene.imageWidth ?? frameWidth;
    const h = scene.imageHeight ?? frameHeight;
    const camera = (focus: { x: number; y: number; w: number; h: number }) => {
        const cover = Math.max(frameWidth / w, frameHeight / h);
        const scale = Math.max(cover, Math.min(frameWidth / focus.w, frameHeight / focus.h, Math.max(cover * 2.4, 1.25)));
        const x = Math.min(0, Math.max(frameWidth - w * scale, frameWidth / 2 - (focus.x + focus.w / 2) * scale));
        const y = Math.min(0, Math.max(frameHeight - h * scale, frameHeight / 2 - (focus.y + focus.h / 2) * scale));
        return { scale, x, y };
    };
    const start = camera(scene.focus ?? { x: 0, y: 0, w, h });
    const end = scene.panTo ? camera(scene.panTo) : start;
    const t = interpolate(frame, [durationInFrames * 0.25, durationInFrames * 0.85], [0, 1], { ...clamp, easing: Easing.bezier(0.45, 0, 0.2, 1) });
    const mix = (a: number, b: number) => a + (b - a) * t;
    const now: Camera = { scale: mix(start.scale, end.scale), x: mix(start.x, end.x), y: mix(start.y, end.y) };
    return (
        <>
            <Img src={staticFile(scene.image!)} style={{ position: "absolute", left: now.x, top: now.y, width: w * now.scale, height: h * now.scale }} />
            {scene.magnify && <Magnified scene={scene} palette={scene.palette} brand={brand} />}
            {scene.callout && <Callout callout={scene.callout} camera={now} frameWidth={frameWidth} dim={scene.calloutDim ?? 0.3} brand={brand} />}
            {scene.cursor && <Cursor cursor={scene.cursor} camera={now} frameWidth={frameWidth} frameHeight={frameHeight} brand={brand} />}
        </>
    );
};

/** The real screen or recording of a screen, hook, or footage scene, in its window. */
const Screen = ({ scene, brand }: { scene: SceneProps; brand: Brand }) => {
    const L = useLayout();
    const aspect = 1000 / 720;
    const width = Math.min(L.screen.width, L.screen.maxHeight * aspect);
    return (
        <ScreenFrame aspect={aspect} label={scene.label} disclaimer={scene.disclaimer} brand={tonedBrand(brand, scene.palette)} early={Boolean(scene.palette)}>
            {scene.image ? (
                <ScreenImage scene={scene} frameWidth={width} frameHeight={width / aspect} brand={brand} />
            ) : (
                <Video src={staticFile(scene.video!)} muted playbackRate={scene.playbackRate ?? 1} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            )}
        </ScreenFrame>
    );
};

const ARROW = (
    <svg width="0.9em" height="0.9em" viewBox="0 0 24 24" aria-hidden="true" style={{ flex: "none" }}>
        <path d="M4 12h15M13 5.5l6.5 6.5-6.5 6.5" fill="none" stroke="currentColor" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
);

const SceneView = ({ scene, brand }: { scene: SceneProps; brand: Brand }) => {
    const frame = useCurrentFrame() + (scene.palette && scene.kind === "statement" ? 9 : 0);
    const L = useLayout();
    const c = tonedBrand(brand, scene.palette).colors;
    if (scene.kinetic || scene.kind === "pain" || scene.kind === "turn" || scene.kind === "offer") return <StoryScene scene={scene} brand={brand} arrow={ARROW} />;
    if (scene.kind === "hook" && (scene.image || scene.video)) {
        // A real screen or result from the first frames, with the hook's title over it.
        return (
            <>
                <SceneHeadline scene={scene} text={scene.title ?? ""} fontSize={L.hook.titleSize} brand={brand} />
                <Screen scene={scene} brand={brand} />
            </>
        );
    }
    if (scene.kind === "hook") {
        const box = L.hook.box;
        return (
            <AbsoluteFill style={{ backgroundColor: c.ink }}>
                <div style={{ position: "absolute", ...box, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <div style={{ fontSize: L.hook.fontSize, fontWeight: 800, lineHeight: 1.06, letterSpacing: "-0.025em", color: c.on_primary, textAlign: "center", textWrap: "balance", scale: interpolate(frame, [0, 10], [1.06, 1], ease) }}>
                        <Highlighted text={scene.title ?? ""} highlight={scene.highlight} color={c.accent} />
                    </div>
                </div>
            </AbsoluteFill>
        );
    }
    if ((scene.kind === "screen" && scene.image) || (scene.kind === "footage" && scene.video)) {
        return (
            <>
                {scene.headline && <SceneHeadline scene={scene} text={scene.headline} brand={brand} />}
                <Screen scene={scene} brand={brand} />
            </>
        );
    }
    if (scene.kind === "statement") {
        return (
            <div style={{ position: "absolute", left: L.side, right: L.side, top: L.statement.y, display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 36 }}>
                <div style={{ width: 120, height: 12, borderRadius: 999, backgroundColor: c.accent, scale: `${interpolate(frame, [0, 14], [0, 1], ease)} 1` }} />
                <div style={{ fontSize: 92, fontWeight: 800, lineHeight: 1.08, letterSpacing: "-0.02em", textWrap: "balance", color: c.ink, opacity: interpolate(frame, [4, 16], [0, 1], ease) }}>{scene.title}</div>
                {scene.body && <div style={{ fontSize: 46, lineHeight: 1.3, color: c.muted, textWrap: "balance", opacity: interpolate(frame, [10, 22], [0, 1], ease) }}>{scene.body}</div>}
            </div>
        );
    }
    if (scene.kind === "cta") {
        // Button label as the primary button, the domain the link goes to under it, and an optional QR of the link.
        const appear = (start: number) => ({ opacity: interpolate(frame, [start, start + 12], [0, 1], ease), translate: `0 ${interpolate(frame, [start, start + 14], [26, 0], ease)}px` });
        return (
            <div style={{ position: "absolute", ...L.cta.box, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: L.cta.gap, textAlign: "center" }}>
                {brand.logo && <Img src={staticFile(brand.logo)} style={{ height: 100, ...appear(0) }} />}
                {scene.title && <div style={{ fontSize: 80, fontWeight: 800, lineHeight: 1.1, letterSpacing: "-0.02em", color: c.ink, textWrap: "balance", ...appear(6) }}>{scene.title}</div>}
                {scene.body && <div style={{ fontSize: 42, fontWeight: 600, color: c.muted, textWrap: "balance", ...appear(10) }}>{scene.body}</div>}
                {scene.button && (
                    <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "26px 54px", borderRadius: 999, backgroundColor: c.primary, color: c.on_primary, fontSize: 52, fontWeight: 800, boxShadow: "0 16px 40px rgba(0,0,0,0.18)", ...appear(14) }}>
                        {scene.button}
                        {ARROW}
                    </div>
                )}
                {scene.url && <div style={{ fontSize: 46, fontWeight: 700, color: c.ink, ...appear(18) }}>{scene.url}</div>}
                {scene.qr && <Img src={staticFile(scene.qr)} style={{ width: L.cta.qr, height: L.cta.qr, padding: 14, borderRadius: 16, backgroundColor: "#fff", boxShadow: "0 10px 30px rgba(0,0,0,0.12)", ...appear(22) }} />}
            </div>
        );
    }
    return null;
};

const loadedFonts = new Set<string>();

export const Short = ({ brand, music, musicVolume, sfx, footnote, scenes, format }: ShortProps) => {
    const L = format === "landscape" ? LANDSCAPE : PORTRAIT;
    if (brand.fontFile && !loadedFonts.has(brand.fontFile)) {
        loadedFonts.add(brand.fontFile);
        loadFont({ family: brand.fontFamily, url: staticFile(brand.fontFile), weight: "100 900" }).catch(() => undefined);
    }
    return (
        <LayoutContext.Provider value={L}>
        <AbsoluteFill style={{ backgroundColor: brand.colors.background, fontFamily: `"${brand.fontFamily}", system-ui, sans-serif`, color: brand.colors.ink }}>
            {music && <Music src={music} scenes={scenes} volume={musicVolume} />}
            {sfx.map((effect, index) => (
                <Sequence key={`sfx-${index}`} from={effect.from} name={`sfx ${index + 1}`}>
                    <Audio src={staticFile(effect.src)} volume={effect.volume} />
                </Sequence>
            ))}
            <Series>
                {scenes.map((scene) => (
                    <Series.Sequence key={scene.id} name={scene.id} durationInFrames={scene.durationInFrames}>
                        <AbsoluteFill>
                            {scene.palette && <ToneBackground palette={scene.palette} />}
                            <SceneView scene={scene} brand={brand} />
                            {!["hook", "cta", "pain", "turn", "offer"].includes(scene.kind) && scene.tone !== "problem" && <Logo brand={brand} />}
                            {footnote && (scene.kind === "screen" || ((scene.kind === "footage" || scene.kind === "hook") && (scene.image || (scene.video && !scene.stock)))) && (
                                <div style={{ position: "absolute", top: L.footnote.y, left: L.footnote.left, width: L.footnote.width, textAlign: "center", fontSize: L.footnote.fontSize, color: scene.palette?.muted ?? brand.colors.muted, fontWeight: 500 }}>{footnote}</div>
                            )}
                            {scene.caption && <Captions text={scene.caption} from={scene.voiceFrom} frames={scene.voiceFrames} brand={scene.palette ? { ...brand, colors: { ...brand.colors, ink: scene.palette.caption, on_primary: scene.palette.on_caption } } : brand} area={scene.layout?.caption} line={scene.palette?.tone === "problem" ? scene.palette.caption_line : undefined} />}
                            {scene.voiceFile && (
                                <Sequence from={scene.voiceFrom} name={`voice ${scene.id}`}>
                                    <Audio src={staticFile(scene.voiceFile)} />
                                </Sequence>
                            )}
                        </AbsoluteFill>
                    </Series.Sequence>
                ))}
            </Series>
        </AbsoluteFill>
        </LayoutContext.Provider>
    );
};

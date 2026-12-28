import { useEffect, useRef, useState } from "react";
import { AbsoluteFill, Easing, Img, cancelRender, continueRender, delayRender, interpolate, random, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { Brand, Palette, SceneProps, TextBox } from "./schema";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const out = { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) } as const;

const backdrop = (palette: Palette) => `radial-gradient(120% 75% at 50% 78%, ${palette.glow} 0%, ${palette.background} 70%)`;

/** The background of a toned scene. */
export const ToneBackground = ({ palette }: { palette: Palette }) => <AbsoluteFill style={{ background: backdrop(palette) }} />;

const useSpring = (palette: Palette) => {
    const frame = useCurrentFrame();
    const { fps } = useVideoConfig();
    return (start: number) => spring({ frame: frame - start, fps, config: { damping: palette.pace.damping, stiffness: palette.pace.stiffness } });
};

/** Stops the render when text laid out by the browser is larger than the box story-scenes.mjs estimated for it. */
const useFits = (what: string) => {
    const ref = useRef<HTMLDivElement>(null);
    const [handle] = useState(() => delayRender(`measure ${what}`));
    useEffect(() => {
        document.fonts.ready.then(() => {
            const host = ref.current;
            const parts = host ? [...host.querySelectorAll<HTMLElement>("[data-fit]")] : [];
            const over = host && parts.some((part) => part.offsetTop + part.offsetHeight > host.clientHeight + 4 || part.offsetLeft + part.offsetWidth > host.clientWidth + 4 || part.offsetLeft < -4 || part.offsetTop < -4);
            if (over) cancelRender(new Error(`${what}: the text is wider in this font than its area; shorten it`));
            continueRender(handle);
        });
    }, [handle, what]);
    return ref;
};

/** Words that land one after the other; the last occurrence of `highlight` takes the highlight color. */
export const Kinetic = ({ text, highlight, area, palette, start = -3 }: { text: string; highlight?: string; area: TextBox; palette: Palette; start?: number }) => {
    const at = useSpring(palette);
    const ref = useFits(`title "${text}"`);
    const size = area.fontSize ?? 72;
    const from = highlight ? text.replaceAll("\u00a0", " ").lastIndexOf(highlight) : -1;
    const words = [...text.matchAll(/[^ ]+/g)].map((match) => ({ word: match[0], hot: from >= 0 && match.index + match[0].length > from && match.index < from + (highlight?.length ?? 0) }));
    return (
        <div ref={ref} style={{ position: "absolute", left: area.x, top: area.y, width: area.w, height: area.h, display: "flex", flexWrap: "wrap", alignContent: "center", justifyContent: area.align === "left" ? "flex-start" : "center", columnGap: size * 0.26, fontSize: size, fontWeight: 850, lineHeight: 1.12, letterSpacing: "-0.03em", color: palette.text }}>
            {words.map(({ word, hot }, index) => {
                const shown = at(start + index * palette.pace.step);
                return (
                    <span key={index} data-fit="" style={{ display: "inline-block", opacity: Math.min(1, shown * 1.4), transform: `translateY(${(1 - shown) * size * 0.4}px) scale(${0.86 + 0.14 * shown})`, color: hot ? palette.highlight : undefined }}>
                        {word}
                    </span>
                );
            })}
        </div>
    );
};

const count = (text: string, value: number, lang?: string) => text.split("{n}").join(Math.round(value).toLocaleString(lang));

const SHADOW = "0 26px 70px rgba(0,0,0,.35)";

type Art = { data: any; focus: TextBox; stage: TextBox; palette: Palette; lang?: string; from: number };

/** One generic form; `typed` from 0 to 1 fills its fields in order. */
const Form = ({ data, palette, typed, caret }: { data: Art["data"]; palette: Palette; typed: number; caret?: boolean }) => {
    const { form, fields, title } = data;
    return (
        <div style={{ position: "relative", width: form.w, height: form.h, borderRadius: 32 * data.scale, backgroundColor: palette.surface, padding: `${form.top}px ${form.pad}px`, boxSizing: "border-box", boxShadow: SHADOW, color: palette.surface_ink, whiteSpace: "nowrap" }}>
            <div style={{ height: form.titleHeight, fontSize: form.title, fontWeight: 800, lineHeight: 1.2 }}>{title}</div>
            {fields.map((field: { label: string; value: string }, index: number) => {
                const local = Math.max(0, Math.min(1, typed * fields.length - index));
                const active = local > 0 && local < 1;
                return (
                    <div key={index} style={{ height: form.row }}>
                        <div style={{ height: form.labelHeight, fontSize: form.label, lineHeight: 1.25, fontWeight: 600, color: palette.surface_muted }}>{field.label}</div>
                        <div style={{ height: form.fieldHeight, boxSizing: "border-box", borderRadius: 14, border: `4px solid ${active ? palette.highlight : palette.surface_line}`, display: "flex", alignItems: "center", padding: `0 ${20 * data.scale}px`, fontSize: form.value, fontWeight: 650 }}>
                            {[...field.value].slice(0, Math.round([...field.value].length * local)).join("")}
                            {caret && active && <span style={{ width: 4, height: "60%", backgroundColor: palette.highlight, marginLeft: 4 }} />}
                        </div>
                    </div>
                );
            })}
        </div>
    );
};

const FORMS = 35;

/** The same form filled again and again: one large and legible first, then copies until they fill the whole stage. */
const Repeat = ({ data, focus, stage, palette, lang, from }: Art) => {
    const frame = useCurrentFrame();
    const { durationInFrames: d } = useVideoConfig();
    const at = useSpring(palette);
    const pitch = { x: data.form.w + 60, y: data.form.h + 60 };
    const small = Math.sqrt((stage.w * stage.h) / (FORMS * pitch.x * pitch.y));
    const end = Math.max(from + 20, d - 12);
    const move = interpolate(frame, [from, end], [0, 1], { ...clamp, easing: Easing.bezier(0.5, 0, 0.2, 1) });
    const zoom = 1 + (small - 1) * move;
    const center = { x: focus.x + focus.w / 2 + (stage.x + stage.w / 2 - focus.x - focus.w / 2) * move, y: focus.y + focus.h / 2 + (stage.y + stage.h / 2 - focus.y - focus.h / 2) * move };
    const reach = { x: Math.ceil(stage.w / (pitch.x * small) / 2), y: Math.ceil(stage.h / (pitch.y * small) / 2) };
    const cells: [number, number][] = [];
    for (let y = -reach.y; y <= reach.y; y += 1) for (let x = -reach.x; x <= reach.x; x += 1) cells.push([x, y]);
    cells.sort((a, b) => Math.hypot(a[0] / reach.x, a[1] / reach.y) - Math.hypot(b[0] / reach.x, b[1] / reach.y));
    const every = (end - from) * 0.8 / cells.length;
    const pill = at(from + 2);
    return (
        <>
            <div style={{ position: "absolute", left: center.x - stage.x, top: center.y - stage.y, transform: `scale(${zoom})` }}>
                {cells.map(([x, y], index) => {
                    const shown = index === 0 ? 1 : at(from + index * every);
                    if (shown <= 0.01) return null;
                    return (
                        <div key={index} style={{ position: "absolute", left: x * pitch.x - data.form.w / 2, top: y * pitch.y - data.form.h / 2, opacity: Math.min(1, shown), transform: `scale(${0.5 + 0.5 * shown})` }}>
                            <Form data={data} palette={palette} caret={index === 0} typed={index === 0 ? interpolate(frame, [0, from * 0.92], [0.06, 1], clamp) : interpolate(frame - from - index * every, [0, 26], [0, 1], clamp)} />
                        </div>
                    );
                })}
            </div>
            {data.counter && (
                <div style={{ position: "absolute", left: focus.x - stage.x, width: focus.w, top: focus.y - stage.y + focus.h - 130, display: "flex", justifyContent: "center", opacity: Math.min(1, pill), transform: `scale(${0.6 + 0.4 * pill})` }}>
                    <div style={{ backgroundColor: palette.highlight, color: palette.on_button, borderRadius: 999, padding: "14px 44px", fontSize: data.counter.fontSize, fontWeight: 850, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", boxShadow: SHADOW }}>
                        {count(data.counter.text, interpolate(frame, [from, end], [data.counter.from, data.counter.to], clamp), lang)}
                    </div>
                </div>
            )}
        </>
    );
};

/** Many options and a marker that never settles on one. */
const Choices = ({ data, palette }: Art) => {
    const frame = useCurrentFrame();
    const at = useSpring(palette);
    const n = data.cards.length;
    const start = 6 + n * 3;
    const hop = Math.max(9, palette.pace.step * 3);
    const step = Math.floor((frame - start) / hop);
    const stop = (index: number) => (index < 0 ? -1 : Math.floor(random(`stop-${Math.floor(index / n)}`) * n) + index * (n > 4 ? 3 : 2)) % n;
    const active = stop(step) === stop(step - 1) ? (stop(step) + 1) % n : stop(step);
    return (
        <>
            {data.cards.map((card: { x: number; y: number; w: number; h: number; lines: string[] }, index: number) => {
                const shown = at(index * 3 - 4);
                const on = step >= 0 && index === active;
                const seen = step >= 0 && (on || Array.from({ length: Math.min(step, 40) }, (_, back) => stop(back)).includes(index));
                return (
                    <div key={index} style={{ position: "absolute", left: card.x, top: card.y, width: card.w, height: card.h, boxSizing: "border-box", borderRadius: 26, backgroundColor: palette.surface, border: `6px solid ${on ? palette.highlight : palette.surface}`, display: "flex", alignItems: "center", gap: 22, padding: "0 24px", opacity: Math.min(1, shown), transform: `translateY(${Math.max(0, 1 - shown) * 90}px) scale(${on ? 1.02 : 1})`, boxShadow: on ? SHADOW : "0 12px 30px rgba(0,0,0,.22)" }}>
                        <span style={{ flex: "none", width: data.dot, height: data.dot, boxSizing: "border-box", borderRadius: 999, border: `5px solid ${on || seen ? palette.highlight : palette.surface_line}`, backgroundColor: seen ? palette.highlight : "transparent", color: palette.on_button, display: "flex", alignItems: "center", justifyContent: "center", fontSize: data.dot * 0.62, fontWeight: 900 }}>{seen ? data.mark : ""}</span>
                        <span style={{ fontSize: data.fontSize, fontWeight: 750, lineHeight: 1.12, color: palette.surface_ink, whiteSpace: "nowrap" }}>{card.lines.map((line, row) => <span key={row} style={{ display: "block" }}>{line}</span>)}</span>
                    </div>
                );
            })}
        </>
    );
};

/** Sheets that drop on each other, every title still readable. */
const Pile = ({ data, palette }: Art) => {
    const { durationInFrames: d } = useVideoConfig();
    const at = useSpring(palette);
    const every = Math.min(26, (d * 0.62) / data.sheets.length);
    return (
        <>
            {data.sheets.map((sheet: { title: string; x: number; y: number; w: number; h: number; angle: number }, index: number) => {
                const shown = index === 0 ? 1 : at(index * every);
                return (
                    <div key={index} style={{ position: "absolute", left: sheet.x, top: sheet.y, width: sheet.w, height: sheet.h, borderRadius: 30, overflow: "hidden", backgroundColor: palette.surface, boxShadow: "0 -6px 34px rgba(0,0,0,.3)", opacity: shown > 0.01 ? 1 : 0, transform: `translateY(${Math.max(0, 1 - shown) * 1300}px) rotate(${sheet.angle * shown}deg)` }}>
                        <div style={{ height: data.header, backgroundColor: palette.header, color: palette.on_header, display: "flex", alignItems: "center", justifyContent: "center", fontSize: data.fontSize, fontWeight: 800, whiteSpace: "nowrap" }}>{sheet.title}</div>
                        <div style={{ padding: "34px 44px", display: "grid", gap: 26 }}>
                            {[0.72, 0.56, 0.8, 0.48].map((width, row) => (
                                <div key={row} style={{ display: "flex", alignItems: "center", gap: 22 }}>
                                    <span style={{ width: 38, height: 38, borderRadius: 10, boxSizing: "border-box", border: `5px solid ${palette.highlight}` }} />
                                    <span style={{ height: 20, borderRadius: 10, backgroundColor: palette.surface_line, width: `${width * 100}%` }} />
                                </div>
                            ))}
                        </div>
                    </div>
                );
            })}
        </>
    );
};

/** Messages that keep asking. */
const Thread = ({ data, palette }: Art) => {
    const { durationInFrames: d } = useVideoConfig();
    const at = useSpring(palette);
    const every = Math.min(34, (d * 0.66) / data.bubbles.length);
    return (
        <>
            {data.bubbles.map((bubble: { x: number; y: number; w: number; h: number; lines: string[]; side: string; from: string | null; nameY: number }, index: number) => {
                const shown = index === 0 ? at(-6) : at(index * every);
                const right = bubble.side === "right";
                return (
                    <div key={index} style={{ opacity: Math.min(1, shown), transform: `translateY(${Math.max(0, 1 - shown) * 60}px) scale(${0.92 + 0.08 * shown})`, transformOrigin: `${right ? data.width : 0}px ${bubble.y + bubble.h}px` }}>
                        {bubble.from && <div style={{ position: "absolute", top: bubble.nameY, ...(right ? { right: 12 } : { left: 12 }), fontSize: data.fromSize, fontWeight: 650, lineHeight: 1.3, color: palette.muted, whiteSpace: "nowrap" }}>{bubble.from}</div>}
                        <div style={{ position: "absolute", left: bubble.x, top: bubble.y, width: bubble.w, height: bubble.h, boxSizing: "border-box", padding: "22px 36px", borderRadius: 38, [right ? "borderBottomRightRadius" : "borderBottomLeftRadius"]: 8, backgroundColor: right ? palette.highlight : palette.surface, color: right ? palette.on_button : palette.surface_ink, fontSize: data.fontSize, fontWeight: 650, lineHeight: 1.24, whiteSpace: "nowrap", boxShadow: "0 14px 34px rgba(0,0,0,.25)" }}>
                            {bubble.lines.map((line, row) => <div key={row}>{line}</div>)}
                        </div>
                    </div>
                );
            })}
        </>
    );
};

/** A number that grows with its bars. */
const Counter = ({ data, palette, lang }: Art) => {
    const frame = useCurrentFrame();
    const { durationInFrames: d } = useVideoConfig();
    const grown = interpolate(frame, [4, d * 0.8], [0, 1], { ...clamp, easing: Easing.bezier(0.45, 0, 0.3, 1) });
    return (
        <>
            <div style={{ position: "absolute", left: 0, top: 0, width: data.width, height: data.number.h, textAlign: "center", fontSize: data.number.fontSize, lineHeight: 1.05, fontWeight: 900, letterSpacing: "-0.03em", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", color: palette.highlight }}>{count(data.text, data.from + (data.to - data.from) * grown, lang)}</div>
            {data.unit && <div style={{ position: "absolute", left: 0, top: data.unit.y, width: data.width, textAlign: "center", fontSize: data.unit.fontSize, lineHeight: 1.15, fontWeight: 750, whiteSpace: "nowrap", color: palette.text }}>{data.unit.lines.map((line: string, row: number) => <div key={row}>{line}</div>)}</div>}
            {data.bars.map((bar: { x: number; y: number; w: number; h: number }, index: number) => {
                const shown = Math.max(0.06, Math.min(1, grown * data.bars.length - index));
                return <div key={index} style={{ position: "absolute", left: bar.x, bottom: 0, width: bar.w, height: bar.h * shown, borderRadius: 12, backgroundColor: palette.highlight, opacity: 0.35 + 0.65 * ((index + 1) / data.bars.length) }} />;
            })}
        </>
    );
};

const ART = { repeat: Repeat, choices: Choices, pile: Pile, thread: Thread, counter: Counter };

const Illustration = ({ scene, palette, from }: { scene: SceneProps; palette: Palette; from: number }) => {
    const { illustration: data, stage, focus } = scene.layout!;
    const Shape = ART[data.type as keyof typeof ART];
    const props = { data, palette, from, lang: scene.lang, stage: stage!, focus: focus! };
    if (data.type === "repeat") {
        const fade = stage!.y > 0;
        return (
            <div style={{ position: "absolute", left: stage!.x, top: stage!.y, width: stage!.w, height: stage!.h, overflow: "hidden", ...(fade ? { maskImage: "linear-gradient(transparent, #000 28px)", WebkitMaskImage: "linear-gradient(transparent, #000 28px)" } : { maskImage: "linear-gradient(90deg, #000 calc(100% - 60px), transparent)", WebkitMaskImage: "linear-gradient(90deg, #000 calc(100% - 60px), transparent)" }) }}>
                <Shape {...props} />
            </div>
        );
    }
    return (
        <div style={{ position: "absolute", left: focus!.x, top: focus!.y, width: focus!.w, height: focus!.h }}>
            <Shape {...props} />
        </div>
    );
};

const LabelPill = ({ text, area, palette }: { text: string; area: TextBox; palette: Palette }) => (
    <div style={{ position: "absolute", left: area.x, top: area.y, width: area.w, height: area.h, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span style={{ backgroundColor: palette.caption, color: palette.on_caption, border: `2px solid ${palette.caption_line}`, borderRadius: 999, padding: "8px 26px", fontSize: area.fontSize, lineHeight: 1.2, fontWeight: 600, whiteSpace: "nowrap" }}>{text}</span>
    </div>
);

/** Title lines of a pain, hook, or turn, over its illustration when it has one. Lines share the scene in equal parts. */
const Told = ({ scene, palette }: { scene: SceneProps; palette: Palette }) => {
    const frame = useCurrentFrame();
    const { durationInFrames: d } = useVideoConfig();
    const L = scene.layout!;
    const lines = scene.lines ?? [];
    const current = Math.min(lines.length - 1, Math.floor((frame / d) * lines.length));
    const starts = Math.round((d * current) / lines.length);
    const spread = lines.length > 1 ? Math.round((d * (lines.length - 1)) / lines.length) : Math.round(d * 0.42);
    const first = scene.kind === "hook" ? -8 : -4;
    return (
        <>
            {L.illustration && <Illustration scene={scene} palette={palette} from={spread} />}
            <Kinetic key={current} text={lines[current]} highlight={scene.highlight} area={L.headline} palette={palette} start={starts + first} />
            {L.illustration && scene.label && <LabelPill text={scene.label} area={L.label!} palette={palette} />}
        </>
    );
};

const Turn = ({ scene, palette }: { scene: SceneProps; palette: Palette }) => {
    const frame = useCurrentFrame();
    const { width, height } = useVideoConfig();
    const radius = interpolate(frame, [0, 18], [0, Math.hypot(width, height) / 2 + 20], out);
    return (
        <>
            {scene.fromPalette && <ToneBackground palette={scene.fromPalette} />}
            <AbsoluteFill style={{ clipPath: `circle(${radius}px at 50% 50%)` }}>
                <ToneBackground palette={palette} />
                <Kinetic text={scene.lines?.[0] ?? ""} highlight={scene.highlight} area={scene.layout!.headline} palette={palette} start={4} />
            </AbsoluteFill>
        </>
    );
};

const Offer = ({ scene, palette, brand, arrow }: { scene: SceneProps; palette: Palette; brand: Brand; arrow: React.ReactNode }) => {
    const frame = useCurrentFrame();
    const at = useSpring(palette);
    const ref = useFits(`offer ${scene.id}`);
    const { headline: area, offer: size } = scene.layout!;
    const land = (start: number) => {
        const shown = at(start);
        return { opacity: Math.min(1, shown), transform: `translateY(${(1 - shown) * 50}px)` };
    };
    const pulse = 1 + 0.025 * Math.sin(Math.max(0, frame - 40) / 6);
    const s = size!;
    return (
        <div ref={ref} style={{ position: "absolute", left: area.x, top: area.y, width: area.w, height: area.h, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: s.gap, textAlign: "center", color: palette.text }}>
            {brand.logo && <Img data-fit="" src={staticFile(brand.logo)} style={{ height: s.logo, ...land(-6) }} />}
            <div data-fit="" style={land(-2)}>
                {scene.price && <div style={{ fontSize: s.price, fontWeight: 900, letterSpacing: "-0.045em", lineHeight: 1.05, whiteSpace: "nowrap", color: palette.highlight }}>{scene.price}</div>}
                {scene.period && <div style={{ fontSize: s.period, fontWeight: 850, letterSpacing: "-0.03em", lineHeight: 1.15, textWrap: "balance", color: scene.price ? palette.text : palette.highlight }}>{scene.period}</div>}
            </div>
            <div data-fit="" style={{ fontSize: s.conditions, fontWeight: 600, lineHeight: 1.35, color: palette.muted, ...land(8) }}>{scene.conditions?.map((line, row) => <div key={row} style={{ textWrap: "balance" }}>{line}</div>)}</div>
            <div data-fit="" style={land(14)}>
                <div style={{ display: "flex", alignItems: "center", gap: 18, backgroundColor: palette.button, color: palette.on_button, borderRadius: 999, padding: "32px 70px", fontSize: s.button, lineHeight: 1.2, fontWeight: 850, whiteSpace: "nowrap", boxShadow: "0 24px 60px rgba(0,0,0,.22)", transform: `scale(${pulse})` }}>
                    {scene.button}
                    {arrow}
                </div>
            </div>
            <div data-fit="" style={{ fontSize: s.url, lineHeight: 1.2, fontWeight: 750, whiteSpace: "nowrap", ...land(20) }}>{scene.url}</div>
            {scene.qr && <Img data-fit="" src={staticFile(scene.qr)} style={{ width: s.qr, height: s.qr, padding: 14, boxSizing: "border-box", borderRadius: 16, backgroundColor: "#fff", ...land(24) }} />}
        </div>
    );
};

/** A pain, turn, offer, or kinetic hook. */
export const StoryScene = ({ scene, brand, arrow }: { scene: SceneProps; brand: Brand; arrow: React.ReactNode }) => {
    const palette = scene.palette!;
    if (scene.kind === "turn") return <Turn scene={scene} palette={palette} />;
    if (scene.kind === "offer") return <Offer scene={scene} palette={palette} brand={brand} arrow={arrow} />;
    return <Told scene={scene} palette={palette} />;
};

/** Real fields of the screenshot that grow in place, one after the other, so they read on a phone. */
export const Magnified = ({ scene, palette, brand }: { scene: SceneProps; palette?: Palette; brand: Brand }) => {
    const frame = useCurrentFrame();
    const { durationInFrames: d } = useVideoConfig();
    const boxes = scene.magnify ?? [];
    const every = Math.min(22, (d * 0.45) / boxes.length);
    const accent = palette?.tone === "problem" ? brand.colors.accent : palette?.highlight ?? brand.colors.accent;
    return (
        <>
            {boxes.map(({ x, y, w, h, to }, index) => {
                const shown = interpolate(frame, [d * 0.25 + index * every, d * 0.25 + index * every + 9], [0, 1], out);
                const scale = to.w / w;
                return (
                    <div key={index} style={{ position: "absolute", left: to.x, top: to.y, width: to.w, height: to.h, boxSizing: "border-box", overflow: "hidden", borderRadius: 16, opacity: Math.min(1, shown * 2), transform: `scale(${0.62 + 0.38 * shown})`, boxShadow: `0 0 0 6px ${accent}, 0 18px 44px rgba(0,0,0,.3)` }}>
                        <Img src={staticFile(scene.image!)} style={{ position: "absolute", left: -x * scale, top: -y * scale, width: scene.imageWidth! * scale, height: scene.imageHeight! * scale, maxWidth: "none" }} />
                    </div>
                );
            })}
        </>
    );
};

import { z } from "zod";

const box = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
const callout = box.extend({ label: z.string().optional() });
const textBox = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number(), align: z.enum(["center", "left"]), fontSize: z.number().optional() });
const palette = z.object({
    tone: z.enum(["problem", "solution"]),
    background: z.string(),
    glow: z.string(),
    text: z.string(),
    muted: z.string(),
    highlight: z.string(),
    button: z.string(),
    on_button: z.string(),
    header: z.string(),
    on_header: z.string(),
    caption: z.string(),
    on_caption: z.string(),
    caption_line: z.string(),
    surface: z.string(),
    surface_ink: z.string(),
    surface_muted: z.string(),
    surface_line: z.string(),
    pace: z.object({ step: z.number(), damping: z.number(), stiffness: z.number() }),
});
// Boxes, line breaks, and sizes computed and checked by story-scenes.mjs; Story.tsx only draws them.
const layout = z.object({
    headline: textBox,
    caption: textBox.optional(),
    stage: textBox.optional(),
    focus: textBox.optional(),
    label: textBox.optional(),
    illustration: z.any().optional(),
    offer: z.object({ logo: z.number(), price: z.number(), period: z.number(), conditions: z.number(), button: z.number(), url: z.number(), qr: z.number(), gap: z.number() }).optional(),
});
const cursor = z.object({ x: z.number(), y: z.number(), click: z.boolean().optional() });

export const sceneSchema = z.object({
    id: z.string(),
    kind: z.enum(["hook", "screen", "footage", "statement", "cta", "pain", "turn", "offer"]),
    durationInFrames: z.number().int().positive(),
    voiceFrom: z.number().int(),
    voiceFrames: z.number().int(),
    voiceFile: z.string().nullable(),
    caption: z.string(),
    title: z.string().optional(),
    highlight: z.string().optional(),
    headline: z.string().optional(),
    body: z.string().optional(),
    button: z.string().optional(),
    url: z.string().optional(),
    qr: z.string().optional(),
    label: z.string().optional(),
    disclaimer: z.string().optional(),
    synthetic: z.boolean().optional(),
    stock: z.boolean().optional(),
    image: z.string().optional(),
    imageWidth: z.number().optional(),
    imageHeight: z.number().optional(),
    focus: box.optional(),
    panTo: box.optional(),
    callout: callout.optional(),
    calloutDim: z.number().optional(),
    cursor: cursor.optional(),
    video: z.string().optional(),
    playbackRate: z.number().optional(),
    tone: z.enum(["problem", "solution"]).optional(),
    palette: palette.optional(),
    fromPalette: palette.optional(),
    layout: layout.optional(),
    lang: z.string().optional(),
    kinetic: z.boolean().optional(),
    lines: z.array(z.string()).optional(),
    illustration: z.any().optional(),
    price: z.string().optional(),
    period: z.string().optional(),
    conditions: z.array(z.string()).optional(),
    magnify: z.array(box.extend({ to: box })).optional(),
});

export const shortSchema = z.object({
    brand: z.object({
        colors: z.object({
            background: z.string(),
            ink: z.string(),
            primary: z.string(),
            on_primary: z.string(),
            accent: z.string(),
            muted: z.string(),
        }),
        fontFamily: z.string(),
        fontFile: z.string().nullable(),
        logo: z.string().nullable(),
    }),
    music: z.string().nullable(),
    musicVolume: z.object({ bed: z.number().gt(0).lte(1), ducked: z.number().gt(0).lte(1) }),
    sfx: z.array(z.object({ src: z.string(), from: z.number().int().nonnegative(), volume: z.number().gt(0).lte(1) })),
    footnote: z.string().nullable(),
    format: z.enum(["portrait", "landscape"]).optional(),
    scenes: z.array(sceneSchema),
});

export type ShortProps = z.infer<typeof shortSchema>;
export type SceneProps = z.infer<typeof sceneSchema>;
export type Brand = ShortProps["brand"];
export type Palette = z.infer<typeof palette>;
export type TextBox = z.infer<typeof textBox>;

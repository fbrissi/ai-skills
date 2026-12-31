import type { Message } from "./types.ts";

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

const escape = (text: string) => text.replace(/[&<>"']/g, (character) => ENTITIES[character]);

/** Renders a message as plain text. `origin` is the address of the site, without a slash at the end. */
export function renderText({ lines, action }: Message, origin: string): string {
  const link = action ? [`${action.label}: ${origin}${action.path}`] : [];
  return [...lines, ...link].join("\n\n");
}

/** Renders a message as the body of an HTML e-mail. */
export function renderHtml({ lines, action }: Message, origin: string): string {
  const link = action ? [`<a href="${escape(origin + action.path)}">${escape(action.label)}</a>`] : [];
  return [...lines.map(escape), ...link].map((content) => `<p>${content}</p>`).join("\n");
}

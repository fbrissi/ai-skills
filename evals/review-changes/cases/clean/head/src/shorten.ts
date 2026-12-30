/** Returns the text with at most `length` characters, ending in "…" when it was cut. `length` is at least 1. */
export function shorten(text: string, length: number): string {
  const characters = Array.from(text);
  if (characters.length <= length) {
    return text;
  }
  return `${characters.slice(0, length - 1).join("").trimEnd()}…`;
}

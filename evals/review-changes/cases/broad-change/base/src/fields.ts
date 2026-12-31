import type { Fields } from "./types.ts";

export class MissingFieldError extends Error {
  constructor(name: string) {
    super(`The field "${name}" is missing`);
    this.name = "MissingFieldError";
  }
}

/** Returns a field that the message cannot do without. */
export function required(fields: Fields, name: string): string {
  const value = fields[name];
  if (value === undefined || value === "") {
    throw new MissingFieldError(name);
  }
  return value;
}

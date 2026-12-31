const WINDOW = 250;

export function toRange({ offset = 0, limit = 50 }) {
  const size = Math.min(Math.max(limit, 1), WINDOW);
  return `records=${offset}-${offset + size - 1}`;
}

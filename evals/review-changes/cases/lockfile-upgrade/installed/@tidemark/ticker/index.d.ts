export interface Schedule {
  hours?: number;
  minutes?: number;
  seconds?: number;
}

export interface Options {
  /** Whether a run may start while the previous one is still going. */
  overlap?: boolean;
  onError?: (error: unknown) => void;
}

export interface Ticker {
  stop(): void;
}

export function every(schedule: Schedule, task: () => Promise<void> | void, options?: Options): Ticker;

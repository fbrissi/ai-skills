export interface Log {
  info(text: string): void;
  error(text: string): void;
}

export function createLog(name: string): Log;

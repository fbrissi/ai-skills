import { withDefaults } from "./lib/options.js";
import { createRunner } from "./lib/runner.js";

export function every({ hours = 0, minutes = 0, seconds = 0 }, task, options) {
  const run = createRunner(task, withDefaults(options));
  const timer = setInterval(run, ((hours * 60 + minutes) * 60 + seconds) * 1000);
  return { stop: () => clearInterval(timer) };
}

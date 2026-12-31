export function createLog(name) {
  const write = (level, text) => process.stdout.write(`${JSON.stringify({ time: new Date().toISOString(), level, name, text })}\n`);
  return {
    info: (text) => write("info", text),
    error: (text) => write("error", text),
  };
}

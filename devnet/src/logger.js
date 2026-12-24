function createLogger(options = {}) {
  const maxEntries = Number(options.maxEntries || 500);
  const output = options.output || console;
  const entries = [];
  function log(event, data = {}) {
    const safeData = {};
    for (const [key, value] of Object.entries(data)) {
      safeData[key] = typeof value === "string"
        ? value.replace(/Private Key: 0x[a-fA-F0-9]{64}/g, "Private Key: [REDACTED TEST KEY]")
        : value;
    }
    const row = { ts: new Date().toISOString(), event, ...safeData };
    entries.push(row);
    if (entries.length > maxEntries) entries.splice(0, entries.length - maxEntries);
    output.log(JSON.stringify(row));
    return row;
  }
  return { log, getRecent: (count = 100) => entries.slice(-count), getAll: () => entries.slice() };
}
module.exports = { createLogger };

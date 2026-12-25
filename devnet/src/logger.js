function redact(value, key = "") {
  if (/(private.?key|mnemonic|seed.?phrase|secret|api.?token)/i.test(key)) {
    return "[REDACTED SECRET]";
  }
  if (typeof value === "string") {
    return value
      .replace(/Private Key:\\s*0x[a-fA-F0-9]{64}/g, "Private Key: [REDACTED TEST KEY]")
      .replace(/(mnemonic|seed phrase)\\s*[:=]\\s*[^,;\\n]+/gi, "$1: [REDACTED TEST SECRET]");
  }
  if (Array.isArray(value)) return value.map(item => redact(item));
  if (value && typeof value === "object") {
    const safe = {};
    for (const [childKey, childValue] of Object.entries(value)) safe[childKey] = redact(childValue, childKey);
    return safe;
  }
  return value;
}

function createLogger(options = {}) {
  const maxEntries = Number(options.maxEntries || 500);
  const output = options.output || console;
  const entries = [];
  function log(event, data = {}) {
    const safeData = redact(data);
    const row = { ts: new Date().toISOString(), event, ...safeData };
    entries.push(row);
    if (entries.length > maxEntries) entries.splice(0, entries.length - maxEntries);
    output.log(JSON.stringify(row));
    return row;
  }
  return { log, getRecent: (count = 100) => entries.slice(-count), getAll: () => entries.slice() };
}
module.exports = { createLogger, redact };

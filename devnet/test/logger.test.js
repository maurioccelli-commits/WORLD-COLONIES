const test = require("node:test");
const assert = require("node:assert/strict");
const { createLogger } = require("../src/logger");

test("logger redacts test private keys and limits retained history", () => {
  const output = { rows: [], log(value) { this.rows.push(value); } };
  const logger = createLogger({ maxEntries: 2, output });
  logger.log("CHAIN", { message: "Private Key: 0x" + "a".repeat(64) });
  logger.log("SECOND", { value: 2 });
  logger.log("THIRD", { value: 3 });
  assert.equal(logger.getRecent(10).length, 2);
  assert.match(output.rows[0], /\[REDACTED TEST KEY\]/);
  assert.equal(logger.getRecent(1)[0].event, "THIRD");
});

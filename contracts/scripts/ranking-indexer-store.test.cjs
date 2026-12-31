"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createRankingStore } = require("./ranking-indexer-store");

test("persistent ranking store requires an explicit database URL", () => {
  assert.throws(
    () => createRankingStore({}),
    /DATABASE_URL is required/
  );
});

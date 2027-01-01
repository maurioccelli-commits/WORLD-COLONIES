"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const postgres = require("postgres");
const { createRankingStore } = require("./ranking-indexer-store");

const databaseUrl = process.env.TEST_DATABASE_URL;

test("PostgreSQL ranking state survives reload and protects cursor/hash ordering", {
  skip: !databaseUrl
}, async () => {
  const sql = postgres(databaseUrl, {
    ssl: process.env.TEST_DATABASE_SSL === "disable" ? false : "require",
    max: 2
  });
  const store = createRankingStore({
    connectionString: databaseUrl,
    ssl: process.env.TEST_DATABASE_SSL === "disable" ? "disable" : "require"
  });
  const chainId = `test-${process.pid}-${Date.now()}`;
  const managerAddress = "0x0000000000000000000000000000000000000001";
  const tokenAddress = "0x0000000000000000000000000000000000000002";
  const account = "0x0000000000000000000000000000000000000003";
  const hashAt100 = "0x" + "1".repeat(64);
  const hashAt50 = "0x" + "2".repeat(64);

  try {
    await store.initialize();
    const initial = await store.loadSeason({
      chainId, managerAddress, seasonId: 1, tokenAddress, fromBlock: 10
    });
    assert.equal(initial.cursor, 10);

    await store.saveChunk({
      chainId, managerAddress, seasonId: 1, accounts: [account],
      cursor: 101, blockHash: hashAt100
    });
    await store.saveChunk({
      chainId, managerAddress, seasonId: 1, accounts: [],
      cursor: 51, blockHash: hashAt50
    });

    const resumed = await store.loadSeason({
      chainId, managerAddress, seasonId: 1, tokenAddress, fromBlock: 10
    });
    assert.equal(resumed.cursor, 101);
    assert.equal(resumed.lastBlockHash, hashAt100);
    assert.deepEqual(
      await store.getCandidates({ chainId, managerAddress, seasonId: 1 }),
      [account]
    );

    await store.rewindSeason({ chainId, managerAddress, seasonId: 1, cursor: 10 });
    const rewound = await store.loadSeason({
      chainId, managerAddress, seasonId: 1, tokenAddress, fromBlock: 10
    });
    assert.equal(rewound.cursor, 10);
    assert.equal(rewound.lastBlockHash, null);
    assert.deepEqual(
      await store.getCandidates({ chainId, managerAddress, seasonId: 1 }),
      []
    );
    assert.equal(await store.healthCheck(), true);
  } finally {
    await sql`DELETE FROM ranking_indexer_seasons
      WHERE chain_id = ${chainId}
        AND manager_address = ${managerAddress}
        AND season_id = '1'`;
    await store.close();
    await sql.end({ timeout: 5 });
  }
});

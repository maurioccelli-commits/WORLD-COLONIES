"use strict";

const postgres = require("postgres");

function createRankingStore({ connectionString, maxConnections = 5, ssl } = {}) {
  if (!connectionString) throw new Error("DATABASE_URL is required for the persistent ranking store.");
  const sql = postgres(connectionString, {
    max: maxConnections,
    ssl: ssl === "disable" ? false : ssl === "require" ? "require" : undefined,
    idle_timeout: 20,
    connect_timeout: 10,
    application_name: "world-colonies-ranking-indexer"
  });

  async function initialize() {
    await sql`
      CREATE TABLE IF NOT EXISTS ranking_indexer_seasons (
        chain_id TEXT NOT NULL,
        manager_address TEXT NOT NULL,
        season_id BIGINT NOT NULL,
        token_address TEXT NOT NULL,
        cursor_block BIGINT NOT NULL,
        last_block_hash TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (chain_id, manager_address, season_id)
      )
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS ranking_indexer_candidates (
        chain_id TEXT NOT NULL,
        manager_address TEXT NOT NULL,
        season_id BIGINT NOT NULL,
        account TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (chain_id, manager_address, season_id, account),
        FOREIGN KEY (chain_id, manager_address, season_id)
          REFERENCES ranking_indexer_seasons(chain_id, manager_address, season_id)
          ON DELETE CASCADE
      )
    `;
    await sql`CREATE INDEX IF NOT EXISTS ranking_indexer_candidates_season_idx
      ON ranking_indexer_candidates(chain_id, manager_address, season_id)`;
  }

  async function loadSeason({ chainId, managerAddress, seasonId, tokenAddress, fromBlock }) {
    const key = {
      chainId: String(chainId),
      managerAddress: managerAddress.toLowerCase(),
      seasonId: String(seasonId),
      tokenAddress: tokenAddress.toLowerCase(),
      fromBlock: BigInt(fromBlock)
    };
    return sql.begin(async tx => {
      const rows = await tx`
        SELECT token_address, cursor_block, last_block_hash
        FROM ranking_indexer_seasons
        WHERE chain_id = ${key.chainId} AND manager_address = ${key.managerAddress}
          AND season_id = ${key.seasonId}
        FOR UPDATE
      `;
      if (rows.length && rows[0].token_address.toLowerCase() !== key.tokenAddress) {
        await tx`DELETE FROM ranking_indexer_seasons
          WHERE chain_id = ${key.chainId} AND manager_address = ${key.managerAddress}
            AND season_id = ${key.seasonId}`;
      }
      if (!rows.length || rows[0].token_address.toLowerCase() !== key.tokenAddress) {
        await tx`
          INSERT INTO ranking_indexer_seasons
            (chain_id, manager_address, season_id, token_address, cursor_block)
          VALUES (${key.chainId}, ${key.managerAddress}, ${key.seasonId},
            ${key.tokenAddress}, ${key.fromBlock.toString()})
        `;
        return { cursor: Number(key.fromBlock), lastBlockHash: null };
      }
      return {
        cursor: Number(rows[0].cursor_block),
        lastBlockHash: rows[0].last_block_hash || null
      };
    });
  }

  async function saveChunk({ chainId, managerAddress, seasonId, accounts, cursor, blockHash }) {
    const key = {
      chainId: String(chainId),
      managerAddress: managerAddress.toLowerCase(),
      seasonId: String(seasonId)
    };
    await sql.begin(async tx => {
      for (let offset = 0; offset < accounts.length; offset += 1000) {
        const rows = accounts.slice(offset, offset + 1000).map(account => ({
          chain_id: key.chainId,
          manager_address: key.managerAddress,
          season_id: key.seasonId,
          account: account.toLowerCase()
        }));
        const values = rows.flatMap(row => [
          row.chain_id, row.manager_address, row.season_id, row.account
        ]);
        const tuples = rows.map((_, index) => {
          const start = index * 4;
          return `($${start + 1}::TEXT, $${start + 2}::TEXT, $${start + 3}::BIGINT, $${start + 4}::TEXT)`;
        }).join(", ");
        await tx.unsafe(
          `INSERT INTO ranking_indexer_candidates
            (chain_id, manager_address, season_id, account)
           VALUES ${tuples}
           ON CONFLICT DO NOTHING`,
          values
        );
      }
      await tx`
        UPDATE ranking_indexer_seasons
        SET last_block_hash = CASE
              WHEN ${String(cursor)}::BIGINT >= cursor_block THEN ${blockHash || null}
              ELSE last_block_hash
            END,
            cursor_block = GREATEST(cursor_block, ${String(cursor)}::BIGINT),
            updated_at = NOW()
        WHERE chain_id = ${key.chainId} AND manager_address = ${key.managerAddress}
          AND season_id = ${key.seasonId}
      `;
    });
  }

  async function rewindSeason({ chainId, managerAddress, seasonId, cursor }) {
    await sql.begin(async tx => {
      const key = {
        chainId: String(chainId),
        managerAddress: managerAddress.toLowerCase(),
        seasonId: String(seasonId)
      };
      // Candidate rows have no per-event block provenance. Clear them all so
      // a reorg cannot leave accounts discovered only on the orphaned chain.
      await tx`
        DELETE FROM ranking_indexer_candidates
        WHERE chain_id = ${key.chainId}
          AND manager_address = ${key.managerAddress}
          AND season_id = ${key.seasonId}
      `;
      await tx`
        UPDATE ranking_indexer_seasons
        SET cursor_block = ${String(cursor)}::BIGINT, last_block_hash = NULL, updated_at = NOW()
        WHERE chain_id = ${key.chainId}
          AND manager_address = ${key.managerAddress}
          AND season_id = ${key.seasonId}
      `;
    });
  }

  async function getCandidates({ chainId, managerAddress, seasonId }) {
    const rows = await sql`
      SELECT account FROM ranking_indexer_candidates
      WHERE chain_id = ${String(chainId)}
        AND manager_address = ${managerAddress.toLowerCase()}
        AND season_id = ${String(seasonId)}
      ORDER BY account
    `;
    return rows.map(row => row.account);
  }

  async function healthCheck() {
    await sql`SELECT 1 AS ok`;
    return true;
  }

  async function close() {
    await sql.end({ timeout: 5 });
  }

  return { initialize, loadSeason, saveChunk, rewindSeason, getCandidates, healthCheck, close };
}

module.exports = { createRankingStore };

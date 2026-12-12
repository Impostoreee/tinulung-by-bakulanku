// Koneksi Postgres Tinulung — Pool singleton, pola sama seperti backend Bakulanku
// (~/workspace/bakulan-standalone/backend/src/db.js).
// DATABASE_URL dibaca dari env; JANGAN hardcode kredensial di repo.
// ssl rejectUnauthorized:false hanya untuk host remote (VPS/Neon);
// koneksi localhost tanpa ssl. Bila DATABASE_URL kosong, query() melempar
// error berkode DB_NOT_CONFIGURED dan route menjawab 503 (bukan crash).
import pg from "pg";

const { Pool } = pg;

let pool = null;

function getPool() {
  if (pool) return pool;
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  let ssl;
  try {
    const host = new URL(url).hostname;
    ssl =
      host !== "localhost" && host !== "127.0.0.1" && host !== "::1"
        ? { rejectUnauthorized: false }
        : undefined;
  } catch {
    ssl = { rejectUnauthorized: false };
  }
  // Serverless: banyak instance hidup bersamaan, tiap instance pool
  // sendiri. max 10/instance menghabiskan max_connections VPS (100)
  // -> 53300 "remaining connection slots" 12 Des 19:23 WIB, POST
  // lokasi OFFLINE Andrea 500. Pool kecil + idle cepat lepas.
  pool = new Pool({ connectionString: url, ssl, max: 2, idleTimeoutMillis: 5000, connectionTimeoutMillis: 5000 });
  pool.on("error", (err) => console.error("[tinulung-db] pool error", err.message));
  return pool;
}

export function dbConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

function notConfiguredError() {
  const err = new Error("DATABASE_URL belum diisi");
  err.code = "DB_NOT_CONFIGURED";
  return err;
}

export function isDbNotConfigured(err) {
  return Boolean(err && err.code === "DB_NOT_CONFIGURED");
}

export async function query(text, params) {
  const p = getPool();
  if (!p) throw notConfiguredError();
  return p.query(text, params);
}

// Jalankan fn(client) di dalam satu transaksi Postgres. Rollback bila gagal.
export async function withTransaction(fn) {
  const p = getPool();
  if (!p) throw notConfiguredError();
  const client = await p.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

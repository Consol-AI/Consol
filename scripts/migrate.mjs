import { readdir, readFile } from "node:fs/promises";
import pg from "pg";
import {
  applyPendingMigrations,
  assertUniqueMigrationPrefixes,
} from "../src/lib/migration-order.mjs";

const url = process.env.DATABASE_URL?.trim() ?? "";
const files = (await readdir("migrations").catch(() => [])).filter((f) =>
  f.endsWith(".sql"),
);
// Validate even when there is no database, so a duplicate prefix fails
// `npm run db:migrate` locally and in any environment that invokes it.
if (files.length > 0) assertUniqueMigrationPrefixes(files);
if (url === "" || files.length === 0) {
  console.log("migrate: nothing to do");
  process.exit(0);
}

const rawUrl = process.env.DATABASE_URL_UNPOOLED?.trim() || url;

function pgConnection(connectionString) {
  let relax = process.env.DATABASE_SSL === "0";
  try {
    const host = new URL(connectionString).hostname;
    if (host.endsWith(".rlwy.net") || host.endsWith(".railway.app")) {
      relax = true;
    }
  } catch {
    // ignore
  }
  if (!relax) return { connectionString };
  try {
    const parsed = new URL(connectionString);
    parsed.searchParams.delete("sslmode");
    parsed.searchParams.delete("uselibpqcompat");
    return {
      connectionString: parsed.toString(),
      ssl: { rejectUnauthorized: false },
    };
  } catch {
    return { connectionString, ssl: { rejectUnauthorized: false } };
  }
}

const TRANSIENT = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EPIPE",
  "ENOTFOUND",
]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function connectWithRetry(connectionString, attempts = 5) {
  let lastError;
  for (let i = 1; i <= attempts; i++) {
    const client = new pg.Client(pgConnection(connectionString));
    try {
      await client.connect();
      return client;
    } catch (error) {
      lastError = error;
      try {
        await client.end().catch(() => {});
      } catch {
        // ignore
      }
      const code = error?.code;
      if (!TRANSIENT.has(code) || i === attempts) break;
      const wait = Math.min(8000, 400 * 2 ** (i - 1));
      console.warn(
        `migrate: connect failed (${code}); retry ${i}/${attempts} in ${wait}ms`,
      );
      await sleep(wait);
    }
  }
  throw lastError;
}

let client;
try {
  client = await connectWithRetry(rawUrl);
} catch (error) {
  // Preview builds often hit cold-start / pooled-proxy resets; don't fail the
  // Vercel deploy when the schema is already applied on shared preview DBs.
  if (process.env.VERCEL_ENV === "preview" && TRANSIENT.has(error?.code)) {
    console.warn(
      `migrate: skipping after transient connect failure on preview (${error.code})`,
    );
    process.exit(0);
  }
  throw error;
}

try {
  await client.query("set lock_timeout = '60s'");
  await client.query("select pg_advisory_lock(7272741)");
  await client.query(
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const done = new Set(
    (await client.query("select name from schema_migrations")).rows.map(
      (r) => r.name,
    ),
  );
  await applyPendingMigrations({
    files,
    applied: done,
    readSql: (file) => readFile(`migrations/${file}`, "utf8"),
    applyFile: async (file, sqlText) => {
      await client.query("begin");
      try {
        await client.query(sqlText);
        await client.query("insert into schema_migrations (name) values ($1)", [
          file,
        ]);
        await client.query("commit");
        console.log(`migrate: applied ${file}`);
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    },
    recordAlias: async (file, legacyName) => {
      await client.query("begin");
      try {
        await client.query("insert into schema_migrations (name) values ($1)", [
          file,
        ]);
        await client.query("commit");
        console.log(`migrate: ${file} already applied as ${legacyName}`);
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    },
  });
} finally {
  await client.end();
}

/**
 * Prefix uniqueness and the 009 → 019 rename alias.
 * schema_migrations stores filenames, so the rename must not re-run SQL on
 * a database that already applied 009_work_item_stop_delete.sql.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  applyPendingMigrations,
  assertUniqueMigrationPrefixes,
  planMigration,
  sortMigrationFiles,
} from "./migration-order.mjs";

const migrationsDir = path.join(process.cwd(), "migrations");
const RENAMED = "019_work_item_stop_delete.sql";
const LEGACY = "009_work_item_stop_delete.sql";

async function migrationFiles(): Promise<string[]> {
  return (await readdir(migrationsDir)).filter((file) => file.endsWith(".sql"));
}

function historicalName(file: string): string {
  return file === RENAMED ? LEGACY : file;
}

describe("migration prefixes", () => {
  it("gives every file on disk a unique numeric prefix, with stop/delete at 019", async () => {
    const files = await migrationFiles();
    assertUniqueMigrationPrefixes(files);
    assert.equal(files.includes(RENAMED), true);
    assert.equal(files.includes(LEGACY), false);
    assert.equal(files.includes("009_remove_products.sql"), true);

    const ordered = sortMigrationFiles(files);
    assert.equal(
      ordered[ordered.indexOf("018_flow_triggers.sql") + 1],
      RENAMED,
    );
    assert.equal(files.includes("019_semantic_facts.sql"), false);
    assert.equal(ordered[ordered.indexOf(RENAMED) + 1], "020_semantic_facts.sql");
    assert.ok(
      ordered.indexOf("009_remove_products.sql") <
        ordered.indexOf("010_work_proposals.sql"),
    );
    assert.deepEqual(
      ordered.map((file) => file.slice(0, 3)),
      ordered.map((file) => file.slice(0, 3)).sort(),
    );
  });

  it("rejects duplicate prefixes, a missing alias target, and a legacy name that is still a file", () => {
    assert.throws(
      () =>
        assertUniqueMigrationPrefixes([
          "009_remove_products.sql",
          "009_work_item_stop_delete.sql",
        ]),
      /Duplicate migration prefix 009: 009_remove_products\.sql and 009_work_item_stop_delete\.sql/,
    );
    assert.throws(
      () => assertUniqueMigrationPrefixes(["009_remove_products.sql", "9_other.sql"]),
      /Duplicate migration prefix 9/,
    );
    assert.throws(
      () => assertUniqueMigrationPrefixes(["001_init.sql"]),
      /019_work_item_stop_delete\.sql/,
    );
    assert.throws(
      () => assertUniqueMigrationPrefixes([LEGACY, RENAMED]),
      /still exists alongside 019_work_item_stop_delete\.sql/,
    );
    assert.throws(
      () => assertUniqueMigrationPrefixes(["notes.sql", RENAMED]),
      /numeric prefix/,
    );
  });

  it("treats the old 009 filename as already applied and the new name as pending", () => {
    const legacy = new Set([LEGACY, "009_remove_products.sql"]);
    assert.deepEqual(planMigration(RENAMED, legacy), {
      action: "record-alias",
      legacyName: LEGACY,
    });
    assert.deepEqual(planMigration(RENAMED, new Set([RENAMED, LEGACY])), {
      action: "skip",
    });
    assert.deepEqual(planMigration(RENAMED, new Set()), { action: "apply" });
    assert.deepEqual(planMigration("010_work_proposals.sql", legacy), {
      action: "apply",
    });
  });

  it("treats the old 019 semantic facts filename as already applied", () => {
    assert.deepEqual(
      planMigration("020_semantic_facts.sql", new Set(["019_semantic_facts.sql"])),
      { action: "record-alias", legacyName: "019_semantic_facts.sql" },
    );
    assert.deepEqual(planMigration("020_semantic_facts.sql", new Set()), {
      action: "apply",
    });
  });
});

describe("migration apply", () => {
  it("applies 019 once on a fresh database and creates the stop/delete columns", async () => {
    const files = await migrationFiles();
    const db = new PGlite();
    await db.exec(`
      create table schema_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      )
    `);
    const executed: string[] = [];
    await applyPendingMigrations({
      files,
      applied: [],
      readSql: (file) => readFile(path.join(migrationsDir, file), "utf8"),
      applyFile: async (file, sqlText) => {
        executed.push(file);
        await db.exec(sqlText);
        await db.query("insert into schema_migrations (name) values ($1)", [file]);
      },
      recordAlias: async () => {
        throw new Error("a fresh database has no legacy migration names");
      },
    });

    assert.deepEqual(executed, sortMigrationFiles(files));
    assert.equal(executed.filter((file) => file === RENAMED).length, 1);
    await db.query(
      "select stopped_at, stopped_by, deleted_at, deleted_by from work_items",
    );
    const index = await db.query<{ indexname: string }>(
      "select indexname from pg_indexes where indexname = 'idx_work_items_live'",
    );
    assert.equal(index.rows.length, 1);
    const ledger = await db.query<{ name: string }>(
      "select name from schema_migrations",
    );
    assert.equal(ledger.rows.some((row) => row.name === RENAMED), true);
    assert.equal(ledger.rows.some((row) => row.name === LEGACY), false);
  });

  it("records 019 without re-running SQL when the old 009 name is already applied", async () => {
    const files = await migrationFiles();
    const db = new PGlite();
    await db.exec(`
      create table schema_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      )
    `);
    for (const file of sortMigrationFiles(files)) {
      await db.exec(await readFile(path.join(migrationsDir, file), "utf8"));
      await db.query("insert into schema_migrations (name) values ($1)", [
        historicalName(file),
      ]);
    }

    const executed: string[] = [];
    const recorded: string[] = [];
    const applied = (
      await db.query<{ name: string }>("select name from schema_migrations")
    ).rows.map((row) => row.name);

    await applyPendingMigrations({
      files,
      applied,
      readSql: (file) => readFile(path.join(migrationsDir, file), "utf8"),
      applyFile: async (file) => {
        executed.push(file);
      },
      recordAlias: async (file, legacyName) => {
        assert.equal(legacyName, LEGACY);
        recorded.push(file);
        await db.query("insert into schema_migrations (name) values ($1)", [file]);
      },
    });

    assert.deepEqual(executed, []);
    assert.deepEqual(recorded, [RENAMED]);

    const againExecuted: string[] = [];
    const againRecorded: string[] = [];
    const after = (
      await db.query<{ name: string }>("select name from schema_migrations")
    ).rows.map((row) => row.name);
    await applyPendingMigrations({
      files,
      applied: after,
      readSql: async () => {
        throw new Error("sql should not be read once every name is recorded");
      },
      applyFile: async (file) => {
        againExecuted.push(file);
      },
      recordAlias: async (file) => {
        againRecorded.push(file);
      },
    });
    assert.equal(againExecuted.length, 0);
    assert.equal(againRecorded.length, 0);

    const names = new Set(after.concat(RENAMED));
    assert.equal(names.has(LEGACY), true);
    assert.equal(names.has(RENAMED), true);
    await db.query(
      "select stopped_at, stopped_by, deleted_at, deleted_by from work_items",
    );
  });

  it("validates the migrations directory when there is no DATABASE_URL", () => {
    const result = spawnSync(process.execPath, ["scripts/migrate.mjs"], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: { ...process.env, DATABASE_URL: "", DATABASE_URL_UNPOOLED: "" },
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /migrate: nothing to do/);
  });
});

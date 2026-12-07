/**
 * Migration filenames and the schema_migrations ledger.
 *
 * Both runners (scripts/migrate.mjs for Postgres, src/lib/db.ts for local
 * PGlite) store the filename in schema_migrations.name. A rename therefore
 * looks like a migration that has never run. MIGRATION_ALIASES maps the
 * current filename to older names that already mean it was applied. When
 * one of those names is in the ledger, the runner records the current
 * filename and does not execute the SQL again.
 *
 * 019_work_item_stop_delete.sql was 009_work_item_stop_delete.sql. It sorted
 * between 009_remove_products.sql and 010_work_proposals.sql only because
 * the rest of the filename broke the tie. The SQL adds columns and an index
 * with IF NOT EXISTS, and migrations 010–018 do not read those columns, so
 * a fresh database applies it as 019.
 *
 * 020_semantic_facts.sql was 019_semantic_facts.sql. It was written as 019
 * before the stop/delete rename landed, so both files ended up at 019. A
 * database migrated from that branch has the old name in its ledger.
 */

/** @type {Record<string, readonly string[]>} */
export const MIGRATION_ALIASES = {
  "019_work_item_stop_delete.sql": ["009_work_item_stop_delete.sql"],
  "020_semantic_facts.sql": ["019_semantic_facts.sql"],
};

/**
 * @param {string} filename
 * @returns {{ raw: string, value: number } | null}
 */
export function migrationPrefix(filename) {
  const match = /^(\d+)_/.exec(filename);
  if (!match) return null;
  return { raw: match[1], value: Number(match[1]) };
}

/**
 * Fail when two .sql files share a numeric prefix (009 and 9 count as the
 * same prefix) or when an alias points at a missing or still-present file.
 * @param {readonly string[]} files
 */
export function assertUniqueMigrationPrefixes(files) {
  /** @type {Map<number, { file: string, raw: string }>} */
  const seen = new Map();
  for (const file of files) {
    const prefix = migrationPrefix(file);
    if (!prefix) {
      throw new Error(
        `Migration ${file} must start with a numeric prefix, for example 019_name.sql`,
      );
    }
    const prev = seen.get(prefix.value);
    if (prev) {
      throw new Error(
        `Duplicate migration prefix ${prefix.raw}: ${prev.file} and ${file}`,
      );
    }
    seen.set(prefix.value, { file, raw: prefix.raw });
  }

  const fileSet = new Set(files);
  for (const [canonical, legacies] of Object.entries(MIGRATION_ALIASES)) {
    if (!fileSet.has(canonical)) {
      throw new Error(
        `Migration alias for ${canonical} has no matching file in the migrations directory`,
      );
    }
    for (const legacy of legacies) {
      if (!migrationPrefix(legacy)) {
        throw new Error(
          `Legacy migration name ${legacy} must start with a numeric prefix`,
        );
      }
      if (fileSet.has(legacy)) {
        throw new Error(
          `Legacy migration name ${legacy} still exists alongside ${canonical}`,
        );
      }
    }
  }
}

/**
 * Numeric prefix order. Equal-width zero-padded names match lexicographic
 * order; this also orders a future unpadded prefix deterministically.
 * @param {readonly string[]} files
 * @returns {string[]}
 */
export function sortMigrationFiles(files) {
  return [...files].sort((a, b) => {
    const pa = migrationPrefix(a);
    const pb = migrationPrefix(b);
    const av = pa ? pa.value : Number.POSITIVE_INFINITY;
    const bv = pb ? pb.value : Number.POSITIVE_INFINITY;
    if (av !== bv) return av - bv;
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  });
}

/**
 * @param {string} filename
 * @param {ReadonlySet<string>} applied
 * @returns {{ action: "skip" } | { action: "apply" } | { action: "record-alias", legacyName: string }}
 */
export function planMigration(filename, applied) {
  if (applied.has(filename)) return { action: "skip" };
  const legacyName = (MIGRATION_ALIASES[filename] ?? []).find((name) =>
    applied.has(name),
  );
  if (legacyName) return { action: "record-alias", legacyName };
  return { action: "apply" };
}

/**
 * Apply pending migrations in numeric order.
 *
 * `applyFile` must run the SQL and insert `file` into schema_migrations,
 * in one transaction when the driver has them. `recordAlias` must insert
 * `file` and must not run the SQL. The previous ledger row is left in place.
 *
 * @param {{
 *   files: readonly string[],
 *   applied: Iterable<string>,
 *   readSql: (file: string) => Promise<string>,
 *   applyFile: (file: string, sql: string) => Promise<void>,
 *   recordAlias: (file: string, legacyName: string) => Promise<void>,
 * }} options
 */
export async function applyPendingMigrations(options) {
  assertUniqueMigrationPrefixes(options.files);
  const done = new Set(options.applied);
  for (const file of sortMigrationFiles(options.files)) {
    const plan = planMigration(file, done);
    if (plan.action === "skip") continue;
    if (plan.action === "record-alias") {
      await options.recordAlias(file, plan.legacyName);
    } else {
      await options.applyFile(file, await options.readSql(file));
    }
    done.add(file);
  }
}

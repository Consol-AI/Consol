import { sql } from "@/lib/db";
import type { ActivatedPackRow } from "@/lib/packs/types";

type Row = {
  pack_id: string;
  activated_at: string | Date;
  activated_by: string;
};

function toRow(row: Row): ActivatedPackRow {
  return {
    packId: row.pack_id,
    activatedAt: new Date(row.activated_at).toISOString(),
    activatedBy: row.activated_by,
  };
}

export async function listActivatedPacks(
  organizationId: string,
): Promise<ActivatedPackRow[]> {
  const rows = await sql<Row>(
    `select pack_id, activated_at, activated_by
     from organization_capability_packs
     where organization_id = $1
     order by activated_at desc`,
    [organizationId],
  );
  return rows.map(toRow);
}

export async function isPackActivated(
  organizationId: string,
  packId: string,
): Promise<boolean> {
  const [row] = await sql<{ pack_id: string }>(
    `select pack_id from organization_capability_packs
     where organization_id = $1 and pack_id = $2
     limit 1`,
    [organizationId, packId],
  );
  return Boolean(row);
}

export async function recordPackActivation(input: {
  organizationId: string;
  packId: string;
  actorSub: string;
}): Promise<ActivatedPackRow> {
  const [row] = await sql<Row>(
    `insert into organization_capability_packs (
       organization_id, pack_id, activated_by
     ) values ($1, $2, $3)
     on conflict (organization_id, pack_id) do update
       set activated_by = excluded.activated_by
     returning pack_id, activated_at, activated_by`,
    [input.organizationId, input.packId, input.actorSub],
  );
  return toRow(row!);
}

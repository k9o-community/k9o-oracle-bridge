/**
 * k9o-oracle-bridge — CDC envelope normalisation.
 *
 *   - LogMiner vehicle: V$LOGMNR_CONTENTS rows; operation discriminator from
 *     `OPERATION` column (INSERT / UPDATE / DELETE / DDL / COMMIT / ROLLBACK)
 *   - GoldenGate vehicle: trail-file records; same op discriminator at extract time
 *
 *   Position cursor: Oracle SCN (System Change Number; monotone numeric).
 *   Use src/shared `parseNumericPosition`.
 *
 *   Important Oracle quirk: SCN is per-database; bridge-sync-state keys on
 *   (bridge_id, table_fqn) → last_scn allows per-table cursor independence.
 */

import {
  type Position,
  parseNumericPosition,
  type CdcOp,
  deepEqual,
} from "./shared/index.ts";
import { oracleRowToStackDocument, type TableMapping } from "./schema-mapper.ts";

export type OracleCdcSource = {
  /** Oracle SCN as decimal string */
  scn: string;
  /** Commit timestamp (unix ms; derived from TIMESTAMP column) */
  tsMs: number;
  /** PDB / database name */
  db: string;
  /** Fully-qualified "schema.table" — case-folded lowercase */
  table: string;
  /** Oracle transaction id (XID) — hex string */
  xid: string;
};

export type OracleCdcEnvelope = {
  op: CdcOp;
  source: OracleCdcSource;
  before: Record<string, string | null> | null;
  after: Record<string, string | null> | null;
  receivedAtMs: number;
};

export type NormalisedOracleCdcEvent = {
  op: CdcOp;
  tableFqn: string;
  scn: string;
  commitTsMs: number;
  document: Record<string, unknown> | null;
  primaryKeyValues: Record<string, unknown>;
  receivedAtMs: number;
};

/**
 * normaliseOracleEnvelope — convert raw Oracle CDC envelope to Stack-side event.
 */
export function normaliseOracleEnvelope(
  env: OracleCdcEnvelope,
  mappings: ReadonlyMap<string, TableMapping>,
): NormalisedOracleCdcEvent | null {
  const mapping = mappings.get(env.source.table);
  if (!mapping) return null;

  const rowSource: Record<string, string | null> | null =
    env.op === "d" ? env.before : env.after;

  const document = rowSource ? oracleRowToStackDocument(rowSource, mapping) : null;

  const primaryKeyValues: Record<string, unknown> = {};
  if (rowSource) {
    for (const pkCol of mapping.primaryKey) {
      const colMap = mapping.columns.find(c => c.vendorColumn === pkCol);
      if (colMap && pkCol in rowSource) {
        primaryKeyValues[colMap.k9oField] = document?.[colMap.k9oField] ?? null;
      }
    }
  }

  return {
    op: env.op,
    tableFqn: env.source.table,
    scn: env.source.scn,
    commitTsMs: env.source.tsMs,
    document,
    primaryKeyValues,
    receivedAtMs: env.receivedAtMs,
  };
}

/**
 * extractOraclePosition — pull Position from SCN.
 */
export function extractOraclePosition(env: OracleCdcEnvelope): Position {
  return parseNumericPosition(env.source.scn, "oracle-scn");
}

/**
 * classifyOracleOperation — convert Oracle OPERATION text to CdcOp.
 *
 *   "INSERT" → "c"
 *   "UPDATE" → "u"
 *   "DELETE" → "d"
 *   "SELECT_FOR_UPDATE" → "u" (treat as update intent)
 *   "DDL" → "unknown" (schema-evolution detected separately)
 *   "COMMIT" / "ROLLBACK" → "unknown" (transaction boundary; not row-event)
 *
 * Case-insensitive match.
 */
export function classifyOracleOperation(rawOp: string): CdcOp {
  const norm = rawOp.toUpperCase().trim();
  switch (norm) {
    case "INSERT": return "c";
    case "UPDATE": return "u";
    case "DELETE": return "d";
    case "SELECT_FOR_UPDATE": return "u";
    default: return "unknown";
  }
}

/**
 * compareScn — convenience comparator (uses src/shared via parseNumericPosition).
 */
export function compareScn(a: string, b: string): -1 | 0 | 1 {
  const aPos = parseNumericPosition(a, "oracle-scn");
  const bPos = parseNumericPosition(b, "oracle-scn");
  if (aPos.numeric < bPos.numeric) return -1;
  if (aPos.numeric > bPos.numeric) return 1;
  return 0;
}

/**
 * extractBeforeAfterDelta — compute per-column field diff for UPDATE events.
 */
export function extractBeforeAfterDelta(
  env: OracleCdcEnvelope,
  mapping: TableMapping,
): Record<string, { before: unknown; after: unknown }> {
  if (env.op !== "u" || !env.before || !env.after) return {};

  const delta: Record<string, { before: unknown; after: unknown }> = {};
  const beforeDoc = oracleRowToStackDocument(env.before, mapping);
  const afterDoc = oracleRowToStackDocument(env.after, mapping);

  const allFields = new Set<string>([
    ...Object.keys(beforeDoc),
    ...Object.keys(afterDoc),
  ]);
  for (const field of allFields) {
    const b = beforeDoc[field];
    const a = afterDoc[field];
    if (!deepEqual(b, a)) {
      delta[field] = { before: b, after: a };
    }
  }
  return delta;
}

/**
 * k9o-oracle-bridge — write-back path.
 *
 * Oracle bind variables use `:1`, `:2` (positional numeric) OR `:name` (named).
 * We use positional numeric for parity with Postgres bridge style. Identifiers
 * double-quoted "name" to preserve case (Oracle default-folds unquoted to
 * UPPER; we author lowercase identifiers via the case-fold convention).
 */

import {
  resolveConflict as sharedResolveConflict,
  buildAuditLedgerRow as sharedBuildAuditLedgerRow,
  type AuditLedgerRow,
  type WriteBackRequest,
  type ConflictResolution,
  type WriteOutcome,
} from "./shared/index.ts";
import { stackDocumentToOracleRow, validateOracleTableMapping, type TableMapping } from "./schema-mapper.ts";

export type { ConflictResolution, WriteOutcome };

export type OracleWriteOutcome = WriteOutcome;
export type OracleWriteBackRequest = Omit<WriteBackRequest, "vendorTargetFqn"> & {
  vendorTargetFqn: string;
  mapping: TableMapping;
};

export function resolveConflict(req: OracleWriteBackRequest): ConflictResolution {
  return sharedResolveConflict(req);
}

/**
 * buildInsertStatement — Oracle INSERT with :N positional bind variables.
 */
export function buildInsertStatement(
  mapping: TableMapping,
  document: Record<string, unknown>,
): { statement: string; values: (string | null)[]; bindNames: string[] } {
  validateOracleTableMapping(mapping);
  const row = stackDocumentToOracleRow(document, mapping);
  const cols = mapping.columns.filter(c => c.vendorColumn in row);
  if (cols.length === 0) throw new Error("buildInsertStatement: no mappable columns in document");

  const colNames = cols.map(c => `"${c.vendorColumn}"`).join(", ");
  const bindNames = cols.map((_, i) => `:${i + 1}`);
  const placeholders = bindNames.join(", ");
  const values = cols.map(c => row[c.vendorColumn] ?? null);

  const statement = `INSERT INTO ${quoteFqn(mapping.vendorTableFqn)} (${colNames}) VALUES (${placeholders})`;
  return { statement, values, bindNames };
}

/**
 * buildUpdateStatement — Oracle UPDATE keyed by PK.
 */
export function buildUpdateStatement(
  mapping: TableMapping,
  document: Record<string, unknown>,
  primaryKeyValues: Record<string, unknown>,
): { statement: string; values: (string | null)[]; bindNames: string[] } {
  validateOracleTableMapping(mapping);
  const row = stackDocumentToOracleRow(document, mapping);
  const pkSet = new Set(mapping.primaryKey);

  const setCols = mapping.columns.filter(c => c.vendorColumn in row && !pkSet.has(c.vendorColumn));
  if (setCols.length === 0) throw new Error("buildUpdateStatement: no non-PK columns to update");

  const setExpr = setCols.map((c, i) => `"${c.vendorColumn}" = :${i + 1}`).join(", ");
  const setValues = setCols.map(c => row[c.vendorColumn] ?? null);
  const setBindNames = setCols.map((_, i) => `:${i + 1}`);

  const pkCols = mapping.primaryKey;
  const pkColMaps = pkCols.map(pkc => mapping.columns.find(cm => cm.vendorColumn === pkc)!);
  const whereExpr = pkCols
    .map((c, i) => `"${c}" = :${setValues.length + i + 1}`)
    .join(" AND ");
  const pkBindNames = pkCols.map((_, i) => `:${setValues.length + i + 1}`);

  const pkValues: (string | null)[] = pkColMaps.map((colMap) => {
    const k9oField = colMap.k9oField;
    const value = primaryKeyValues[k9oField];
    if (value === null || value === undefined) {
      throw new Error(`buildUpdateStatement: primary key value missing for ${k9oField}`);
    }
    return String(value);
  });

  const statement = `UPDATE ${quoteFqn(mapping.vendorTableFqn)} SET ${setExpr} WHERE ${whereExpr}`;

  return {
    statement,
    values: [...setValues, ...pkValues],
    bindNames: [...setBindNames, ...pkBindNames],
  };
}

/**
 * buildDeleteStatement — Oracle DELETE keyed by PK.
 */
export function buildDeleteStatement(
  mapping: TableMapping,
  primaryKeyValues: Record<string, unknown>,
): { statement: string; values: (string | null)[]; bindNames: string[] } {
  validateOracleTableMapping(mapping);
  const pkCols = mapping.primaryKey;
  const pkColMaps = pkCols.map(pkc => mapping.columns.find(cm => cm.vendorColumn === pkc)!);
  const whereExpr = pkCols.map((c, i) => `"${c}" = :${i + 1}`).join(" AND ");
  const bindNames = pkCols.map((_, i) => `:${i + 1}`);

  const pkValues: (string | null)[] = pkColMaps.map((colMap) => {
    const k9oField = colMap.k9oField;
    const value = primaryKeyValues[k9oField];
    if (value === null || value === undefined) {
      throw new Error(`buildDeleteStatement: primary key value missing for ${k9oField}`);
    }
    return String(value);
  });

  const statement = `DELETE FROM ${quoteFqn(mapping.vendorTableFqn)} WHERE ${whereExpr}`;
  return { statement, values: pkValues, bindNames };
}

/**
 * quoteFqn — Oracle identifier quoting per "schema"."table" convention.
 */
function quoteFqn(fqn: string): string {
  return fqn.split(".").map(part => `"${part}"`).join(".");
}

/**
 * buildAuditLedgerRow — delegate to shared.
 */
export function buildAuditLedgerRow(
  bridgeId: string,
  targetTableFqn: string,
  op: string,
  outcome: OracleWriteOutcome,
  resolution: string,
  actor: { role: string; endUserId: string },
  options?: { vendorPosition?: string; notes?: string; nowMs?: number },
): AuditLedgerRow {
  return sharedBuildAuditLedgerRow(bridgeId, targetTableFqn, op, outcome, resolution, actor, options);
}

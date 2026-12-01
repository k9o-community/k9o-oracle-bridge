/**
 * k9o-oracle-bridge — Stack-collection ↔ Oracle schema mapper.
 *
 *   Oracle                       Kilimanjaro Stack
 *   ------                       ---------
 *   NUMBER                       string (precision preserved; banker arithmetic Stack-side)
 *                                — exception: NUMBER(38,0) → number when value fits Number.MAX_SAFE_INTEGER
 *   BINARY_FLOAT/BINARY_DOUBLE   number (IEEE 754)
 *   VARCHAR2/CHAR/NVARCHAR2/NCHAR string
 *   CLOB/NCLOB/LONG              string (LOB content streamed; oracle-driver-side)
 *   BLOB/RAW/LONG_RAW            string (base64-encoded)
 *   DATE                         string (ISO 8601 YYYY-MM-DD[THH:MM:SS])
 *   TIMESTAMP                    string (ISO 8601 with sub-second)
 *   TIMESTAMP WITH TIME ZONE     string (ISO 8601 with offset)
 *   TIMESTAMP WITH LOCAL TIME ZONE string (ISO 8601; converted to session TZ on read)
 *   INTERVAL DAY TO SECOND       string (ISO 8601 duration form: PnDTnHnMnS)
 *   INTERVAL YEAR TO MONTH       string (ISO 8601 duration form: PnYnM)
 *   XMLTYPE                      string (XML serialized; or object if parseable)
 *   JSON (21c+)                  object
 *   BOOLEAN (23c+)               boolean
 *   ROWID/UROWID                 string (preserved as text)
 *
 * Oracle column-name case-folding: by default UPPER (unquoted). We normalise
 * to lowercase k9oField + bracket-the-uppercase-vendor-column-with-quotes when
 * emitting SQL.
 */

import {
  type ColumnMapping as SharedColumnMapping,
  type TableMapping as SharedTableMapping,
  type StackType,
  canonicaliseTypeName,
  validateTableMappingShape,
  mapRowToDocument,
  mapDocumentToRow,
} from "./shared/index.ts";

export type OracleType =
  | "number" | "binary_float" | "binary_double"
  | "varchar2" | "char" | "nvarchar2" | "nchar"
  | "clob" | "nclob" | "long"
  | "blob" | "raw" | "long_raw"
  | "date" | "timestamp"
  | "timestamp_with_time_zone" | "timestamp_with_local_time_zone"
  | "interval_day_to_second" | "interval_year_to_month"
  | "xmltype"
  | "json"
  | "boolean"
  | "rowid" | "urowid"
  | "unknown";

const ORACLE_ALIASES: Readonly<Record<string, string>> = {
  "integer": "number",                            // SQL standard alias on Oracle
  "varchar": "varchar2",
  "timestamp with time zone": "timestamp_with_time_zone",
  "timestamp with local time zone": "timestamp_with_local_time_zone",
  "interval day to second": "interval_day_to_second",
  "interval year to month": "interval_year_to_month",
};

const ORACLE_KNOWN_SET: ReadonlySet<string> = new Set([
  "number", "binary_float", "binary_double",
  "varchar2", "char", "nvarchar2", "nchar",
  "clob", "nclob", "long",
  "blob", "raw", "long_raw",
  "date", "timestamp",
  "timestamp_with_time_zone", "timestamp_with_local_time_zone",
  "interval_day_to_second", "interval_year_to_month",
  "xmltype", "json", "boolean",
  "rowid", "urowid",
]);

export type ColumnMapping = SharedColumnMapping<OracleType>;
export type TableMapping = SharedTableMapping<OracleType>;

/**
 * canonicalOracleType — canonicalise Oracle type variants.
 */
export function canonicalOracleType(rawType: string): OracleType {
  return canonicaliseTypeName(rawType, ORACLE_ALIASES, ORACLE_KNOWN_SET) as OracleType;
}

/**
 * defaultStackType — map Oracle type to default Kilimanjaro Stack type.
 */
export function defaultStackType(oraType: OracleType): StackType {
  switch (oraType) {
    case "binary_float":
    case "binary_double":
      return "number";
    case "number":
    case "varchar2":
    case "char":
    case "nvarchar2":
    case "nchar":
    case "clob":
    case "nclob":
    case "long":
    case "blob":
    case "raw":
    case "long_raw":
    case "date":
    case "timestamp":
    case "timestamp_with_time_zone":
    case "timestamp_with_local_time_zone":
    case "interval_day_to_second":
    case "interval_year_to_month":
    case "xmltype":
    case "rowid":
    case "urowid":
      return "string";
    case "boolean":
      return "boolean";
    case "json":
      return "object";
    case "unknown":
      return "unknown";
    default: {
      const _exhaustive: never = oraType;
      void _exhaustive;
      return "unknown";
    }
  }
}

/**
 * validateOracleTableMapping — vendorTableFqn shape: "schema.table" (Oracle has
 * no database layer at this granularity; PDB awareness deferred to driver-side).
 * Case-folded to lowercase by convention; SQL emission re-quotes.
 */
export function validateOracleTableMapping(t: TableMapping): void {
  validateTableMappingShape(t, ORACLE_KNOWN_SET as ReadonlySet<OracleType>);
  if (!/^[a-z_][a-z0-9_$#]*\.[a-z_][a-z0-9_$#]*$/.test(t.vendorTableFqn)) {
    throw new Error(`Oracle vendorTableFqn must be "schema.table" lowercase: got "${t.vendorTableFqn}".`);
  }
  // Pre-12.2 30-char enforcement on table-part
  const tablePart = t.vendorTableFqn.split(".")[1] ?? "";
  if (tablePart.length > 30) {
    throw new Error(`Oracle table identifier "${tablePart}" exceeds 30-char back-compat limit.`);
  }
}

/**
 * oracleRowToStackDocument — row → document.
 */
export function oracleRowToStackDocument(
  row: Record<string, string | null>,
  mapping: TableMapping,
): Record<string, unknown> {
  return mapRowToDocument(row, mapping, defaultStackType);
}

/**
 * stackDocumentToOracleRow — document → row.
 */
export function stackDocumentToOracleRow(
  doc: Record<string, unknown>,
  mapping: TableMapping,
): Record<string, string | null> {
  return mapDocumentToRow(doc, mapping, defaultStackType);
}

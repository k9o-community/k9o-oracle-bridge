import { describe, expect, test } from "bun:test";
import {
  canonicalOracleType,
  defaultStackType,
  validateOracleTableMapping,
  oracleRowToStackDocument,
  stackDocumentToOracleRow,
  type TableMapping,
} from "../src/schema-mapper.ts";

describe("canonicalOracleType", () => {
  test("canonical names pass through", () => {
    expect(canonicalOracleType("number")).toBe("number");
    expect(canonicalOracleType("varchar2")).toBe("varchar2");
    expect(canonicalOracleType("clob")).toBe("clob");
  });

  test("applies aliases", () => {
    expect(canonicalOracleType("integer")).toBe("number");
    expect(canonicalOracleType("varchar")).toBe("varchar2");
    expect(canonicalOracleType("timestamp with time zone")).toBe("timestamp_with_time_zone");
    expect(canonicalOracleType("interval day to second")).toBe("interval_day_to_second");
  });

  test("strips parameter suffix", () => {
    expect(canonicalOracleType("number(10,2)")).toBe("number");
    expect(canonicalOracleType("varchar2(255)")).toBe("varchar2");
  });

  test("unknown types fold", () => {
    expect(canonicalOracleType("bfile")).toBe("unknown");
  });
});

describe("defaultStackType", () => {
  test("BINARY_FLOAT/BINARY_DOUBLE → number", () => {
    expect(defaultStackType("binary_float")).toBe("number");
    expect(defaultStackType("binary_double")).toBe("number");
  });

  test("NUMBER preserved as string (precision)", () => {
    expect(defaultStackType("number")).toBe("string");
  });

  test("strings", () => {
    expect(defaultStackType("varchar2")).toBe("string");
    expect(defaultStackType("clob")).toBe("string");
    expect(defaultStackType("raw")).toBe("string");
  });

  test("BOOLEAN (23c+) → boolean", () => {
    expect(defaultStackType("boolean")).toBe("boolean");
  });

  test("JSON → object", () => {
    expect(defaultStackType("json")).toBe("object");
  });
});

describe("validateOracleTableMapping", () => {
  const goodMapping: TableMapping = {
    bridgeId: "b1",
    collectionSlug: "users",
    vendorTableFqn: "hr.users",
    columns: [
      { vendorColumn: "id", vendorType: "number", k9oField: "id", nullable: false },
      { vendorColumn: "name", vendorType: "varchar2", k9oField: "name", nullable: false },
    ],
    primaryKey: ["id"],
  };

  test("accepts schema.table", () => {
    expect(() => validateOracleTableMapping(goodMapping)).not.toThrow();
  });

  test("rejects single-part identifier", () => {
    expect(() => validateOracleTableMapping({ ...goodMapping, vendorTableFqn: "users" })).toThrow();
  });

  test("rejects table-part exceeding 30 chars (back-compat)", () => {
    expect(() => validateOracleTableMapping({ ...goodMapping, vendorTableFqn: `hr.${"a".repeat(31)}` })).toThrow(/30-char/);
  });

  test("accepts $ and # in identifiers", () => {
    expect(() => validateOracleTableMapping({ ...goodMapping, vendorTableFqn: "dba$ops.system#log" })).not.toThrow();
  });
});

describe("oracleRowToStackDocument + stackDocumentToOracleRow", () => {
  const mapping: TableMapping = {
    bridgeId: "b1",
    collectionSlug: "users",
    vendorTableFqn: "hr.users",
    columns: [
      { vendorColumn: "user_id", vendorType: "number", k9oField: "userId", nullable: false },
      { vendorColumn: "is_active", vendorType: "boolean", k9oField: "isActive", nullable: false },
      { vendorColumn: "display_name", vendorType: "varchar2", k9oField: "displayName", nullable: true },
    ],
    primaryKey: ["user_id"],
  };

  test("row → document — NUMBER preserved as string", () => {
    const doc = oracleRowToStackDocument({ user_id: "1234567890123456789", is_active: "t", display_name: "Alice" }, mapping);
    expect(doc.userId).toBe("1234567890123456789");
    expect(doc.isActive).toBe(true);
    expect(doc.displayName).toBe("Alice");
  });

  test("document → row reverses cleanly", () => {
    const row = stackDocumentToOracleRow({ userId: "42", isActive: false, displayName: "Bob" }, mapping);
    expect(row.user_id).toBe("42");
    expect(row.is_active).toBe("f");
    expect(row.display_name).toBe("Bob");
  });

  test("nullable field passes through null", () => {
    const row = stackDocumentToOracleRow({ userId: "1", isActive: true, displayName: null }, mapping);
    expect(row.display_name).toBe(null);
    expect(row.user_id).toBe("1");
    expect(row.is_active).toBe("t");
  });

  test("unmapped k9oFields dropped on row build", () => {
    const row = stackDocumentToOracleRow({ userId: "1", isActive: true, displayName: "x", extra: "ignored" }, mapping);
    expect("extra" in row).toBe(false);
    expect(Object.keys(row).length).toBe(3);
  });
});

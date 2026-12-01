import { describe, expect, test } from "bun:test";
import {
  normaliseOracleEnvelope,
  extractOraclePosition,
  classifyOracleOperation,
  compareScn,
  extractBeforeAfterDelta,
  type OracleCdcEnvelope,
} from "../src/cdc.ts";
import type { TableMapping } from "../src/schema-mapper.ts";

const mapping: TableMapping = {
  bridgeId: "b1",
  collectionSlug: "users",
  vendorTableFqn: "hr.users",
  columns: [
    { vendorColumn: "id", vendorType: "number", k9oField: "id", nullable: false },
    { vendorColumn: "name", vendorType: "varchar2", k9oField: "name", nullable: false },
    { vendorColumn: "active", vendorType: "boolean", k9oField: "active", nullable: false },
  ],
  primaryKey: ["id"],
};

const baseEnv = (op: "c" | "u" | "d", after: Record<string, string | null> | null, before: Record<string, string | null> | null = null): OracleCdcEnvelope => ({
  op,
  source: {
    scn: "1500000001",
    tsMs: 1700000000000,
    db: "ORCL",
    table: "hr.users",
    xid: "1F.0009.000007E2",
  },
  before,
  after,
  receivedAtMs: 1700000001000,
});

describe("classifyOracleOperation", () => {
  test("known ops case-insensitive", () => {
    expect(classifyOracleOperation("INSERT")).toBe("c");
    expect(classifyOracleOperation("insert")).toBe("c");
    expect(classifyOracleOperation("UPDATE")).toBe("u");
    expect(classifyOracleOperation("DELETE")).toBe("d");
    expect(classifyOracleOperation("SELECT_FOR_UPDATE")).toBe("u");
  });

  test("DDL / COMMIT / ROLLBACK fold to unknown", () => {
    expect(classifyOracleOperation("DDL")).toBe("unknown");
    expect(classifyOracleOperation("COMMIT")).toBe("unknown");
    expect(classifyOracleOperation("ROLLBACK")).toBe("unknown");
  });
});

describe("normaliseOracleEnvelope", () => {
  test("create envelope produces normalised event", () => {
    const env = baseEnv("c", { id: "5", name: "Alice", active: "1" });
    const result = normaliseOracleEnvelope(env, new Map([[mapping.vendorTableFqn, mapping]]));
    expect(result?.op).toBe("c");
    expect(result?.tableFqn).toBe("hr.users");
    expect(result?.scn).toBe("1500000001");
    expect(result?.document?.id).toBe("5");  // NUMBER preserved as string
    expect(result?.document?.name).toBe("Alice");
    expect(result?.primaryKeyValues).toEqual({ id: "5" });
  });

  test("delete envelope uses before", () => {
    const env = baseEnv("d", null, { id: "9", name: "Gone", active: "0" });
    const result = normaliseOracleEnvelope(env, new Map([[mapping.vendorTableFqn, mapping]]));
    expect(result?.op).toBe("d");
    expect(result?.primaryKeyValues).toEqual({ id: "9" });
  });

  test("unmapped table returns null", () => {
    const env = baseEnv("c", { id: "1" });
    env.source.table = "other.table";
    expect(normaliseOracleEnvelope(env, new Map([[mapping.vendorTableFqn, mapping]]))).toBeNull();
  });
});

describe("extractOraclePosition + compareScn", () => {
  test("returns oracle-scn kind Position", () => {
    const env = baseEnv("c", { id: "1" });
    const pos = extractOraclePosition(env);
    expect(pos.kind).toBe("oracle-scn");
    expect(pos.numeric).toBe(1500000001n);
  });

  test("compareScn returns -1/0/1", () => {
    expect(compareScn("100", "200")).toBe(-1);
    expect(compareScn("200", "100")).toBe(1);
    expect(compareScn("500", "500")).toBe(0);
  });
});

describe("extractBeforeAfterDelta", () => {
  test("update returns changed fields only", () => {
    const env = baseEnv("u", { id: "5", name: "New", active: "1" }, { id: "5", name: "Old", active: "1" });
    const delta = extractBeforeAfterDelta(env, mapping);
    expect("name" in delta).toBe(true);
    expect(delta.name?.before).toBe("Old");
    expect(delta.name?.after).toBe("New");
    expect("active" in delta).toBe(false);
  });

  test("create returns empty", () => {
    const env = baseEnv("c", { id: "1", name: "x", active: "1" });
    expect(extractBeforeAfterDelta(env, mapping)).toEqual({});
  });
});

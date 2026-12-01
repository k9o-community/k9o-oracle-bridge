import { describe, expect, test, beforeEach } from "bun:test";
import { install, addTableMapping, addConflictPolicy, handleCdcTick, runWriteBack, uninstall, resetAll } from "../src/main.ts";
import type { TableMapping } from "../src/schema-mapper.ts";
import type { OracleCdcEnvelope } from "../src/cdc.ts";

const mapping: TableMapping = {
  bridgeId: "b1",
  collectionSlug: "users",
  vendorTableFqn: "hr.users",
  columns: [
    { vendorColumn: "id", vendorType: "number", k9oField: "id", nullable: false },
    { vendorColumn: "name", vendorType: "varchar2", k9oField: "name", nullable: false },
  ],
  primaryKey: ["id"],
};

const config = {
  bridgeId: "b1",
  connectionString: "user/pass@host:1521/orcl",
  cdcVehicle: "logminer" as const,
  serviceName: "orcl",
};

const env = (op: "c" | "u" | "d", scn: string, row: Record<string, string | null> | null): OracleCdcEnvelope => ({
  op,
  source: { scn, tsMs: 1700000000000, db: "ORCL", table: "hr.users", xid: "1F.0009.000007E2" },
  before: op === "d" ? row : null,
  after: op === "d" ? null : row,
  receivedAtMs: 1700000001000,
});

describe("install + addTableMapping + addConflictPolicy", () => {
  beforeEach(() => resetAll());

  test("install registers", () => {
    const b = install(config, [mapping]);
    expect(b.config.bridgeId).toBe("b1");
    expect(b.mappings.size).toBe(1);
  });

  test("addTableMapping / addConflictPolicy rejection on unknown bridge", () => {
    expect(() => addTableMapping("nope", mapping)).toThrow();
    expect(() => addConflictPolicy("nope", "x", { strategy: "last_write_wins" })).toThrow();
  });
});

describe("handleCdcTick", () => {
  beforeEach(() => resetAll());

  test("processes envelopes + advances SCN position", () => {
    install(config, [mapping]);
    const result = handleCdcTick("b1", [
      env("c", "100", { id: "1", name: "x" }),
      env("u", "200", { id: "1", name: "y" }),
    ]);
    expect(result.events.length).toBe(2);
    expect(result.advancedToPosition.raw).toBe("200");
  });

  test("unmapped table filtered", () => {
    install(config);
    const result = handleCdcTick("b1", [env("c", "100", { id: "1", name: "x" })]);
    expect(result.events.length).toBe(0);
  });
});

describe("runWriteBack", () => {
  beforeEach(() => resetAll());

  test("create produces INSERT", () => {
    install(config, [mapping]);
    const result = runWriteBack("b1", {
      op: "create", vendorTargetFqn: "hr.users", mapping,
      document: { id: "5", name: "Alice" }, primaryKeyValues: { id: "5" },
      vendorPreImage: null, actorRole: "PROJECT_END_USER", endUserId: "u1",
    });
    expect(result.outcome.kind).toBe("built");
    expect(result.statement).toContain("INSERT INTO");
    expect(result.statement).toContain(`"hr"."users"`);
  });

  test("update produces UPDATE", () => {
    install(config, [mapping]);
    const result = runWriteBack("b1", {
      op: "update", vendorTargetFqn: "hr.users", mapping,
      document: { id: "5", name: "New" }, primaryKeyValues: { id: "5" },
      vendorPreImage: { id: "5", name: "Old" }, actorRole: "PROJECT_END_USER", endUserId: "u1",
    });
    expect(result.outcome.kind).toBe("built");
    expect(result.statement).toContain("UPDATE");
  });

  test("delete produces DELETE", () => {
    install(config, [mapping]);
    const result = runWriteBack("b1", {
      op: "delete", vendorTargetFqn: "hr.users", mapping,
      document: null, primaryKeyValues: { id: "5" },
      vendorPreImage: { id: "5", name: "Doomed" }, actorRole: "PROJECT_END_USER", endUserId: "u1",
    });
    expect(result.outcome.kind).toBe("built");
    expect(result.statement).toContain("DELETE");
  });
});

describe("uninstall", () => {
  beforeEach(() => resetAll());

  test("idempotent", () => {
    install(config);
    expect(uninstall("b1")).toBe(true);
    expect(uninstall("b1")).toBe(false);
  });
});

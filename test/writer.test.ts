import { describe, expect, test } from "bun:test";
import {
  buildInsertStatement,
  buildUpdateStatement,
  buildDeleteStatement,
  resolveConflict,
  buildAuditLedgerRow,
} from "../src/writer.ts";
import type { TableMapping } from "../src/schema-mapper.ts";

const mapping: TableMapping = {
  bridgeId: "b1",
  collectionSlug: "users",
  vendorTableFqn: "hr.users",
  columns: [
    { vendorColumn: "id", vendorType: "number", k9oField: "id", nullable: false },
    { vendorColumn: "name", vendorType: "varchar2", k9oField: "name", nullable: false },
    { vendorColumn: "email", vendorType: "varchar2", k9oField: "email", nullable: true },
  ],
  primaryKey: ["id"],
};

describe("buildInsertStatement", () => {
  test("Oracle INSERT with :N positional binds + double-quoted identifiers", () => {
    const { statement, values, bindNames } = buildInsertStatement(mapping, { id: "5", name: "Alice", email: "a@x" });
    expect(statement).toBe(`INSERT INTO "hr"."users" ("id", "name", "email") VALUES (:1, :2, :3)`);
    expect(values).toEqual(["5", "Alice", "a@x"]);
    expect(bindNames).toEqual([":1", ":2", ":3"]);
  });
});

describe("buildUpdateStatement", () => {
  test("Oracle UPDATE with :N binds + WHERE PK", () => {
    const { statement, values, bindNames } = buildUpdateStatement(mapping, { id: "5", name: "Updated", email: "u@x" }, { id: "5" });
    expect(statement).toContain(`"name" = :1`);
    expect(statement).toContain(`"email" = :2`);
    expect(statement).toContain(`WHERE "id" = :3`);
    expect(values).toEqual(["Updated", "u@x", "5"]);
    expect(bindNames.length).toBe(3);
  });

  test("rejects missing PK value", () => {
    expect(() => buildUpdateStatement(mapping, { name: "x", email: "y" }, {})).toThrow(/primary key/);
  });
});

describe("buildDeleteStatement", () => {
  test("Oracle DELETE keyed by PK", () => {
    const { statement, values, bindNames } = buildDeleteStatement(mapping, { id: "99" });
    expect(statement).toBe(`DELETE FROM "hr"."users" WHERE "id" = :1`);
    expect(values).toEqual(["99"]);
    expect(bindNames).toEqual([":1"]);
  });
});

describe("resolveConflict delegates to shared", () => {
  test("last_write_wins default proceeds", () => {
    const r = resolveConflict({
      op: "update",
      vendorTargetFqn: "hr.users",
      mapping,
      document: { id: "1", name: "x" },
      primaryKeyValues: { id: "1" },
      vendorPreImage: { id: "1", name: "y" },
      actorRole: "PROJECT_END_USER",
      endUserId: "u1",
    });
    expect(r.decision).toBe("proceed");
  });
});

describe("buildAuditLedgerRow", () => {
  test("populates Oracle outcome correctly with SCN as vendor_position", () => {
    const row = buildAuditLedgerRow(
      "b1",
      "hr.users",
      "update",
      { kind: "applied", statement: `UPDATE "hr"."users" SET "name" = :1`, rowsAffected: 1 },
      "stack_won",
      { role: "PROJECT_END_USER", endUserId: "u1" },
      { vendorPosition: "1500000001" },
    );
    expect(row.bridge_id).toBe("b1");
    expect(row.vendor_table_fqn).toBe("hr.users");
    expect(row.vendor_position).toBe("1500000001");
    expect(row.statement_hash.length).toBe(16);
  });
});

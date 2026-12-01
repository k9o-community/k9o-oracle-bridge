import { describe, expect, test } from "bun:test";
import {
  validateConnectionString,
  deriveCdcVehicle,
  validateServiceName,
  validateOracleIdentifier,
  validateBridgeConfig,
  redactConnectionString,
} from "../src/auth.ts";

describe("validateConnectionString — Easy Connect", () => {
  test("accepts user/password@host", () => {
    expect(() => validateConnectionString("user/pass@db.example.com")).not.toThrow();
  });

  test("accepts user/password@host:port/service", () => {
    expect(() => validateConnectionString("user/pass@host:1521/orcl")).not.toThrow();
  });

  test("rejects missing /password", () => {
    expect(() => validateConnectionString("user@host")).toThrow(/\/password/);
  });

  test("rejects missing @host", () => {
    expect(() => validateConnectionString("user/pass")).toThrow(/@/);
  });
});

describe("validateConnectionString — DESCRIPTION TCPS form", () => {
  test("accepts well-formed DESCRIPTION", () => {
    const s = "user/pass@(DESCRIPTION=(ADDRESS=(PROTOCOL=tcps)(HOST=h)(PORT=2484))(CONNECT_DATA=(SERVICE_NAME=orcl)))";
    expect(() => validateConnectionString(s)).not.toThrow();
  });

  test("rejects DESCRIPTION missing PROTOCOL", () => {
    const s = "user/pass@(DESCRIPTION=(ADDRESS=(HOST=h)(PORT=2484))(CONNECT_DATA=(SERVICE_NAME=orcl)))";
    expect(() => validateConnectionString(s)).toThrow(/PROTOCOL/);
  });

  test("rejects DESCRIPTION missing SERVICE_NAME or SID", () => {
    const s = "user/pass@(DESCRIPTION=(ADDRESS=(PROTOCOL=tcps)(HOST=h)(PORT=2484)))";
    expect(() => validateConnectionString(s)).toThrow(/SERVICE_NAME/);
  });
});

describe("validateConnectionString — Wallet form", () => {
  test("accepts /@alias", () => {
    expect(() => validateConnectionString("/@prod_wallet")).not.toThrow();
  });

  test("rejects bare /@", () => {
    expect(() => validateConnectionString("/@")).toThrow();
  });
});

describe("deriveCdcVehicle", () => {
  test("defaults to logminer", () => {
    expect(deriveCdcVehicle()).toBe("logminer");
    expect(deriveCdcVehicle(undefined)).toBe("logminer");
  });

  test("preserves explicit goldengate", () => {
    expect(deriveCdcVehicle("goldengate")).toBe("goldengate");
  });
});

describe("validateServiceName", () => {
  test("accepts valid", () => {
    expect(() => validateServiceName("ORCL")).not.toThrow();
    expect(() => validateServiceName("pdb1.example.com")).not.toThrow();
  });

  test("rejects empty / too long / bad chars", () => {
    expect(() => validateServiceName("")).toThrow();
    expect(() => validateServiceName("A".repeat(65))).toThrow();
    expect(() => validateServiceName("bad name")).toThrow();
  });
});

describe("validateOracleIdentifier", () => {
  test("accepts 30-char identifier (strict back-compat)", () => {
    expect(() => validateOracleIdentifier("a".repeat(30))).not.toThrow();
  });

  test("rejects 31-char in strict", () => {
    expect(() => validateOracleIdentifier("a".repeat(31))).toThrow(/30-char/);
  });

  test("accepts 128-char in non-strict (12.2+)", () => {
    expect(() => validateOracleIdentifier("a".repeat(128), false)).not.toThrow();
    expect(() => validateOracleIdentifier("a".repeat(129), false)).toThrow();
  });

  test("accepts Oracle-special chars $ and #", () => {
    expect(() => validateOracleIdentifier("dba$users")).not.toThrow();
    expect(() => validateOracleIdentifier("sys#temp")).not.toThrow();
  });
});

describe("validateBridgeConfig + redactConnectionString", () => {
  test("happy path", () => {
    const c = {
      bridgeId: "oracle-prod",
      connectionString: "user/pass@host:1521/orcl",
      serviceName: "orcl",
    };
    expect(() => validateBridgeConfig(c)).not.toThrow();
  });

  test("redacts password in Easy Connect", () => {
    const r = redactConnectionString("user/secret@host:1521/orcl");
    expect(r).toContain("user/****@");
    expect(r).not.toContain("secret");
  });

  test("wallet form pass-through", () => {
    expect(redactConnectionString("/@my_wallet")).toBe("/@my_wallet");
  });

  test("DESCRIPTION pass-through", () => {
    const s = "user/pass@(DESCRIPTION=(ADDRESS=(PROTOCOL=tcps)(HOST=h)(PORT=2484))(CONNECT_DATA=(SERVICE_NAME=orcl)))";
    expect(redactConnectionString(s)).toBe(s);
  });
});

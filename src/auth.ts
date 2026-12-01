/**
 * k9o-oracle-bridge — Oracle connection-string storage + validation.
 *
 * Three supported connection-string forms at v1.0.0:
 *
 *   1. Easy Connect:    "user/password@host:port/service_name"
 *      OR with TCPS:    "user/password@(DESCRIPTION=(ADDRESS=(PROTOCOL=tcps)(HOST=h)(PORT=2484))(CONNECT_DATA=(SERVICE_NAME=svc)))"
 *
 *   2. TNS Name:        "user/password@tns_alias"   (requires TNS_ADMIN env + tnsnames.ora)
 *
 *   3. Wallet auth:     "/@wallet_alias"            (requires WALLET_LOCATION env + wallet contents)
 *
 * CDC vehicles:
 *
 *   - LogMiner (default; open) — analyses redo logs; requires SYSDBA grant for
 *     `DBMS_LOGMNR.START_LOGMNR` + SUPPLEMENTAL_LOG_DATA enabled on the source
 *   - GoldenGate (opt-in; license-bearing) — `useGoldenGate: true` switches to
 *     GG trail-file consumption (requires GG extract + replicat configured)
 */

import { validateBridgeIdentifier } from "./shared/index.ts";

export type CdcVehicle = "logminer" | "goldengate";

export type BridgeConnectionConfig = {
  /** Oracle connection string (Easy Connect / TNS / Wallet form) */
  connectionString: string;
  /** CDC vehicle — defaults to "logminer" */
  cdcVehicle: CdcVehicle;
  /** Oracle SID or SERVICE_NAME — used as a sanity hint (also in connectionString) */
  serviceName: string;
  /** Bridge identifier (operator-chosen) */
  bridgeId: string;
  /** Wallet location override (env var WALLET_LOCATION preferred if set) */
  walletLocation?: string;
  /** Failover group for RAC awareness */
  failoverGroup?: string;
};

/**
 * validateConnectionString — defensive shape check.
 *
 * Recognises:
 *   - Easy Connect form: `user/password@host[:port][/service]`
 *   - TNS Name form:     `user/password@tns_alias`
 *   - Wallet form:       `/@wallet_alias`
 *   - TCPS form:         (DESCRIPTION=...) — must contain PROTOCOL + HOST + PORT + (SERVICE_NAME|SID)
 */
export function validateConnectionString(s: string): void {
  if (!s) throw new Error("connectionString is empty.");

  // Wallet form: starts with "/@"
  if (s.startsWith("/@")) {
    if (s.length < 3) throw new Error("connectionString wallet form requires alias after '/@'.");
    return;
  }

  // TCPS DESCRIPTION form
  if (s.includes("(DESCRIPTION=")) {
    if (!/\(PROTOCOL=(tcps|TCPS|tcp|TCP)\)/.test(s)) {
      throw new Error("connectionString DESCRIPTION missing PROTOCOL.");
    }
    if (!/\(HOST=/.test(s)) throw new Error("connectionString DESCRIPTION missing HOST.");
    if (!/\(PORT=/.test(s)) throw new Error("connectionString DESCRIPTION missing PORT.");
    if (!/\((SERVICE_NAME|SID)=/.test(s)) {
      throw new Error("connectionString DESCRIPTION missing SERVICE_NAME or SID.");
    }
    return;
  }

  // Easy Connect / TNS form: `user/password@host_or_alias[:port][/service]`
  const atIdx = s.indexOf("@");
  if (atIdx < 1) throw new Error("connectionString missing '@' separator.");
  const userPart = s.slice(0, atIdx);
  if (!userPart.includes("/")) {
    throw new Error("connectionString user-part missing '/password' separator.");
  }
  const hostPart = s.slice(atIdx + 1);
  if (!hostPart) throw new Error("connectionString missing host/alias after '@'.");
}

/**
 * deriveCdcVehicle — explicit config takes precedence; defaults to logminer.
 */
export function deriveCdcVehicle(explicit?: CdcVehicle): CdcVehicle {
  return explicit ?? "logminer";
}

/**
 * validateServiceName — Oracle service / SID identifier rules.
 *
 * Service names are case-insensitive on Oracle side; accept letters / digits /
 * underscore / hyphen / dot. Maximum length 64 (effective practical limit).
 */
export function validateServiceName(name: string): void {
  if (!name) throw new Error("serviceName is empty.");
  if (name.length > 64) throw new Error("serviceName exceeds 64-char limit.");
  if (!/^[a-zA-Z_][a-zA-Z0-9_.-]*$/.test(name)) {
    throw new Error(`serviceName must be letters/digits/underscore/hyphen/dot: got "${name}".`);
  }
}

/**
 * validateOracleIdentifier — Oracle SQL identifier rules.
 *
 * Oracle pre-12.2: 30 char max. Oracle 12.2+: 128 char max (LONG IDENTIFIERS).
 * We enforce 30 for back-compat as default; pass strict=false to relax to 128.
 */
export function validateOracleIdentifier(name: string, strict = true): void {
  if (!name) throw new Error("identifier is empty.");
  const limit = strict ? 30 : 128;
  if (name.length > limit) {
    throw new Error(`Oracle identifier exceeds ${limit}-char limit${strict ? " (pre-12.2 back-compat)" : ""}.`);
  }
  // Oracle identifier: letter + (letters/digits/underscore/$/#); case-insensitive on the wire
  if (!/^[a-z_][a-z0-9_$#]*$/i.test(name)) {
    throw new Error(`Oracle identifier must be letter-start + letters/digits/underscore/$/#: got "${name}".`);
  }
}

/**
 * validateBridgeConfig — full shape validation.
 */
export function validateBridgeConfig(c: Partial<BridgeConnectionConfig>): asserts c is BridgeConnectionConfig {
  if (!c.bridgeId) throw new Error("bridgeId is required.");
  validateBridgeIdentifier(c.bridgeId, "bridgeId");
  validateConnectionString(c.connectionString ?? "");
  c.cdcVehicle = deriveCdcVehicle(c.cdcVehicle);
  validateServiceName(c.serviceName ?? "");
}

/**
 * redactConnectionString — strip password from Easy Connect / TNS form.
 *
 * Easy Connect: `user/password@host` → `user/****@host`
 * Wallet:       `/@alias` → `/@alias` (no password to redact)
 * DESCRIPTION:  pass-through (no password in DESCRIPTION blocks per convention)
 */
export function redactConnectionString(s: string): string {
  if (!s) return "";
  if (s.startsWith("/@")) return s;
  if (s.includes("(DESCRIPTION=")) return s;

  const atIdx = s.indexOf("@");
  if (atIdx < 1) return "(unparseable connection string)";
  const userPart = s.slice(0, atIdx);
  const hostPart = s.slice(atIdx);
  const slashIdx = userPart.indexOf("/");
  if (slashIdx < 0) return s;  // no password to redact
  const userName = userPart.slice(0, slashIdx);
  return `${userName}/****${hostPart}`;
}

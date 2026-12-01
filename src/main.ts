/**
 * k9o-oracle-bridge — orchestration + bidirectional sync state machine.
 */

import { type Position, processConsumerTick, comparePositions, withRegisteredPolicy } from "./shared/index.ts";
import {
  type BridgeConnectionConfig,
  validateBridgeConfig,
  deriveCdcVehicle,
  redactConnectionString,
} from "./auth.ts";
import { type TableMapping } from "./schema-mapper.ts";
import {
  type OracleCdcEnvelope,
  type NormalisedOracleCdcEvent,
  normaliseOracleEnvelope,
  extractOraclePosition,
} from "./cdc.ts";
import {
  type OracleWriteBackRequest,
  type OracleWriteOutcome,
  resolveConflict,
  buildInsertStatement,
  buildUpdateStatement,
  buildDeleteStatement,
  buildAuditLedgerRow,
} from "./writer.ts";

export type InstalledBridge = {
  config: BridgeConnectionConfig;
  mappings: Map<string, TableMapping>;
  conflictPolicies: Map<string, { strategy: string; stackTsField?: string; vendorTsField?: string }>;
  lastConfirmedPosition: Position;
};

const installed = new Map<string, InstalledBridge>();

export function install(
  config: Partial<BridgeConnectionConfig>,
  initialMappings: readonly TableMapping[] = [],
): InstalledBridge {
  validateBridgeConfig(config);
  config.cdcVehicle = deriveCdcVehicle(config.cdcVehicle);
  const bridge: InstalledBridge = {
    config,
    mappings: new Map(initialMappings.map(m => [m.vendorTableFqn, m])),
    conflictPolicies: new Map(),
    lastConfirmedPosition: { kind: "oracle-scn", raw: "", numeric: 0n },
  };
  installed.set(config.bridgeId, bridge);
  return bridge;
}

export function addTableMapping(bridgeId: string, mapping: TableMapping): void {
  const bridge = installed.get(bridgeId);
  if (!bridge) throw new Error(`bridge "${bridgeId}" not installed`);
  bridge.mappings.set(mapping.vendorTableFqn, mapping);
}

export function addConflictPolicy(
  bridgeId: string,
  tableFqn: string,
  policy: { strategy: string; stackTsField?: string; vendorTsField?: string },
): void {
  const bridge = installed.get(bridgeId);
  if (!bridge) throw new Error(`bridge "${bridgeId}" not installed`);
  bridge.conflictPolicies.set(tableFqn, policy);
}

export function handleCdcTick(
  bridgeId: string,
  envelopes: readonly OracleCdcEnvelope[],
): { events: NormalisedOracleCdcEvent[]; advancedToPosition: Position; txCount: number } {
  const bridge = installed.get(bridgeId);
  if (!bridge) throw new Error(`bridge "${bridgeId}" not installed`);
  const result = processConsumerTick(
    envelopes,
    (env) => normaliseOracleEnvelope(env, bridge.mappings),
    extractOraclePosition,
    (env) => env.source.xid || null,
  );
  if (comparePositions(result.advancedToPosition, bridge.lastConfirmedPosition) > 0) {
    bridge.lastConfirmedPosition = result.advancedToPosition;
  }
  return result;
}

export function runWriteBack(
  bridgeId: string,
  req: OracleWriteBackRequest,
): { outcome: OracleWriteOutcome; statement?: string; values?: (string | null)[]; bindNames?: string[]; auditRow: ReturnType<typeof buildAuditLedgerRow> } {
  const bridge = installed.get(bridgeId);
  if (!bridge) throw new Error(`bridge "${bridgeId}" not installed`);

  const resolution = resolveConflict(withRegisteredPolicy(bridgeId, bridge.conflictPolicies, req));

  if (resolution.decision === "skip") {
    const outcome: OracleWriteOutcome = { kind: "skipped", reason: resolution.reason };
    const auditRow = buildAuditLedgerRow(bridgeId, req.vendorTargetFqn, req.op, outcome, resolution.resolution, { role: req.actorRole, endUserId: req.endUserId });
    return { outcome, auditRow };
  }

  const docForWrite = resolution.document ?? req.document;
  if (docForWrite === null && req.op !== "delete") {
    const outcome: OracleWriteOutcome = { kind: "skipped", reason: "no document to write" };
    const auditRow = buildAuditLedgerRow(bridgeId, req.vendorTargetFqn, req.op, outcome, resolution.resolution, { role: req.actorRole, endUserId: req.endUserId });
    return { outcome, auditRow };
  }

  let statement: string;
  let values: (string | null)[];
  let bindNames: string[];
  switch (req.op) {
    case "create": {
      const built = buildInsertStatement(req.mapping, docForWrite!);
      statement = built.statement; values = built.values; bindNames = built.bindNames;
      break;
    }
    case "update": {
      const built = buildUpdateStatement(req.mapping, docForWrite!, req.primaryKeyValues);
      statement = built.statement; values = built.values; bindNames = built.bindNames;
      break;
    }
    case "delete": {
      const built = buildDeleteStatement(req.mapping, req.primaryKeyValues);
      statement = built.statement; values = built.values; bindNames = built.bindNames;
      break;
    }
  }

  const outcome: OracleWriteOutcome = { kind: "built", statement };
  const auditRow = buildAuditLedgerRow(
    bridgeId, req.vendorTargetFqn, req.op, outcome,
    resolution.resolution,
    { role: req.actorRole, endUserId: req.endUserId },
  );
  return { outcome, statement, values, bindNames, auditRow };
}

export function uninstall(bridgeId: string): boolean {
  return installed.delete(bridgeId);
}

export function resetAll(): void {
  installed.clear();
}

export { redactConnectionString };

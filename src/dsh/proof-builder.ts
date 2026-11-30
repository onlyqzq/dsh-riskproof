// ============================================================================
// dsh-riskproof — deterministic proof and reason construction
// ============================================================================
// Pure builders for the pre-execution gate message and privacy-preserving
// SecurityProof record. Never embeds raw arguments, paths, commands, or outputs.
// ============================================================================

import { createHash } from "node:crypto";
import type {
  SecurityCapability,
  SecurityDecision,
  SecurityProof,
  TaskMode,
} from "../core/types.js";
import { newProofId } from "../proof/proof-store.js";

export type EvaluatedCallDecision = SecurityDecision & Required<Pick<SecurityProof, "identity" | "sources">>;

export function formatPreExecuteReason(
  toolName: string,
  decision: EvaluatedCallDecision,
  proofId?: string,
): string {
  const guidance = decision.remediations.slice(0, 2).join(" ");
  const reasonParts = ["RiskProof", decision.reason];
  const sources = decision.sources.map((source) => source.tool);
  if (sources.length > 0) {
    reasonParts.push(`Source / 来源: ${[...new Set(sources)].join(" → ")} → ${toolName}`);
  }
  if (guidance) reasonParts.push(`Recommended action: ${guidance}`);
  if (proofId) reasonParts.push(`proof ${proofId}; /riskproof trace`);
  return reasonParts.join("; ");
}

export interface ProofBuildInput {
  scopeId: string;
  mode: "observe" | "enforce";
  taskMode: TaskMode;
  toolName: string;
  capabilities: SecurityCapability[];
  rawCallId: string;
  nested: boolean;
  decision: EvaluatedCallDecision;
}

export function buildSecurityProof(input: ProofBuildInput): SecurityProof {
  const { scopeId, mode, taskMode, toolName, capabilities, rawCallId, nested, decision } = input;
  return {
    scopeId,
    mode,
    taskMode,
    identity: decision.identity,
    sources: decision.sources,
    proofId: newProofId(toolName, decision.decision, decision.timestamp),
    tool: toolName,
    capabilities,
    callId: createHash("sha256").update(scopeId + rawCallId).digest("hex").slice(0, 24),
    nested,
    decision: decision.decision,
    riskLevel: decision.riskLevel,
    matchedRules: decision.matchedRules.map((rule) => ({
      id: rule.id,
      triggeredArgs: [...rule.triggeredArgs],
      evidence: [...rule.evidence],
      remediation: rule.remediation,
    })),
    provenanceSummary: decision.provenance,
    taintSummary: decision.taints,
    toolchain: decision.toolchain,
    reason: decision.reason,
    remediations: [...decision.remediations],
    timestamp: decision.timestamp,
  };
}

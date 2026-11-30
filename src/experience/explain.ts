// ============================================================================
// dsh-riskproof — standalone zero-host policy explanation
// ============================================================================
// Evaluates an arbitrary synthetic tool call through RiskProof's deterministic
// classifier, value-taint detector, command/path analyzers, and rule engine
// without booting a DSH host, reading files, or making network calls.
//
// Outputs are strictly redacted: supplied argument keys, values, paths,
// commands, and destinations are never echoed in text or JSON output.
// ============================================================================

import { classifyTool } from "../classification/classifier.js";
import { resolveRiskProofConfig, type PolicyPreset } from "../config.js";
import { evaluate } from "../core/engine.js";
import { enrichArgumentTaints } from "../core/taint.js";
import {
  EMPTY_TOOLCHAIN_STATE,
  type Decision,
  type RiskLevel,
  type SecurityCapability,
  type SecurityDecision,
  type TaintLabel,
  type TaskMode,
  type ToolSecurityContext,
} from "../core/types.js";
import { buildEnginePolicy } from "../dsh/engine-policy.js";
import { ToolchainGuard } from "../toolchain/guard.js";
import { lookupRuleGuidance, type GuidanceLanguage } from "./guidance.js";
import { renderPreview } from "./preview.js";
import { displayText } from "./report.js";

export interface ExplainOptions {
  tool: string;
  args: Record<string, unknown>;
  description?: string;
  preset?: PolicyPreset;
  taskMode?: TaskMode;
  afterIngestion?: boolean;
  afterPrivateAccess?: boolean;
  language?: GuidanceLanguage;
}

export interface ExplainRuleSummary {
  id: string;
  title: string;
  remediation: string;
}

export interface ExplainResult {
  synthetic: true;
  tool: string;
  capabilities: SecurityCapability[];
  preset: PolicyPreset;
  taskMode: TaskMode;
  language: GuidanceLanguage;
  verdict: "allow" | "ask" | "deny";
  decision: Decision;
  riskLevel: RiskLevel;
  taints: TaintLabel[];
  matchedRules: ExplainRuleSummary[];
}

export interface EvaluatedExplanation {
  result: ExplainResult;
  decision: SecurityDecision;
}

export function evaluateExplanation(options: ExplainOptions): EvaluatedExplanation {
  const language: GuidanceLanguage = options.language === "en" ? "en" : "zh-CN";
  const preset: PolicyPreset = options.preset ?? "balanced";
  const taskMode: TaskMode = options.taskMode ?? "standard";
  const description = typeof options.description === "string"
    ? options.description.slice(0, 4_096)
    : undefined;

  const config = resolveRiskProofConfig({ policy: { preset } });
  const capabilities = classifyTool({
    name: options.tool,
    ...(description ? { description } : {}),
  });
  const taints = enrichArgumentTaints(options.args, {}, {});

  let toolchain = { ...EMPTY_TOOLCHAIN_STATE, path: [] as string[] };
  if (options.afterIngestion || options.afterPrivateAccess) {
    const guard = new ToolchainGuard();
    if (options.afterIngestion) {
      guard.recordEvent("synthetic_ingestion", ["EXTERNAL_INGESTION"], []);
    }
    if (options.afterPrivateAccess) {
      guard.recordEvent("synthetic_private_access", ["PRIVATE_ACCESS"], []);
    }
    toolchain = guard.snapshot();
  }

  const context: ToolSecurityContext = {
    taskMode,
    tool: { name: options.tool, capabilities },
    args: options.args,
    provenance: {},
    taints,
    toolchain,
    execution: { callId: "cli-explain", nested: false },
  };

  const decision = evaluate(context, buildEnginePolicy(config.policy));
  const verdict = decision.decision === "require_approval" ? "ask" : decision.decision;
  const uniqueTaints = [...new Set(Object.values(decision.taints).flat())];

  const matchedRules: ExplainRuleSummary[] = decision.matchedRules.map((rule) => {
    const guidance = lookupRuleGuidance(rule.id, language);
    return {
      id: rule.id,
      title: guidance?.[0] ?? rule.id,
      remediation: displayText(guidance?.[1] ?? rule.remediation ?? ""),
    };
  });

  return {
    decision,
    result: {
      synthetic: true,
      tool: displayText(options.tool),
      capabilities,
      preset,
      taskMode,
      language,
      verdict,
      decision: decision.decision,
      riskLevel: decision.riskLevel,
      taints: uniqueTaints,
      matchedRules,
    },
  };
}

export function explainToolCall(options: ExplainOptions): ExplainResult {
  return evaluateExplanation(options).result;
}

export function renderExplanation(evaluated: EvaluatedExplanation): string {
  const { result, decision } = evaluated;
  const zh = result.language === "zh-CN";
  const header = zh
    ? `${zh ? "工具" : "Tool"}: ${result.tool} · 分类能力: ${result.capabilities.join(", ") || "—"} · 预设: ${result.preset} · 任务范围: ${result.taskMode}`
    : `Tool: ${result.tool} · Capabilities: ${result.capabilities.join(", ") || "—"} · Preset: ${result.preset} · Task scope: ${result.taskMode}`;
  const preview = renderPreview(decision, result.language, "enforce");
  const lines = preview.split("\n");
  lines.splice(1, 0, header);
  return lines.join("\n");
}

import { POLICY_PRESETS, type ConfigDecision, type RiskProofConfig } from "../config.js";
import type { EnginePolicy } from "../core/policy.js";
import { configDecisionToInternal } from "./decisions.js";

const CONFIG_DECISION_RANK: Readonly<Record<ConfigDecision, number>> = {
  allow: 0,
  ask: 1,
  deny: 2,
};

/** Translate deployment decisions into core policy vocabulary. */
export function buildEnginePolicy(config: RiskProofConfig["policy"]): EnginePolicy {
  return {
    sensitiveExternalAction: configDecisionToInternal(config.sensitiveExternalAction),
    untrustedPrivateAccess: configDecisionToInternal(config.untrustedPrivateAccess),
    untrustedCodeExecution: configDecisionToInternal(config.untrustedCodeExecution),
    untrustedLocalMutation: configDecisionToInternal(config.untrustedLocalMutation),
    credentialAccessAfterUntrusted: configDecisionToInternal(config.credentialAccessAfterUntrusted),
    sensitivePathRead: configDecisionToInternal(config.sensitivePathRead),
    sensitivePathMutation: configDecisionToInternal(config.sensitivePathMutation),
    destructiveOperation: configDecisionToInternal(config.destructiveOperation),
    remoteScriptExecution: configDecisionToInternal(config.remoteScriptExecution),
    unlistedExternalAction: configDecisionToInternal(config.unlistedExternalAction),
    unknownTool: configDecisionToInternal(config.unknownTool),
    internalDomains: [...config.internalDomains],
    blockedDomains: [...config.blockedDomains],
    allowedExternalDomains: [...config.allowedExternalDomains],
    sensitivePathPatterns: [...config.sensitivePathPatterns],
  };
}

/** Identify configurable rules whose effective posture is weaker than `balanced`. */
export function findRelaxedPolicyRules(config: RiskProofConfig["policy"]): string[] {
  return Object.entries(POLICY_PRESETS.balanced)
    .filter(([field, baseline]) => {
      const effective = config[field] as ConfigDecision;
      return CONFIG_DECISION_RANK[effective] < CONFIG_DECISION_RANK[baseline];
    })
    .map(([field]) => field);
}

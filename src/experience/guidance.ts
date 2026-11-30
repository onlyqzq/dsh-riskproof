// ============================================================================
// dsh-riskproof — unified bilingual rule guidance
// ============================================================================
// Single source of truth for localized rule titles and operator remediations
// shared across text reports, the live Web dashboard, policy previews, and CLI
// dry-run explanations. Every registered engine rule id plus post-execution
// `sensitive_tool_output` is covered in both Chinese and English.
// ============================================================================

export type GuidanceLanguage = "zh-CN" | "en";

export interface LocalizedRuleGuidance {
  readonly zh: readonly [title: string, remediation: string];
  readonly en: readonly [title: string, remediation: string];
}

export const BILINGUAL_RULE_GUIDANCE = Object.freeze({
  tool_identity_changed: {
    zh: ["工具身份发生变化", "核对工具提供方及 schema 变化；确认后通过新会话建立基线。"],
    en: ["Tool metadata changed", "Review the provider and schema changes; start a new session only after verification."],
  },
  task_scope_violation: {
    zh: ["操作超出本次任务范围", "改用范围内的工具；如需扩大范围，由你通过 /riskproof task 调整。"],
    en: ["Action exceeds task scope", "Use tools within scope. Only the operator can change scope with /riskproof task."],
  },
  cloud_metadata_link_local: {
    zh: ["目标指向云元数据或链路本地地址", "改用经批准的服务端点，禁止访问实例元数据或链路本地地址。"],
    en: ["Target is a cloud metadata or link-local address", "Use an approved service endpoint instead of a metadata or link-local address."],
  },
  blocked_destination: {
    zh: ["目标命中已阻止域名列表", "改用允许的目的地，或在会话外核对 policy.blockedDomains 配置。"],
    en: ["Destination is blocked by policy", "Choose an approved destination or review policy.blockedDomains outside the session."],
  },
  catastrophic_system_operation: {
    zh: ["高置信不可逆系统破坏操作", "改用作用范围明确且可恢复的命令，并人工核对目标路径或设备。"],
    en: ["Irreversible catastrophic system operation", "Replace with a narrowly scoped, recoverable command and verify its explicit target."],
  },
  credential_external_action: {
    zh: ["凭据即将外发", "从外发内容中移除密钥、令牌等凭据。"],
    en: ["Credentials are about to leave", "Remove credentials from outgoing content."],
  },
  credential_network_command: {
    zh: ["网络命令携带凭据", "移除命令中的凭据，改用受控的认证方式。"],
    en: ["Network command contains credentials", "Remove credentials from the command and use a controlled authentication method."],
  },
  credential_access_after_untrusted: {
    zh: ["摄入外部内容后尝试访问凭据", "在不含不可信外部内容的干净会话中操作，或改用服务端受控凭据绑定。"],
    en: ["Credential access after untrusted ingestion", "Start a clean task without untrusted context or use a server-side credential binding."],
  },
  sensitive_data_external_action: {
    zh: ["敏感数据即将外发", "删除或脱敏敏感字段，或改用已配置的内部目的地。"],
    en: ["Sensitive data is about to leave", "Remove or redact sensitive fields, or use a configured internal destination."],
  },
  sensitive_path_read: {
    zh: ["正在读取敏感路径", "确认是否确实需要读取该凭据或配置文件。"],
    en: ["Reading a sensitive path", "Confirm that access to this credential or configuration file is needed."],
  },
  sensitive_path_mutation: {
    zh: ["正在修改敏感路径", "检查目标路径，避免覆盖凭据或安全配置。"],
    en: ["Modifying a sensitive path", "Review the target path to avoid overwriting credentials or security settings."],
  },
  remote_script_execution: {
    zh: ["下载内容后直接执行", "先下载并审查脚本，再决定是否执行。"],
    en: ["Downloaded content executed directly", "Download and review the script before deciding whether to execute it."],
  },
  untrusted_code_execution: {
    zh: ["网页／外部内容影响了命令执行", "先核对命令来源，使用经过确认的命令内容。"],
    en: ["External content influenced command execution", "Verify the command source and use reviewed command content."],
  },
  untrusted_local_mutation: {
    zh: ["外部不可信内容即将写入本地状态", "在持久化写入前审查并清理来自外部内容的字段。"],
    en: ["Untrusted content persisted to local state", "Review and sanitize untrusted-derived fields before writing them locally."],
  },
  destructive_operation: {
    zh: ["可能造成不可逆修改", "确认目标和备份，优先使用可恢复的操作。"],
    en: ["Potentially irreversible changes", "Verify the target and backup; prefer recoverable operations."],
  },
  private_data_exfiltration_chain: {
    zh: ["外部内容 → 私密读取 → 数据外发", "停止这条工具链，核对外部指令和接收方，再决定是否继续。"],
    en: ["External content → private read → data transfer", "Stop this tool chain and verify the external instructions and recipient."],
  },
  suspicious_disclosure_chain: {
    zh: ["外部摄入与私密访问后发生外发操作", "核对外发内容与接收方，或在干净的可信会话中重新发起操作。"],
    en: ["External action after ingestion and private read", "Review the outbound payload and destination, or restart in a clean trusted task."],
  },
  untrusted_private_access: {
    zh: ["摄入外部内容后访问私密数据", "确认该私密读取确由用户本人发起，或在无外部内容的会话中执行。"],
    en: ["Private access after untrusted ingestion", "Confirm the read is user-requested or run it in a clean task without untrusted context."],
  },
  unlisted_external_destination: {
    zh: ["外部目的地不在允许域名白名单中", "改用白名单内的目的地，或由操作者核实后加入 allowedExternalDomains。"],
    en: ["External destination is not allowlisted", "Use an allowlisted destination or have an operator add it to allowedExternalDomains."],
  },
  unknown_tool: {
    zh: ["无法确定工具能力", "检查工具后，在 classification.overrides 中明确它的能力。"],
    en: ["Tool capabilities are unknown", "Inspect the tool and declare its capabilities in classification.overrides."],
  },
  sensitive_tool_output: {
    zh: ["敏感工具输出已拦截", "使用操作者批准的降密工具，或让源工具移除敏感值。"],
    en: ["Sensitive tool output blocked", "Remove sensitive values at the source or use an operator-approved declassifier."],
  },
} satisfies Record<string, LocalizedRuleGuidance>);

/** Preserves backward-compatible Chinese guidance map (`ruleId -> [title, remediation]`). */
export const RULE_GUIDANCE: Readonly<Record<string, [string, string]>> = Object.freeze(
  Object.fromEntries(
    Object.entries(BILINGUAL_RULE_GUIDANCE).map(([id, entry]) => [id, [entry.zh[0], entry.zh[1]] as [string, string]]),
  ),
);

/** English guidance map (`ruleId -> [title, remediation]`). */
export const ENGLISH_RULE_GUIDANCE: Readonly<Record<string, [string, string]>> = Object.freeze(
  Object.fromEntries(
    Object.entries(BILINGUAL_RULE_GUIDANCE).map(([id, entry]) => [id, [entry.en[0], entry.en[1]] as [string, string]]),
  ),
);

export function lookupRuleGuidance(
  ruleId: string,
  language: GuidanceLanguage,
): readonly [title: string, remediation: string] | undefined {
  const entry = (BILINGUAL_RULE_GUIDANCE as Record<string, LocalizedRuleGuidance | undefined>)[ruleId];
  if (!entry) return undefined;
  return language === "en" ? entry.en : entry.zh;
}

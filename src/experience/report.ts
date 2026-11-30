import type { ReportSnapshot } from "./types.js";
import type { SecurityProof } from "../core/types.js";
import { redactLogText } from "../proof/redaction.js";
import { lookupRuleGuidance, RULE_GUIDANCE } from "./guidance.js";

export type { ReportSnapshot } from "./types.js";
export { RULE_GUIDANCE } from "./guidance.js";

/** Plain text is shared by native DSH command cards and tool-result cards. */
export function renderReport(snapshot: ReportSnapshot, view: "status" | "trace" = "status"): string {
  const zh = snapshot.language === "zh-CN";
  const t = (cn: string, en: string) => zh ? cn : en;
  const proofs = snapshot.proofs;
  const blocked = proofs.filter((p) => p.mode === "enforce" && (
    p.decision === "deny" && p.receipt?.gate === "deny" ||
    p.receipt?.output?.action === "block"
  )).length;
  const asked = proofs.filter((p) => p.mode === "enforce" && p.decision === "require_approval" && p.receipt?.gate === "ask").length;
  const observed = proofs.filter((p) => p.mode === "observe" && (
    p.decision !== "allow" || p.receipt?.output?.action === "would_block"
  )).length;
  const succeeded = proofs.filter((p) => p.receipt?.outcome === "succeeded").length;
  const lines = [
    t("🛡 RiskProof · 会话安全账单", "🛡 RiskProof · Session security receipt"),
    snapshot.mode === "enforce" ? t("执行防护已启用", "Execution protection enabled") : t("观察模式 · 仅记录建议，不执行 RiskProof 拦截", "Observe mode · recommendations only; RiskProof does not block"),
    `${t("策略", "Policy")}: ${snapshot.preset}  ·  ${t("任务范围", "Task scope")}: ${snapshot.taskMode}`,
    "",
    `${t("已检查", "Checked")} ${proofs.length}  ·  ${t("RiskProof 已拦截", "Blocked by RiskProof")} ${blocked}  ·  ${t("已请求确认", "Approval requested")} ${asked}`,
    `${t("成功回执", "Successful receipts")} ${succeeded}  ·  ${t("仅观察到风险", "Observed risks")} ${observed}`,
    t(`统计仅包含当前会话在本次插件运行中仍保留的记录（全局上限 ${snapshot.limit} 条）。`,
      `Counts cover this session's retained records in this plugin run (global limit ${snapshot.limit}).`),
  ];
  if (!snapshot.proofEnabled) lines.push(t("⚠ 证据记录已关闭；零条记录不代表没有工具调用。", "⚠ Proof recording is disabled; zero records does not mean no tool calls."));
  if (!snapshot.provenanceEnabled || !snapshot.taintEnabled || !snapshot.toolchainEnabled || !snapshot.outputEnabled) {
    lines.push(t("⚠ 部分检测已关闭，请检查 provenance / taint / toolchain / output 配置。", "⚠ Some detection features are disabled; check provenance / taint / toolchain / output configuration."));
  }
  if (!proofs.length) lines.push("", t("还没有安全记录。先运行 /riskproof demo 体验溯源拦截，再开始日常任务。", "No security records yet. Try /riskproof demo to see a provenance interception, then start your task."));
  const recent = view === "trace" ? proofs.slice(-10) : proofs.filter((p) => p.decision !== "allow").slice(-3);
  for (const proof of recent) lines.push("", ...renderProof(proof, zh));
  lines.push("", t("入口: /riskproof trace · /riskproof test <tool> <JSON> · /riskproof demo · /riskproof task read-only · /riskproof help",
    "Commands: /riskproof trace · /riskproof test <tool> <JSON> · /riskproof demo · /riskproof task read-only · /riskproof help"));
  lines.push(t("证据不包含参数或结果正文。展示内容会进入 DSH 命令／工具日志。", "Evidence excludes argument and result bodies. Displayed reports enter DSH command/tool logs."));
  return lines.join("\n");
}

/** Escape untrusted metadata so it cannot forge Markdown, HTML, or terminal controls. */
export function displayText(value: string): string {
  return redactLogText(value).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/[<>&`*\[\]|]/g, " ").slice(0, 240);
}

function renderProof(proof: SecurityProof, zh: boolean): string[] {
  const verdict = proof.mode === "observe"
    ? (zh ? `仅建议 ${proof.decision}` : `Recommendation: ${proof.decision}`)
    : proof.decision === "deny" ? (zh ? "策略拒绝" : "Policy deny")
      : proof.decision === "require_approval" ? (zh ? "需要确认" : "Approval required")
        : (zh ? "策略允许" : "Policy allow");
  const sources = [...new Set((proof.sources ?? []).map((source) => displayText(source.tool)))];
  const taints = [...new Set([
    ...Object.values(proof.taintSummary).flat(),
    ...(proof.receipt?.output?.taints ?? []),
  ])];
  const outputRule = proof.receipt?.output?.action === "block" || proof.receipt?.output?.action === "would_block"
    ? ["sensitive_tool_output"] : [];
  const ruleIds = [...proof.matchedRules.map((rule) => rule.id), ...outputRule];
  const lines = [
    `${verdict} · ${displayText(proof.tool)} · ${proof.riskLevel}`,
    `${zh ? "来源" : "Sources"}: ${sources.length ? `${sources.join(" + ")} → ` : ""}${displayText(proof.tool)}${sources.length ? "" : (zh ? "（无可匹配来源）" : " (no matched source)")}`,
    `${zh ? "标签" : "Labels"}: ${taints.join(", ") || "—"}`,
    `${zh ? "规则" : "Rules"}: ${ruleIds.map((id) => zh && RULE_GUIDANCE[id]
      ? `${RULE_GUIDANCE[id][0]} (${id})` : displayText(id)).join(", ") || "—"}`,
    `${zh ? "执行回执" : "Receipt"}: ${proof.receipt?.gate ?? "unknown"} → ${proof.receipt?.outcome ?? "pending"}`,
  ];
  if (proof.receipt?.output) {
    const output = proof.receipt.output;
    lines.push(`${zh ? "输出控制" : "Output control"}: ${output.action} · ${output.taints.join(", ") || "—"}`);
    if (output.declassifiedTaints.length) {
      lines.push(`${zh ? "可信降密" : "Trusted declassification"}: ${output.declassifiedTaints.join(", ")}`);
    }
  }
  if (proof.identity?.status === "changed") lines.push(zh ? "工具身份：描述或 schema 已改变" : "Tool identity: description or schema changed");
  if (outputRule.length) {
    lines.push(`${zh ? "建议" : "Next"}: ${lookupRuleGuidance("sensitive_tool_output", zh ? "zh-CN" : "en")?.[1] ?? ""}`);
  }
  const translated = zh ? proof.matchedRules.flatMap((rule) => RULE_GUIDANCE[rule.id] ? [RULE_GUIDANCE[rule.id][1]] : []) : [];
  for (const action of (translated.length ? [...new Set(translated)] : proof.remediations).slice(0, 2)) {
    lines.push(`${zh ? "建议" : "Next"}: ${displayText(action)}`);
  }
  return lines;
}

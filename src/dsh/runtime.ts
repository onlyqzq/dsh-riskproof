// ============================================================================
// dsh-riskproof — DSH runtime glue
// ============================================================================
// Translates DSH ToolExecution / ToolExecutionResult into the core security
// model, evaluates it, and maps the decision back to the DSH PreToolDecision
// vocabulary. Helper modules own capability resolution, receipt correlation,
// proof construction, and output projections; this adapter coordinates DSH
// lifecycle events with the host-independent core.
// ============================================================================

import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type {
  PostToolDecision,
  PreToolDecision,
  ToolExecution,
  ToolExecutionResult,
} from "@deepseek-ai/dsh-tools";
import { toolFingerprint } from "../core/identity.js";
import type { ExecutionReceipt, TaskMode } from "../core/types.js";

import { resolveRiskProofConfig, type RiskProofConfig } from "../config.js";
import type {
  SecurityDecision,
  SecurityProof,
  TaintLabel,
  ToolSecurityContext,
} from "../core/types.js";
import { EMPTY_TOOLCHAIN_STATE } from "../core/types.js";
import { argumentsAsRecord } from "../core/arguments.js";
import { evaluate, type EnginePolicy } from "../core/engine.js";
import { detectValueTaints, enrichArgumentTaints, inferKindFromTool, TAINT_BY_KIND } from "../core/taint.js";
import { evaluateOutputFlow, type OutputFlowDecision } from "../core/output-policy.js";
import { normalizeOverrides } from "../classification/overrides.js";
import { ProofStore, type ProofStoreStats } from "../proof/proof-store.js";
import type { ReportSnapshot } from "../experience/types.js";
import { CapabilityResolver } from "./capability-resolver.js";
import { buildEnginePolicy, findRelaxedPolicyRules } from "./engine-policy.js";
import { outputPayload, postDecisionPayload } from "./output-payload.js";
import { buildSecurityProof, formatPreExecuteReason, type EvaluatedCallDecision } from "./proof-builder.js";
import { ReceiptTracker } from "./receipt-tracker.js";
import { RuntimeState } from "./runtime-state.js";
import {
  decisionToPreToolDecision,
  mergePreToolDecisions,
} from "./decisions.js";

function assertCompatibleHost(ctx: Context): void {
  const tools = (ctx as unknown as { tools?: { get?: unknown } }).tools;
  if (tools && typeof tools.get === "function") return;
  throw new TypeError(
    "dsh-riskproof: incompatible DSH Tool Runtime (expected ctx.tools.get()); " +
    "use a supported DSH release or upgrade dsh-riskproof",
  );
}

export class RiskProofRuntime {
  private readonly diagnostics = new Map<string, unknown>();
  private readonly receipts: ReceiptTracker;
  private readonly config: RiskProofConfig;
  private readonly state: RuntimeState;
  private readonly proofStore: ProofStore;
  private readonly resolver: CapabilityResolver;
  private readonly enginePolicy: EnginePolicy;
  private readonly relaxedPolicyRules: readonly string[];
  private readonly logger: ReturnType<Context["logger"]>;

  constructor(
    private readonly ctx: Context,
    config?: RiskProofConfig,
  ) {
    assertCompatibleHost(ctx);
    this.config = resolveRiskProofConfig(config);
    this.state = new RuntimeState(this.config);
    this.receipts = new ReceiptTracker(this.config.proof.maxRecords);
    this.proofStore = new ProofStore({
      maxRecords: this.config.proof.maxRecords,
      file: this.config.proof.file,
    });
    this.resolver = new CapabilityResolver(ctx, normalizeOverrides(this.config.classification.overrides));
    this.enginePolicy = buildEnginePolicy(this.config.policy);
    this.relaxedPolicyRules = findRelaxedPolicyRules(this.config.policy);
    this.logger = ctx.logger("riskproof");
  }

  /** `tools/pre-execute` waterfall listener body. */
  async preExecute(exec: ToolExecution, next: () => Promise<PreToolDecision>): Promise<PreToolDecision> {
    if (this.isDiagnostic(exec)) return next();
    const decision = this.evaluate(exec);
    const proofId = this.recordProof(exec, decision);
    const reason = formatPreExecuteReason(exec.name, decision, proofId);
    const mine = decisionToPreToolDecision(decision.decision, reason);

    if (this.config.mode === "observe" && mine.kind !== "allow") {
      this.logger.warn(
        `[observe] would ${mine.kind === "deny" ? "deny" : "ask"} tool '${exec.name}': ${decision.reason}`,
      );
    }

    try {
      const effective = this.config.mode === "observe" || mine.kind === "allow"
        ? await next()
        : mine.kind === "deny" ? mine : mergePreToolDecisions(mine, await next());
      const receipt = this.receipts.trackPreExecute(exec.token, {
        ...(proofId ? { proofId } : {}),
        agentId: exec.agent?.id,
        started: Date.now(),
        gate: effective.kind,
      });
      if (proofId) this.settle(proofId, receipt);
      return effective;
    } catch (error) {
      if (proofId) this.settle(proofId, { gate: "error", outcome: "error" });
      throw error;
    }
  }

  /** `tools/post-execute` waterfall: block sensitive model-facing output. */
  async postExecute(
    exec: ToolExecution,
    result: Readonly<ToolExecutionResult>,
    next: () => Promise<PostToolDecision>,
  ): Promise<PostToolDecision> {
    if (this.isDiagnostic(exec)) return next();
    if (!this.config.output.enabled) return next();
    const downstream = await next();
    if (downstream.kind === "block") return downstream;

    let effective: OutputFlowDecision;
    try {
      effective = this.evaluateOutput(exec, postDecisionPayload(result, downstream));
    } catch (error) {
      this.logger.warn(`could not evaluate output from tool '${exec.name}': ${safeErrorMessage(error)}`);
      if (this.config.mode === "observe") return downstream;
      const failed: OutputFlowDecision = {
        action: "block",
        taints: [],
        declassifiedTaints: [],
        blockedTaints: [],
      };
      this.rememberOutput(exec, failed);
      return {
        kind: "block",
        feedback: [{ type: "text", text: "RiskProof blocked a tool result because output policy evaluation failed." }],
      };
    }
    this.rememberOutput(exec, effective);
    if (effective.action === "block" && this.config.mode === "enforce") {
      return this.outputBlockDecision(effective);
    }
    if (effective.action === "block") {
      this.logger.warn(`[observe] would block sensitive output from tool '${exec.name}'`);
    }
    return downstream;
  }

  /** `tools/result` observer body. */
  onResult(exec: ToolExecution, result: ToolExecutionResult): undefined {
    if (this.isDiagnostic(exec)) return undefined;
    const { outputFlow, settledReceipt } = this.receipts.consumeResult(exec.token, result.isError);
    if (settledReceipt) this.settle(settledReceipt.proofId, settledReceipt.receipt);

    // Only authoritative success may record "data obtained". Failures never do.
    if (result.isError) return undefined;

    const session = this.state.get(exec.agent?.id);
    const capabilities = this.resolver.resolve(exec.name, exec.agent);
    const kind = inferKindFromTool(exec.name, capabilities);
    let contextIds: string[] = [];
    try {
      const flow = outputFlow ?? this.evaluateOutput(exec, outputPayload(result));
      const entry = session.tracker.record(kind, result.value, exec.name, flow.taints);
      if (entry) contextIds = [entry.id];
    } catch (error) {
      this.logger.warn(`could not index result from tool '${exec.name}': ${safeErrorMessage(error)}`);
    }

    if (this.config.toolchain.enabled) {
      session.guard.recordEvent(exec.name, capabilities, contextIds);
    }
    return undefined;
  }

  /** Invalidate the classifier cache when the registered tool set changes. */
  onToolsChange(): void {
    this.resolver.invalidate();
  }

  /** Remove a disposed agent's session state. */
  disposeAgent(agentId: string): void {
    this.state.dispose(agentId);
    this.receipts.disposeAgent(agentId);
  }

  /** Proofs recorded by this plugin instance (for diagnostics / tests). */
  listProofs(): SecurityProof[] {
    return this.proofStore.list();
  }

  /** Aggregate counts over the currently retained proof ring. */
  proofStats(): ProofStoreStats {
    return this.proofStore.stats();
  }

  /** Only return records for the caller's exact live agent scope. */
  report(agentId: string | undefined): ReportSnapshot {
    const session = this.state.peek(agentId);
    return {
      mode: this.config.mode,
      preset: this.config.policy.preset,
      language: this.config.experience?.language ?? "zh-CN",
      taskMode: session?.taskMode ?? this.config.task?.mode ?? "standard",
      proofEnabled: this.config.proof.enabled,
      provenanceEnabled: this.config.provenance.enabled,
      taintEnabled: this.config.taint.enabled,
      toolchainEnabled: this.config.toolchain.enabled,
      outputEnabled: this.config.output.enabled,
      persistent: !!this.config.proof.file,
      outputBlockedTaints: [...this.config.output.blockedTaints],
      relaxedPolicyRules: [...this.relaxedPolicyRules],
      limit: this.config.proof.maxRecords,
      proofs: this.proofStore.list().filter((proof) => session !== undefined && proof.scopeId === session.scopeId),
    };
  }

  /** Operator-only adapter calls this; never exposed as an agent tool. */
  setTaskMode(agentId: string, mode: TaskMode): void {
    if (!["standard", "read-only", "local-only"].includes(mode)) throw new TypeError("invalid task scope");
    this.state.get(agentId).taskMode = mode;
  }

  /** Evaluate this plugin only; never dispatch, record, approve or pin a tool. */
  preview(name: string, args: Record<string, unknown>, agent?: Agent): SecurityDecision {
    if (!this.ctx.tools.get(name, agent)) throw new TypeError("tool is not registered in this session");
    if (this.isDiagnostic({ name, agent })) return {
      decision: "allow", riskLevel: "low", matchedRules: [], reason: "trusted RiskProof diagnostic",
      evidence: [], remediations: [], provenance: {}, taints: {},
      toolchain: { ...EMPTY_TOOLCHAIN_STATE, path: [] }, timestamp: new Date().toISOString(),
    };
    return this.evaluate({ name, arguments: args, agent, callId: "preview" as ToolExecution["callId"] }, true);
  }

  markDiagnostic(name: string): void {
    this.diagnostics.set(name, this.ctx.tools.get(name)?.execute);
  }

  private isDiagnostic(exec: Pick<ToolExecution, "name" | "agent">): boolean {
    const registered = this.diagnostics.get(exec.name);
    return registered !== undefined && registered === this.ctx.tools.get(exec.name, exec.agent)?.execute;
  }

  private settle(proofId: string, receipt: ExecutionReceipt): void {
    try { this.proofStore.settle(proofId, receipt); }
    catch { this.logger.warn("could not persist RiskProof execution receipt"); }
  }

  private evaluateOutput(exec: ToolExecution, payload: readonly unknown[]): OutputFlowDecision {
    const session = this.state.get(exec.agent?.id);
    const args = argumentsAsRecord(exec.arguments);
    const mapped = session.mapper.mapArguments(args);
    const inherited = this.config.taint.enabled
      ? Object.values(enrichArgumentTaints(args, mapped.provenance, mapped.taints)).flat()
      : [];
    const capabilities = this.resolver.resolve(exec.name, exec.agent);
    const kind = inferKindFromTool(exec.name, capabilities);
    const detected = payload.flatMap((value) => detectValueTaints(value));
    return evaluateOutputFlow(
      exec.name,
      inherited,
      TAINT_BY_KIND[kind],
      detected,
      this.config.output,
    );
  }

  private rememberOutput(exec: ToolExecution, flow: OutputFlowDecision): void {
    const pendingSettlement = this.receipts.rememberOutput(exec.token, flow, this.config.mode);
    if (pendingSettlement) this.settle(pendingSettlement.proofId, pendingSettlement.receipt);
  }

  private outputBlockDecision(flow: OutputFlowDecision): PostToolDecision {
    return {
      kind: "block",
      feedback: [{
        type: "text",
        text: `RiskProof blocked sensitive tool output (${flow.blockedTaints.join(", ")}). Use an operator-approved declassifier or remove the sensitive value.`,
      }],
    };
  }

  private evaluate(
    exec: Pick<ToolExecution, "name" | "arguments" | "agent" | "callId" | "parent">,
    preview = false,
  ): EvaluatedCallDecision {
    const capabilities = preview ? this.resolver.inspect(exec.name, exec.agent) : this.resolver.resolve(exec.name, exec.agent);
    const session = preview ? this.state.preview(exec.agent?.id) : this.state.get(exec.agent?.id);
    const definition = this.ctx.tools.get(exec.name, exec.agent) ?? this.ctx.tools.get(exec.name);
    const digest = toolFingerprint(definition ?? { name: exec.name });
    const identityStatus = preview ? session.identity.inspect(exec.name, digest) : session.identity.check(exec.name, digest);
    const args = argumentsAsRecord(exec.arguments);

    let provenance = Object.create(null) as Record<string, string[]>;
    let taints = Object.create(null) as Record<string, TaintLabel[]>;
    if (this.config.provenance.enabled || this.config.taint.enabled) {
      const mapping = session.mapper.mapArguments(args);
      provenance = mapping.provenance;
      taints = this.config.taint.enabled
        ? enrichArgumentTaints(args, mapping.provenance, mapping.taints)
        : mapping.taints;
    }

    const toolchainState = this.config.toolchain.enabled
      ? session.guard.snapshot()
      : EMPTY_TOOLCHAIN_STATE;

    const context: ToolSecurityContext = {
      identityStatus,
      taskMode: session.taskMode,
      tool: { name: exec.name, capabilities },
      args,
      provenance,
      taints,
      toolchain: toolchainState,
      execution: {
        callId: String(exec.callId),
        nested: exec.parent !== undefined,
      },
      internalDomains: this.config.policy.internalDomains,
    };

    const sourceIds = new Set(Object.values(provenance).flat());
    return {
      ...evaluate(context, this.enginePolicy),
      identity: { digest, status: identityStatus },
      sources: session.tracker.list().filter((entry) => sourceIds.has(entry.id))
        .map((entry) => ({ id: entry.id, tool: entry.label ?? "tool", taints: entry.taints })),
    };
  }

  private recordProof(exec: ToolExecution, decision: EvaluatedCallDecision): string | undefined {
    if (!this.config.proof.enabled) return undefined;
    const session = this.state.get(exec.agent?.id);
    const proof = buildSecurityProof({
      scopeId: session.scopeId,
      mode: this.config.mode,
      taskMode: session.taskMode,
      toolName: exec.name,
      capabilities: this.resolver.resolve(exec.name, exec.agent),
      rawCallId: String(exec.callId),
      nested: exec.parent !== undefined,
      decision,
    });
    try {
      return this.proofStore.save(proof);
    } catch (error) {
      this.logger.warn(`could not persist RiskProof proof: ${safeErrorMessage(error)}`);
      return proof.proofId;
    }
  }
}

function safeErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 500) : "unknown error";
}

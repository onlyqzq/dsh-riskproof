// ============================================================================
// dsh-riskproof — bounded runtime receipt correlation
// ============================================================================
// Correlates pre-execution gate verdicts, optional post-execution output-flow
// decisions, and final `tools/result` settlements using DSH's opaque runtime
// symbol token. Bounded by `maxRecords` so uncompleted calls cannot leak memory.
// ============================================================================

import type { ExecutionReceipt, OutputControlReceipt } from "../core/types.js";
import type { OutputFlowDecision } from "../core/output-policy.js";

export interface PendingCallRecord {
  proofId?: string;
  agentId?: string;
  started: number;
  gate: ExecutionReceipt["gate"];
  output?: OutputControlReceipt;
}

export interface ConsumedCallState {
  outputFlow?: OutputFlowDecision;
  settledReceipt?: {
    proofId: string;
    receipt: ExecutionReceipt;
  };
}

export class ReceiptTracker {
  private readonly pending = new Map<symbol, PendingCallRecord>();
  private readonly outputFlows = new Map<symbol, OutputFlowDecision>();

  constructor(private readonly maxRecords: number) {}

  trackPreExecute(
    token: symbol,
    record: { proofId?: string; agentId?: string; started: number; gate: ExecutionReceipt["gate"] },
  ): ExecutionReceipt {
    const receipt: ExecutionReceipt = {
      gate: record.gate,
      outcome: record.gate === "deny" ? "blocked" : "pending",
    };
    if (this.pending.size >= this.maxRecords) {
      const oldest = this.pending.keys().next().value;
      if (oldest !== undefined) this.pending.delete(oldest);
    }
    this.pending.set(token, {
      ...(record.proofId ? { proofId: record.proofId } : {}),
      agentId: record.agentId,
      started: record.started,
      gate: record.gate,
    });
    return receipt;
  }

  rememberOutput(
    token: symbol,
    flow: OutputFlowDecision,
    mode: "observe" | "enforce",
  ): { proofId: string; receipt: ExecutionReceipt } | undefined {
    if (this.outputFlows.size >= this.maxRecords) {
      const oldest = this.outputFlows.keys().next().value;
      if (oldest !== undefined) this.outputFlows.delete(oldest);
    }
    this.outputFlows.set(token, flow);

    const output: OutputControlReceipt = {
      action: flow.action === "block" && mode === "observe" ? "would_block" : flow.action,
      taints: [...flow.taints],
      declassifiedTaints: [...flow.declassifiedTaints],
    };
    const pending = this.pending.get(token);
    if (!pending) return undefined;
    pending.output = output;
    if (!pending.proofId) return undefined;
    return {
      proofId: pending.proofId,
      receipt: {
        gate: pending.gate,
        outcome: "pending",
        output,
      },
    };
  }

  consumeResult(token: symbol, isError: boolean, now = Date.now()): ConsumedCallState {
    const outputFlow = this.outputFlows.get(token);
    this.outputFlows.delete(token);

    const pending = this.pending.get(token);
    if (!pending) return { outputFlow };
    this.pending.delete(token);

    if (!pending.proofId) return { outputFlow };
    const output = pending.output;
    const receipt: ExecutionReceipt = {
      gate: pending.gate,
      outcome: pending.gate === "deny" ? "blocked"
        : output?.action === "block" ? "output_blocked"
          : isError ? "error" : "succeeded",
      completedAt: new Date(now).toISOString(),
      durationMs: Math.max(0, now - pending.started),
      ...(output ? { output } : {}),
    };
    return {
      outputFlow,
      settledReceipt: { proofId: pending.proofId, receipt },
    };
  }

  disposeAgent(agentId: string): void {
    for (const [token, pending] of this.pending) {
      if (pending.agentId === agentId) {
        this.pending.delete(token);
        this.outputFlows.delete(token);
      }
    }
  }
}

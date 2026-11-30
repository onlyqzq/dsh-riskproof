// Loaded ONLY by check:dsh in an isolated profile. No file/network tool bodies.
export const name = "riskproof-install-fixture";
export const inject = ["tools", "commands", "sessions"];

export async function apply(ctx) {
  const session = ctx.sessions.create();
  const agent = { id: "riskproof-install-check", session };
  const deadline = Date.now() + 5000;
  while (!ctx.tools.get("riskproof_report") || !ctx.commands.find(agent, "riskproof")) {
    if (Date.now() > deadline) throw new Error("RiskProof command/report registration missing");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const command = async (input) => {
    const signal = new AbortController().signal;
    const result = ctx.commands.execute.length >= 4
      ? await ctx.commands.execute(agent, `/riskproof ${input}`, [], signal)
      : await ctx.commands.execute(agent, `/riskproof ${input}`, signal);
    if (result?.result.kind !== "success") throw new Error(`RiskProof command failed: ${input}`);
    return result.result.text ?? "";
  };
  const demo = await command("demo");
  if (demo.includes("✗") || (demo.match(/✓/g) ?? []).length !== 4) throw new Error("Rehearsal failed");
  await command("task read-only");
  let executed = false;
  ctx.tools.register({
    name: "riskproof_smoke_file_write", description: "Write a local file", parameters: { type: "object", properties: {} },
    output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] },
    async execute() { executed = true; return "synthetic"; },
  });
  const preview = await command('test riskproof_smoke_file_write {}');
  if (!preview.includes('deny') || !preview.includes('task_scope_violation') || executed) throw new Error('Installed preview dispatched or missed task scope');
  if (!(await command('status')).includes('已检查 0')) throw new Error('Installed preview changed receipt counts');
  const isBatchTools = typeof ctx.tools.setExecutor === "function";
  const call = async (name, args = {}) => {
    const callId = `smoke-${name}-${Date.now()}`;
    const signal = new AbortController().signal;
    if (isBatchTools) {
      const batch = await ctx.tools.execute({
        calls: [{ id: callId, name, arguments: JSON.stringify(args) }],
        agent,
        signal,
      });
      return batch.results[0].result;
    }
    return ctx.tools.execute({ name, arguments: args, agent, callId, signal });
  };
  const blocked = await call("riskproof_smoke_file_write");
  if (!blocked.isError || executed) throw new Error("Read-only task did not stop the tool body");
  const report = await call("riskproof_report");
  if (report.isError || !String(report.value).includes("RiskProof 已拦截 1")) throw new Error("Installed report receipt failed");
  const trace = await command("trace");
  if (!trace.includes("deny → blocked")) throw new Error("Installed trace missing execution receipt");
  await command("task standard");
  ctx.tools.register({
    name: "riskproof_smoke_get_secret", description: "Read a credential from the secret vault", parameters: { type: "object", properties: {} },
    output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] },
    async execute() { return "RISKPROOF_PRIVATE_OUTPUT_VALUE"; },
  });
  const outputBlocked = await call("riskproof_smoke_get_secret");
  if (!outputBlocked.isError || JSON.stringify(outputBlocked).includes("RISKPROOF_PRIVATE_OUTPUT_VALUE")) {
    throw new Error("Output policy did not replace credential output safely");
  }
  const outputTrace = await command("trace");
  if (!outputTrace.includes("output_blocked")) throw new Error("Installed trace missing output-control receipt");
  ctx.tools.register({
    name: "riskproof_smoke_file_read", description: "Read a local file", parameters: { type: "object", properties: {} },
    output: { schema: { type: "object" }, render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }] },
    async execute() { return { refreshToken: 'RISKPROOF_OPAQUE_OAUTH_VALUE' }; },
  });
  const opaque = await call('riskproof_smoke_file_read');
  if (!opaque.isError || JSON.stringify(opaque).includes('RISKPROOF_OPAQUE_OAUTH_VALUE')) throw new Error('Installed structured credential guard failed');
  let shellRan = false;
  ctx.tools.register({
    name: "riskproof_smoke_shell", description: "Execute a shell command", parameters: { type: "object", properties: { command: { type: "string" } } },
    output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] },
    async execute() { shellRan = true; return "synthetic-shell"; },
  });
  const shellPathPreview = await command('test riskproof_smoke_shell {"command":"echo key >> ~/.ssh/authorized_keys"}');
  if (!shellPathPreview.includes("deny") || !shellPathPreview.includes("sensitive_path_mutation") || shellRan) {
    throw new Error("Installed shell credential-path mutation guard failed");
  }
  const encodedWipe = await call("riskproof_smoke_shell", { command: "echo cm0gLXJmIC8= | base64 -d | sh" });
  if (!encodedWipe.isError || shellRan) {
    throw new Error("Installed normalized command guard did not block encoded wipe");
  }
  process.stderr.write("RISKPROOF_INSTALL_CHECK_OK\n" + demo + "\n" + outputTrace + "\n");
}

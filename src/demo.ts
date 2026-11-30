#!/usr/bin/env node
import type { PolicyPreset } from "./config.js";
import type { TaskMode } from "./core/types.js";
import { evaluateExplanation, renderExplanation } from "./experience/explain.js";
import { parsePreview } from "./experience/preview.js";
import { renderRehearsal, runRehearsalResults } from "./experience/rehearsal.js";

interface DemoOutput {
  write(text: string): void;
  error(text: string): void;
}

const USAGE = [
  "RiskProof · synthetic protection rehearsal / 模拟防护演练",
  "Usage: riskproof-demo [--language zh-CN|en] [--json] [--help]",
  "       riskproof-demo explain <tool> <JSON> [--description <text>] [--preset permissive|balanced|strict] [--task standard|read-only|local-only] [--after-ingestion] [--after-private-access] [--language zh-CN|en] [--json]",
  "",
  "Requires Node.js 22.19+. No DSH profile or model API key is needed.",
  "需要 Node.js 22.19+；无需 DSH profile 或模型 API key。",
  "The installed demo runs locally with synthetic data and default balanced policy.",
  "安装后的演练仅在本地使用模拟数据与默认 balanced 策略。",
  "It does not inspect your configuration or verify a live DSH installation.",
  "演练不读取你的配置，也不验证真实 DSH 安装状态。",
].join("\n");

const EXPLAIN_USAGE = [
  "RiskProof · standalone policy explain / 离线策略试算",
  'Usage: riskproof-demo explain <tool> \'{"argument":"synthetic value"}\' [options]',
  "",
  "Options:",
  "  --description <text>                 Optional tool description for capability classification",
  "  --preset permissive|balanced|strict  Policy preset (default: balanced)",
  "  --task standard|read-only|local-only Operator task contract (default: standard)",
  "  --after-ingestion                    Simulate prior EXTERNAL_INGESTION in the session",
  "  --after-private-access               Simulate prior PRIVATE_ACCESS in the session",
  "  --language zh-CN|en                  Output language (default: zh-CN)",
  "  --json                               Structured redacted JSON output",
  "  --help                               Show this help text",
  "",
  "Use synthetic inputs only. Arguments and paths are never echoed in output.",
  "请仅使用合成测试输入；输出不会回显原始参数值或路径。",
].join("\n");

function runExplainCli(args: readonly string[], output: DemoOutput): number {
  if (args.length === 1 && args[0] === "--help") {
    output.write(`${EXPLAIN_USAGE}\n`);
    return 0;
  }
  if (args.length < 2 || args[0].startsWith("-")) {
    output.error("Invalid options / 参数无效。Use riskproof-demo explain --help.\n");
    return 2;
  }

  let parsedCall: { name: string; args: Record<string, unknown> };
  try {
    parsedCall = parsePreview(`${args[0]} ${args[1]}`);
  } catch {
    output.error("Invalid options / 参数无效。Use riskproof-demo explain --help.\n");
    return 2;
  }

  let language: "zh-CN" | "en" = "zh-CN";
  let preset: PolicyPreset = "balanced";
  let taskMode: TaskMode = "standard";
  let description: string | undefined;
  let afterIngestion = false;
  let afterPrivateAccess = false;
  let json = false;
  const seen = new Set<string>();

  for (let i = 2; i < args.length; i += 1) {
    const option = args[i];
    if (
      seen.has(option) ||
      ![
        "--language",
        "--preset",
        "--task",
        "--description",
        "--after-ingestion",
        "--after-private-access",
        "--json",
      ].includes(option)
    ) {
      output.error("Invalid options / 参数无效。Use riskproof-demo explain --help.\n");
      return 2;
    }
    seen.add(option);

    if (option === "--language") {
      const value = args[++i];
      if (value !== "zh-CN" && value !== "en") {
        output.error("Invalid language / 语言参数无效。Use --language zh-CN or --language en.\n");
        return 2;
      }
      language = value;
    } else if (option === "--preset") {
      const value = args[++i];
      if (value !== "permissive" && value !== "balanced" && value !== "strict") {
        output.error("Invalid options / 参数无效。Use riskproof-demo explain --help.\n");
        return 2;
      }
      preset = value;
    } else if (option === "--task") {
      const value = args[++i];
      if (value !== "standard" && value !== "read-only" && value !== "local-only") {
        output.error("Invalid options / 参数无效。Use riskproof-demo explain --help.\n");
        return 2;
      }
      taskMode = value;
    } else if (option === "--description") {
      const value = args[++i];
      if (typeof value !== "string" || value.length === 0 || value.length > 4_096) {
        output.error("Invalid options / 参数无效。Use riskproof-demo explain --help.\n");
        return 2;
      }
      description = value;
    } else if (option === "--after-ingestion") {
      afterIngestion = true;
    } else if (option === "--after-private-access") {
      afterPrivateAccess = true;
    } else if (option === "--json") {
      json = true;
    }
  }

  try {
    const evaluated = evaluateExplanation({
      tool: parsedCall.name,
      args: parsedCall.args,
      ...(description ? { description } : {}),
      preset,
      taskMode,
      afterIngestion,
      afterPrivateAccess,
      language,
    });
    if (json) {
      output.write(`${JSON.stringify(evaluated.result, null, 2)}\n`);
    } else {
      output.write(`${renderExplanation(evaluated)}\n`);
    }
    return 0;
  } catch {
    output.error("Explanation could not complete / 试算未能完成。\n");
    return 1;
  }
}

/** No host boot, network requests, shell dispatch or user-file reads. */
export function runDemoCli(args: readonly string[], output: DemoOutput = {
  write: (text) => process.stdout.write(text),
  error: (text) => process.stderr.write(text),
}): number {
  if (args[0] === "explain") {
    return runExplainCli(args.slice(1), output);
  }
  let language: "zh-CN" | "en" = "zh-CN";
  let json = false;
  let help = false;
  const seen = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const option = args[i];
    if (seen.has(option) || !["--language", "--json", "--help"].includes(option)) {
      output.error("Invalid options / 参数无效。Use riskproof-demo --help.\n");
      return 2;
    }
    seen.add(option);
    if (option === "--language") {
      const value = args[++i];
      if (value !== "zh-CN" && value !== "en") {
        output.error("Invalid language / 语言参数无效。Use --language zh-CN or --language en.\n");
        return 2;
      }
      language = value;
    } else if (option === "--json") json = true;
    else help = true;
  }
  if (help) {
    output.write(`${USAGE}\n`);
    return 0;
  }
  try {
    const results = runRehearsalResults(language);
    if (json) output.write(`${JSON.stringify(results, null, 2)}\n`);
    else {
      const next = language === "en"
        ? "Next: install into DSH (requires DSH and pnpm), restart Web, then run /riskproof doctor and /riskproof demo."
        : "下一步：安装到 DSH（需先安装 DSH 和 pnpm），重启 Web，再运行 /riskproof doctor 和 /riskproof demo。";
      output.write(`${renderRehearsal(results)}\n\n${next}\ndsh plugin --profile web add dsh-riskproof\n`);
    }
    return results.passed ? 0 : 1;
  } catch {
    output.error("Rehearsal could not complete / 演练未能完成。\n");
    return 1;
  }
}

if (import.meta.main) process.exitCode = runDemoCli(process.argv.slice(2));

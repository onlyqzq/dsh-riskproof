// ============================================================================
// dsh-riskproof — bounded shell credential-path inspection
// ============================================================================
// Closes the pre-execution gap where a `CODE_EXECUTION` tool accesses or
// overwrites credential-bearing paths via shell commands (`cat ~/.ssh/id_rsa`,
// `echo key >> ~/.ssh/authorized_keys`, `cp ~/.aws/credentials /tmp/out`)
// rather than structured `{ path }` tool arguments.
//
// Evidence records only the argument field name and abstract path category —
// never the raw command or filesystem path.
// ============================================================================

import { argumentLeaves } from "./arguments.js";
import { normalizeCommandVariants } from "./command-normalize.js";
import { COMMAND_FIELD_ALIASES, normalizeCommandFieldName } from "./command-risk.js";
import {
  classifyNormalizedPath,
  compilePathPattern,
  normalizePathForPolicy,
  type SensitivePathAccess,
  type SensitivePathFinding,
} from "./path-policy.js";

const MAX_SHELL_PATH_SCAN_CHARS = 8_192;
const MAX_SEGMENTS = 32;
const MAX_TOKENS_PER_SEGMENT = 48;

const MUTATING_COMMANDS = new Set([
  "rm", "unlink", "shred", "truncate", "chmod", "chown", "chgrp",
  "touch", "tee", "ln", "install",
  "set-content", "add-content", "out-file", "remove-item", "clear-content",
]);

const IN_PLACE_EDITORS = new Set(["sed", "perl", "ruby"]);
const COPY_OR_MOVE_COMMANDS = new Set(["cp", "mv", "copy-item", "move-item"]);
const NON_FILE_COMMANDS = new Set(["echo", "printf"]);

const STANDALONE_CREDENTIAL_BASENAMES =
  /^(?:\.env(?:\.[^/\s]+)?|\.git-credentials|\.netrc|_netrc|\.pgpass|\.my\.cnf|\.npmrc|\.pypirc|\.vault-token|credentials|service-account\.json)$/i;

interface ShellToken {
  raw: string;
  unquoted: string;
  redirectOut: boolean;
}

function looksLikePathCandidate(token: string): boolean {
  if (!token || token.length > 1_024) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(token)) return false;
  if (token.startsWith("-") && !token.includes("=")) return false;
  return (
    token.startsWith("~/") ||
    token.startsWith("~\\") ||
    token.startsWith("$HOME/") ||
    token.startsWith("${HOME}/") ||
    token.startsWith("%USERPROFILE%\\") ||
    token.startsWith("/") ||
    token.startsWith("./") ||
    token.startsWith("../") ||
    /^[A-Za-z]:[\\/]/.test(token) ||
    token.includes("/") ||
    token.includes("\\") ||
    STANDALONE_CREDENTIAL_BASENAMES.test(token)
  );
}

function splitShellSegments(command: string): string[] {
  const segments: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < command.length) {
        current += ch + command[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      current += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ";" || ch === "\n") {
      if (current.trim()) segments.push(current.trim());
      current = "";
      if (segments.length >= MAX_SEGMENTS) break;
      continue;
    }
    if ((ch === "&" && command[i + 1] === "&") || (ch === "|" && command[i + 1] === "|")) {
      if (current.trim()) segments.push(current.trim());
      current = "";
      i += 1;
      if (segments.length >= MAX_SEGMENTS) break;
      continue;
    }
    if (ch === "|" && command[i - 1] !== ">") {
      if (current.trim()) segments.push(current.trim());
      current = "";
      if (segments.length >= MAX_SEGMENTS) break;
      continue;
    }
    current += ch;
  }
  if (current.trim() && segments.length < MAX_SEGMENTS) segments.push(current.trim());
  return segments;
}

function tokenizeSegment(segment: string): ShellToken[] {
  const tokens: ShellToken[] = [];
  const matcher = /(?:[12&]?>>?|<)|"(?:\\.|[^"])*"|'[^']*'|[^\s><"']+/g;
  let pendingRedirectOut = false;

  for (const match of segment.matchAll(matcher)) {
    if (tokens.length >= MAX_TOKENS_PER_SEGMENT) break;
    const raw = match[0];
    if (/^[12&]?>>?$/.test(raw)) {
      pendingRedirectOut = true;
      continue;
    }
    if (raw === "<") {
      pendingRedirectOut = false;
      continue;
    }
    let unquoted = raw.replace(/^(["'])(.*)\1$/, "$2");
    if (unquoted.startsWith("-") && unquoted.includes("=")) {
      unquoted = unquoted.slice(unquoted.indexOf("=") + 1).replace(/^(["'])(.*)\1$/, "$2");
    }
    tokens.push({ raw, unquoted, redirectOut: pendingRedirectOut });
    pendingRedirectOut = false;
  }
  return tokens;
}

function stripLeadingSegmentWrappers(tokens: readonly ShellToken[]): ShellToken[] {
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index].unquoted;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) {
      index += 1;
      continue;
    }
    const lower = token.toLowerCase().replace(/^.*[/\\]/, "");
    if (lower === "sudo" || lower === "env" || lower === "command" || lower === "nohup" || lower === "time") {
      index += 1;
      while (index < tokens.length && tokens[index].raw.startsWith("-")) {
        const flag = tokens[index].raw;
        index += 1;
        if ((lower === "sudo" && (flag === "-u" || flag === "-g")) && index < tokens.length) {
          index += 1;
        }
      }
      continue;
    }
    break;
  }
  return tokens.slice(index);
}

function inspectSegment(
  field: string,
  segment: string,
  compiledPatterns: readonly RegExp[],
  findings: SensitivePathFinding[],
): void {
  const tokens = stripLeadingSegmentWrappers(tokenizeSegment(segment));
  if (tokens.length === 0) return;

  const commandName = tokens[0].unquoted.toLowerCase().replace(/^.*[/\\]/, "").replace(/\.exe$/i, "");
  const hasInPlaceFlag = IN_PLACE_EDITORS.has(commandName) &&
    tokens.some((token) => !token.redirectOut && (token.raw === "-i" || token.raw.startsWith("-i") || token.raw === "--in-place"));
  const isMutatingCommand = MUTATING_COMMANDS.has(commandName) || hasInPlaceFlag;
  const isCopyOrMove = COPY_OR_MOVE_COMMANDS.has(commandName);
  const isEchoOrPrintf = NON_FILE_COMMANDS.has(commandName);

  const nonRedirectPathIndices: number[] = [];
  tokens.forEach((token, idx) => {
    if (idx > 0 && !token.redirectOut && !token.raw.startsWith("-") && looksLikePathCandidate(token.unquoted)) {
      nonRedirectPathIndices.push(idx);
    }
  });
  const lastOperandIndex = nonRedirectPathIndices.at(-1);

  tokens.forEach((token, idx) => {
    if (idx === 0 && !token.redirectOut) return;
    // `echo ~/.ssh/id_rsa` without output redirection prints a literal string rather than reading/writing the file.
    if (isEchoOrPrintf && !token.redirectOut) return;
    if (!looksLikePathCandidate(token.unquoted)) return;

    const normalized = normalizePathForPolicy(token.unquoted);
    const category = classifyNormalizedPath(normalized, compiledPatterns);
    if (!category) return;

    let access: SensitivePathAccess = "read";
    if (token.redirectOut || isMutatingCommand) {
      access = "mutation";
    } else if (isCopyOrMove && nonRedirectPathIndices.length >= 2 && idx === lastOperandIndex) {
      access = "mutation";
    }
    findings.push({ field, category, access });
  });
}

/** Extract sensitive-path reads and mutations from recognized shell command arguments. */
export function analyzeShellSensitivePaths(
  args: Record<string, unknown>,
  additionalPatterns: readonly string[] = [],
): SensitivePathFinding[] {
  const findings: SensitivePathFinding[] = [];
  const compiledPatterns = additionalPatterns.map(compilePathPattern);

  for (const leaf of argumentLeaves(args)) {
    if (typeof leaf.value !== "string") continue;
    if (!COMMAND_FIELD_ALIASES.has(normalizeCommandFieldName(leaf.field))) continue;
    const raw = leaf.value.slice(0, MAX_SHELL_PATH_SCAN_CHARS);
    const candidates = [raw, ...normalizeCommandVariants(raw).map((variant) => variant.text)];
    for (const candidate of candidates) {
      for (const segment of splitShellSegments(candidate)) {
        inspectSegment(leaf.path, segment, compiledPatterns, findings);
      }
    }
  }

  // Deduplicate per (field, category), preferring `"mutation"` over `"read"` monotonically.
  const merged = new Map<string, SensitivePathFinding>();
  for (const finding of findings) {
    const key = `${finding.field}\0${finding.category}`;
    const existing = merged.get(key);
    if (!existing || (existing.access !== "mutation" && finding.access === "mutation")) {
      merged.set(key, finding);
    }
  }
  return [...merged.values()];
}

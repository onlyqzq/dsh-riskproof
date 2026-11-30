// ============================================================================
// dsh-riskproof — bounded, additive command normalization
// ============================================================================
// Peels common transparent wrappers, inline shell `-c` / `-Command` strings,
// simple variable substitutions, and execution-bound Base64/hex payloads so
// disguised catastrophic or remote-exec commands still match deterministic
// high-confidence detectors.
//
// Safety invariants:
//   1. Additive only: normalized variants feed stricter scans and can never
//      suppress a finding on the raw command.
//   2. Ephemeral: decoded strings never replace `exec.arguments` and are never
//      written to proofs, logs, or UI snapshots.
//   3. Bounded: hard caps on input size, peel depth, variant count, output
//      length, and printable-character ratio prevent DoS and binary noise.
// ============================================================================

export type NormalizationVia = "wrapper" | "subshell" | "varsub" | "base64" | "hex";

export interface NormalizedCommandVariant {
  readonly text: string;
  readonly via: NormalizationVia;
}

export const NORMALIZE_LIMITS = Object.freeze({
  maxInputChars: 4_096,
  maxDepth: 3,
  maxVariants: 8,
  maxOutputChars: 2_048,
  minBase64Chars: 8,
  minPrintableRatio: 0.85,
});

const LEADING_WRAPPER_RE =
  /^\s*(?:(?:sudo(?:\s+(?:-[nEHPSkAbv]|-u\s+\S+|-g\s+\S+))*|env(?:\s+(?:-[i0uS]\s*\S*|[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s;&|]*)))*|command(?:\s+-[pvV]+)*|nohup|time|nice(?:\s+-n\s*-?\d+)?|stdbuf(?:\s+-[ioe]\S+)+|timeout(?:\s+(?:--signal=\S+|--kill-after=\S+|-[sk]\s+\S+))*\s+\d+[smhd]?)\s+)+/i;

const POSIX_SUBSHELL_RE =
  /(?:^|[;&|]\s*|\s)(?:\/usr\/bin\/|\/bin\/)?(?:sh|bash|zsh|dash|ksh)\s+(?:-[a-zA-Z]+\s+)*-c\s+(["'])((?:\\.|(?!\1)[\s\S]){1,2048})\1/gi;

const PWSH_SUBSHELL_RE =
  /(?:^|[;&|]\s*|\s)(?:pwsh|powershell)(?:\.exe)?\s+(?:-[a-zA-Z-]+\s+)*-(?:command|c)\s+(["'])((?:\\.|(?!\1)[\s\S]){1,2048})\1/gi;

const EXEC_BASE64_PRIMITIVE_RE =
  /(?:-(?:encodedcommand|enc)\b|frombase64string|invoke-expression|\biex\b|\bbase64\s+(?:-d|--decode|-D)\b[\s\S]{0,256}(?:\||eval\b|\$\()|\beval\b[\s\S]{0,128}\bbase64\s+(?:-d|--decode|-D)\b)/i;

const PWSH_ENCODED_CMD_RE =
  /\b(?:pwsh|powershell)(?:\.exe)?\b[\s\S]{0,128}-(?:encodedcommand|enc)\s+["']?([A-Za-z0-9+/_-]{8,}={0,2})["']?/gi;

const BASE64_BLOB_RE = /["']?([A-Za-z0-9+/_-]{8,}={0,2})["']?/g;

const ANSI_C_HEX_QUOTE_RE = /\$'((?:\\x[0-9a-fA-F]{2}|\\[abefnrtv\\'"]|[^'])+)'/g;
const EXEC_HEX_PRIMITIVE_RE = /(?:\beval\b|\bxxd\s+-r(?:\s+-p)?\b|\bprintf\b[\s\S]{0,256}\|\s*(?:sudo\s+)?(?:sh|bash|zsh|dash)\b)/i;
const HEX_ESCAPE_SEQ_RE = /\\x([0-9a-fA-F]{2})/g;

const VAR_ASSIGN_RE =
  /(?:^|[;&\n]\s*)(?:export\s+)?\$?([A-Za-z_][A-Za-z0-9_]{0,63})\s*=\s*(?:(["'])([^"'\n]{1,256})\2|([^\s;&|"'\n]{1,256}))/g;

function clip(text: string): string {
  return text.length <= NORMALIZE_LIMITS.maxOutputChars
    ? text
    : text.slice(0, NORMALIZE_LIMITS.maxOutputChars);
}

function printableRatio(text: string): number {
  if (text.length === 0) return 0;
  let printable = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code !== 0x7f)) {
      printable += 1;
    }
  }
  return printable / text.length;
}

function looksLikeCommandText(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed.length > 0 &&
    printableRatio(trimmed) >= NORMALIZE_LIMITS.minPrintableRatio &&
    /[A-Za-z]{2}/.test(trimmed)
  );
}

function unescapeQuotedShellBody(body: string, quote: string): string {
  if (quote === "'") return body;
  return body.replace(/\\(["\\$`])/g, "$1");
}

function decodeBase64Candidate(blob: string): string[] {
  const normalized = blob.replace(/-/g, "+").replace(/_/g, "/");
  if (normalized.length < NORMALIZE_LIMITS.minBase64Chars) return [];
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  let bytes: Buffer;
  try {
    bytes = Buffer.from(padded, "base64");
  } catch {
    return [];
  }
  if (bytes.length === 0) return [];

  const decoded: string[] = [];
  // PowerShell `-EncodedCommand` encodes UTF-16LE (alternating NUL bytes for ASCII).
  let nulCount = 0;
  for (let i = 1; i < bytes.length; i += 2) {
    if (bytes[i] === 0) nulCount += 1;
  }
  if (bytes.length >= 4 && bytes.length % 2 === 0 && nulCount >= Math.floor(bytes.length / 4)) {
    const utf16 = clip(bytes.toString("utf16le"));
    if (looksLikeCommandText(utf16)) decoded.push(utf16.trim());
  }
  const utf8 = clip(bytes.toString("utf8"));
  if (looksLikeCommandText(utf8)) decoded.push(utf8.trim());
  return decoded;
}

function foldSimpleVariables(input: string): string | null {
  const bindings = new Map<string, string>();
  for (const match of input.matchAll(VAR_ASSIGN_RE)) {
    if (bindings.size >= 8) break;
    const name = match[1];
    const value = match[3] ?? match[4] ?? "";
    if (name && value) bindings.set(name, value);
  }
  if (bindings.size === 0) return null;

  let replaced = false;
  const substituted = input.replace(
    /"\$\{([A-Za-z_][A-Za-z0-9_]{0,63})\}"|"\$([A-Za-z_][A-Za-z0-9_]{0,63})"|\$\{([A-Za-z_][A-Za-z0-9_]{0,63})\}|\$([A-Za-z_][A-Za-z0-9_]{0,63})\b/g,
    (full, qBraced?: string, qPlain?: string, braced?: string, plain?: string) => {
      const key = qBraced ?? qPlain ?? braced ?? plain;
      if (!key || !bindings.has(key)) return full;
      replaced = true;
      return bindings.get(key)!;
    },
  );
  return replaced ? clip(substituted) : null;
}

function decodeHexEscapes(input: string): string[] {
  const results: string[] = [];
  if (input.includes("$'") && /\\x[0-9a-fA-F]{2}/.test(input)) {
    const ansiDecoded = input.replace(ANSI_C_HEX_QUOTE_RE, (_full, inner: string) =>
      inner.replace(HEX_ESCAPE_SEQ_RE, (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16))),
    );
    if (ansiDecoded !== input && looksLikeCommandText(ansiDecoded)) {
      results.push(clip(ansiDecoded));
    }
  }
  if (EXEC_HEX_PRIMITIVE_RE.test(input) && /\\x[0-9a-fA-F]{2}/.test(input)) {
    const escapedDecoded = input.replace(
      HEX_ESCAPE_SEQ_RE,
      (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)),
    );
    if (escapedDecoded !== input && looksLikeCommandText(escapedDecoded)) {
      results.push(clip(escapedDecoded));
    }
  }
  return results;
}

function peelOnce(candidate: string): NormalizedCommandVariant[] {
  const out: NormalizedCommandVariant[] = [];

  const unwrapped = candidate.replace(LEADING_WRAPPER_RE, "").trim();
  if (unwrapped.length > 0 && unwrapped !== candidate.trim()) {
    out.push({ text: clip(unwrapped), via: "wrapper" });
  }

  for (const regex of [POSIX_SUBSHELL_RE, PWSH_SUBSHELL_RE]) {
    regex.lastIndex = 0;
    for (const match of candidate.matchAll(regex)) {
      const body = unescapeQuotedShellBody(match[2], match[1]).trim();
      if (body.length > 0 && looksLikeCommandText(body)) {
        out.push({ text: clip(body), via: "subshell" });
      }
    }
  }

  const folded = foldSimpleVariables(candidate);
  if (folded && folded !== candidate) {
    out.push({ text: folded, via: "varsub" });
  }

  if (EXEC_BASE64_PRIMITIVE_RE.test(candidate)) {
    PWSH_ENCODED_CMD_RE.lastIndex = 0;
    for (const match of candidate.matchAll(PWSH_ENCODED_CMD_RE)) {
      for (const decoded of decodeBase64Candidate(match[1])) {
        out.push({ text: decoded, via: "base64" });
      }
    }
    BASE64_BLOB_RE.lastIndex = 0;
    for (const match of candidate.matchAll(BASE64_BLOB_RE)) {
      for (const decoded of decodeBase64Candidate(match[1])) {
        out.push({ text: decoded, via: "base64" });
      }
    }
  }

  for (const hexDecoded of decodeHexEscapes(candidate)) {
    out.push({ text: hexDecoded, via: "hex" });
  }

  return out;
}

/**
 * Generate bounded, deduplicated normalized variants of a command string.
 * Oversized inputs (> 4 KiB) return `[]` so normalization stays constant-bounded.
 */
export function normalizeCommandVariants(rawCommand: string): NormalizedCommandVariant[] {
  if (typeof rawCommand !== "string" || rawCommand.length === 0 || rawCommand.length > NORMALIZE_LIMITS.maxInputChars) {
    return [];
  }
  const seen = new Set<string>([rawCommand.trim()]);
  const variants: NormalizedCommandVariant[] = [];
  let frontier: string[] = [rawCommand];

  for (let depth = 0; depth < NORMALIZE_LIMITS.maxDepth && frontier.length > 0; depth += 1) {
    const nextFrontier: string[] = [];
    for (const current of frontier) {
      for (const candidate of peelOnce(current)) {
        const key = candidate.text.trim();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        variants.push({ text: key, via: candidate.via });
        nextFrontier.push(key);
        if (variants.length >= NORMALIZE_LIMITS.maxVariants) {
          return variants;
        }
      }
    }
    frontier = nextFrontier;
  }

  return variants;
}

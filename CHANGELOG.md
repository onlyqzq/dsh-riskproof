# Changelog

All notable changes to RiskProof are documented here.

The project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.8.0] — 2026-11-30

- Add bounded, additive command normalization (`src/core/command-normalize.ts`)
  covering transparent wrappers (`sudo`, `env`, `nohup`, `timeout`), inline
  `-c` / `-Command` subshells, simple variable assignments, and execution-bound
  Base64 (UTF-8 and PowerShell UTF-16LE) and hex payloads without mutating
  arguments or logging decoded text.
- Gate sensitive credential-path reads and mutations inside `CODE_EXECUTION`
  shell commands (`src/core/shell-paths.ts`), and expand built-in path coverage
  to SSH `authorized_keys`, key/cluster/registry backup suffixes, `_netrc`,
  `.my.cnf`, and coding-agent CLI credential stores while keeping `.env`
  templates and non-secret settings unblocked.
- Add `riskproof-demo explain <tool> <JSON>` (`src/experience/explain.ts`) for
  zero-host CLI policy explanations across presets, task scopes, and prior
  ingestion/private-access states with redacted text and JSON output.
- Refactor `src/dsh/runtime.ts` by extracting bounded token-receipt correlation
  (`src/dsh/receipt-tracker.ts`), pure proof/reason builders
  (`src/dsh/proof-builder.ts`), and baseline relaxation checks
  (`src/dsh/engine-policy.ts`); unify bilingual guidance across all 21 rule ids
  in `src/experience/guidance.ts`.
- Admit DSH `0.1.x` and `0.2.x` prerelease tuples including `0.2.2-rc.5`
  (`@deepseek-ai/dsh@latest`), declare `engines.dsh`, extend real-host CI and
  smoke checks, and guard POSIX-only file mode assertions on Windows.

## [0.7.0] — 2026-10-27

- Add the published `riskproof-demo` command: four real-engine synthetic checks
  without a DSH profile, model key or checkout, with Chinese/English text, JSON
  results and nonzero failure exit codes. Keep native slash-command output compatible.
- Guide empty Web conversations with explicit copyable rehearsal and doctor
  commands. Copying dispatches no commands, changes no policy and adds no records;
  unavailable clipboard access has a manual fallback.
- Admit the DSH 0.2.1 prerelease line and extend real installation/boot checks to
  0.2.1-rc.2 and 0.2.1-rc.4, alongside the existing 0.1 compatibility matrix.
- Register the dashboard through the host's authenticated exact Fetch route on
  `/api`, using a legal single-segment RPC channel and a bounded, validated
  request envelope. Retain the native loopback-fenced channel on older hosts;
  cache working client routes and limit fallback discovery during outages.
- Follow the public main-view ownership in DSH 0.2 session catalogs without
  opening sessions or reading conversation history; retain legacy selection support.
- Add weekly public npm/GitHub growth snapshots with completed UTC dates,
  non-overlapping comparison windows and explicit missing-data handling. No
  plugin-user, tool or session telemetry is collected.
- Refresh bilingual first-use documentation, package discovery metadata and the
  delivered roadmap; record the current adoption gaps and public growth baseline.
- Update Vitest/coverage and compatible development dependency patches to resolve
  the reported audit findings without upgrading pinned DSH test-host packages.

## [0.6.0] — 2026-10-23

- Add `/riskproof test <tool> <JSON>` to preview current-session policy,
  provenance and task restrictions without dispatch, receipts or identity pin updates.
  Results and validation errors exclude supplied arguments; observe mode is explicit.
- Detect opaque OAuth tokens, TOTP secrets, private keys and other exact credential
  fields in nested arguments and tool output; retain detected labels after trusted
  declassification, with bounded traversal and summary-field regression coverage.
- Extend real DSH installation checks for previews and structured output protection;
  document lessons from dsh-vault and dsh-permission-rules and preview boundaries.
- Exclude personal `resume-*.md` working notes from npm documentation packaging.

## [0.5.0] — 2026-10-08

- Pin compatible HMR for the CI prerelease hosts, reuse the same host binary
  for installation and tool checks, and preload HMR in CI and browser acceptance.
- Add read-only protection checks in the Web overview, `/riskproof doctor` and the
  existing report tool's `health` view, including effective rule relaxation and
  missing credential-output labels without exposing operator paths or domain lists.
- Show fixed localized remediation in recent risk cards; document dsh-vault
  product lessons and the conservative credential-output interoperability boundary.

- Make the Web beacon, overview, accessibility labels and risk receipts follow
  `experience.language`, preserving the last known language through reconnection.
- Lead both READMEs with installation, safe rehearsals and verified compatibility;
  document auto-review positioning, uninstall/troubleshooting and growth measurement.

- Separate deterministic policy rules, DSH capability/config/output adapters, and
  browser lifecycle/rendering modules while preserving public exports and rule order.
- Define the report snapshot independently of the runtime implementation and group
  regression suites by behavior rather than release number.
- Add a published browser-bundle regression check to local verification and CI.
- Document manual Git pushes and tag-triggered npm/GitHub releases in Chinese;
  update architecture, contributor guidance and editor conventions.

## [0.4.1] — 2026-09-22

- Clarify first-sync, no-session and recording-disabled states; add manual reconnect,
  task scope and retained-record limits to the Web overview.
- Distinguish blocked tool output from tools denied before execution in risk receipts.
- Organize documentation by use case, complete the module map and expand client CSS
  into readable rules without adding dependencies.

## [0.4.0] — 2026-09-19

- Add output-side information-flow control on DSH `tools/post-execute`, before
  model-visible tool results are committed.
- Block `SECRET` and `API_KEY` output by default; allow operators to select
  additional blocked labels.
- Add exact-name trusted declassifiers that may remove only configured inherited
  labels; source classification and value detection always restore labels still
  supported by the returned data.
- Inspect downstream replacement values/content and fail closed when output
  evaluation cannot complete in enforce mode.
- Add redacted output actions and declassification labels to execution receipts,
  text reports, JSONL events and the live dashboard.
- Cover output blocks, observe mode, declassification, re-tainting and the real
  DSH post-execute pipeline with deterministic tests.

## [0.3.0] — 2026-09-10

- Add native `/riskproof` security receipts, provenance timeline, bilingual report tool,
  and four isolated protection rehearsals that do not execute side effects.
- Add a persistent live Web security beacon with an opt-in compact overview, call-distribution
  chart, recent activity and three risk provenance chains. No automatic modal or simulated scan.
- Read redacted current-session statistics over the authenticated DSH RPC connection;
  clear stale state on session changes and connection loss. Status reads allocate no security state.
- Pin per-agent tool metadata fingerprints and deny changed descriptions/input/output schemas.
- Add operator-selected read-only/local-only task contracts; no policy-changing agent tool.
- Correlate gate decisions with final outcomes by runtime token; append JSONL receipt events.
- Carry input taints through intermediate tool results; keep report calls out of live counts.
- Fail closed at live-session capacity rather than silently dropping security state.
- Add reproducible exact-tarball DSH installation and SDK-host functional smoke checks.
- Verify Chrome Web live updates, pending receipts, desktop/mobile charts, actual Agent tool denials
  and receipts using a deterministic local model fixture; retain screenshots and package hashes.
- Update first-use documentation, screenshots and product messaging. This candidate is not published.

## [0.2.1] — 2026-09-07

### Fixed

- Boot with secure defaults when a DSH loader entry omits its `config` key.
- Normalize and validate configuration again at the public runtime boundary for non-Cordis consumers.
- Declare peer ranges that actually match the tested DSH rc.7, rc.8, 0.1.1-rc.2, and 0.1.2-rc.1 prerelease lines.
- Exercise omitted-config startup and real DSH profile boot in compatibility CI.

## [0.2.0] — 2026-08-20

### Added

- Optional append-only, redacted JSONL proof persistence and retained-proof statistics.
- Nested object/array argument analysis with stable leaf paths.
- Common Chinese capability-classification vocabulary.
- Node.js 22.19 and 24 compatibility CI with enforced coverage thresholds.
- Repeatable Awesome DSH Plugin metadata checks and direct Git-source install coverage.
- `permissive`, `balanced`, and `strict` policy presets with per-rule overrides.
- Sensitive-path read/write protection with built-in credential-file patterns and operator extensions.
- Deterministic command-risk checks for catastrophic operations, destructive commands, and download-and-execute pipelines.
- Egress domain denylist and optional allowlist handling for recognized tool destinations.
- Credential-bearing network-command, credential-after-ingestion, and untrusted-local-mutation rules.
- Actionable remediation guidance and per-rule proof statistics.
- A security-plugin benchmark documenting adopted patterns, rejected scope, and remaining limitations.

### Fixed

- Preserve the real EIT/PAT event order instead of treating `PAT → EIT` as an exfiltration chain.
- Apply internal-domain policy to URL and bare-host destinations.
- Isolate cached classifications for same-name tools in different agent scopes.
- Record successful capability events even when the result has no searchable content.
- Recover provenance when later arguments wrap a sufficiently long tracked result.
- Reject inconsistent or unreasonably large configuration values at plugin load.
- Point package metadata, installation docs, and security reporting at the canonical repository.
- Declare all official `@deepseek-ai/*` runtime packages as peer dependencies.
- Build automatically during Git-source installation and require release tags to match the package version.

## [0.1.0] — 2026-08-18

First DeepSeek Harness-native release. RiskProof is re-founded as a DSH security plugin; the prior MCP Proxy / HTTP Sidecar / Python SDK product is retired (see [docs/migration-from-riskproof.md](docs/migration-from-riskproof.md)).

### Added

- Native Cordis plugin (`dsh-riskproof`) with Schemastery configuration.
- `tools/pre-execute` allow / ask / deny gate, monotonic with other plugins.
- `tools/result` observer for provenance and toolchain state.
- Deterministic tool capability classifier (`EXTERNAL_INGESTION`, `PRIVATE_ACCESS`, `EXTERNAL_ACTION`, `LOCAL_MUTATION`, `CODE_EXECUTION`, `CREDENTIAL_ACCESS`) with configurable overrides.
- Per-session provenance tracking (bounded substring matching) and additive taint analysis.
- Cross-tool `EIT → PAT → NAT` attack-chain detection.
- Privacy-preserving proof records (no raw arguments/results/credentials).
- `enforce` and `observe` modes.
- Code Mode support (nested dispatches are protected without double-counting).
- Unit, integration, and security-regression test suites.

### Removed

- MCP Proxy runtime, HTTP evaluation server, Python SDK, LangGraph adapter, and standalone CLI.

### Security

- Deterministic, explainable decisions only. No LLM in the security boundary.
- Per-session state isolation and bounded in-memory data structures.

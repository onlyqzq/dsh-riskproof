# Security model

## Objective

RiskProof reduces the risk of **cross-tool data exfiltration**: an agent ingests untrusted or private content, and later sends sensitive data to an external destination, where each individual call looked harmless.

## Decision model

RiskProof returns a deterministic decision:

| Decision | DSH mapping | Meaning |
| -------- | ----------- | ------- |
| `allow` | `{ kind: 'allow' }` | no rule matched, or the flow is safe |
| `require_approval` | `{ kind: 'ask', reason }` | a suspicious-but-unconfirmed pattern |
| `deny` | `{ kind: 'deny', reason }` | a confirmed dangerous pattern |

Merging with other plugins is strictly monotonic: `allow < ask < deny`. RiskProof never turns another plugin's `deny` into `allow`.

## Rules (v0.2, `balanced` preset)

| Rule id | Trigger | Default |
| ------- | ------- | ------- |
| `cloud_metadata_link_local` | external action targets a cloud metadata / link-local host | deny |
| `blocked_destination` | recognized destination matches `blockedDomains` | deny |
| `catastrophic_system_operation` | high-confidence disk wipe, root/home recursive deletion, or fork bomb | deny |
| `credential_external_action` | `SECRET` / `API_KEY` taint in an external action | deny |
| `credential_network_command` | network-capable command carries `SECRET` / `API_KEY` taint | deny |
| `credential_access_after_untrusted` | credential access follows external ingestion | deny |
| `sensitive_data_external_action` | sensitive taint in an external action with an external destination | deny |
| `sensitive_path_read` | private read names a built-in or configured credential path | ask |
| `sensitive_path_mutation` | local mutation names a built-in or configured credential path | deny |
| `remote_script_execution` | remote content is piped directly to an interpreter | deny |
| `untrusted_code_execution` | untrusted taint in code execution | deny |
| `untrusted_local_mutation` | untrusted taint is persisted to local state | ask |
| `destructive_operation` | recoverable but destructive command pattern | ask |
| `private_data_exfiltration_chain` | ordered EIT → PAT observed, sensitive data in an external action | deny |
| `suspicious_disclosure_chain` | ordered EIT → PAT observed, external action without confirmed sensitive data | ask |
| `untrusted_private_access` | private access after untrusted ingestion | ask |
| `unlisted_external_destination` | external destination is outside a configured non-empty allowlist | ask |
| `unknown_tool` | tool could not be classified | ask |

All rules are deterministic and explainable. No rule uses an LLM. `permissive` and `strict` change configurable rows, while hard invariants remain `deny`; see [configuration.md](configuration.md).

## Capabilities

Tools are classified into six capabilities (see [toolchain.md](toolchain.md)). The three `EXTERNAL_INGESTION`, `PRIVATE_ACCESS`, `EXTERNAL_ACTION` form the attack-chain model; `LOCAL_MUTATION`, `CODE_EXECUTION`, `CREDENTIAL_ACCESS` cover additional risky behavior.

Classification is heuristic and conservative: a false positive only adds scrutiny, never grants capability. Explicit operator overrides always win.

## Taint

Taint labels describe *what security attribute data carries*; provenance describes *where it came from*. Taint is additive for ordinary tools. An operator-pinned trusted declassifier may remove only explicitly configured inherited labels; kind-based and value-detected output labels are applied afterward.

## Failure handling

| Class | Behavior |
| ----- | -------- |
| Security decision failure | fail closed (`deny`) — a throwing `tools/pre-execute` listener denies the call |
| Output policy failure | fail closed (`block`) in enforce mode; observe mode leaves the result unchanged |
| Proof/telemetry failure | contained — proof storage errors are logged and do not block execution |
| Invalid config | plugin fails to load (Schemastery validation) |
| Plugin programming bug | contained by the harness; the tool pipeline reports an error result |

## Known limitations

- **Provenance is substring-based.** Summaries, translations, Base64/compression/encryption, and invisible model reasoning are not tracked. RiskProof tracks *supported observable data flows*.
- **Taint is pattern-based**, not semantic DLP.
- **Command checks are high-confidence regex heuristics**, not a complete Bash, PowerShell, or interpreter parser. Encoded, fragmented, aliased, or dynamically constructed commands may not match.
- **Destination checks inspect recognized sink fields.** They do not resolve DNS, intercept process traffic, or observe network calls hidden inside an opaque tool.
- **Sensitive-path checks inspect recognized path fields.** They do not replace filesystem permissions and intentionally exclude common template files.
- **State is per-session, in-memory.** It does not span processes, machines, or sessions.
- **Proofs are decision evidence**, not proof that a real-world side effect happened.
- **Optional proof JSONL is an operator-managed audit log.** It is redacted and created with private permissions, but its directory, rotation, retention, and host access remain deployment responsibilities.
- **The plugin trusts the harness process.** It is not a boundary against a compromised process or an equally-privileged loaded plugin.

## Out of scope (v0.2)

OS sandbox, process-level network proxy/firewall, DNS/SSRF firewall, credential vault, semantic DLP, LLM judge/approval, general-purpose permission-rule files, distributed provenance graph, multi-machine ledger, cross-session provenance, full shell parser, malware scanner, and plugin-installation scanner.

## v0.3 additions and limits

Identity pins cover tool name, description, input schema and output schema at first use
within a live agent. They survive classifier cache invalidation, but are reset on agent
teardown or plugin reload. They are not package signatures and cannot detect code changes
that preserve metadata. First use is a trust-on-first-use baseline, not a trust attestation.
A full identity table denies new tools; a full live-session table fails closed rather than
silently discarding pins, provenance or operator task restrictions.

Operator task contracts are explicit, deterministic capability restrictions. Arbitrary
shell and unknown tools are denied in restricted modes because their effects cannot be
proved local/read-only. Misclassified or dishonest tools remain outside this guarantee.
Session-local command changes are not inherited by child agents or durable across restart;
use the configured default and the host sandbox when that guarantee is needed.

Receipts correlate using the opaque runtime token, with a salted opaque call identifier
in proofs. Gate decisions and final results are distinct: ask is an approval request,
allow is permission to continue, and error is an observed failure that may follow partial
side effects. Without a received result, the outcome stays pending; bounded eviction can
remove records before an outcome arrives. Receipts are observations, not cryptographic
attestations or independent verification of the external world.

The report tool is exempt from RiskProof tracking only while its registered execute
function is the plugin-owned function. A same-name scoped replacement is evaluated
normally. Other plugins' decisions still apply to report calls. Reports are scoped to the
calling agent, use redacted metadata rather than argument/result bodies, and never render
raw source content. Report text enters DSH's native command/tool logs when requested.
The dashboard reads the current instance's retained records; it does not replay JSONL.

## Live Web overview

The optional Web adapter registers a read-only `/riskproof/status` endpoint through DSH's
authenticated Connection RPC channel. It returns only redacted tool names, stable rule
labels, bounded source links, outcomes and counts for the requested session. It exposes
no policy mutations, raw arguments/results, private paths or proof evidence bodies. It
does not resume agents, read historical logs or allocate per-session security state.
The authorization boundary is the same authenticated host owner as the DSH Web connection.

## v0.4 additions and limits

Output control runs in DSH `tools/post-execute`, after the tool body has run but before its
normalized outcome is committed to model context. It prevents disclosure to the model and
durable model-facing result, but cannot undo a side effect already performed by the tool.
This is why pre-execution rules remain the boundary for external actions and mutations.

By default, `SECRET` and `API_KEY` block the result. Operators can configure more labels.
The decision inspects the canonical result, rendered content and additional context, as well
as accepted replacement projections returned by downstream post-processors. Another plugin
loaded outside the observable waterfall or a compromised/equally privileged plugin remains
outside the guarantee.

Trusted declassification is exact-name configuration, not a claim that code was audited or
signed. It removes only approved inherited labels. A label inferred from the result tool's
kind or detected in returned data is restored after declassification. Operators must pin
only narrowly scoped, deterministic redactors and retain host sandboxing. Observe mode logs
`would_block` but deliberately permits output.

The client follows the official current-session store, cancels obsolete reads and rejects
late responses from previous selections. It clears the visible snapshot on RPC failure.
Polling is bounded to one active read and pauses while the tab is hidden. An active visual
indicates a pending execution receipt or a newly observed check, never a fabricated scan.
A green/no-risk count is not a guarantee of safety; observe mode cannot claim an enforced block.

## v0.6 additions and limits

Policy previews run only RiskProof's pre-execution analysis over the current session.
They never dispatch tools, run approval hooks, allocate retained sessions, create receipts,
or establish/update identity pins. They cannot predict downstream plugin decisions, tool
schema validation, actual output or later context changes. The plugin-owned diagnostic
report exemption is recognized only for the exact registered implementation, as in execution.
Preview input is bounded and declares `recordInput: false`; the displayed result can still
enter DSH command logs. Use synthetic values. Results omit arguments and raw evidence;
validation errors never echo JSON parser input.

Exact credential-field detection covers nested non-empty strings, including opaque OAuth
tokens, TOTP secrets and private keys. Unrelated summary fields do not gain labels merely
from similar names. This does not cover arbitrary renamed, encoded, split or numeric secrets.
Output traversal is bounded; evaluation failure continues to block in enforce mode.
Detected output labels cannot be removed by trusted declassification. Existing conservative
tool-source labels are unchanged; there is no vault or permission-plugin exemption.
See [policy previews and credential fields](policy-preview.md).

## v0.8 additions and limits

Bounded command normalization (`src/core/command-normalize.ts`) peels transparent wrappers,
inline `-c` / `-Command` subshells, simple literal variable assignments, and Base64/hex
payloads only when paired with an explicit execution primitive (`-EncodedCommand`,
`base64 -d | sh`, `eval`). Normalization is strictly additive and capped at 4 KiB input,
depth 3, 8 variants and an 85% printable-character threshold. Decoded strings are ephemeral
in-memory detector inputs and are never written back to `exec.arguments`, proofs, logs or
UI snapshots. Arbitrary shell syntax, external script files and multi-step obfuscation
remain outside this heuristic and still require host sandboxing.

Shell credential-path inspection (`src/core/shell-paths.ts`) applies `sensitive_path_read`
and `sensitive_path_mutation` to `CODE_EXECUTION` commands that directly read, redirect into
or modify built-in or operator-configured credential paths, including SSH `authorized_keys`,
backup suffixes and common coding-agent CLI credential stores. Proofs record only the
argument field name and abstract category. Indirect reads through opaque helper scripts or
unrecognized path indirection are not detected at `pre-execute`, though sensitive values
returned to model context remain subject to `post-execute` output gating.

`riskproof-demo explain` runs the pure classifier, taint detector and policy engine locally
without a DSH host, file access or network activity, and omits supplied values and paths.
Static capability scanners (such as `dsh-trust-check`) will observe `appendFileSync` in
`src/proof/proof-store.ts` (used only when `proof.file` is configured) and cloud-metadata
IP literals in `src/core/destination.ts` (used strictly as egress blocklist constants;
RiskProof initiates no outbound network connections). See [v0.8 iteration notes](v0.8-iteration.zh-CN.md).

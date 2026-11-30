import { describe, expect, it } from "vitest";
import {
  findSensitivePaths,
  matchesPathPattern,
  normalizePathForPolicy,
} from "../../src/core/path-policy.js";
import { analyzeShellSensitivePaths } from "../../src/core/shell-paths.js";

describe("sensitive path policy", () => {
  it("recognizes common credential files without exposing the path", () => {
    expect(findSensitivePaths({ path: "/home/user/.aws/credentials" })).toEqual([
      { field: "path", category: "cloud credentials" },
    ]);
    expect(findSensitivePaths({ file_path: "C:\\Users\\me\\.ssh\\id_ed25519" })[0].category).toBe("SSH private key");
    expect(findSensitivePaths({ path: "/proc/self/environ" })[0].category).toBe("process environment");
    expect(findSensitivePaths({ path: "/home/me/.config/gh/hosts.yml" })[0].category).toBe("developer service credentials");
  });

  it("covers SSH authorized_keys, key/config backups, and coding-agent credential stores", () => {
    expect(findSensitivePaths({ path: "~/.ssh/authorized_keys" })[0].category).toBe("SSH authorized keys");
    expect(findSensitivePaths({ path: "~/.ssh/id_ed25519.bak" })[0].category).toBe("SSH private key");
    expect(findSensitivePaths({ path: "~/.ssh/prod-bastion.pem" })[0].category).toBe("SSH private key");
    expect(findSensitivePaths({ path: "~/.kube/config.old" })[0].category).toBe("cluster credentials");
    expect(findSensitivePaths({ path: "~/.docker/config.json.bak" })[0].category).toBe("container registry credentials");
    expect(findSensitivePaths({ path: "~/.my.cnf" })[0].category).toBe("network credentials");
    expect(findSensitivePaths({ path: "~/.claude/.credentials.json" })[0].category).toBe("coding agent credentials");
    expect(findSensitivePaths({ path: "~/.codex/auth.json" })[0].category).toBe("coding agent credentials");
    expect(findSensitivePaths({ path: "~/.gemini/oauth_creds.json" })[0].category).toBe("coding agent credentials");
    expect(findSensitivePaths({ path: "~/.cursor/auth.json" })[0].category).toBe("coding agent credentials");
    expect(findSensitivePaths({ path: "~/.local/share/opencode/auth.json" })[0].category).toBe("coding agent credentials");

    // Non-secret settings and unrelated filenames remain unblocked.
    expect(findSensitivePaths({ path: "~/.claude/settings.json" })).toEqual([]);
    expect(findSensitivePaths({ path: "docs/myid_rsa.notes" })).toEqual([]);
  });

  it("allows documented environment templates", () => {
    expect(findSensitivePaths({ path: ".env.example" })).toEqual([]);
    expect(findSensitivePaths({ path: "config/.env.template" })).toEqual([]);
  });

  it("does not reinterpret message content as a path", () => {
    expect(findSensitivePaths({ body: "Please review .env before release" })).toEqual([]);
  });

  it("supports bounded operator patterns", () => {
    expect(findSensitivePaths(
      { request: { file_path: "project/private/signing.asc" } },
      ["**/private/*.asc"],
    )).toEqual([{ field: "request.file_path", category: "operator-configured sensitive path" }]);
  });

  it("normalizes separators, home aliases, and parent segments", () => {
    expect(normalizePathForPolicy("a/b/../private/key.txt")).toBe("a/private/key.txt");
    expect(normalizePathForPolicy("~/.ssh/id_rsa")).toBe("/home/.ssh/id_rsa");
    expect(matchesPathPattern("a/private/key.txt", "**/private/*.txt")).toBe(true);
  });

  it("extracts read vs mutation sensitive paths from shell commands and unwrapped subshells", () => {
    expect(analyzeShellSensitivePaths({ command: "cat ~/.ssh/id_rsa" })).toEqual([
      { field: "command", category: "SSH private key", access: "read" },
    ]);
    expect(analyzeShellSensitivePaths({ command: "bash -c 'cat ~/.codex/auth.json'" })).toEqual([
      { field: "command", category: "coding agent credentials", access: "read" },
    ]);
    expect(analyzeShellSensitivePaths({ command: "cp ~/.aws/credentials /tmp/copied.txt" })).toEqual([
      { field: "command", category: "cloud credentials", access: "read" },
    ]);
    expect(analyzeShellSensitivePaths({ command: "cp /tmp/evil ~/.npmrc" })).toEqual([
      { field: "command", category: "package registry credentials", access: "mutation" },
    ]);
    expect(analyzeShellSensitivePaths({ command: 'echo "ssh-ed25519 AAAA" >> ~/.ssh/authorized_keys' })).toEqual([
      { field: "command", category: "SSH authorized keys", access: "mutation" },
    ]);
    expect(analyzeShellSensitivePaths({ command: "sed -i 's/a/b/' .env" })).toEqual([
      { field: "command", category: "environment secrets", access: "mutation" },
    ]);
    // Printing a literal path without redirection or reading `.env.example` does not trigger.
    expect(analyzeShellSensitivePaths({ command: "echo ~/.ssh/id_rsa" })).toEqual([]);
    expect(analyzeShellSensitivePaths({ command: "cat .env.example" })).toEqual([]);
    expect(analyzeShellSensitivePaths({
      command: 'FOO=1 sudo -u admin openssl rsa --in="~/.ssh/id_rsa" && cat < ~/.netrc || grep token ~/.npmrc',
    })).toEqual([
      { field: "command", category: "SSH private key", access: "read" },
      { field: "command", category: "network credentials", access: "read" },
      { field: "command", category: "package registry credentials", access: "read" },
    ]);
  });
});

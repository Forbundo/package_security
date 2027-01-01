import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import {
  MANAGED_MARKER_LINE,
  injectManagedMarker,
  isManagedContent,
  toClaudeRule,
  toManagedFileName,
} from "../src/cursor/managedRule.js";
import { syncRules } from "../src/cursor/sync.js";
import { loadBundledCursorRules } from "../src/cursor/loadRules.js";
import { packageRoot } from "../src/paths.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const bin = join(packageRoot, "bin", "forbundo-security.js");

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function runCli(args, options = {}) {
  return spawnSync(process.execPath, [bin, ...args], {
    encoding: "utf8",
    cwd: options.cwd ?? packageRoot,
    env: { ...process.env, ...(options.env ?? {}) },
  });
}

describe("managed marker helpers", () => {
  it("injects marker after frontmatter without duplicating", () => {
    const source = [
      "---",
      "description: test",
      "alwaysApply: true",
      "---",
      "",
      "# Title",
      "",
      "Body",
      "",
    ].join("\n");

    const once = injectManagedMarker(source);
    assert.ok(once.includes(MANAGED_MARKER_LINE));
    assert.ok(once.startsWith("---\n"));
    assert.equal(once.indexOf(MANAGED_MARKER_LINE), once.lastIndexOf(MANAGED_MARKER_LINE));
    assert.equal(injectManagedMarker(once), once);
    assert.equal(isManagedContent(once), true);
    assert.equal(toManagedFileName("security-general.mdc"), "forbundo-security-general.mdc");
  });
});

describe("cursor sync", () => {
  let consumer;

  function freshConsumer() {
    consumer = makeTempDir("forbundo-cursor-consumer-");
    return consumer;
  }

  it("A. empty consumer → all Forbundo rules created", () => {
    const root = freshConsumer();
    try {
      const result = syncRules({ targetRoot: root });
      assert.equal(result.result, "synced");
      assert.equal(result.exitCode, 0);
      assert.ok(result.summary.created >= 8);
      assert.equal(result.summary.conflicts, 0);

      const rules = readdirSync(join(root, ".cursor", "rules"))
        .filter((n) => n.endsWith(".mdc"))
        .sort();
      assert.ok(rules.every((n) => n.startsWith("forbundo-")));
      assert.equal(rules.length, result.summary.created);

      const meta = JSON.parse(readFileSync(join(root, ".cursor", "forbundo-security.json"), "utf8"));
      assert.equal(meta.managedBy, "@forbundo/security-cli");
      assert.equal(meta.cliVersion, "0.1.0");
      assert.equal(meta.baselineVersion, "0.3.0");
      assert.deepEqual(meta.rules, rules);

      const sample = readFileSync(join(root, ".cursor", "rules", rules[0]), "utf8");
      assert.equal(isManagedContent(sample), true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("B. second sync → all unchanged", () => {
    const root = freshConsumer();
    try {
      syncRules({ targetRoot: root });
      const second = syncRules({ targetRoot: root });
      assert.equal(second.result, "unchanged");
      assert.equal(second.exitCode, 0);
      assert.equal(second.summary.created, 0);
      assert.equal(second.summary.updated, 0);
      assert.equal(second.summary.removed, 0);
      assert.ok(second.summary.unchanged >= 8);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("C. changed managed rule → updated", () => {
    const root = freshConsumer();
    try {
      syncRules({ targetRoot: root });
      const target = join(root, ".cursor", "rules", "forbundo-security-general.mdc");
      writeFileSync(
        target,
        injectManagedMarker("---\ndescription: stale\nalwaysApply: true\n---\n\n# stale\n")
      );
      const result = syncRules({ targetRoot: root });
      assert.equal(result.summary.updated, 1);
      assert.ok(result.files.some((f) => f.file === "forbundo-security-general.mdc" && f.action === "updated"));
      const bundled = loadBundledCursorRules().find((r) => r.managedName === "forbundo-security-general.mdc");
      assert.equal(readFileSync(target, "utf8"), bundled.content);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("D. unmanaged unrelated rule → preserved", () => {
    const root = freshConsumer();
    try {
      mkdirSync(join(root, ".cursor", "rules"), { recursive: true });
      const custom = join(root, ".cursor", "rules", "my-team-style.mdc");
      writeFileSync(custom, "---\ndescription: custom\nalwaysApply: false\n---\n\n# Custom\n");
      syncRules({ targetRoot: root });
      assert.equal(existsSync(custom), true);
      assert.equal(
        readFileSync(custom, "utf8"),
        "---\ndescription: custom\nalwaysApply: false\n---\n\n# Custom\n"
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("E. conflicting target filename without managed marker → conflict, not overwritten", () => {
    const root = freshConsumer();
    try {
      mkdirSync(join(root, ".cursor", "rules"), { recursive: true });
      const conflictPath = join(root, ".cursor", "rules", "forbundo-security-general.mdc");
      const original = "---\ndescription: mine\nalwaysApply: true\n---\n\n# Mine\n";
      writeFileSync(conflictPath, original);

      const result = syncRules({ targetRoot: root });
      assert.equal(result.result, "conflict");
      assert.equal(result.exitCode, 1);
      assert.equal(result.summary.conflicts, 1);
      assert.ok(
        result.files.some(
          (f) => f.action === "conflict" && f.id === "CURSOR-001" && f.file === "forbundo-security-general.mdc"
        )
      );
      assert.equal(readFileSync(conflictPath, "utf8"), original);
      // Other rules still sync
      assert.ok(result.summary.created >= 7);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("F. obsolete Forbundo-managed file → removed", () => {
    const root = freshConsumer();
    try {
      syncRules({ targetRoot: root });
      const obsolete = join(root, ".cursor", "rules", "forbundo-obsolete-old.mdc");
      writeFileSync(obsolete, injectManagedMarker("# obsolete\n"));
      const result = syncRules({ targetRoot: root });
      assert.equal(result.summary.removed, 1);
      assert.equal(existsSync(obsolete), false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("G. obsolete same-prefix unmanaged file → preserved", () => {
    const root = freshConsumer();
    try {
      syncRules({ targetRoot: root });
      const lookalike = join(root, ".cursor", "rules", "forbundo-looks-managed.mdc");
      const body = "---\ndescription: not actually managed\n---\n\n# No marker\n";
      writeFileSync(lookalike, body);
      const result = syncRules({ targetRoot: root });
      assert.equal(result.summary.removed, 0);
      assert.equal(existsSync(lookalike), true);
      assert.equal(readFileSync(lookalike, "utf8"), body);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("H. dry-run creates nothing", () => {
    const root = freshConsumer();
    try {
      const result = syncRules({ targetRoot: root, dryRun: true });
      assert.equal(result.dryRun, true);
      assert.ok(result.summary.created >= 8);
      assert.equal(existsSync(join(root, ".cursor")), false);
      assert.equal(result.exitCode, 0);
      assert.equal(result.result, "synced");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("I. dry-run predicts update/remove correctly", () => {
    const root = freshConsumer();
    try {
      syncRules({ targetRoot: root });
      const general = join(root, ".cursor", "rules", "forbundo-security-general.mdc");
      writeFileSync(general, injectManagedMarker("# stale\n"));
      const obsolete = join(root, ".cursor", "rules", "forbundo-obsolete-old.mdc");
      writeFileSync(obsolete, injectManagedMarker("# obsolete\n"));

      const result = syncRules({ targetRoot: root, dryRun: true });
      assert.equal(result.summary.updated, 1);
      assert.equal(result.summary.removed, 1);
      assert.ok(readFileSync(general, "utf8").includes("# stale"));
      assert.equal(existsSync(obsolete), true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("J. JSON output shape", () => {
    const root = freshConsumer();
    try {
      const cli = runCli(["cursor", "sync", "--json", "--target", root]);
      assert.equal(cli.status, 0, cli.stderr || cli.stdout);
      const payload = JSON.parse(cli.stdout);
      assert.equal(payload.toolVersion, "0.1.0");
      assert.equal(payload.baselineVersion, "0.3.0");
      assert.equal(payload.result, "synced");
      assert.equal(payload.target, ".cursor/rules");
      assert.ok(payload.summary);
      assert.equal(typeof payload.summary.created, "number");
      assert.equal(typeof payload.summary.updated, "number");
      assert.equal(typeof payload.summary.unchanged, "number");
      assert.equal(typeof payload.summary.removed, "number");
      assert.equal(typeof payload.summary.conflicts, "number");
      assert.ok(Array.isArray(payload.files));
      assert.ok(payload.files[0].action);
      assert.ok(payload.files[0].file);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("K. installed-package/bundled rules resolution", () => {
    const fakeHome = makeTempDir("forbundo-cursor-installed-");
    try {
      // Simulate an installed package that only has bundled standard/ (no monorepo SoT).
      const pkg = join(fakeHome, "node_modules", "@forbundo", "security-cli");
      const bundled = join(pkg, "standard");
      mkdirSync(pkg, { recursive: true });
      cpSync(join(packageRoot, "standard"), bundled, { recursive: true });

      const consumer = join(fakeHome, "app");
      mkdirSync(consumer, { recursive: true });

      const result = syncRules({
        targetRoot: consumer,
        standardRoot: bundled,
      });
      assert.equal(result.result, "synced");
      assert.equal(result.exitCode, 0);
      assert.ok(existsSync(join(consumer, ".cursor", "rules", "forbundo-security-general.mdc")));
      assert.ok(isManagedContent(readFileSync(join(consumer, ".cursor", "rules", "forbundo-security-general.mdc"), "utf8")));
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("L. missing bundled cursor rules → fail closed", () => {
    const fake = makeTempDir("forbundo-cursor-missing-");
    try {
      const pkg = join(fake, "pkg");
      mkdirSync(join(pkg, "standard", "controls"), { recursive: true });
      mkdirSync(join(pkg, "standard", "manifest"), { recursive: true });
      writeFileSync(join(pkg, "standard", "VERSION"), "0.3.0\n");
      writeFileSync(
        join(pkg, "standard", "controls", "controls.yaml"),
        readFileSync(join(packageRoot, "standard", "controls", "controls.yaml"))
      );
      writeFileSync(
        join(pkg, "standard", "manifest", "schema.json"),
        readFileSync(join(packageRoot, "standard", "manifest", "schema.json"))
      );
      // No cursor/rules

      assert.throws(
        () =>
          syncRules({
            targetRoot: join(fake, "app"),
            standardRoot: join(pkg, "standard"),
          }),
        /Bundled Cursor rules are missing/
      );
    } finally {
      rmSync(fake, { recursive: true, force: true });
    }
  });

  it("CLI conflict exit code is 1", () => {
    const root = freshConsumer();
    try {
      mkdirSync(join(root, ".cursor", "rules"), { recursive: true });
      writeFileSync(
        join(root, ".cursor", "rules", "forbundo-testing.mdc"),
        "---\ndescription: unmanaged\n---\n\n# x\n"
      );
      const cli = runCli(["cursor", "sync", "--target", root]);
      assert.equal(cli.status, 1, cli.stdout);
      assert.match(cli.stdout, /CURSOR-001/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("claude sync", () => {
  it("turns globs into paths and drops alwaysApply", () => {
    const scoped = toClaudeRule('---\ndescription: x\nglobs:\n  - "**/api/**"\nalwaysApply: false\n---\n\n# T\n');
    assert.equal(scoped, '---\ndescription: x\npaths:\n  - "**/api/**"\n---\n\n# T\n');
    const always = toClaudeRule("---\ndescription: x\nalwaysApply: true\n---\n\n# T\n");
    assert.equal(always, "---\ndescription: x\n---\n\n# T\n");
  });

  it("writes .claude/rules and leaves Cursor and own rules alone", () => {
    const root = makeTempDir("forbundo-claude-");
    try {
      mkdirSync(join(root, ".claude", "rules"), { recursive: true });
      const own = join(root, ".claude", "rules", "own.md");
      writeFileSync(own, "# Own\n");

      const first = runCli(["claude", "sync", "--json", "--target", root]);
      assert.equal(first.status, 0, first.stderr || first.stdout);
      const payload = JSON.parse(first.stdout);
      assert.equal(payload.target, ".claude/rules");
      assert.equal(payload.summary.created, loadBundledCursorRules().length);
      assert.equal(existsSync(join(root, ".cursor")), false);
      assert.equal(readFileSync(own, "utf8"), "# Own\n");

      const names = readdirSync(join(root, ".claude", "rules")).filter((n) => n.startsWith("forbundo-"));
      assert.equal(names.length, payload.summary.created);
      for (const name of names) {
        assert.ok(name.endsWith(".md"));
        const text = readFileSync(join(root, ".claude", "rules", name), "utf8");
        assert.ok(isManagedContent(text));
        assert.doesNotMatch(text, /^(globs|alwaysApply):/m);
        assert.doesNotMatch(text, /cursor/i);
        assert.equal(/^paths:$/m.test(text), name !== "forbundo-security-general.md");
      }

      assert.equal(syncRules({ targetRoot: root, tool: "claude" }).result, "unchanged");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("never overwrites a file it does not own", () => {
    const root = makeTempDir("forbundo-claude-conflict-");
    try {
      mkdirSync(join(root, ".claude", "rules"), { recursive: true });
      const file = join(root, ".claude", "rules", "forbundo-testing.md");
      writeFileSync(file, "# Mine\n");
      const cli = runCli(["claude", "sync", "--target", root]);
      assert.equal(cli.status, 1, cli.stdout);
      assert.match(cli.stdout, /CLAUDE-001/);
      assert.equal(readFileSync(file, "utf8"), "# Mine\n");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

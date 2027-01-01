import { runBaselineInfo } from "./commands/baselineInfo.js";
import { runCheck } from "./commands/check.js";
import { runCi } from "./commands/ci.js";
import { runHooks } from "./commands/hooks.js";
import { runManifestValidate } from "./commands/manifestValidate.js";
import { runPrecommit } from "./commands/precommit.js";
import { runRuleSync } from "./commands/ruleSync.js";
import { runScan } from "./commands/scan.js";
import { packageVersion, printHuman } from "./output.js";

function usage() {
  return [
    `forbundo-security — Forbundo security CLI v${packageVersion()}`,
    "",
    "Usage:",
    "  forbundo-security check [--manifest <path>] [--json]",
    "  forbundo-security manifest validate [--manifest <path>] [--json]",
    "  forbundo-security baseline info [--json]",
    "  forbundo-security scan [--scan-path <path> | --changed | --staged] [--json]",
    "  forbundo-security precommit [--json]",
    "  forbundo-security ci [--json]",
    "  forbundo-security ci --head <git-ref> [--json]",
    "  forbundo-security ci --base <git-ref> [--json]",
    "  forbundo-security ci --base <git-ref> --head <git-ref> [--json]",
    "  forbundo-security hooks install|status|uninstall [--json]",
    "  forbundo-security cursor|claude sync [--target <path>] [--dry-run] [--json]",
    "",
    "Exit codes:",
    "  0  no errors (scan/precommit/ci: pattern findings do not fail; rule sync: no conflicts)",
    "  1  validation/runtime error, precommit/ci blocked, hooks conflict, or rule sync conflicts",
    "",
    "PASS means only that checks implemented in this CLI version found no errors.",
    "PASS does not mean the application is secure or compliant.",
    "scan PASS means only that none of the implemented source patterns were found.",
    "precommit PASS/WARNED means no blocking manifest issues — not a security certification.",
    "ci PASS/WARNED means no blocking HEAD-manifest or tool errors — not a security certification.",
    "ci scans Git commit trees (never the working tree or index).",
    "hooks are explicit opt-in developer feedback — not CI enforcement.",
    "Synced Cursor and Claude rules are guidance — not compliance evidence.",
  ].join("\n");
}

function parseArgs(argv) {
  const args = [...argv];
  const options = {
    json: false,
    dryRun: false,
    changed: false,
    staged: false,
    manifest: undefined,
    scanPath: undefined,
    target: undefined,
    base: undefined,
    head: undefined,
  };

  const positional = [];
  while (args.length > 0) {
    const token = args.shift();
    if (token === "--json") {
      options.json = true;
    } else if (token === "--dry-run") {
      options.dryRun = true;
    } else if (token === "--changed") {
      options.changed = true;
    } else if (token === "--staged") {
      options.staged = true;
    } else if (token === "--manifest") {
      const value = args.shift();
      if (!value) {
        throw new Error("--manifest requires a path");
      }
      options.manifest = value;
    } else if (token === "--scan-path") {
      const value = args.shift();
      if (!value) {
        throw new Error("--scan-path requires a path");
      }
      options.scanPath = value;
    } else if (token === "--target") {
      const value = args.shift();
      if (!value) {
        throw new Error("--target requires a path");
      }
      options.target = value;
    } else if (token === "--base") {
      const value = args.shift();
      if (!value) {
        throw new Error("--base requires a Git ref");
      }
      options.base = value;
    } else if (token === "--head") {
      const value = args.shift();
      if (!value) {
        throw new Error("--head requires a Git ref");
      }
      options.head = value;
    } else if (token === "--help" || token === "-h") {
      options.help = true;
    } else if (token.startsWith("-")) {
      throw new Error(`Unknown option: ${token}`);
    } else {
      positional.push(token);
    }
  }

  return { positional, options };
}

export async function run(argv) {
  try {
    const { positional, options } = parseArgs(argv);

    if (options.help || positional.length === 0) {
      printHuman([usage()]);
      return options.help || positional.length === 0 ? 0 : 1;
    }

    const [cmd, sub] = positional;

    if (cmd === "check") {
      return runCheck({
        manifestPath: options.manifest,
        json: options.json,
      });
    }

    if (cmd === "manifest" && sub === "validate") {
      return runManifestValidate({
        manifestPath: options.manifest,
        json: options.json,
      });
    }

    if (cmd === "baseline" && sub === "info") {
      return runBaselineInfo({ json: options.json });
    }

    if (cmd === "scan") {
      return runScan({
        scanPath: options.scanPath,
        changed: options.changed,
        staged: options.staged,
        json: options.json,
      });
    }

    if (cmd === "precommit") {
      return runPrecommit({
        json: options.json,
      });
    }

    if (cmd === "hooks") {
      if (sub !== "install" && sub !== "status" && sub !== "uninstall") {
        printHuman([
          `Unknown command: ${positional.join(" ")}`,
          "",
          usage(),
        ]);
        return 1;
      }
      return runHooks({
        action: sub,
        json: options.json,
      });
    }

    if (cmd === "ci") {
      if (options.changed || options.staged || options.scanPath) {
        throw new Error(
          "forbundo-security ci is commit/tree based; do not combine with --changed, --staged, or --scan-path"
        );
      }
      if (options.manifest) {
        throw new Error(
          "forbundo-security ci always reads security.manifest.yaml from the HEAD commit tree; --manifest is not supported"
        );
      }
      if (options.dryRun || options.target) {
        throw new Error(
          "forbundo-security ci does not accept --dry-run or --target"
        );
      }
      return runCi({
        base: options.base,
        head: options.head,
        json: options.json,
      });
    }

    if ((cmd === "cursor" || cmd === "claude") && sub === "sync") {
      return runRuleSync({
        tool: cmd,
        target: options.target,
        json: options.json,
        dryRun: options.dryRun,
      });
    }

    printHuman([`Unknown command: ${positional.join(" ")}`, "", usage()]);
    return 1;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (argv.includes("--json")) {
      process.stdout.write(
        `${JSON.stringify(
          {
            toolVersion: packageVersion(),
            result: argv.includes("cursor") || argv.includes("claude")
              ? "error"
              : argv.includes("precommit") || argv.includes("ci")
                ? "blocked"
                : "fail",
            error: message,
          },
          null,
          2
        )}\n`
      );
    } else {
      printHuman([`ERROR  ${message}`]);
    }
    return 1;
  }
}

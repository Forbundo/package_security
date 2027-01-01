"use strict";

const { spawnSync } = require("node:child_process");
const {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { createRequire } = require("node:module");
const { dirname, join, relative, sep } = require("node:path");
const p = require("./paths.js");

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function runNode(script, args = []) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: p.repoRoot,
    encoding: "utf8",
    stdio: "inherit",
    shell: false,
  });
  if (result.status !== 0) {
    throw new Error(`${script} failed with exit ${result.status}`);
  }
}

/**
 * esbuild resolves CLI imports from packages/security-cli/src/** via Node rules.
 * Those packages (yaml/ajv/ajv-formats) must come from the CLI package's own
 * node_modules — not from a coincidental root install. Fail fast with a clear
 * install hint when the CLI boundary is missing.
 */
function assertCliBuildDependencies() {
  // Resolve as esbuild does for CLI source imports (from packages/security-cli/src/**),
  // not from the Action wrapper entry under actions/check/src/.
  const req = createRequire(join(p.cliPackageRoot, "package.json"));
  const required = ["yaml", "ajv", "ajv-formats"];
  for (const spec of required) {
    let resolved;
    try {
      resolved = req.resolve(spec);
    } catch {
      throw new Error(
        `Cannot resolve "${spec}" for Action CLI bundle. ` +
          `Install CLI deps first: npm ci --ignore-scripts --prefix packages/security-cli`
      );
    }
    const rel = relative(p.cliPackageRoot, resolved);
    if (rel.startsWith(`..${sep}`) || rel === ".." || rel.startsWith("..\\")) {
      throw new Error(
        `"${spec}" resolved outside packages/security-cli (${resolved}). ` +
          `Expected packages/security-cli/node_modules — avoid relying on repo-root hoisting.`
      );
    }
    if (rel.split(sep)[0] !== "node_modules") {
      throw new Error(
        `"${spec}" resolved unexpectedly at ${resolved} (expected under packages/security-cli/node_modules)`
      );
    }
  }
}

function schemaVersionFromSchema(schema) {
  const value = schema?.properties?.schema_version?.const;
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error("manifest/schema.json is missing properties.schema_version.const");
  }
  return value.trim();
}

function collectRuntimeMetadata() {
  const actionPkg = readJson(p.actionPackageJson);
  const cliPkg = readJson(p.cliPackageJson);
  const baselineVersion = readFileSync(p.versionFile, "utf8").trim();
  const schemaVersion = schemaVersionFromSchema(readJson(p.schemaFile));

  if (!actionPkg.version) {
    throw new Error("action package.json missing version");
  }
  if (!cliPkg.version) {
    throw new Error("CLI package.json missing version");
  }
  if (!baselineVersion) {
    throw new Error("VERSION file is empty");
  }

  return {
    actionVersion: actionPkg.version,
    cliVersion: cliPkg.version,
    baselineVersion,
    manifestSchemaVersion: schemaVersion,
  };
}

function copyStandard() {
  rmSync(p.standardDir, { recursive: true, force: true });
  cpSync(p.cliStandardDir, p.standardDir, { recursive: true });
}

function writeDistPackageJson(cliVersion) {
  mkdirSync(dirname(p.distPackageJson), { recursive: true });
  writeFileSync(
    p.distPackageJson,
    `${JSON.stringify(
      {
        name: "@forbundo/security-cli",
        version: cliVersion,
        private: true,
        description:
          "Trusted runtime metadata for the bundled Forbundo security CLI. Do not edit by hand.",
      },
      null,
      2
    )}\n`
  );
}

function bundleCli() {
  const esbuild = require("esbuild");
  mkdirSync(dirname(p.distCli), { recursive: true });
  const result = esbuild.buildSync({
    absWorkingDir: p.repoRoot,
    entryPoints: [p.cliEntry],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: p.distCli,
    logLevel: "warning",
    minify: false,
    sourcemap: false,
    // CLI is ESM and uses import.meta.url for packageRoot / packageVersion.
    // Map that to this bundle file so layout stays: dist/cli/*.cjs → dist/package.json.
    banner: {
      js: 'const import_meta_url = require("url").pathToFileURL(__filename).href;',
    },
    define: {
      "import.meta.url": "import_meta_url",
    },
  });
  if (result.errors.length > 0) {
    throw new Error(`esbuild failed: ${JSON.stringify(result.errors)}`);
  }
}

function copyLauncher() {
  mkdirSync(p.distDir, { recursive: true });
  cpSync(p.launchSrc, p.distIndex);
}

function writeRuntimeJson(meta) {
  writeFileSync(p.runtimeJson, `${JSON.stringify(meta, null, 2)}\n`);
}

function verifyBundle(meta) {
  const result = spawnSync(
    process.execPath,
    [p.distCli, "baseline", "info", "--json"],
    {
      encoding: "utf8",
      cwd: p.actionRoot,
      env: {
        ...process.env,
        FORBUNDO_SECURITY_STANDARD_ROOT: p.standardDir,
      },
      shell: false,
    }
  );
  if (result.status !== 0) {
    throw new Error(
      `bundled CLI baseline info failed: ${result.stderr || result.stdout}`
    );
  }
  const payload = JSON.parse(result.stdout);
  if (payload.toolVersion !== meta.cliVersion) {
    throw new Error(
      `bundled toolVersion ${payload.toolVersion} != CLI ${meta.cliVersion}`
    );
  }
  if (payload.baselineVersion !== meta.baselineVersion) {
    throw new Error(
      `bundled baselineVersion ${payload.baselineVersion} != ${meta.baselineVersion}`
    );
  }
  if (String(payload.schemaVersion) !== meta.manifestSchemaVersion) {
    throw new Error(
      `bundled schemaVersion ${payload.schemaVersion} != ${meta.manifestSchemaVersion}`
    );
  }
}

function prepare() {
  runNode(p.prepareStandard);
  runNode(p.checkStandard);
  copyStandard();
}

function build() {
  const meta = collectRuntimeMetadata();
  prepare();
  // Resolve deps before wiping dist so a missing CLI install does not destroy artifacts.
  assertCliBuildDependencies();
  // Clean dist so stale/extra generated files are removed and detectable by action:check.
  rmSync(p.distDir, { recursive: true, force: true });
  writeDistPackageJson(meta.cliVersion);
  bundleCli();
  copyLauncher();
  writeRuntimeJson(meta);
  verifyBundle(meta);
  process.stdout.write(
    `Forbundo Security Action ${meta.actionVersion} built (CLI ${meta.cliVersion}, baseline ${meta.baselineVersion}, schema ${meta.manifestSchemaVersion})\n`
  );
}

function main() {
  const prepareOnly = process.argv.includes("--prepare-only");
  if (prepareOnly) {
    const meta = collectRuntimeMetadata();
    prepare();
    writeRuntimeJson(meta);
    process.stdout.write(
      `Prepared action standard/ for CLI ${meta.cliVersion} / baseline ${meta.baselineVersion}\n`
    );
    return;
  }
  build();
}

module.exports = {
  build,
  collectRuntimeMetadata,
  prepare,
};

if (require.main === module) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : err}\n`);
    process.exit(1);
  }
}

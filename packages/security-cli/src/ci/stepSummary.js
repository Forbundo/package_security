import { appendFileSync } from "node:fs";

/**
 * Optional GitHub Actions presentation adapter.
 * Failure to write the summary is NOT a security/policy failure.
 *
 * @param {string} markdown
 * @param {{ env?: NodeJS.ProcessEnv }} [options]
 * @returns {{ written: boolean, skipped?: boolean, error?: string }}
 */
export function appendGitHubStepSummary(markdown, { env = process.env } = {}) {
  const target = env.GITHUB_STEP_SUMMARY;
  if (typeof target !== "string" || target.trim() === "") {
    return { written: false, skipped: true };
  }
  try {
    const body = markdown.endsWith("\n") ? markdown : `${markdown}\n`;
    appendFileSync(target, body, "utf8");
    return { written: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { written: false, error: message };
  }
}

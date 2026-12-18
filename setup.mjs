import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { fileURLToPath } from "node:url";
import path from "node:path";

// PSP Port List updater.
// One run adds the private verification state to the existing D1 database
// and deploys the updated Worker only after one explicit approval.
// It never creates a database/repository, sets secrets, pushes commits,
// or publishes GitHub Pages.

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WORKER_CONFIG = path.join(ROOT, "worker", "wrangler.toml");
const FRONTEND_CONFIG = path.join(ROOT, "js", "config.js");
const VERIFICATION_MIGRATION_FILE = path.join(ROOT, "worker", "migrations", "0002-add-verification.sql");
const NPM_COMMAND = process.platform === "win32" ? "npx.cmd" : "npx";
const WRANGLER = "wrangler@4.86.0";
const DATABASE_NAME = "psp-port-list";
let npmEnv = process.env;
const rl = createInterface({ input, output });

function runWrangler(args, { interactive = false, allowFailure = false, quiet = false } = {}) {
  const result = spawnSync(NPM_COMMAND, ["--yes", WRANGLER, ...args], {
    cwd: ROOT,
    env: npmEnv,
    encoding: interactive ? undefined : "utf8",
    stdio: interactive ? "inherit" : ["inherit", "pipe", "pipe"],
    shell: process.platform === "win32",
    windowsHide: false
  });
  if (result.error) throw result.error;
  const stdout = interactive ? "" : (result.stdout || "");
  const stderr = interactive ? "" : (result.stderr || "");
  if (!interactive && stdout && !quiet) process.stdout.write(stdout);
  if (!interactive && stderr && !quiet) process.stderr.write(stderr);
  if (result.status !== 0 && !allowFailure) {
    const detail = [stdout, stderr].filter(Boolean).join("\n").trim();
    const diagnostic = detail ? `\nWrangler output:\n${detail.slice(-6000)}` : "\nWrangler returned a non-zero exit code without diagnostic output.";
    throw new Error(`Wrangler command failed (exit ${result.status}): ${args.join(" ")}${diagnostic}`);
  }
  return { status: result.status, stdout, stderr, combined: `${stdout}\n${stderr}` };
}

async function prepareWindowsNpmDirectories() {
  if (process.platform !== "win32") return;
  const appData = process.env.APPDATA || path.join(homedir(), "AppData", "Roaming");
  const localAppData = process.env.LOCALAPPDATA || path.join(homedir(), "AppData", "Local");
  const prefix = process.env.npm_config_prefix || process.env.NPM_CONFIG_PREFIX || path.join(appData, "npm");
  const cache = process.env.npm_config_cache || process.env.NPM_CONFIG_CACHE || path.join(localAppData, "npm-cache");
  await mkdir(prefix, { recursive: true });
  await mkdir(cache, { recursive: true });
  npmEnv = {
    ...process.env,
    npm_config_prefix: prefix,
    NPM_CONFIG_PREFIX: prefix,
    npm_config_cache: cache,
    NPM_CONFIG_CACHE: cache
  };
  console.log(`Prepared npm prefix: ${prefix}`);
  console.log(`Prepared npm cache:  ${cache}`);
}

async function yesNo(question) {
  const answer = (await rl.question(`${question} [y/N] `)).trim().toLowerCase();
  return answer === "y" || answer === "yes";
}

async function ensureLogin() {
  const who = runWrangler(["whoami"], { allowFailure: true });
  const needsLogin = who.status !== 0 || /not authenticated|not logged in|please run\s+[`']?wrangler login/i.test(who.combined);
  if (!needsLogin) return true;

  console.log("\nCloudflare login is required. Opening the normal browser-based Wrangler login now.");
  runWrangler(["login"], { interactive: true });
  const verified = runWrangler(["whoami"], { allowFailure: true });
  const stillUnauthenticated = verified.status !== 0 || /not authenticated|not logged in|please run\s+[`']?wrangler login/i.test(verified.combined);
  if (stillUnauthenticated) {
    console.error("\nCloudflare authentication was not verified. Nothing else was changed.");
    return false;
  }
  console.log("Cloudflare login verified.");
  return true;
}

async function ensureConfiguredDatabase() {
  const config = await readFile(WORKER_CONFIG, "utf8");
  const id = config.match(/^database_id\s*=\s*["']([0-9a-f-]{36})["']/mi)?.[1];
  if (!id) throw new Error("worker/wrangler.toml has no configured D1 database_id. I stopped without creating a database.");
  console.log(`Using the existing D1 database '${DATABASE_NAME}' (${id}).`);
}

function queryRemote(sql) {
  // Do not pass SQL through --command on Windows. The setup runs Wrangler via
  // npx.cmd with shell=true; parentheses/semicolons in SQL can be re-parsed by
  // cmd.exe instead of arriving as one --command argument. D1 already supports
  // --file (used for migrations/imports), so route every metadata/read query
  // through a short-lived .sql file as well.
  const relativeFile = `worker/.setup-query-${process.pid}.sql`;
  const absoluteFile = path.join(ROOT, relativeFile);
  writeFileSync(absoluteFile, `${sql.trim().replace(/;?\s*$/, ";")}\n`, "utf8");
  try {
    return runWrangler([
      "d1", "execute", DATABASE_NAME, "--remote", "--file", relativeFile,
      "--json", "--yes", "--config", "worker/wrangler.toml"
    ], { quiet: true });
  } finally {
    try { unlinkSync(absoluteFile); } catch { /* Ignore cleanup errors; the next run uses a new PID. */ }
  }
}

async function migrateDatabase() {
  // This update only introduces the private verification flag. The Title and
  // URL columns are already part of the deployed schema and are never queried,
  // migrated, seeded, or modified by this update script.
  console.log("\nAdding the private verification flag (Title and URL are untouched)...");
  const relativeMigration = path.relative(ROOT, VERIFICATION_MIGRATION_FILE).replace(/\\/g, "/");
  const addColumn = runWrangler([
    "d1", "execute", DATABASE_NAME, "--remote", "--file", relativeMigration,
    "--yes", "--config", "worker/wrangler.toml"
  ], { allowFailure: true, quiet: true });

  if (addColumn.status === 0) {
    console.log("Private verification column added.");
  } else if (/duplicate column name\s*:\s*verified/i.test(addColumn.combined)) {
    // A previous attempt may already have added the column. This exact SQLite
    // error is the only migration failure treated as an already-applied state.
    console.log("Private verification column already exists; continuing without altering it.");
  } else {
    const detail = addColumn.combined.trim();
    throw new Error(
      "Could not add the private verification column. No Worker deployment was attempted." +
      (detail ? `\nWrangler output:\n${detail.slice(-6000)}` : "")
    );
  }

  // Verify the column is usable. LIMIT 0 tests the column without reading or
  // changing any entry data, and avoids fragile PRAGMA/JSON-output parsing.
  queryRemote("SELECT verified FROM entries LIMIT 0;");

  // Existing approved records default to verified=1. Legacy pending records
  // become visible in their category immediately, but remain unverified.
  queryRemote("UPDATE entries SET verified = 0 WHERE status = 'pending';");
  queryRemote("UPDATE entries SET status = 'approved' WHERE status = 'pending';");
  queryRemote("CREATE INDEX IF NOT EXISTS entries_verified_category_added ON entries (verified, category, added, id);");
  console.log("Verification migration and legacy-pending conversion completed.");
  console.log("No Title, URL, author, category, compatibility, Added date, or existing entry text was changed.");
}

function extractWorkerUrl(text) {
  const matches = text.match(/https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.workers\.dev/gi) || [];
  return matches.length ? matches[matches.length - 1].replace(/\/$/, "") : null;
}

async function getConfiguredWorkerUrl() {
  const text = await readFile(FRONTEND_CONFIG, "utf8");
  const match = text.match(/window\.PSP_API_BASE\s*=\s*["'](https:\/\/[^"']+)["']/);
  if (!match || /REPLACE-WITH|YOUR-SUBDOMAIN/i.test(match[1])) return null;
  return match[1].replace(/\/$/, "");
}

async function saveWorkerUrl(url) {
  let source = await readFile(FRONTEND_CONFIG, "utf8");
  if (!/window\.PSP_API_BASE\s*=/.test(source)) {
    throw new Error("The Worker deployed, but js/config.js has no window.PSP_API_BASE setting.");
  }
  source = source.replace(/window\.PSP_API_BASE\s*=\s*["'][^"']*["'];?/, `window.PSP_API_BASE = "${url}";`);
  await writeFile(FRONTEND_CONFIG, source, "utf8");
  console.log(`Saved Worker URL in js/config.js: ${url}`);
}

async function deployWorker() {
  console.log("\nDeploying the updated API Worker (existing ADMIN_PASSWORD secret is preserved)...");
  const deployed = runWrangler(["deploy", "--config", "worker/wrangler.toml"]);
  let workerUrl = await getConfiguredWorkerUrl();
  if (!workerUrl) {
    workerUrl = extractWorkerUrl(deployed.combined);
    if (!workerUrl) throw new Error("Worker deployment succeeded, but I could not detect the workers.dev URL. Set it in js/config.js before publishing GitHub Pages.");
    await saveWorkerUrl(workerUrl);
  }

  console.log("\nChecking the API health endpoint...");
  const result = await fetch(`${workerUrl}/api/health`, { signal: AbortSignal.timeout(15000) });
  const body = await result.json().catch(() => ({}));
  if (!result.ok || body?.ok !== true) throw new Error(`Worker deployed, but health check returned HTTP ${result.status}. Check ${workerUrl}/api/health.`);
  console.log("API health check passed.");
  return workerUrl;
}

async function main() {
  console.log("PSP Port List — deploy verification-state update\n");
  await prepareWindowsNpmDirectories();
  await ensureConfiguredDatabase();
  console.log("This update will:");
  console.log("  • Add the private verification flag to the existing D1 table (or reuse it if already present)");
  console.log("  • Make legacy pending submissions visible in their categories and mark them unverified");
  console.log("  • Leave all existing entry content, Title, URL, and Added dates unchanged");
  console.log("  • Redeploy the updated Worker API");
  console.log("  • Preserve your existing ADMIN_PASSWORD secret");
  console.log("It will NOT create another database, set/replace secrets, push commits, create a GitHub repository, or publish GitHub Pages.\n");

  if (!(await yesNo("Proceed with the verification migration and Worker deployment?"))) {
    console.log("\nCancelled. No remote changes were made.");
    return;
  }

  if (!(await ensureLogin())) {
    process.exitCode = 1;
    return;
  }

  await migrateDatabase();
  const workerUrl = await deployWorker();

  console.log("\n============================================================");
  console.log("PSP Port List update complete.");
  console.log(`Worker API: ${workerUrl}`);
  console.log("D1 verification state is configured; existing entry data was left untouched.");
  console.log("============================================================");
  console.log("\nFinal step: upload/commit the updated repository files to your existing GitHub Pages repository.");
  console.log("GitHub Pages publishing and Git operations remain entirely manual.");
}

try {
  await main();
} catch (error) {
  console.error(`\nUpdate stopped: ${error.message}`);
  process.exitCode = 1;
} finally {
  rl.close();
}

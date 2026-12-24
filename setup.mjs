import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { fileURLToPath } from "node:url";
import path from "node:path";

// PSP Port List updater.
// This adds the optional notes column, edit-history table and title click counter, keeps the D1
// verification flag intact, and deploys the Worker with its current API code.
// It never creates another database, touches existing Title/URL data, pushes commits,
// or publishes GitHub Pages.

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WORKER_CONFIG = path.join(ROOT, "worker", "wrangler.toml");
const FRONTEND_CONFIG = path.join(ROOT, "js", "config.js");
const VERIFICATION_MIGRATION_FILE = path.join(ROOT, "worker", "migrations", "0002-add-verification.sql");
const NOTES_MIGRATION_FILE = path.join(ROOT, "worker", "migrations", "0003-add-notes.sql");
const EDIT_HISTORY_MIGRATION_FILE = path.join(ROOT, "worker", "migrations", "0004-add-entry-edit-history.sql");
const CLICK_COUNT_MIGRATION_FILE = path.join(ROOT, "worker", "migrations", "0005-add-click-count.sql");
const SCREENSHOT_IMAGE_MIGRATION_FILE = path.join(ROOT, "worker", "migrations", "0006-add-screenshot-image-url.sql");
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
  // Use --file rather than inline --command so Windows cmd.exe cannot reparse
  // SQL parentheses or semicolons when Wrangler runs through npx.cmd.
  const relativeFile = `worker/.setup-query-${process.pid}.sql`;
  const absoluteFile = path.join(ROOT, relativeFile);
  writeFileSync(absoluteFile, `${sql.trim().replace(/;?\s*$/, ";")}\n`, "utf8");
  try {
    return runWrangler([
      "d1", "execute", DATABASE_NAME, "--remote", "--file", relativeFile,
      "--json", "--yes", "--config", "worker/wrangler.toml"
    ], { quiet: true });
  } finally {
    try { unlinkSync(absoluteFile); } catch { /* best-effort cleanup */ }
  }
}

async function ensureVerificationColumn() {
  console.log("\nChecking the existing verification flag (no Title/URL migration is performed)...");
  try {
    queryRemote("SELECT verified FROM entries LIMIT 0;");
    console.log("The verification column already exists; no D1 schema change is needed.");
  } catch (error) {
    const detail = String(error.message || error);
    if (!/no such column:\s*verified/i.test(detail)) throw error;
    console.log("The verification column is missing. Applying only the verification migration...");
    const relativeMigration = path.relative(ROOT, VERIFICATION_MIGRATION_FILE).replace(/\\/g, "/");
    const migration = runWrangler([
      "d1", "execute", DATABASE_NAME, "--remote", "--file", relativeMigration,
      "--yes", "--config", "worker/wrangler.toml"
    ], { allowFailure: true, quiet: true });
    if (migration.status !== 0 && !/duplicate column name\s*:\s*verified/i.test(migration.combined)) {
      throw new Error(`Verification migration failed.\n${migration.combined.slice(-6000)}`);
    }
    queryRemote("SELECT verified FROM entries LIMIT 0;");
    console.log("Verification column is ready.");
  }

  queryRemote("UPDATE entries SET verified = 0 WHERE status = 'pending';");
  queryRemote("UPDATE entries SET status = 'approved' WHERE status = 'pending';");
  queryRemote("CREATE INDEX IF NOT EXISTS entries_verified_category_added ON entries (verified, category, added, id);");
}

async function ensureNotesColumn() {
  console.log("\nChecking the optional entry notes field...");
  try {
    queryRemote("SELECT notes FROM entries LIMIT 0;");
    console.log("The notes column already exists; no D1 schema change is needed.");
  } catch (error) {
    const detail = String(error.message || error);
    if (!/no such column:\s*notes/i.test(detail)) throw error;
    console.log("The notes column is missing. Applying the notes-only migration...");
    const relativeMigration = path.relative(ROOT, NOTES_MIGRATION_FILE).replace(/\\/g, "/");
    const migration = runWrangler([
      "d1", "execute", DATABASE_NAME, "--remote", "--file", relativeMigration,
      "--yes", "--config", "worker/wrangler.toml"
    ], { allowFailure: true, quiet: true });
    if (migration.status !== 0 && !/duplicate column name\s*:\s*notes/i.test(migration.combined)) {
      throw new Error(`Notes migration failed.\n${migration.combined.slice(-6000)}`);
    }
    queryRemote("SELECT notes FROM entries LIMIT 0;");
    console.log("The notes column is ready.");
  }
}

async function ensureEditHistoryTable() {
  console.log("\nChecking the entry edit-history table...");
  try {
    queryRemote("SELECT id, entry_id, editor_type, changed_at, before_json, after_json FROM entry_edit_history LIMIT 0;");
    console.log("The entry edit-history table already exists; no D1 schema change is needed.");
  } catch (error) {
    const detail = String(error.message || error);
    if (!/no such table:\s*entry_edit_history/i.test(detail)) throw error;
    console.log("The edit-history table is missing. Applying the edit-history migration...");
    const relativeMigration = path.relative(ROOT, EDIT_HISTORY_MIGRATION_FILE).replace(/\\/g, "/");
    const migration = runWrangler([
      "d1", "execute", DATABASE_NAME, "--remote", "--file", relativeMigration,
      "--yes", "--config", "worker/wrangler.toml"
    ], { allowFailure: true, quiet: true });
    if (migration.status !== 0 && !/already exists/i.test(migration.combined)) {
      throw new Error(`Edit-history migration failed.\n${migration.combined.slice(-6000)}`);
    }
    queryRemote("SELECT id, entry_id, editor_type, changed_at, before_json, after_json FROM entry_edit_history LIMIT 0;");
    console.log("The entry edit-history table is ready.");
  }
}

async function ensureClickCountColumn() {
  console.log("\nChecking the entry title-click counter...");
  try {
    queryRemote("SELECT clicks FROM entries LIMIT 0;");
    console.log("The clicks column already exists; no D1 schema change is needed.");
  } catch (error) {
    const detail = String(error.message || error);
    if (!/no such column:\s*clicks/i.test(detail)) throw error;
    console.log("The clicks column is missing. Applying the click-counter migration...");
    const relativeMigration = path.relative(ROOT, CLICK_COUNT_MIGRATION_FILE).replace(/\\/g, "/");
    const migration = runWrangler([
      "d1", "execute", DATABASE_NAME, "--remote", "--file", relativeMigration,
      "--yes", "--config", "worker/wrangler.toml"
    ], { allowFailure: true, quiet: true });
    if (migration.status !== 0 && !/duplicate column name\s*:\s*clicks/i.test(migration.combined)) {
      throw new Error(`Click-counter migration failed.\n${migration.combined.slice(-6000)}`);
    }
    queryRemote("SELECT clicks FROM entries LIMIT 0;");
    console.log("The title-click counter is ready; existing entries start at zero.");
  }
}

async function ensureScreenshotImageColumn() {
  console.log("\nChecking the optional port screenshot URL field...");
  try {
    queryRemote("SELECT image_url FROM entries LIMIT 0;");
    console.log("The image_url column already exists; no D1 schema change is needed.");
  } catch (error) {
    const detail = String(error.message || error);
    if (!/no such column:\s*image_url/i.test(detail)) throw error;
    console.log("The image_url column is missing. Applying the screenshot URL migration...");
    const relativeMigration = path.relative(ROOT, SCREENSHOT_IMAGE_MIGRATION_FILE).replace(/\\/g, "/");
    const migration = runWrangler([
      "d1", "execute", DATABASE_NAME, "--remote", "--file", relativeMigration,
      "--yes", "--config", "worker/wrangler.toml"
    ], { allowFailure: true, quiet: true });
    if (migration.status !== 0 && !/duplicate column name\s*:\s*image_url/i.test(migration.combined)) {
      throw new Error(`Screenshot URL migration failed.\n${migration.combined.slice(-6000)}`);
    }
    queryRemote("SELECT image_url FROM entries LIMIT 0;");
    console.log("The screenshot URL field is ready; existing entries have no screenshot by default.");
  }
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
  console.log("\nDeploying the API Worker with the public entries download endpoint...");
  const deployed = runWrangler(["deploy", "--config", "worker/wrangler.toml"]);
  // Prefer the URL Wrangler reports for THIS deployment. The previous version
  // preferred js/config.js, which could point at an older Worker deployment or
  // a different workers.dev hostname and make a newly deployed route look 404.
  const deployedUrl = extractWorkerUrl(deployed.combined);
  const configuredUrl = await getConfiguredWorkerUrl();
  const workerUrl = deployedUrl || configuredUrl;
  if (!workerUrl) {
    throw new Error("Worker deployment succeeded, but no workers.dev URL could be detected. Check Wrangler's deployment output and set js/config.js to the deployed URL.");
  }
  if (workerUrl !== configuredUrl) await saveWorkerUrl(workerUrl);

  console.log("\nChecking the API health endpoint...");
  const result = await fetch(`${workerUrl}/api/health`, { signal: AbortSignal.timeout(15000) });
  const body = await result.json().catch(() => ({}));
  if (!result.ok || body?.ok !== true) throw new Error(`Worker deployed, but health check returned HTTP ${result.status}. Check ${workerUrl}/api/health.`);

  const dataResult = await fetch(`${workerUrl}/api/entries`, { signal: AbortSignal.timeout(15000) });
  const dataType = dataResult.headers.get("content-type") || "";
  const dataDisposition = dataResult.headers.get("content-disposition") || "";
  const dataPayload = dataResult.ok ? await dataResult.json().catch(() => null) : null;
  if (!dataResult.ok || !dataType.includes("application/json") ||
      !dataDisposition.includes("attachment") || !Array.isArray(dataPayload)) {
    throw new Error(`Worker deployed, but ${workerUrl}/api/entries did not return the downloadable public list (HTTP ${dataResult.status}, content-type: ${dataType || "missing"}, content-disposition: ${dataDisposition || "missing"}).`);
  }
  console.log(`API health and public list download checks passed: ${workerUrl}/api/entries`);
  return workerUrl;
}

async function main() {
  console.log("PSP Port List — edit history, click tracking, and screenshot URL update\n");
  await prepareWindowsNpmDirectories();
  await ensureConfiguredDatabase();
  console.log("This update will:");
  console.log("  • Allow visitors to edit URL, category, PSP-1000 compatibility, and optional notes (max 300 characters)");
  console.log("  • Keep title, author, Added date, and deletion controls unavailable to visitors");
  console.log("  • Mark visitor-edited entries unverified for moderator re-check");
  console.log("  • Add the optional notes field if it is not already present");
  console.log("  • Add a D1 edit-history table for visitor and moderator before/after snapshots");
  console.log("  • Add a lifetime click counter for each entry's title link (existing entries start at zero)");
  console.log("  • Add an optional direct HTTPS screenshot URL to submissions, public edits, and moderator edits");
  console.log("  • Preserve the existing entries and record future field changes atomically");
  console.log("  • Preserve the existing D1 database, entries, and ADMIN_PASSWORD secret");
  console.log("Edit history remains available only through the password-protected moderation API; public entries include only the lifetime click count.");
  console.log("Each title-link click is tracked with one non-blocking Worker request and one atomic D1 row update.");
  console.log("It will NOT create another account or database, change backup configuration, push commits, or publish GitHub Pages.\n");

  if (!(await yesNo("Proceed with the D1 schema update and Worker deployment?"))) {
    console.log("\nCancelled. No remote changes were made.");
    return;
  }
  if (!(await ensureLogin())) {
    process.exitCode = 1;
    return;
  }

  await ensureVerificationColumn();
  await ensureNotesColumn();
  await ensureEditHistoryTable();
  await ensureClickCountColumn();
  await ensureScreenshotImageColumn();
  const workerUrl = await deployWorker();

  console.log("\n============================================================");
  console.log("PSP Port List update complete.");
  console.log(`Worker API: ${workerUrl}`);
  console.log(`Public list download (same endpoint used by the website): ${workerUrl}/api/entries`);
  console.log("Visitor and moderator field edits are now retained in the private moderation history.");
  console.log("Title-link click tracking is now active; click totals are included in the public list and moderation API.");
  console.log("Visitors can edit URL, screenshot image URL, category, PSP-1000 compatibility, and optional notes (max 300 chars); edits require moderator re-check.");
  console.log("Public edit limit: 50 requests per IP per hour.");
  console.log("============================================================");
  console.log("\nFinal step: upload/commit the updated static website files to your existing GitHub Pages repository.");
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

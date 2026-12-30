import { spawnSync } from "node:child_process";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

// PSP Port List updater: brings the existing D1 database up to the current
// schema and deploys the Worker. It never creates a database, touches existing
// Title/URL data, pushes commits or publishes GitHub Pages.

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WORKER_CONFIG = path.join(ROOT, "worker", "wrangler.toml");
const FRONTEND_CONFIG = path.join(ROOT, "js", "config.js");
const IS_WINDOWS = process.platform === "win32";
const WRANGLER = "wrangler@4.86.0";
const DATABASE_NAME = "psp-port-list";

// Each migration is applied only if its probe query fails with `missing`.
const MIGRATIONS = [
  {
    name: "verification flag",
    file: "0002-add-verification.sql",
    probe: "SELECT verified FROM entries LIMIT 0",
    missing: /no such column:\s*verified/i
  },
  {
    name: "notes column",
    file: "0003-add-notes.sql",
    probe: "SELECT notes FROM entries LIMIT 0",
    missing: /no such column:\s*notes/i
  },
  {
    name: "edit-history table",
    file: "0004-add-entry-edit-history.sql",
    probe: "SELECT id, entry_id, editor_type, changed_at, before_json, after_json FROM entry_edit_history LIMIT 0",
    missing: /no such table:\s*entry_edit_history/i
  },
  {
    name: "title-click counter",
    file: "0005-add-click-count.sql",
    probe: "SELECT clicks FROM entries LIMIT 0",
    missing: /no such column:\s*clicks/i
  },
  {
    name: "screenshot URL field",
    file: "0006-add-screenshot-image-url.sql",
    probe: "SELECT image_url FROM entries LIMIT 0",
    missing: /no such column:\s*image_url/i
  },
  {
    name: "vote counters",
    file: "0007-add-votes.sql",
    probe: "SELECT upvotes, downvotes FROM entries LIMIT 0",
    missing: /no such column:\s*(up|down)votes/i
  }
];
// Another run may have applied the same migration in the meantime.
const ALREADY_APPLIED = /duplicate column name|already exists/i;

// Data fix-ups that are safe to repeat on every run.
const AFTER_MIGRATIONS = [
  "UPDATE entries SET verified = 0 WHERE status = 'pending'",
  "UPDATE entries SET status = 'approved' WHERE status = 'pending'",
  "CREATE INDEX IF NOT EXISTS entries_verified_category_added ON entries (verified, category, added, id)"
];

let npmEnv = process.env;

function runWrangler(args, { interactive = false, allowFailure = false, quiet = false } = {}) {
  const result = spawnSync(IS_WINDOWS ? "npx.cmd" : "npx", ["--yes", WRANGLER, ...args], {
    cwd: ROOT,
    env: npmEnv,
    encoding: "utf8",
    stdio: interactive ? "inherit" : ["inherit", "pipe", "pipe"],
    shell: IS_WINDOWS
  });
  if (result.error) throw result.error;
  const stdout = result.stdout || "";
  const stderr = result.stderr || "";
  if (!quiet) {
    process.stdout.write(stdout);
    process.stderr.write(stderr);
  }
  const combined = `${stdout}\n${stderr}`;
  if (result.status !== 0 && !allowFailure) {
    const detail = combined.trim().slice(-6000) || "(no diagnostic output)";
    throw new Error(`Wrangler command failed (exit ${result.status}): ${args.join(" ")}\nWrangler output:\n${detail}`);
  }
  return { status: result.status, combined };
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

async function confirm(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await rl.question(`${question} [y/N] `)).trim());
  } finally {
    rl.close();
  }
}

function isLoggedIn() {
  const who = runWrangler(["whoami"], { allowFailure: true });
  return who.status === 0 && !/not authenticated|not logged in|please run\s+[`']?wrangler login/i.test(who.combined);
}

function ensureLogin() {
  if (isLoggedIn()) return;
  console.log("\nCloudflare login is required. Opening the normal browser-based Wrangler login now.");
  runWrangler(["login"], { interactive: true });
  if (!isLoggedIn()) throw new Error("Cloudflare authentication was not verified. Nothing else was changed.");
  console.log("Cloudflare login verified.");
}

async function checkConfiguredDatabase() {
  const config = await readFile(WORKER_CONFIG, "utf8");
  const id = config.match(/^database_id\s*=\s*["']([0-9a-f-]{36})["']/mi)?.[1];
  if (!id) throw new Error("worker/wrangler.toml has no configured D1 database_id. I stopped without creating a database.");
  console.log(`Using the existing D1 database '${DATABASE_NAME}' (${id}).`);
}

// `file` is relative to the repository root.
function executeFile(file, extraArgs = [], options = {}) {
  return runWrangler([
    "d1", "execute", DATABASE_NAME, "--remote", "--file", file, ...extraArgs,
    "--yes", "--config", "worker/wrangler.toml"
  ], { quiet: true, ...options });
}

async function queryRemote(sql) {
  // Use --file rather than inline --command so Windows cmd.exe cannot reparse
  // SQL parentheses or semicolons when Wrangler runs through npx.cmd.
  const file = `worker/.setup-query-${process.pid}.sql`;
  await writeFile(path.join(ROOT, file), `${sql};\n`, "utf8");
  try {
    executeFile(file, ["--json"]);
  } finally {
    await unlink(path.join(ROOT, file)).catch(() => {});
  }
}

async function migrate({ name, file, probe, missing }) {
  console.log(`\nChecking the ${name}...`);
  try {
    await queryRemote(probe);
    console.log("Already present; no schema change is needed.");
    return;
  } catch (error) {
    if (!missing.test(error.message)) throw error;
  }
  console.log(`Missing. Applying ${file}...`);
  const result = executeFile(`worker/migrations/${file}`, [], { allowFailure: true });
  if (result.status !== 0 && !ALREADY_APPLIED.test(result.combined)) {
    throw new Error(`Migration ${file} failed.\n${result.combined.slice(-6000)}`);
  }
  await queryRemote(probe);
  console.log(`The ${name} is ready.`);
}

const WORKER_URL_SETTING = /window\.PSP_API_BASE\s*=\s*["']([^"']*)["'];?/;

// Records the URL of this deployment in js/config.js.
async function saveWorkerUrl(deployOutput) {
  const source = await readFile(FRONTEND_CONFIG, "utf8");
  const current = source.match(WORKER_URL_SETTING)?.[1].replace(/\/$/, "");
  const configured = current?.startsWith("https://") && !/REPLACE-WITH|YOUR-SUBDOMAIN/i.test(current) ? current : null;
  // Prefer what Wrangler reports: js/config.js may point at an older deployment.
  const deployed = deployOutput.match(/https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.workers\.dev/gi)?.at(-1);
  const url = deployed || configured;
  if (!url) {
    throw new Error("Worker deployment succeeded, but no workers.dev URL could be detected. Set js/config.js to the deployed URL.");
  }
  if (url !== configured) {
    if (current === undefined) throw new Error("The Worker deployed, but js/config.js has no window.PSP_API_BASE setting.");
    await writeFile(FRONTEND_CONFIG, source.replace(WORKER_URL_SETTING, `window.PSP_API_BASE = "${url}";`), "utf8");
    console.log(`Saved Worker URL in js/config.js: ${url}`);
  }
  return url;
}

async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`Worker deployed, but ${url} returned HTTP ${response.status}.`);
  return { body, headers: response.headers };
}

async function deployWorker() {
  console.log("\nDeploying the API Worker...");
  const url = await saveWorkerUrl(runWrangler(["deploy", "--config", "worker/wrangler.toml"]).combined);

  console.log("\nChecking the deployed API...");
  const health = await fetchJson(`${url}/api/health`);
  if (health.body?.ok !== true) throw new Error(`Worker deployed, but the health check failed. Check ${url}/api/health.`);
  const list = await fetchJson(`${url}/api/entries`);
  if (!Array.isArray(list.body) || !list.headers.get("content-disposition")?.includes("attachment")) {
    throw new Error(`Worker deployed, but ${url}/api/entries did not return the downloadable public list.`);
  }
  console.log("API health and public list download checks passed.");
  return url;
}

async function main() {
  console.log("PSP Port List update\n");
  await prepareWindowsNpmDirectories();
  await checkConfiguredDatabase();
  console.log(`This will:
  • Apply any missing D1 schema migrations, keeping existing entries and the ADMIN_PASSWORD secret
  • Mark any legacy pending entries as unverified
  • Deploy the API Worker and save its URL in js/config.js
It will NOT create an account or database, push commits, or publish GitHub Pages.
`);
  if (!(await confirm("Proceed with the D1 schema update and Worker deployment?"))) {
    console.log("\nCancelled. No remote changes were made.");
    return;
  }
  ensureLogin();

  for (const migration of MIGRATIONS) await migrate(migration);
  for (const sql of AFTER_MIGRATIONS) await queryRemote(sql);
  const url = await deployWorker();

  console.log(`
PSP Port List update complete.
Worker API: ${url}
Public list download: ${url}/api/entries

Final step: upload/commit the updated static website files to your GitHub Pages repository.`);
}

try {
  await main();
} catch (error) {
  console.error(`\nUpdate stopped: ${error.message}`);
  process.exitCode = 1;
}

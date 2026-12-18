import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { fileURLToPath } from "node:url";
import path from "node:path";

// PSP Port List setup/resume script.
// Safe to rerun: reuses the already-created D1 database and existing Worker URL.
// It never creates a GitHub repository, pushes commits, or publishes GitHub Pages.

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WORKER_CONFIG = path.join(ROOT, "worker", "wrangler.toml");
const FRONTEND_CONFIG = path.join(ROOT, "js", "config.js");
const NPM_COMMAND = process.platform === "win32" ? "npx.cmd" : "npx";
const WRANGLER = "wrangler@4.86.0";
const DATABASE_NAME = "psp-port-list";
const WORKER_NAME = "psp-port-list-api";
let npmEnv = process.env;
const rl = createInterface({ input, output });

function versionAtLeast(actual, minimum) {
  const a = actual.split(".").map(Number);
  const b = minimum.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] || 0) > (b[i] || 0)) return true;
    if ((a[i] || 0) < (b[i] || 0)) return false;
  }
  return true;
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

function runWrangler(args, { interactive = false, allowFailure = false } = {}) {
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
  if (!interactive && stdout) process.stdout.write(stdout);
  if (!interactive && stderr) process.stderr.write(stderr);
  if (result.status !== 0 && !allowFailure) {
    throw new Error(`Wrangler command failed: ${args.join(" ")}`);
  }
  return { status: result.status, stdout, stderr, combined: `${stdout}\n${stderr}` };
}

async function yesNo(question, defaultYes = false) {
  const suffix = defaultYes ? "[Y/n] " : "[y/N] ";
  const answer = (await rl.question(`${question} ${suffix}`)).trim().toLowerCase();
  if (!answer) return defaultYes;
  return answer === "y" || answer === "yes";
}

function isDatabaseId(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value || "");
}

function parseJsonFromCli(text) {
  const trimmed = text.trim();
  try { return JSON.parse(trimmed); } catch { /* Wrangler may print its banner before JSON. */ }
  const lines = trimmed.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line.startsWith("[") && !line.startsWith("{")) continue;
    const candidate = lines.slice(i).join("\n");
    try { return JSON.parse(candidate); } catch { /* keep looking */ }
  }
  return null;
}

function findNamedDatabase(value, wantedName) {
  if (!value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findNamedDatabase(item, wantedName);
      if (found) return found;
    }
    return null;
  }
  const name = value.name ?? value.database_name ?? value.databaseName;
  const id = value.uuid ?? value.id ?? value.database_id ?? value.databaseId;
  if (typeof name === "string" && name.toLowerCase() === wantedName.toLowerCase() && isDatabaseId(id)) {
    return id;
  }
  for (const child of Object.values(value)) {
    const found = findNamedDatabase(child, wantedName);
    if (found) return found;
  }
  return null;
}

async function readWorkerConfig() {
  return await readFile(WORKER_CONFIG, "utf8");
}

async function saveDatabaseId(databaseId) {
  let config = await readWorkerConfig();
  const line = /^database_id\s*=\s*["'][^"']*["']\s*$/m;
  if (!line.test(config)) {
    throw new Error("Could not find database_id in worker/wrangler.toml.");
  }
  config = config.replace(line, `database_id = "${databaseId}"`);
  await writeFile(WORKER_CONFIG, config, "utf8");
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

async function resolveExistingDatabaseId() {
  const config = await readWorkerConfig();
  const match = config.match(/^database_id\s*=\s*["']([^"']+)["']/m);
  const configuredId = match?.[1] || "";
  if (isDatabaseId(configuredId)) {
    console.log(`\nReusing the configured D1 database: ${DATABASE_NAME} (${configuredId})`);
    return configuredId;
  }

  console.log(`\nThe local config has no D1 ID. Looking up the existing '${DATABASE_NAME}' database in your Cloudflare account (no database will be created).`);
  const listed = runWrangler(["d1", "list", "--json"], { allowFailure: true });
  if (listed.status !== 0) {
    throw new Error("Could not list your D1 databases. Check the Cloudflare login, then rerun this script.");
  }
  const data = parseJsonFromCli(listed.combined);
  const databaseId = findNamedDatabase(data, DATABASE_NAME);
  if (!databaseId) {
    throw new Error(`Could not find an existing D1 database named '${DATABASE_NAME}'. I stopped rather than creating a duplicate. Your database and schema are not deleted or changed.`);
  }
  await saveDatabaseId(databaseId);
  console.log(`Recovered and saved the existing D1 database ID: ${databaseId}`);
  return databaseId;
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
  source = source.replace(
    /window\.PSP_API_BASE\s*=\s*["'][^"']*["'];?/,
    `window.PSP_API_BASE = "${url}";`
  );
  await writeFile(FRONTEND_CONFIG, source, "utf8");
  console.log(`Saved the Worker URL in js/config.js: ${url}`);
}

async function deployWorker() {
  const existingUrl = await getConfiguredWorkerUrl();
  const action = existingUrl
    ? `A Worker URL is already configured (${existingUrl}). Redeploy the API code and then set/update the admin password?`
    : "Deploy the API Worker and then set the moderator password?";

  console.log("\nThe D1 database and schema are already in place; this run will NOT create another database or rerun the schema.");
  console.log("Approval covers the Cloudflare Worker deployment and setting ADMIN_PASSWORD.");
  console.log("Wrangler's secret upload creates and deploys a second Worker version after the initial code deployment.");
  console.log("No GitHub repository, commits, pushes, or GitHub Pages publication will be performed.");
  if (!(await yesNo(action))) {
    console.log("\nCancelled. No Worker deployment was started.");
    return null;
  }

  let workerUrl = existingUrl;
  if (!existingUrl) {
    console.log("\nDeploying the API Worker...");
    const deployed = runWrangler(["deploy", "--config", "worker/wrangler.toml"], { allowFailure: true });
    if (deployed.status !== 0) {
      throw new Error("Worker deployment failed. The existing D1 database is unchanged. Fix the deployment error and rerun node setup.mjs.");
    }
    workerUrl = extractWorkerUrl(deployed.combined);
    if (!workerUrl) {
      throw new Error("Worker deployment returned success, but the workers.dev URL could not be detected. The Worker may exist; copy its workers.dev URL from the output, set it in js/config.js, and rerun this script.");
    }
    await saveWorkerUrl(workerUrl);
  } else {
    console.log("\nReusing the existing Worker URL; skipping duplicate code deployment.");
  }

  console.log("\nNow set the ADMIN_PASSWORD secret. Wrangler will securely prompt for it (input is masked).");
  runWrangler(["secret", "put", "ADMIN_PASSWORD", "--config", "worker/wrangler.toml"], { interactive: true });

  console.log("\nChecking the deployed API health endpoint...");
  try {
    const result = await fetch(`${workerUrl}/api/health`, { signal: AbortSignal.timeout(12000) });
    const body = await result.json();
    if (!result.ok || body?.ok !== true) {
      console.warn(`Health check returned HTTP ${result.status}. The Worker deployment completed, but verify ${workerUrl}/api/health in a browser.`);
    } else {
      console.log("API health check passed.");
    }
  } catch (error) {
    console.warn(`Could not complete the automatic health check (${error.message}). Check ${workerUrl}/api/health in a browser.`);
  }

  return workerUrl;
}

async function main() {
  console.log("PSP Port List — resume setup and deploy API\n");
  await prepareWindowsNpmDirectories();

  const nodeVersion = process.versions.node;
  if (!versionAtLeast(nodeVersion, "20.3.0")) {
    throw new Error(`Wrangler ${WRANGLER} requires Node.js 20.3.0 or newer; detected v${nodeVersion}.`);
  }
  console.log(`Using Node.js v${nodeVersion} and pinned ${WRANGLER}.`);
  console.log("This script resumes the D1 setup already completed, deploys the Worker only after your approval, configures the admin secret, and writes the Worker URL into js/config.js.");
  console.log("It never publishes GitHub Pages, creates a GitHub repository, pushes commits, or deploys without your approval.\n");

  if (!(await ensureLogin())) {
    process.exitCode = 1;
    return;
  }

  await resolveExistingDatabaseId();
  const workerUrl = await deployWorker();
  if (!workerUrl) return;

  console.log("\n============================================================");
  console.log("Cloudflare API setup complete.");
  console.log(`Worker API: ${workerUrl}`);
  console.log("js/config.js has been updated automatically.");
  console.log("D1 was reused; no duplicate database was created.");
  console.log("============================================================");
  console.log("\nRemaining task: publish the project files through your existing GitHub Pages repository.");
  console.log("Upload/commit the project contents, including the updated js/config.js. GitHub Pages publication remains under your manual control.");
}

try {
  await main();
} catch (error) {
  console.error(`\nSetup stopped: ${error.message}`);
  process.exitCode = 1;
} finally {
  rl.close();
}

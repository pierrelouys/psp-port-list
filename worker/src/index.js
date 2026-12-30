// Listed in the order the public list is returned.
const CATEGORIES = [
  "tier1", "tier2", "tier3", "tier4", "tier5",
  "wip", "recreations", "wip_recreations", "abandoned"
];
const CATEGORY_ORDER = `CASE category ${CATEGORIES.map((id, i) => `WHEN '${id}' THEN ${i}`).join(" ")} END`;

// Database column -> name used in edit-history snapshots.
const HISTORY_COLUMNS = {
  title: "title", url: "url", author: "author", category: "category",
  psp1000: "psp1000", notes: "notes", image_url: "imageUrl"
};

const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin"
};

// Errors whose message is safe to show to the caller.
class HttpError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function response(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body, null, 2), { status, headers: { ...HEADERS, ...extraHeaders } });
}

async function readJson(request) {
  const raw = await request.text();
  if (raw.length > 12000) throw new HttpError("Request body is too large.");
  try {
    // Anything that is not an object (null, a number...) has no fields.
    return Object(JSON.parse(raw));
  } catch {
    throw new HttpError("Request body must be valid JSON.");
  }
}

const isBlank = (value) => value === undefined || value === null || String(value).trim() === "";

// Returns the parsed URL, or null unless it uses an allowed protocol and has no credentials.
function parseUrl(text, protocols) {
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  return protocols.includes(url.protocol) && url.hostname && !url.username && !url.password ? url : null;
}

function normalizeUrl(value) {
  if (isBlank(value)) return "";
  const invalid = "Enter a valid http:// or https:// URL.";
  if (typeof value !== "string") throw new HttpError(invalid);
  const text = value.trim();
  if (text.length < 8 || text.length > 2048) throw new HttpError("URL must be between 8 and 2048 characters.");
  const url = parseUrl(text, ["http:", "https:"]);
  if (!url) throw new HttpError(invalid);
  return url.href;
}

function normalizeImageUrl(value) {
  if (isBlank(value)) return "";
  if (typeof value !== "string") throw new HttpError("Enter a valid HTTPS image URL.");
  const text = value.trim();
  if (text.length > 2048) throw new HttpError("Image URL must be 2048 characters or fewer.");
  const url = parseUrl(text, ["https:"]);
  if (!url) throw new HttpError("Screenshot images must use a direct HTTPS URL.");
  return url.href;
}

function normalizeNotes(value) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new HttpError("Notes must be text.");
  const notes = value.trim();
  if (notes.length > 300) throw new HttpError("Notes must be 300 characters or fewer.");
  return notes;
}

function normalizeCategory(value) {
  if (!CATEGORIES.includes(value)) throw new HttpError("Select one of the listed categories.");
  return value;
}

// Converts to the database representation: 1, 0 or null.
function normalizePsp1000(value = null) {
  if (value === null) return null;
  if (typeof value !== "boolean") throw new HttpError("PSP-1000 compatibility must be Yes, No, or not set.");
  return Number(value);
}

// Validates a complete entry and returns it keyed by database column.
function validateEntry(body, { requireAuthor = false } = {}) {
  const text = (value) => typeof value === "string" ? value.trim() : "";
  const entry = {
    title: text(body.title),
    url: normalizeUrl(body.url),
    author: text(body.author),
    category: body.category,
    psp1000: body.psp1000,
    notes: normalizeNotes(body.notes),
    image_url: normalizeImageUrl(body.imageUrl)
  };
  if (!entry.title) throw new HttpError("Enter a title.");
  if (entry.title.length > 200) throw new HttpError("Title must be 200 characters or fewer.");
  if (requireAuthor && !entry.author) throw new HttpError("Enter an author.");
  if (entry.author.length > 120) throw new HttpError("Author must be 120 characters or fewer.");
  entry.category = normalizeCategory(entry.category);
  entry.psp1000 = normalizePsp1000(entry.psp1000);
  return entry;
}

// Duplicate URLs are prevented within a category, but the same source may
// legitimately appear in several categories.
const urlKey = (url, category, fallback) => url ? `url:${url}|${category}` : `no-url:${fallback}`;

async function rejectDuplicates(write, message) {
  try {
    return await write();
  } catch (error) {
    if (/unique/i.test(error?.message)) throw new HttpError(message, 409);
    throw error;
  }
}

async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function constantTimeEqual(left, right) {
  const [a, b] = await Promise.all([sha256Hex(left), sha256Hex(right)]);
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return difference === 0;
}

async function enforceRateLimit(db, request, action, maxHits, windowSeconds, message) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const now = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(now / windowSeconds);
  const key = await sha256Hex(`${ip}|${action}|${bucket}`);
  const row = await db.prepare(`
    INSERT INTO rate_limits (rate_key, hits, expires_at)
    VALUES (?, 1, ?)
    ON CONFLICT(rate_key) DO UPDATE SET hits = hits + 1
    RETURNING hits
  `).bind(key, (bucket + 1) * windowSeconds).first();
  // Old hashed counters are periodically removed; no raw IPs are persisted.
  if (now % 97 < 2) {
    await db.prepare("DELETE FROM rate_limits WHERE expires_at < ?").bind(now).run();
  }
  if (Number(row?.hits || 0) > maxHits) throw new HttpError(message, 429);
}

function serialize(row, includePrivate) {
  const entry = {
    id: row.id,
    title: row.title || row.url || "",
    url: row.url || "",
    author: row.author,
    category: row.category,
    psp1000: row.psp1000 === null ? null : Number(row.psp1000) === 1,
    added: row.added,
    notes: row.notes || "",
    imageUrl: row.image_url || "",
    clicks: Math.max(0, Number(row.clicks) || 0),
    upvotes: Number(row.upvotes) || 0,
    downvotes: Number(row.downvotes) || 0
  };
  // The verification flag is deliberately omitted from the public API payload.
  if (includePrivate) {
    entry.verified = Number(row.verified) === 1;
    entry.status = row.status;
  }
  return entry;
}

async function getEntries(db, includePrivate = false) {
  const ordering = includePrivate ? "verified ASC, added DESC, id DESC" : `${CATEGORY_ORDER}, added, id`;
  const { results } = await db.prepare(`
    SELECT id, title, url, author, category, psp1000, status, verified, added, notes, image_url, clicks, upvotes, downvotes
    FROM entries ORDER BY ${ordering}
  `).all();
  return results.map((row) => serialize(row, includePrivate));
}

// All entries, each with its ten most recent edits.
async function getAdminEntries(db) {
  const entries = await getEntries(db, true);
  const { results } = await db.prepare(`
    SELECT id, entry_id, editor_type, changed_at, before_json, after_json
    FROM (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY entry_id ORDER BY id DESC) AS history_rank
      FROM entry_edit_history
    )
    WHERE history_rank <= 10
    ORDER BY id DESC
  `).all();

  const histories = new Map(entries.map((entry) => [entry.id, []]));
  for (const row of results) {
    // The schema's json_valid() checks guarantee both snapshots parse.
    histories.get(row.entry_id)?.push({
      id: row.id,
      editor: row.editor_type,
      changedAt: row.changed_at,
      before: JSON.parse(row.before_json),
      after: JSON.parse(row.after_json)
    });
  }
  return entries.map((entry) => ({ ...entry, editHistory: histories.get(entry.id) }));
}

async function isAdminPassword(password, env) {
  return Boolean(password && env.ADMIN_PASSWORD) && constantTimeEqual(password, env.ADMIN_PASSWORD);
}

async function requireAdmin(request, env) {
  const header = request.headers.get("Authorization") || "";
  const password = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!(await isAdminPassword(password, env))) throw new HttpError("Unauthorized.", 401);
}

// Writes `changes` (column -> value) to one entry and records a before/after
// snapshot. D1 batches are atomic, so a failed update also rolls back the history.
// Column names come from this file only, never from the request.
async function updateEntry(db, id, editor, changes, extra, duplicateMessage) {
  const changed = Object.keys(HISTORY_COLUMNS).filter((column) => column in changes);
  const values = changed.map((column) => changes[column]);
  const snapshot = (valueOf) => `json_object(${Object.entries(HISTORY_COLUMNS)
    .map(([column, name]) => `'${name}', ${valueOf(column)}`).join(", ")})`;
  const writes = { ...changes, ...extra };

  const results = await rejectDuplicates(() => db.batch([
    db.prepare(`
      INSERT INTO entry_edit_history (entry_id, editor_type, before_json, after_json)
      SELECT id, '${editor}',
        ${snapshot((column) => column)},
        ${snapshot((column) => column in changes ? "?" : column)}
      FROM entries
      WHERE id = ? AND (${changed.map((column) => `${column} IS NOT ?`).join(" OR ")})
    `).bind(...values, id, ...values),
    db.prepare(`UPDATE entries SET ${Object.keys(writes).map((column) => `${column} = ?`).join(", ")} WHERE id = ?`)
      .bind(...Object.values(writes), id)
  ]), duplicateMessage);
  if (!results[1]?.meta?.changes) throw new HttpError("Entry not found.", 404);
}

async function handleSubmit(request, env) {
  const body = await readJson(request);
  // Quietly accept honeypot submissions without storing them.
  if (typeof body.website === "string" && body.website.trim()) return response({ ok: true });
  await enforceRateLimit(env.DB, request, "submit", 8, 3600,
    "Too many submissions from this connection. Try again later.");

  const entry = validateEntry(body, { requireAuthor: true });
  const result = await rejectDuplicates(() => env.DB.prepare(`
    INSERT INTO entries (title, url, url_key, author, category, psp1000, status, verified, notes, image_url)
    VALUES (?, ?, ?, ?, ?, ?, 'approved', 0, ?, ?)
  `).bind(
    entry.title, entry.url, urlKey(entry.url, entry.category, crypto.randomUUID()),
    entry.author, entry.category, entry.psp1000, entry.notes, entry.image_url
  ).run(), "That URL is already listed in this category or awaiting review.");
  return response({ ok: true, id: result.meta?.last_row_id ?? null }, 201);
}

async function handleLogin(request, env) {
  await enforceRateLimit(env.DB, request, "admin-login", 12, 900,
    "Too many login attempts. Try again in 15 minutes.");
  const { password } = await readJson(request);
  if (typeof password !== "string" || !(await isAdminPassword(password, env))) {
    throw new HttpError("Incorrect moderator password.", 401);
  }
  return response({ ok: true });
}

// Fire-and-forget from the browser; it never gates navigation.
async function handleClick(env, id) {
  const result = await env.DB.prepare("UPDATE entries SET clicks = clicks + 1 WHERE id = ?").bind(id).run();
  if (!result.meta?.changes) throw new HttpError("Entry not found.", 404);
  return response({ ok: true });
}

// One request per vote. Repeat votes are only blocked in the browser, which is
// enough for a popularity hint and costs no extra reads or writes here.
// The new totals are returned so the page never has to reload the list.
async function handleVote(env, id, direction) {
  const column = direction === "up" ? "upvotes" : "downvotes";
  const row = await env.DB.prepare(
    `UPDATE entries SET ${column} = ${column} + 1 WHERE id = ? RETURNING upvotes, downvotes`
  ).bind(id).first();
  if (!row) throw new HttpError("Entry not found.", 404);
  return response({ ok: true, upvotes: row.upvotes, downvotes: row.downvotes });
}

// Visitor edits take effect immediately but are flagged for moderator review.
// Title, author and Added date are never writable through this route.
async function handlePublicEdit(request, env, id) {
  const body = await readJson(request);
  if (["title", "author", "verified", "status"].some((field) => Object.hasOwn(body, field))) {
    throw new HttpError("Visitors can only change the URL, screenshot image, category, PSP-1000 compatibility, and notes.");
  }
  if (typeof body.website === "string" && body.website.trim()) return response({ ok: true });
  await enforceRateLimit(env.DB, request, "public-edit", 50, 3600,
    "Too many edit requests from this connection. Try again later.");
  if (!Object.hasOwn(body, "url")) throw new HttpError("The URL field is required (it may be blank).");

  const changes = {
    url: normalizeUrl(body.url),
    category: normalizeCategory(body.category),
    psp1000: normalizePsp1000(body.psp1000)
  };
  // Omitted notes and screenshot are left as they are.
  if (Object.hasOwn(body, "notes")) changes.notes = normalizeNotes(body.notes);
  if (Object.hasOwn(body, "imageUrl")) changes.image_url = normalizeImageUrl(body.imageUrl);

  await updateEntry(env.DB, id, "visitor", changes,
    { url_key: urlKey(changes.url, changes.category, id), verified: 0 },
    "That URL is already listed in this category.");
  return response({ ok: true, needsVerification: true });
}

async function handleAdminUpdate(request, env, id) {
  const body = await readJson(request);
  const entry = validateEntry(body);
  if (typeof body.verified !== "boolean") throw new HttpError("Choose whether this entry is verified.");
  // Omitted notes and screenshot are left as they are.
  if (!Object.hasOwn(body, "notes")) delete entry.notes;
  if (!Object.hasOwn(body, "imageUrl")) delete entry.image_url;

  await updateEntry(env.DB, id, "moderator", entry,
    { url_key: urlKey(entry.url, entry.category, id), status: "approved", verified: Number(body.verified) },
    "Another entry already uses that URL.");
  return response({ ok: true });
}

async function handleDelete(env, id) {
  const result = await env.DB.prepare("DELETE FROM entries WHERE id = ?").bind(id).run();
  if (!result.meta?.changes) throw new HttpError("Entry not found.", 404);
  return response({ ok: true });
}

function parseId(text) {
  const id = Number(text);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError("Invalid entry ID.");
  return id;
}

async function route(request, env) {
  const { pathname: path } = new URL(request.url);
  const method = request.method.toUpperCase();

  if (method === "OPTIONS" || (method === "GET" && path === "/api/health")) return response({ ok: true });
  if (method === "GET" && path === "/api/entries") {
    // The public page fetches this; Content-Disposition only makes a direct
    // browser visit download the JSON.
    const date = new Date().toISOString().slice(0, 10);
    return response(await getEntries(env.DB), 200, {
      "Content-Disposition": `attachment; filename="psp-homebrew-ports-${date}.json"`,
      "X-Content-Type-Options": "nosniff"
    });
  }
  if (method === "POST" && path === "/api/submissions") return handleSubmit(request, env);
  if (method === "POST" && path === "/api/admin/login") return handleLogin(request, env);

  const click = path.match(/^\/api\/entries\/(\d+)\/click$/);
  if (click && method === "POST") return handleClick(env, parseId(click[1]));

  const vote = path.match(/^\/api\/entries\/(\d+)\/vote\/(up|down)$/);
  if (vote && method === "POST") return handleVote(env, parseId(vote[1]), vote[2]);

  const publicEntry = path.match(/^\/api\/entries\/(\d+)$/);
  if (publicEntry && method === "PATCH") return handlePublicEdit(request, env, parseId(publicEntry[1]));

  if (path === "/api/admin/entries" && method === "GET") {
    await requireAdmin(request, env);
    return response(await getAdminEntries(env.DB));
  }

  const adminEntry = path.match(/^\/api\/admin\/entries\/(\d+)$/);
  if (adminEntry && (method === "PATCH" || method === "DELETE")) {
    await requireAdmin(request, env);
    const id = parseId(adminEntry[1]);
    return method === "PATCH" ? handleAdminUpdate(request, env, id) : handleDelete(env, id);
  }

  throw new HttpError("Not found.", 404);
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (error) {
      if (error instanceof HttpError) return response({ error: error.message }, error.status);
      console.error("API request failed:", error);
      return response({ error: "The server encountered an error. Please try again." }, 500);
    }
  }
};

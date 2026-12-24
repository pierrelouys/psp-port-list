const CATEGORIES = new Set([
  "tier1", "tier2", "tier3", "tier4", "tier5",
  "wip", "recreations", "wip_recreations", "abandoned"
]);

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};

function response(request, body, status = 200, extraHeaders = {}) {
  const headers = new Headers(JSON_HEADERS);
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  headers.set("Access-Control-Max-Age", "86400");
  headers.set("Vary", "Origin");
  for (const [name, value] of Object.entries(extraHeaders)) headers.set(name, value);
  return new Response(JSON.stringify(body, null, 2), { status, headers });
}

function fail(request, message, status = 400) {
  return response(request, { error: message }, status);
}

async function readJson(request) {
  const raw = await request.text();
  if (raw.length > 12000) throw new Error("Request body is too large.");
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Request body must be valid JSON.");
  }
}

function normalizeUrl(value) {
  if (value === undefined || value === null || String(value).trim() === "") return "";
  if (typeof value !== "string") throw new Error("Enter a valid http:// or https:// URL.");
  const text = value.trim();
  if (text.length < 8 || text.length > 2048) throw new Error("URL must be between 8 and 2048 characters.");
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    throw new Error("Enter a valid http:// or https:// URL.");
  }
  if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error("Only ordinary http:// and https:// URLs are accepted.");
  }
  return parsed.href;
}

function normalizeNotes(value) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new Error("Notes must be text.");
  const notes = value.trim();
  if (notes.length > 300) throw new Error("Notes must be 300 characters or fewer.");
  return notes;
}

function normalizeImageUrl(value) {
  if (value === undefined || value === null || String(value).trim() === "") return "";
  if (typeof value !== "string") throw new Error("Enter a valid HTTPS image URL.");
  const text = value.trim();
  if (text.length > 2048) throw new Error("Image URL must be 2048 characters or fewer.");
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    throw new Error("Enter a valid HTTPS image URL.");
  }
  if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error("Screenshot images must use a direct HTTPS URL.");
  }
  return parsed.href;
}

function validateFields(body, includeStatus = false, entryId = null, requireAuthor = false) {
  // Backward compatibility: old public forms sent only a URL. New forms send
  // separate title and URL values; an old submission temporarily uses its URL
  // as the title until GitHub Pages is updated.
  const title = typeof body.title === "string" ? body.title.trim() : (entryId ? "" : String(body.url || "").trim());
  const url = normalizeUrl(body.url);
  const author = typeof body.author === "string" ? body.author.trim() : "";
  const category = body.category;
  const psp1000 = body.psp1000 === undefined ? null : body.psp1000;
  const notes = normalizeNotes(body.notes);
  const imageUrl = normalizeImageUrl(body.imageUrl);
  if (!title) throw new Error("Enter a title.");
  if (title.length > 200) throw new Error("Title must be 200 characters or fewer.");
  if (requireAuthor && !author) throw new Error("Enter an author.");
  if (author.length > 120) throw new Error("Author must be 120 characters or fewer.");
  if (!CATEGORIES.has(category)) throw new Error("Select one of the listed categories.");
  if (psp1000 !== null && psp1000 !== true && psp1000 !== false) {
    throw new Error("PSP-1000 compatibility must be Yes, No, or not set.");
  }
  // Duplicate URLs are prevented within the same category, but the same source
  // may legitimately appear in multiple categories in the maintained list.
  const urlKey = url ? `url:${url}|${category}` : `no-url:${entryId || crypto.randomUUID()}`;
  const result = { title, url, urlKey, author, category, psp1000, notes, imageUrl };
  if (includeStatus) {
    // New admin UI sends an explicit verification flag. Accept the old status
    // field during a staggered frontend rollout, mapping it to the same state.
    if (typeof body.verified === "boolean") result.verified = body.verified;
    else if (body.status === "approved") result.verified = true;
    else if (body.status === "pending") result.verified = false;
    else throw new Error("Choose whether this entry is verified.");
  }
  return result;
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

async function checkRateLimit(db, request, action, maxHits, windowSeconds) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const now = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(now / windowSeconds);
  const key = await sha256Hex(`${ip}|${action}|${bucket}`);
  const expiresAt = (bucket + 1) * windowSeconds;
  const row = await db.prepare(`
    INSERT INTO rate_limits (rate_key, hits, expires_at)
    VALUES (?, 1, ?)
    ON CONFLICT(rate_key) DO UPDATE SET hits = hits + 1
    RETURNING hits
  `).bind(key, expiresAt).first();
  // Old hashed counters are periodically removed; no raw IPs are persisted.
  if (now % 97 < 2) {
    await db.prepare("DELETE FROM rate_limits WHERE expires_at < ?").bind(now).run();
  }
  return Number(row?.hits || 0) <= maxHits;
}

function serialize(row, includePrivate = false) {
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
    clicks: Math.max(0, Number(row.clicks) || 0)
  };
  // The verification flag is deliberately omitted from the public API payload.
  if (includePrivate) {
    entry.verified = Number(row.verified) === 1;
    entry.status = row.status;
  }
  return entry;
}

async function getEntries(db, includePrivate = false) {
  const ordering = includePrivate
    ? "verified ASC, added DESC, id DESC"
    : "CASE category WHEN 'tier1' THEN 1 WHEN 'tier2' THEN 2 WHEN 'tier3' THEN 3 WHEN 'tier4' THEN 4 WHEN 'tier5' THEN 5 WHEN 'wip' THEN 6 WHEN 'recreations' THEN 7 WHEN 'wip_recreations' THEN 8 ELSE 9 END, added, id";
  const result = await db.prepare(`
    SELECT id, title, url, author, category, psp1000, status, verified, added, notes, image_url, clicks
    FROM entries ORDER BY ${ordering}
  `).all();
  return (result.results || []).map((row) => serialize(row, includePrivate));
}

async function getAdminEntries(db) {
  const entries = await getEntries(db, true);
  const historyResult = await db.prepare(`
    SELECT id, entry_id, editor_type, changed_at, before_json, after_json
    FROM (
      SELECT id, entry_id, editor_type, changed_at, before_json, after_json,
        ROW_NUMBER() OVER (PARTITION BY entry_id ORDER BY id DESC) AS history_rank
      FROM entry_edit_history
    )
    WHERE history_rank <= 10
    ORDER BY id DESC
  `).all();

  const historyByEntry = new Map();
  for (const row of historyResult.results || []) {
    let before;
    let after;
    try {
      before = JSON.parse(row.before_json);
      after = JSON.parse(row.after_json);
    } catch {
      // Ignore malformed historical payloads rather than breaking moderation.
      continue;
    }
    const history = historyByEntry.get(row.entry_id) || [];
    history.push({
      id: row.id,
      editor: row.editor_type,
      changedAt: row.changed_at,
      before,
      after
    });
    historyByEntry.set(row.entry_id, history);
  }

  return entries.map((entry) => ({
    ...entry,
    editHistory: historyByEntry.get(entry.id) || []
  }));
}

async function requireAdmin(request, env) {
  const header = request.headers.get("Authorization") || "";
  const password = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!password || !env.ADMIN_PASSWORD || !(await constantTimeEqual(password, env.ADMIN_PASSWORD))) {
    return false;
  }
  return true;
}

async function handleSubmit(request, env) {
  const body = await readJson(request);
  if (typeof body.website === "string" && body.website.trim() !== "") {
    // Quietly accept honeypot submissions without storing them.
    return response(request, { ok: true });
  }
  if (!(await checkRateLimit(env.DB, request, "submit", 8, 3600))) {
    return fail(request, "Too many submissions from this connection. Try again later.", 429);
  }
  const fields = validateFields(body, false, null, true);
  try {
    const result = await env.DB.prepare(`
      INSERT INTO entries (title, url, url_key, author, category, psp1000, status, verified, notes, image_url)
      VALUES (?, ?, ?, ?, ?, ?, 'approved', 0, ?, ?)
    `).bind(
      fields.title,
      fields.url,
      fields.urlKey,
      fields.author,
      fields.category,
      fields.psp1000 === null ? null : (fields.psp1000 ? 1 : 0),
      fields.notes,
      fields.imageUrl
    ).run();
    return response(request, { ok: true, id: result.meta?.last_row_id ?? null }, 201);
  } catch (error) {
    const message = String(error?.message || "");
    if (message.includes("UNIQUE") || message.includes("unique")) {
      return fail(request, "That URL is already listed in this category or awaiting review.", 409);
    }
    throw error;
  }
}

async function handleLogin(request, env) {
  if (!(await checkRateLimit(env.DB, request, "admin-login", 12, 900))) {
    return fail(request, "Too many login attempts. Try again in 15 minutes.", 429);
  }
  const body = await readJson(request);
  const password = typeof body.password === "string" ? body.password : "";
  if (!password || !env.ADMIN_PASSWORD || !(await constantTimeEqual(password, env.ADMIN_PASSWORD))) {
    return fail(request, "Incorrect moderator password.", 401);
  }
  return response(request, { ok: true });
}


async function handleEntryClick(request, env, id) {
  // Count title-link activations with one atomic D1 write. This endpoint is
  // intentionally fire-and-forget from the browser and never gates navigation.
  const result = await env.DB.prepare(
    "UPDATE entries SET clicks = clicks + 1 WHERE id = ?"
  ).bind(id).run();
  if (!result.meta?.changes) return fail(request, "Entry not found.", 404);
  return response(request, { ok: true });
}

async function handlePublicEdit(request, env, id) {
  const body = await readJson(request);
  if (Object.hasOwn(body, "title") || Object.hasOwn(body, "author") ||
      Object.hasOwn(body, "verified") || Object.hasOwn(body, "status")) {
    return fail(request, "Visitors can only change the URL, screenshot image, category, PSP-1000 compatibility, and notes.", 400);
  }
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return response(request, { ok: true });
  }
  if (!(await checkRateLimit(env.DB, request, "public-edit", 50, 3600))) {
    return fail(request, "Too many edit requests from this connection. Try again later.", 429);
  }

  const existing = await env.DB.prepare(
    "SELECT id, notes, image_url FROM entries WHERE id = ?"
  ).bind(id).first();
  if (!existing) return fail(request, "Entry not found.", 404);

  if (!Object.hasOwn(body, "url")) return fail(request, "The URL field is required (it may be blank).", 400);
  const url = normalizeUrl(body.url);
  const notes = Object.hasOwn(body, "notes") ? normalizeNotes(body.notes) : normalizeNotes(existing.notes);
  const imageUrl = Object.hasOwn(body, "imageUrl") ? normalizeImageUrl(body.imageUrl) : normalizeImageUrl(existing.image_url);
  const category = body.category;
  if (!CATEGORIES.has(category)) return fail(request, "Select one of the listed categories.", 400);
  const psp1000 = body.psp1000 === undefined ? null : body.psp1000;
  if (psp1000 !== null && psp1000 !== true && psp1000 !== false) {
    return fail(request, "PSP-1000 compatibility must be Yes, No, or not set.", 400);
  }

  const pspValue = psp1000 === null ? null : (psp1000 ? 1 : 0);
  const urlKey = url ? `url:${url}|${category}` : `no-url:${id}`;
  try {
    // D1 batch is atomic: the snapshot is inserted from the row as it exists
    // inside the transaction, then the entry is updated. Failed updates roll
    // back the corresponding history row as well.
    const results = await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO entry_edit_history (entry_id, editor_type, before_json, after_json)
        SELECT id, 'visitor',
          json_object(
            'title', title, 'url', url, 'author', author,
            'category', category, 'psp1000', psp1000, 'notes', notes, 'imageUrl', image_url
          ),
          json_object(
            'title', title, 'url', ?, 'author', author,
            'category', ?, 'psp1000', ?, 'notes', ?, 'imageUrl', ?
          )
        FROM entries
        WHERE id = ?
          AND (url IS NOT ? OR category IS NOT ? OR psp1000 IS NOT ? OR notes IS NOT ? OR image_url IS NOT ?)
      `).bind(url, category, pspValue, notes, imageUrl, id, url, category, pspValue, notes, imageUrl),
      env.DB.prepare(`
        UPDATE entries
        SET url = ?, url_key = ?, category = ?, psp1000 = ?, notes = ?, image_url = ?, verified = 0
        WHERE id = ?
      `).bind(url, urlKey, category, pspValue, notes, imageUrl, id)
    ]);
    if (!results[1]?.meta?.changes) return fail(request, "Entry not found.", 404);
    // Visitor edits take effect immediately but are flagged for moderator review.
    // Title, author, and original Added date are never writable through this route.
    return response(request, { ok: true, needsVerification: true });
  } catch (error) {
    const message = String(error?.message || "");
    if (message.includes("UNIQUE") || message.includes("unique")) {
      return fail(request, "That URL is already listed in this category.", 409);
    }
    throw error;
  }
}

async function handleAdminUpdate(request, env, id) {
  const body = await readJson(request);
  if (typeof body.title !== "string" || !Object.hasOwn(body, "notes") || !Object.hasOwn(body, "imageUrl")) {
    // Keep older static admin pages compatible during staggered GitHub Pages updates.
    const existing = await env.DB.prepare("SELECT title, url, notes, image_url FROM entries WHERE id = ?").bind(id).first();
    if (!existing) return fail(request, "Entry not found.", 404);
    if (typeof body.title !== "string") body.title = existing.title || existing.url || "";
    if (!Object.hasOwn(body, "notes")) body.notes = existing.notes || "";
    if (!Object.hasOwn(body, "imageUrl")) body.imageUrl = existing.image_url || "";
  }
  const fields = validateFields(body, true, id);
  const pspValue = fields.psp1000 === null ? null : (fields.psp1000 ? 1 : 0);
  try {
    const results = await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO entry_edit_history (entry_id, editor_type, before_json, after_json)
        SELECT id, 'moderator',
          json_object(
            'title', title, 'url', url, 'author', author,
            'category', category, 'psp1000', psp1000, 'notes', notes, 'imageUrl', image_url
          ),
          json_object(
            'title', ?, 'url', ?, 'author', ?,
            'category', ?, 'psp1000', ?, 'notes', ?, 'imageUrl', ?
          )
        FROM entries
        WHERE id = ?
          AND (title IS NOT ? OR url IS NOT ? OR author IS NOT ? OR category IS NOT ? OR psp1000 IS NOT ? OR notes IS NOT ? OR image_url IS NOT ?)
      `).bind(
        fields.title, fields.url, fields.author, fields.category, pspValue, fields.notes, fields.imageUrl,
        id, fields.title, fields.url, fields.author, fields.category, pspValue, fields.notes, fields.imageUrl
      ),
      env.DB.prepare(`
        UPDATE entries
        SET title = ?, url = ?, url_key = ?, author = ?, category = ?, psp1000 = ?, notes = ?, image_url = ?, status = 'approved', verified = ?
        WHERE id = ?
      `).bind(
        fields.title,
        fields.url,
        fields.urlKey,
        fields.author,
        fields.category,
        pspValue,
        fields.notes,
        fields.imageUrl,
        fields.verified ? 1 : 0,
        id
      )
    ]);
    if (!results[1]?.meta?.changes) return fail(request, "Entry not found.", 404);
    // The Added date is intentionally never changed by edits or category moves.
    return response(request, { ok: true });
  } catch (error) {
    const message = String(error?.message || "");
    if (message.includes("UNIQUE") || message.includes("unique")) {
      return fail(request, "Another entry already uses that URL.", 409);
    }
    throw error;
  }
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") return response(request, { ok: true });
  if (method === "GET" && path === "/api/health") {
    return response(request, { ok: true });
  }
  if (method === "GET" && path === "/api/entries") {
    // This is the same endpoint the public page fetches to render its tables.
    // Content-Disposition only makes a direct browser visit download the JSON;
    // fetch() calls from the page continue to receive and parse ordinary JSON.
    const date = new Date().toISOString().slice(0, 10);
    return response(request, await getEntries(env.DB), 200, {
      "Content-Disposition": `attachment; filename="psp-homebrew-ports-${date}.json"`,
      "X-Content-Type-Options": "nosniff"
    });
  }
  if (method === "POST" && path === "/api/submissions") {
    return await handleSubmit(request, env);
  }
  if (method === "POST" && path === "/api/admin/login") {
    return await handleLogin(request, env);
  }

  const clickMatch = path.match(/^\/api\/entries\/(\d+)\/click$/);
  if (clickMatch && method === "POST") {
    const id = Number(clickMatch[1]);
    if (!Number.isSafeInteger(id) || id < 1) return fail(request, "Invalid entry ID.", 400);
    return await handleEntryClick(request, env, id);
  }

  const publicEntryMatch = path.match(/^\/api\/entries\/(\d+)$/);
  if (publicEntryMatch && method === "PATCH") {
    const id = Number(publicEntryMatch[1]);
    if (!Number.isSafeInteger(id) || id < 1) return fail(request, "Invalid entry ID.", 400);
    return await handlePublicEdit(request, env, id);
  }

  if (path === "/api/admin/entries" && method === "GET") {
    if (!(await requireAdmin(request, env))) return fail(request, "Unauthorized.", 401);
    return response(request, await getAdminEntries(env.DB));
  }

  const entryMatch = path.match(/^\/api\/admin\/entries\/(\d+)$/);
  if (entryMatch && (method === "PATCH" || method === "DELETE")) {
    if (!(await requireAdmin(request, env))) return fail(request, "Unauthorized.", 401);
    const id = Number(entryMatch[1]);
    if (!Number.isSafeInteger(id) || id < 1) return fail(request, "Invalid entry ID.", 400);
    if (method === "PATCH") return await handleAdminUpdate(request, env, id);
    const result = await env.DB.prepare("DELETE FROM entries WHERE id = ?").bind(id).run();
    if (!result.meta?.changes) return fail(request, "Entry not found.", 404);
    return response(request, { ok: true });
  }

  return fail(request, "Not found.", 404);
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unexpected server error.";
      const status = /URL|image|title|author|characters|categor(?:y|ies)|compatibility|notes?|JSON|body|status|verif(?:y|ied)/i.test(message) ? 400 : 500;
      console.error("API request failed:", message);
      return fail(request, status === 400 ? message : "The server encountered an error. Please try again.", status);
    }
  }
};

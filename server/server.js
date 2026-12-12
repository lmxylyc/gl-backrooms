#!/usr/bin/env node
/* ==========================================================
   GL 层群宇宙 · 内容服务（零依赖 Node.js）
   用途：在阿里云（或任意 Linux）服务器上替代 GitHub Actions + Pages 的
   写入后端。静态文件由 nginx 托管，本服务只处理 /api/*；
   也可以单独用它托管整个站点做本地调试。

   环境变量：
     PORT            监听端口，默认 8787
     SITE_DIR        站点根目录，默认 ../gl-backrooms
     GL_SECRET_FILE  会话签名密钥文件，默认 ./gl-session-secret（自动生成）
   ========================================================== */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = parseInt(process.env.PORT || "8787", 10) || 8787;
const SITE_DIR = path.resolve(process.env.SITE_DIR || path.join(__dirname, "..", "gl-backrooms"));
const CONTENT_DIR = path.join(SITE_DIR, "content");
const W_DIR = path.join(SITE_DIR, "w");
const SITE_CONFIG = path.join(CONTENT_DIR, "site-config.json");
const USERS_FILE = path.join(CONTENT_DIR, "users.json");
const MANIFEST = path.join(W_DIR, "index.json");

const SECRET_FILE = process.env.GL_SECRET_FILE || path.join(process.cwd(), ".gl-session-secret");
const COOKIE = "gl_sess";
const SESSION_TTL = 7 * 24 * 3600 * 1000;
const MAX_BODY = 20 * 1024 * 1024;

/* ---------------- 会话密钥 ---------------- */
let SECRET = "";
try { SECRET = fs.readFileSync(SECRET_FILE, "utf8").trim(); } catch (e) { /* 首次运行, 下面生成 */ }
if (!SECRET) {
  SECRET = crypto.randomBytes(32).toString("hex");
  try { fs.writeFileSync(SECRET_FILE, SECRET + "\n", { mode: 0o600 }); }
  catch (e) { console.warn("[gl] 无法写入会话密钥文件(" + SECRET_FILE + "): " + e.message + "，重启后所有会话将失效"); }
}

/* ---------------- 工具 ---------------- */
function sha256hex(s) { return crypto.createHash("sha256").update(String(s), "utf8").digest("hex"); }
function randSalt(n) {
  const c = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const b = crypto.randomBytes(n);
  let s = "";
  for (let i = 0; i < n; i++) s += c[b[i] % c.length];
  return s;
}
function isInside(root, p) { return p === root || p.startsWith(root + path.sep); }
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return fallback; }
}
function readText(file) {
  try { return fs.readFileSync(file, "utf8"); } catch (e) { return null; }
}
function atomicWrite(file, buf) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp-" + process.pid + "-" + Date.now();
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
}
function writeJson(file, obj) { atomicWrite(file, Buffer.from(JSON.stringify(obj, null, 2) + "\n")); }

/* ---------------- 站点配置 / 账号 ---------------- */
function siteCfg() {
  const o = readJson(SITE_CONFIG, {});
  return {
    version: o.version || 1,
    site: {
      name: (o.site && String(o.site.name || "")) || "GL 层群宇宙",
      allowRegister: !!(o.site && o.site.allowRegister)
    },
    setupKey: typeof o.setupKey === "string" ? o.setupKey : ""
  };
}
function saveSiteCfg(c) {
  writeJson(SITE_CONFIG, {
    version: c.version || 1,
    site: { name: c.site.name, allowRegister: !!c.site.allowRegister },
    setupKey: c.setupKey || ""
  });
}
function usersList() {
  const o = readJson(USERS_FILE, null);
  return o && Array.isArray(o.users) ? o.users : [];
}
function saveUsers(arr) { writeJson(USERS_FILE, { version: 1, users: arr }); }
function hasAdmin() { return usersList().some(function (u) { return u.role === "admin"; }); }
function findUser(u) { return usersList().find(function (x) { return x.u === u; }) || null; }
function verifyPassword(user, pw) {
  return !!user && typeof user.salt === "string" && typeof user.hash === "string" &&
    sha256hex(user.salt + "::" + pw) === user.hash;
}

/* ---------------- w/ 页面清单 ---------------- */
function rebuildManifest() {
  let names = [];
  try {
    names = fs.readdirSync(W_DIR).filter(function (f) {
      return /\.html$/i.test(f) && f.toLowerCase() !== "index.html";
    });
  } catch (e) { return []; }
  const items = names.map(function (f) {
    const full = path.join(W_DIR, f);
    const text = readText(full) || "";
    let title = "";
    const mt = text.match(/<title>([^<]*)<\/title>/i);
    if (mt) title = mt[1].trim();
    if (!title) {
      const mh = text.match(/<h1[^>]*>([^<]*)<\/h1>/i);
      if (mh) title = mh[1].trim();
    }
    if (!title) title = decodeURIComponent(f).replace(/\.html$/i, "");
    let st = { mtimeMs: 0, size: 0 };
    try { st = fs.statSync(full); } catch (e) { /* 忽略 */ }
    return { file: f, title: title, mtime: Math.round(st.mtimeMs || 0), size: st.size || 0 };
  }).sort(function (a, b) { return b.mtime - a.mtime; });
  try { writeJson(MANIFEST, { version: 1, updated: new Date().toISOString(), pages: items }); } catch (e) { /* 忽略 */ }
  return items;
}

function manifest() {
  const o = readJson(MANIFEST, null);
  if (o && Array.isArray(o.pages)) return o.pages;
  return rebuildManifest();
}

/* ---------------- 会话 ---------------- */
function makeToken(u) {
  const payload = Buffer.from(JSON.stringify({ u: u, exp: Date.now() + SESSION_TTL })).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update(payload).digest("base64url");
  return payload + "." + sig;
}
function verifyToken(t) {
  const parts = String(t || "").split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const exp = crypto.createHmac("sha256", SECRET).update(parts[0]).digest("base64url");
  if (!crypto.timingSafeEqual(Buffer.from(exp), Buffer.from(parts[1]))) return null;
  try {
    const o = JSON.parse(Buffer.from(parts[0], "base64url").toString());
    if (!o || !o.u || typeof o.exp !== "number" || o.exp < Date.now()) return null;
    return o;
  } catch (e) { return null; }
}
function parseCookie(req) {
  const h = req.headers.cookie || "";
  const m = h.match(new RegExp("(?:^|;\\s*)" + COOKIE + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : "";
}
function sessionUser(req) {
  const t = verifyToken(parseCookie(req));
  if (!t) return null;
  const user = findUser(t.u);
  return user || null;
}
function setSessionCookie(res, u) {
  const tok = makeToken(u);
  res.setHeader("Set-Cookie", COOKIE + "=" + encodeURIComponent(tok) +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + Math.floor(SESSION_TTL / 1000));
}
function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
}

/* ---------------- HTTP 辅助 ---------------- */
function sendJson(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store"
  });
  res.end(body);
}
function apiErr(status, msg) {
  const e = new Error(msg);
  e.status = status;
  return e;
}
function readBody(req) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    req.on("data", function (c) {
      size += c.length;
      if (size > MAX_BODY) { reject(apiErr(413, "请求体过大")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", function () {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); }
      catch (e) { reject(apiErr(400, "请求体不是合法 JSON")); }
    });
    req.on("error", reject);
  });
}

/* 登录/注册限流: 每 IP 5 分钟最多 30 次 */
const rl = new Map();
function rateOk(ip) {
  const now = Date.now();
  let e = rl.get(ip);
  if (!e || now > e.reset) { e = { n: 0, reset: now + 300000 }; rl.set(ip, e); }
  e.n++;
  return e.n <= 30;
}

/* ---------------- 路径与写入 ---------------- */
const MIME = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8", ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf"
};

function safeRel(p) {
  if (typeof p !== "string" || !p) return null;
  if (p.indexOf("\u0000") >= 0) return null;
  const norm = path.posix.normalize(p).replace(/^\/+/, "");
  if (norm === "." || norm.startsWith("..")) return null;
  if (path.isAbsolute(norm)) return null;
  return norm;
}

function applyChanges(files, dels) {
  const written = [];
  let touchedW = false;
  (files || []).forEach(function (f) {
    const rel = safeRel(f && f.path);
    if (!rel) throw apiErr(400, "非法文件路径: " + (f && f.path));
    if (rel === "content/users.json" || rel === "content/site-config.json") {
      throw apiErr(403, "users.json / site-config.json 请通过账号与配置接口修改");
    }
    const full = path.join(SITE_DIR, rel);
    if (!isInside(CONTENT_DIR, full) && !isInside(W_DIR, full)) {
      throw apiErr(403, "只允许写入 content/ 与 w/ 目录: " + rel);
    }
    const buf = f.b64 != null
      ? Buffer.from(String(f.b64), "base64")
      : Buffer.from(String(f.content == null ? "" : f.content), "utf8");
    atomicWrite(full, buf);
    written.push(rel);
    if (rel.indexOf("w/") === 0) touchedW = true;
  });
  (dels || []).forEach(function (d) {
    const rel = safeRel(d);
    if (!rel) throw apiErr(400, "非法删除路径: " + d);
    const full = path.join(SITE_DIR, rel);
    if (!isInside(CONTENT_DIR, full) && !isInside(W_DIR, full)) {
      throw apiErr(403, "只允许删除 content/ 与 w/ 下的文件: " + rel);
    }
    try { fs.rmSync(full, { force: true }); } catch (e) { /* 忽略 */ }
    if (rel.indexOf("w/") === 0) touchedW = true;
  });
  if (touchedW) rebuildManifest();
  return written;
}

/* ---------------- API 路由 ---------------- */
async function handleApi(req, res, url, p) {
  const ip = (req.socket && req.socket.remoteAddress) || "?";
  const method = req.method || "GET";
  const seg = p.split("/").filter(Boolean); /* ["api", ...] */

  /* ---- GET /api/health ---- */
  if (seg[1] === "health" && method === "GET") {
    const c = siteCfg();
    return sendJson(res, 200, {
      ok: true, service: "gl-server", site: c.site.name,
      pages: manifest().length, setupRequired: !hasAdmin(), uptime: Math.round(process.uptime())
    });
  }

  /* ---- GET /api/config（公开字段） ---- */
  if (seg[1] === "config" && seg.length === 2 && method === "GET") {
    const c = siteCfg();
    return sendJson(res, 200, { site: c.site, setupRequired: !hasAdmin() });
  }

  /* ---- GET /api/config/full（admin） ---- */
  if (seg[1] === "config" && seg[2] === "full" && method === "GET") {
    const me = sessionUser(req);
    if (!me || me.role !== "admin") return sendJson(res, 403, { ok: false, error: "需要站长权限" });
    const c = siteCfg();
    return sendJson(res, 200, { site: c.site, setupKey: c.setupKey, setupRequired: !hasAdmin() });
  }

  /* ---- POST /api/register ---- */
  if (seg[1] === "register" && method === "POST") {
    if (!rateOk(ip)) return sendJson(res, 429, { ok: false, error: "请求过于频繁，请稍后再试" });
    const b = await readBody(req);
    const u = String(b.u || "").trim();
    const pass = String(b.pass || "");
    const display = String(b.display || "").trim() || u;
    const setupKey = String(b.setupKey || "");
    if (!u || u.length > 32 || /\s/.test(u)) return sendJson(res, 400, { ok: false, error: "用户名需 1–32 个字符且不含空格" });
    if (pass.length < 6) return sendJson(res, 400, { ok: false, error: "密码至少 6 位" });
    if (findUser(u)) return sendJson(res, 409, { ok: false, error: "用户名已存在" });
    const c = siteCfg();
    const users = usersList();
    const adminExists = users.some(function (x) { return x.role === "admin"; });
    let role;
    if (!adminExists) {
      if (!setupKey) {
        return sendJson(res, 400, { ok: false, error: "站点尚未创建站长账号，请先填写设立密钥完成初始化" });
      }
      if (!c.setupKey) {
        /* 首次初始化: 以本次填写的设立密钥作为站点密钥 */
        c.setupKey = setupKey;
        saveSiteCfg(c);
      } else if (setupKey !== c.setupKey) {
        return sendJson(res, 400, { ok: false, error: "设立密钥不正确" });
      }
      role = "admin";
    } else {
      if (!c.site.allowRegister) return sendJson(res, 403, { ok: false, error: "站点未开放注册" });
      if (c.setupKey && setupKey) {
        return sendJson(res, 400, { ok: false, error: "站点已有站长账号，设立密钥仅用于首次创建" });
      }
      role = "pending";
    }
    const salt = randSalt(16);
    users.push({
      u: u, salt: salt, hash: sha256hex(salt + "::" + pass),
      display: display, bio: "", role: role, joined: new Date().toISOString().slice(0, 10)
    });
    if (role === "admin") { c.setupKey = ""; saveSiteCfg(c); }
    saveUsers(users);
    return sendJson(res, 200, { ok: true, u: u, role: role, display: display, pending: role === "pending" });
  }

  /* ---- POST /api/login ---- */
  if (seg[1] === "login" && method === "POST") {
    if (!rateOk(ip)) return sendJson(res, 429, { ok: false, error: "请求过于频繁，请稍后再试" });
    const b = await readBody(req);
    const u = String(b.u || "").trim();
    const pass = String(b.pass || "");
    const user = findUser(u);
    if (!user) return sendJson(res, 401, { ok: false, error: "用户名或密码错误" });
    if (user.role === "pending") return sendJson(res, 403, { ok: false, error: "账号待站长审核，暂时无法登录" });
    if (!verifyPassword(user, pass)) return sendJson(res, 401, { ok: false, error: "用户名或密码错误" });
    if (user.role !== "admin" && user.role !== "author") return sendJson(res, 403, { ok: false, error: "账号无写作权限" });
    setSessionCookie(res, u);
    return sendJson(res, 200, { ok: true, u: u, display: user.display || u, role: user.role });
  }

  /* ---- POST /api/logout ---- */
  if (seg[1] === "logout" && method === "POST") {
    clearSessionCookie(res);
    return sendJson(res, 200, { ok: true });
  }

  /* ---- GET /api/me ---- */
  if (seg[1] === "me" && method === "GET") {
    const me = sessionUser(req);
    if (!me) return sendJson(res, 200, { u: null });
    return sendJson(res, 200, { u: me.u, display: me.display || me.u, role: me.role });
  }

  /* ---- GET /api/users（admin） ---- */
  if (seg[1] === "users" && method === "GET") {
    const me = sessionUser(req);
    if (!me || me.role !== "admin") return sendJson(res, 403, { ok: false, error: "需要站长权限" });
    return sendJson(res, 200, { users: usersList() });
  }

  /* ---- POST /api/users（admin 操作） ---- */
  if (seg[1] === "users" && method === "POST") {
    const me = sessionUser(req);
    if (!me || me.role !== "admin") return sendJson(res, 403, { ok: false, error: "需要站长权限" });
    const b = await readBody(req);
    const action = String(b.action || "");
    const users = usersList();
    const idx = users.findIndex(function (x) { return x.u === b.u; });
    if (idx < 0) return sendJson(res, 404, { ok: false, error: "用户不存在" });
    const target = users[idx];
    if (action === "approve") {
      if (target.role !== "pending") return sendJson(res, 400, { ok: false, error: "该账号不是待审核状态" });
      target.role = "author";
    } else if (action === "reject") {
      if (target.role !== "pending") return sendJson(res, 400, { ok: false, error: "只能拒绝待审核账号" });
      users.splice(idx, 1);
    } else if (action === "role") {
      const role = String(b.role || "");
      if (role !== "admin" && role !== "author") return sendJson(res, 400, { ok: false, error: "角色只能为 admin 或 author" });
      if (role === "author" && target.role === "admin" && users.filter(function (x) { return x.role === "admin"; }).length <= 1) {
        return sendJson(res, 400, { ok: false, error: "不能撤销最后一位站长" });
      }
      target.role = role;
    } else if (action === "password") {
      const pw = String(b.pass || "");
      if (pw.length < 6) return sendJson(res, 400, { ok: false, error: "密码至少 6 位" });
      target.salt = randSalt(16);
      target.hash = sha256hex(target.salt + "::" + pw);
    } else if (action === "delete") {
      if (target.u === me.u) return sendJson(res, 400, { ok: false, error: "不能删除当前登录的账号" });
      const others = users.filter(function (x) { return x.role === "admin" && x.u !== target.u; });
      if (target.role === "admin" && !others.length) return sendJson(res, 400, { ok: false, error: "不能删除最后一位站长" });
      users.splice(idx, 1);
    } else {
      return sendJson(res, 400, { ok: false, error: "未知操作: " + action });
    }
    saveUsers(users);
    return sendJson(res, 200, { ok: true, users: users });
  }

  /* ---- PUT /api/config（admin） ---- */
  if (seg[1] === "config" && method === "PUT") {
    const me = sessionUser(req);
    if (!me || me.role !== "admin") return sendJson(res, 403, { ok: false, error: "需要站长权限" });
    const b = await readBody(req);
    const c = siteCfg();
    if (b.site && typeof b.site === "object") {
      if (typeof b.site.name === "string" && b.site.name.trim()) {
        if (b.site.name.length > 40) return sendJson(res, 400, { ok: false, error: "站点名称过长" });
        c.site.name = b.site.name.trim();
      }
      if (typeof b.site.allowRegister === "boolean") c.site.allowRegister = b.site.allowRegister;
    }
    if (typeof b.setupKey === "string") {
      if (b.setupKey.length > 64) return sendJson(res, 400, { ok: false, error: "设立密钥过长" });
      c.setupKey = b.setupKey;
    }
    saveSiteCfg(c);
    return sendJson(res, 200, { ok: true, site: c.site });
  }

  /* ---- PUT /api/profile（登录用户修改自己的昵称/简介） ---- */
  if (seg[1] === "profile" && method === "PUT") {
    const me = sessionUser(req);
    if (!me) return sendJson(res, 401, { ok: false, error: "请先登录" });
    const b = await readBody(req);
    const display = String(b.display || "").trim();
    const bio = String(b.bio || "").trim();
    if (!display || display.length > 40) return sendJson(res, 400, { ok: false, error: "昵称不能为空且不超过 40 字" });
    const users = usersList();
    const idx = users.findIndex(function (x) { return x.u === me.u; });
    if (idx < 0) return sendJson(res, 404, { ok: false, error: "用户不存在" });
    users[idx].display = display;
    users[idx].bio = bio;
    saveUsers(users);
    return sendJson(res, 200, { ok: true, u: me.u, display: display, role: users[idx].role });
  }

  /* ---- POST /api/save（auth） ---- */
  if (seg[1] === "save" && method === "POST") {
    const me = sessionUser(req);
    if (!me || (me.role !== "admin" && me.role !== "author")) {
      return sendJson(res, 401, { ok: false, error: "请先登录" });
    }
    const b = await readBody(req);
    const files = Array.isArray(b.files) ? b.files : [];
    const dels = Array.isArray(b.dels) ? b.dels : [];
    if (!files.length && !dels.length) return sendJson(res, 400, { ok: false, error: "没有要写入的内容" });
    const written = applyChanges(files, dels);
    return sendJson(res, 200, { ok: true, written: written, message: String(b.message || "") });
  }

  /* ---- GET /api/pages ---- */
  if (seg[1] === "pages" && method === "GET") {
    return sendJson(res, 200, { pages: manifest() });
  }

  /* ---- GET /api/list?dir=content/archives ---- */
  if (seg[1] === "list" && method === "GET") {
    const dir = safeRel(url.searchParams.get("dir") || "");
    if (!dir) return sendJson(res, 400, { ok: false, error: "缺少 dir 参数" });
    const full = path.join(SITE_DIR, dir);
    if (!isInside(CONTENT_DIR, full) && !isInside(W_DIR, full)) {
      return sendJson(res, 403, { ok: false, error: "只能列出 content/ 与 w/ 下的目录" });
    }
    let names = [];
    try {
      names = fs.readdirSync(full).filter(function (f) {
        try { return fs.statSync(path.join(full, f)).isFile(); } catch (e) { return false; }
      });
    } catch (e) {
      return sendJson(res, 200, { files: [] });
    }
    const files = names.map(function (f) {
      let st = { mtimeMs: 0, size: 0 };
      try { st = fs.statSync(path.join(full, f)); } catch (e) { /* 忽略 */ }
      return { name: f, path: (dir + "/" + f).replace(/\/+/g, "/"), size: st.size, mtime: Math.round(st.mtimeMs || 0) };
    });
    return sendJson(res, 200, { files: files });
  }

  /* ---- GET /api/file?path=content/users.json ---- */
  if (seg[1] === "file" && method === "GET") {
    const rel = safeRel(url.searchParams.get("path") || "");
    if (!rel) return sendJson(res, 400, { ok: false, error: "缺少 path 参数" });
    const full = path.join(SITE_DIR, rel);
    if (!isInside(CONTENT_DIR, full) && !isInside(W_DIR, full)) {
      return sendJson(res, 403, { ok: false, error: "只能读取 content/ 与 w/ 下的文件" });
    }
    const buf = (function () { try { return fs.readFileSync(full); } catch (e) { return null; } })();
    if (!buf) return sendJson(res, 404, { ok: false, error: "文件不存在: " + rel });
    return sendJson(res, 200, { path: rel, content: buf.toString("base64"), encoding: "base64", size: buf.length });
  }

  sendJson(res, 404, { ok: false, error: "未知接口: " + method + " " + p });
}

/* ---------------- 静态文件（本地调试用, 生产由 nginx 托管） ---------------- */
function serveStatic(req, res, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { ok: false, error: "方法不允许" });
  let rel = pathname.replace(/^\/+/, "");
  if (!rel || rel.endsWith("/")) rel += "index.html";
  rel = safeRel(rel);
  if (!rel) return sendJson(res, 404, { ok: false, error: "Not Found" });
  const full = path.join(SITE_DIR, rel);
  if (!isInside(SITE_DIR, full)) return sendJson(res, 404, { ok: false, error: "Not Found" });
  let st;
  try { st = fs.statSync(full); } catch (e) { st = null; }
  if (!st || !st.isFile()) {
    let nf = null;
    try { nf = fs.readFileSync(path.join(SITE_DIR, "404.html")); } catch (e) { /* 无 404 页 */ }
    if (nf) { res.writeHead(404, { "Content-Type": "text/html; charset=utf-8", "Content-Length": nf.length }); return res.end(req.method === "HEAD" ? undefined : nf); }
    return sendJson(res, 404, { ok: false, error: "Not Found" });
  }
  const ext = path.extname(full).toLowerCase();
  const type = MIME[ext] || "application/octet-stream";
  const noCache = rel.indexOf("content/") === 0 || ext === ".json" || ext === ".md";
  const buf = fs.readFileSync(full);
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": buf.length,
    "Cache-Control": noCache ? "no-cache" : "public, max-age=604800"
  });
  if (req.method === "HEAD") { res.end(); return; }
  res.end(buf);
}

/* ---------------- 主入口 ---------------- */
async function handle(req, res) {
  try {
    let u;
    try { u = new URL(req.url, "http://localhost"); } catch (e) { return sendJson(res, 400, { ok: false, error: "Bad Request" }); }
    let p;
    try { p = decodeURIComponent(u.pathname); } catch (e) { return sendJson(res, 400, { ok: false, error: "Bad URL" }); }
    if (p === "/api" || p.indexOf("/api/") === 0) return await handleApi(req, res, u, p);
    return serveStatic(req, res, p);
  } catch (e) {
    const status = e && e.status ? e.status : 500;
    if (status >= 500) console.error("[gl] 500:", e && e.stack || e);
    sendJson(res, status, { ok: false, error: e && e.message ? e.message : "服务器内部错误" });
  }
}

const server = http.createServer(function (req, res) { handle(req, res); });
server.listen(PORT, "0.0.0.0", function () {
  console.log("[gl] serving " + SITE_DIR + " on http://0.0.0.0:" + PORT);
  console.log("[gl] session secret: " + SECRET_FILE);
  rebuildManifest();
});

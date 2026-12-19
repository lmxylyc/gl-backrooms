/* ==========================================================
   R.O.R 创作端口 v2.0 · 协作编辑脚本
   账号系统(注册/登录/审核) + GitHub Contents API 读写
   每个页面保存时生成独立子网址: w/<slug>.html
   ========================================================== */
(function () {
  "use strict";

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };

  var GL = window.GL || {};
  var DEFAULTS = {
    repo: (GL.config && GL.config.repo) || "lmxylyc/gerenzhuye",
    path: (GL.config && GL.config.contentPath) || "gerenzhuye/gl-universe/content"
  };
  var META_KEY = "gl_editor_meta_v1";
  var SESSION_KEY = "gl_auth_v1";
  var params = new URLSearchParams(window.location.search);

  /* 清洗外部输入(URL 参数/localStorage): 去掉 ASCII 控制字符(换行/回车/制表等),
     Chrome 等内核会对含控制字符的 fetch URL 抛 "Failed to execute 'fetch' on 'Window': Invalid value" */
  function cleanStr(s) {
    return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  }

  if (params.get("repo")) DEFAULTS.repo = cleanStr(params.get("repo"));
  if (params.get("path")) DEFAULTS.path = cleanStr(params.get("path"));

  var cfg = { repo: DEFAULTS.repo, path: DEFAULTS.path, token: "" };
  var siteConfig = { site: { name: "GL 层群宇宙", allowRegister: true }, setupKey: "", token: "" };
  var users = [];
  var auth = null;          // 当前登录用户 {u, display, role, ...}
  var mode = "archives";
  var listItems = [];
  var editing = null;       // {name, path, sha}
  var editingOldSlug = null;
  var editingDate = null;
  var previewOn = false;
  var toastTimer = 0;

  var CATS = ["层级", "组织", "人物", "科技", "事件", "术语", "其他"];
  var CAT_PREFIX = { "层级": "GL-LVL", "组织": "GL-ORG", "人物": "GL-PSN", "科技": "GL-TECH", "事件": "GL-EVT", "术语": "GL-TRM", "其他": "GL-OTH" };
  var DIRS = { archives: "archives", docs: "docs" };
  var USERS_FILE = "users.json";
  var CONFIG_FILE = "site-config.json";
  var W_DIR = "w";

  /* 独立页面目录: w/ 与 content/ 平级。
     cfg.path 为 content 目录(现在是仓库根下的 "content"), 取父级拼 w;
     当 content 就在仓库根时(无父级), w 目录即根下的 "w"。 */
  function wDir() {
    var base = String(cfg.path || "").replace(/\/+$/, "");
    var last = base.lastIndexOf("/");
    var parent = last > 0 ? base.slice(0, last) : "";
    return parent ? parent + "/" + W_DIR : W_DIR;
  }

  /* ================= 基础工具 ================= */

  function esc(s) { return window.GLPage.esc(s); }
  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  /* 写作口令规整: 去首尾空白 + 全角转半角。
     手机上中文输入法常打出全角字母/数字(如 ｇｌ－２０２６)、复制时常带空格,
     这些都会让解密失败却只报「口令错误」——这是其他设备注册/保存失败最常见的原因 */
  function normPass(s) {
    var t = String(s == null ? "" : s).replace(/\u3000/g, " ").replace(/[\uFF01-\uFF5E]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    });
    return t.trim();
  }
  function encPath(p) { return p.split("/").map(encodeURIComponent).join("/"); }
  function b64Encode(s) { return btoa(unescape(encodeURIComponent(s))); }
  function b64Decode(b) { return decodeURIComponent(escape(atob(b))); }
  function slugOf(meta) { return window.GLPage.slugOf(meta); }
  function pageURL(slug) { return window.GLPage.pageURL(slug); }

  /* 安全 fetch: fetch 的 URL 解析与 RequestInit 校验是同步抛错,
     这里统一 try/catch, 并预检 URL(可解析 + 无控制字符), 非法时走 Promise.reject
     而不是让浏览器抛同步 TypeError("Failed to execute 'fetch' on 'Window': Invalid value") */
  function safeFetch(url, init) {
    try {
      var u = cleanStr(url);
      if (!u) return Promise.reject(new Error("请求 URL 无效"));
      new URL(u, window.location.href); /* 解析失败会同步抛错 */
      return fetch(u, init);
    } catch (e) {
      try { console.warn("[gl] fetch 已被安全拦截: " + (e && e.message ? e.message : e) + " | " + String(url)); } catch (e2) { /* 忽略 */ }
      return Promise.reject(e);
    }
  }

  /* ================= 服务端 API（自建后端模式） =================
     站点由自建服务托管时(存在 /api), 账号/读写全部走服务端；
     静态镜像(如 GitHub Pages)下没有 /api, 自动保留原 GitHub 模式。 */
  var API_BASE = "/api";
  var SERVER_MODE = false;

  function apiFetch(path, opts) {
    opts = opts || {};
    opts.method = opts.method || (opts.body ? "POST" : "GET");
    opts.headers = opts.headers || {};
    opts.headers["Content-Type"] = "application/json";
    opts.credentials = "same-origin";
    return safeFetch(API_BASE + path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) {
          var e = new Error((j && (j.error || j.message)) || ("HTTP " + r.status));
          e.status = r.status;
          if (r.status === 401 && path.indexOf("/login") !== 0) {
            /* 会话过期: 统一回到登录页(未保存内容已自动存为草稿) */
            try {
              toast("登录已过期，请重新登录（未保存内容已留在草稿）", true);
              logout();
            } catch (e2) { /* 忽略 */ }
          }
          throw e;
        }
        return j || {};
      });
    });
  }

  function detectServer() {
    return safeFetch(API_BASE + "/health", { cache: "no-store" }).then(function (r) {
      return r.ok ? r.json().catch(function () { return null; }) : null;
    }).then(function (j) {
      SERVER_MODE = !!(j && j.ok);
      return SERVER_MODE;
    }).catch(function () {
      SERVER_MODE = false;
      return false;
    });
  }

  function serverConfig() {
    return apiFetch("/config").then(function (j) {
      siteConfig = { site: j.site || { name: "GL 层群宇宙", allowRegister: true }, setupKey: "", token: "", tokenEnc: "" };
      return siteConfig;
    });
  }

  function serverLogin(u, pw, captchaId, captcha) {
    return apiFetch("/login", { body: JSON.stringify({ u: u, pass: pw, captchaId: captchaId, captcha: captcha }) });
  }

  /* ---- 登录验证码（服务端图形验证码, 一次性 5 分钟有效） ---- */
  var captchaId = "";

  function loadCaptcha() {
    if (!SERVER_MODE) return;
    var img = $("#captcha-img");
    var inp = $("#a-cap");
    if (img) { img.alt = "验证码加载中…"; img.title = "点击刷新验证码"; }
    apiFetch("/captcha").then(function (j) {
      captchaId = j.id || "";
      try {
        if (img) img.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(j.svg || "")));
      } catch (e) { if (img) img.src = ""; }
      if (img) img.alt = "验证码";
      if (inp) inp.value = ""; /* 拿到新码后再清空输入, 避免用户已输入的内容被静默清掉 */
    }).catch(function () {
      captchaId = "";
      if (img) {
        img.src = "";
        img.alt = "验证码加载失败，点此重试";
        img.title = "验证码加载失败，点击重试";
      }
      toast("验证码加载失败，点击图片重试", true);
    });
  }

  function serverLogout() {
    return apiFetch("/logout", { body: "{}" }).catch(function () { return {}; });
  }

  function serverMe() {
    return apiFetch("/me").then(function (j) { return j && j.u ? j : null; }).catch(function () { return null; });
  }

  function serverUsers() {
    return apiFetch("/users").then(function (j) { return Array.isArray(j.users) ? j.users : []; }).catch(function () { return []; });
  }

  function serverListDir(dir) {
    return apiFetch("/list?dir=" + encodeURIComponent(dir)).then(function (j) {
      return (j.files || []).map(function (f) {
        return { name: f.name, path: f.path, sha: "", size: f.size || 0, type: "file", authorU: f.authorU || "" };
      });
    });
  }

  function serverGetFile(path) {
    return apiFetch("/file?path=" + encodeURIComponent(path)).then(function (j) {
      return { content: j.content || "", encoding: "base64", path: j.path || path, sha: "" };
    });
  }

  function serverSave(payloadObj) {
    return apiFetch("/save", { body: JSON.stringify(payloadObj) });
  }

  function serverUserOp(body) {
    return apiFetch("/users", { body: JSON.stringify(body) });
  }

  function toast(msg, isErr) {
    var t = $("#toast");
    if (!t) return;
    t.textContent = msg;
    t.className = "toast show" + (isErr ? " err" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = "toast"; }, 2400);
  }

  /* 三档身份: founder(站长) > admin(管理员) > member(成员); author 为旧数据兼容 */
  function normRole(r) { return r === "author" ? "member" : r; }
  function roleLabel(r) {
    var m = { founder: "站长", admin: "管理员", member: "成员", author: "成员", pending: "待审核" };
    return m[r] || r;
  }
  function isFounder() { return !!auth && normRole(auth.role) === "founder"; }

  function canWrite() {
    return !!auth && ["founder", "admin", "member"].indexOf(normRole(auth.role)) >= 0;
  }

  function isAdmin() {
    return !!auth && (normRole(auth.role) === "founder" || normRole(auth.role) === "admin");
  }

  /* ================= 存储 ================= */

  function loadMeta() {
    try {
      var raw = localStorage.getItem(META_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o.repo) cfg.repo = cleanStr(o.repo);
        if (o.path) cfg.path = cleanStr(o.path);
      }
    } catch (e) { /* 忽略 */ }
  }
  function saveMeta() {
    try { localStorage.setItem(META_KEY, JSON.stringify({ repo: cfg.repo, path: cfg.path })); } catch (e) { /* 忽略 */ }
  }

  /* ================= GitHub API ================= */

  function ghFetch(url) {
    if (!url || typeof url !== "string") {
      return Promise.reject(new Error("请求 URL 无效"));
    }
    return safeFetch(url, {
      headers: cfg.token ? { Authorization: "Bearer " + cfg.token, Accept: "application/vnd.github+json" } : { Accept: "application/vnd.github+json" },
      cache: "no-store"
    }).then(function (r) {
      if (r.status === 404) { var e = new Error("404 不存在"); e.status = 404; throw e; }
      if (r.status === 401) { var e2 = new Error("令牌无效"); e2.status = 401; throw e2; }
      if (r.status === 403) { var e3 = new Error("令牌权限不足或限流"); e3.status = 403; throw e3; }
      if (!r.ok) {
        return r.json().then(function (j) {
          var e4 = new Error((j && j.message) || ("HTTP " + r.status));
          e4.status = r.status;
          throw e4;
        });
      }
      return r.json();
    });
  }

  function retryOnce(fn) {
    return fn().catch(function (e) {
      if (e.status && e.status !== 500 && e.status !== 502 && e.status !== 503) throw e;
      return new Promise(function (res, rej) {
        setTimeout(function () { fn().then(res, rej); }, 900);
      });
    });
  }

  /* 公开读取（无需令牌）: 优先同源(经站点CDN, 国内可达), 失败回退 raw.githubusercontent */
  function rawGet(path) {
    if (!path || typeof path !== "string") {
      return Promise.reject(new Error("文件路径无效"));
    }
    var rel = "";
    if (cfg.path && path.indexOf(cfg.path + "/") === 0) {
      /* 编辑器页面位于 <站点>/editor/, 内容文件位于 <站点>/<content目录>/,
         同源直取需带上 content 目录段(如 ../content/users.json), 404 再回退 raw */
      var last = cfg.path.split("/").pop() || "content";
      rel = "../" + last + "/" + path.slice(cfg.path.length + 1);
    }
    if (rel) {
      /* 加时间戳参数: 每次都是新 URL, 绕开 CDN/浏览器对 content/*.json 的缓存,
         避免某台设备拿到旧的 site-config.json(旧密文 → 正确口令也解不开) */
      var bust = rel + (rel.indexOf("?") >= 0 ? "&" : "?") + "_t=" + Date.now();
      return safeFetch(bust, { cache: "no-store" }).then(function (r) {
        if (r.ok) return r.text().then(function (t) {
          /* 防 CDN 软404(HTTP 200 返回 HTML): users.json/site-config.json 必须是 JSON,
             否则视为失败, 走 raw 回退, 避免账号列表被静默置空导致永远登录失败 */
          var c = t.trim().charAt(0);
          if (c !== "{" && c !== "[") { var e = new Error("not json"); e.status = 404; throw e; }
          return t;
        });
        var e = new Error("HTTP " + r.status);
        e.status = r.status;
        throw e;
      }).catch(function (e) {
        return rawGetFallback(path, e);
      });
    }
    return rawGetFallback(path);
  }
  function rawGetFallback(path) {
    if (!cfg.repo || typeof cfg.repo !== "string") {
      return Promise.reject(new Error("仓库配置无效，请检查 config.js 中的 repo 设置"));
    }
    return safeFetch("https://raw.githubusercontent.com/" + cfg.repo + "/HEAD/" + encPath(path) + "?_t=" + Date.now(), { cache: "no-store" })
      .then(function (r) {
        if (r.status === 404) { var e = new Error("404"); e.status = 404; throw e; }
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.text();
      });
  }

  function listDir(dir) {
    if (SERVER_MODE) return serverListDir(dir);
    if (!cfg.repo || typeof cfg.repo !== "string") {
      return Promise.reject(new Error("仓库配置无效，请检查 config.js 中的 repo 设置"));
    }
    if (!dir || typeof dir !== "string") {
      return Promise.reject(new Error("目录路径无效"));
    }
    var url = "https://api.github.com/repos/" + cfg.repo + "/contents/" + encPath(dir);
    return retryOnce(function () { return ghFetch(url); });
  }

  function getFile(path) {
    if (SERVER_MODE) return serverGetFile(path);
    if (!cfg.repo || typeof cfg.repo !== "string") {
      return Promise.reject(new Error("仓库配置无效，请检查 config.js 中的 repo 设置"));
    }
    if (!path || typeof path !== "string") {
      return Promise.reject(new Error("文件路径无效"));
    }
    var url = "https://api.github.com/repos/" + cfg.repo + "/contents/" + encPath(path);
    return retryOnce(function () { return ghFetch(url); });
  }

  /* ================= 写入: GitHub Actions 分发 =================
     Contents API 提交在本仓库与 git 分支不一致（文件不会部署到 Pages），
     因此所有写入改为触发 publish.yml 工作流, 由 Actions 用 git 提交。 */

  /* 触发 publish.yml（payloadObj 为空文件列表时工作流会以 NO_CHANGES 成功结束, 可用于自检） */
  function dispatchPayload(token, payloadObj) {
    var payload = b64Encode(JSON.stringify(payloadObj));
    var url = "https://api.github.com/repos/" + cfg.repo + "/actions/workflows/publish.yml/dispatches";
    return retryOnce(function () {
      return safeFetch(url, {
        method: "POST",
        headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" },
        body: JSON.stringify({ ref: "main", inputs: { payload: payload } })
      }).then(function (r) {
        if (r.ok) return true;
        return r.json().then(function (j) {
          var e = new Error((j && j.message) || ("HTTP " + r.status));
          e.status = r.status;
          if (r.status === 401 || r.status === 403 || r.status === 404) {
            e.hint = "令牌无效或权限不足：GitHub 令牌需拥有 Contents: Read and write 与 Actions: Read and write 权限，且未被过期/吊销。请站长在 管理后台 → 系统配置 更新写入令牌。";
          }
          throw e;
        });
      });
    });
  }

  function actionPublish(payloadObj) {
    if (SERVER_MODE) return serverSave(payloadObj);
    return ensureToken().then(function (tok) {
      cfg.token = tok;
      return dispatchPayload(tok, payloadObj).then(function () { return waitForRun(120000); });
    }).catch(function (e) {
      /* 用口令解出来的令牌被 GitHub 拒绝(401/403): 清掉本机缓存的口令, 下次重新询问,
         避免一台设备拿着过期/错误的缓存口令永久失败 */
      if (e && (e.status === 401 || e.status === 403)) {
        cfg.token = "";
        clearPass();
      }
      throw e;
    });
  }

  function waitForRun(deadlineMs) {
    var url = "https://api.github.com/repos/" + cfg.repo + "/actions/runs?event=workflow_dispatch&branch=main&per_page=1";
    var deadline = Date.now() + (deadlineMs || 120000);
    var adopted = null;
    return new Promise(function (resolve, reject) {
      function poll() {
        if (Date.now() > deadline) { reject(new Error("发布超时, 请稍后刷新确认")); return; }
        ghFetch(url).then(function (data) {
          var runs = (data && data.workflow_runs) || [];
          var run = runs[0];
          if (!run) { setTimeout(poll, 3000); return; }
          if (!adopted) {
            /* 采纳分发后出现的第一个新运行 */
            var age = Date.now() - new Date(run.created_at).getTime();
            if (age > 15000) { setTimeout(poll, 3000); return; }
            adopted = run;
          }
          if (run.id !== adopted.id) { setTimeout(poll, 3000); return; }
          if (run.status === "completed") {
            if (run.conclusion === "success") resolve(run);
            else reject(new Error("发布失败(" + (run.conclusion || "unknown") + ")。请站长查看工作流日志: https://github.com/" + cfg.repo + "/actions/runs/" + run.id + "（常见原因：仓库 GL_DEPLOY_TOKEN secret 未配置/已失效，或推送被拒）"));
          } else {
            setTimeout(poll, 3000);
          }
        }).catch(function () { setTimeout(poll, 3000); });
      }
      setTimeout(poll, 4000);
    });
  }

  /* 写入接口（保留原签名, 内部走 Actions） */
  function putFile(path, content, sha, message) {
    return actionPublish({ files: [{ path: path, b64: b64Encode(content) }], dels: [], message: message });
  }

  function delFile(path, sha, message) {
    return actionPublish({ files: [], dels: [path], message: message });
  }

  /* ================= 账号系统 ================= */

  function hashPw(salt, pw) { return window.sha256Hex(salt + "::" + pw); }
  function makeSalt() {
    var chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    var s = "";
    for (var i = 0; i < 16; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }
  function findUser(u) {
    for (var i = 0; i < users.length; i++) if (users[i].u === u) return users[i];
    return null;
  }

  /* 读 users.json（服务端模式走 API: 静态文件已不再公开暴露） */
  function loadUsers() {
    if (SERVER_MODE) {
      var req = isAdmin()
        ? apiFetch("/users").then(function (j) { return Array.isArray(j.users) ? j.users : []; })
        : apiFetch("/chat/members").then(function (j) {
          return (Array.isArray(j.members) ? j.members : []).map(function (m) {
            return { u: m.u, display: m.display || m.u, role: m.role, bio: m.bio || "", avatar: m.avatar || "" };
          });
        });
      return req.then(function (arr) { users = arr; return users; }).catch(function () { users = []; return users; });
    }
    return rawGet(cfg.path + "/" + USERS_FILE).then(function (text) {
      var o;
      try {
        o = JSON.parse(text);
      } catch (e) {
        /* 不再静默置空: 返回的很可能不是 JSON(CDN 错页/网关页), 明确抛出让用户可见 */
        return Promise.reject(new Error("users.json 不是合法 JSON, 开头: " + String(text).replace(/\s+/g, " ").slice(0, 100)));
      }
      users = Array.isArray(o.users) ? o.users : [];
      return users;
    }).catch(function (e) {
      if (e.status === 404) { users = []; return users; }
      throw e;
    });
  }

/* 令牌加密存储: 以「写作口令」派生密钥流做异或加密, 密文为 盐:hex */
  function tokenKeyStream(key, salt, len) {
    var hex = "";
    var n = 0;
    while (hex.length < len * 2) { hex += window.sha256Hex(salt + "::" + key + "::" + n); n++; }
    var bytes = [];
    for (var i = 0; i < len; i++) bytes.push(parseInt(hex.substr(i * 2, 2), 16));
    return bytes;
  }
  function encryptToken(token, key) {
    if (!token || !key) return "";
    var salt = makeSalt();
    var ks = tokenKeyStream(key, salt, token.length);
    var out = "";
    for (var i = 0; i < token.length; i++) {
      out += ("0" + (token.charCodeAt(i) ^ ks[i]).toString(16)).slice(-2);
    }
    return salt + ":" + out;
  }
  function decryptToken(enc, key) {
    var p = String(enc || "").split(":");
    if (p.length !== 2 || !p[0] || !p[1]) return "";
    var salt = p[0], hex = p[1];
    var ks = tokenKeyStream(key, salt, hex.length / 2);
    var out = "";
    for (var i = 0; i < hex.length; i += 2) {
      out += String.fromCharCode(parseInt(hex.substr(i, 2), 16) ^ ks[i / 2]);
    }
    return out;
  }
  /* 校验解密后的 token 不含控制字符(错误口令会产生乱码含控制字符,导致 fetch header 非法) */
  function isValidToken(t) {
    if (!t || typeof t !== "string") return false;
    for (var i = 0; i < t.length; i++) {
      var c = t.charCodeAt(i);
      if (c < 32 || c === 127) return false;
    }
    return true;
  }
  var PASS_KEY = "gl_editor_pass";
  function getPass() { try { return localStorage.getItem(PASS_KEY); } catch (e) { return null; } }
  function setPass(p) { try { localStorage.setItem(PASS_KEY, p); return true; } catch (e) { return false; } }
  function clearPass() { try { localStorage.removeItem(PASS_KEY); } catch (e) { /* 忽略 */ } }

  /* 用口令解锁令牌: 先按规整后的口令, 再按原样(兼容历史上用带空格/全角口令加密的数据) */
  function tryUnlock(enc, pass) {
    if (!enc || !pass) return null;
    var cands = [normPass(pass)];
    if (cands[0] !== String(pass)) cands.push(String(pass));
    for (var i = 0; i < cands.length; i++) {
      try {
        var t = decryptToken(enc, cands[i]);
        if (isValidToken(t)) return { token: t, pass: cands[i] };
      } catch (e) { /* 换下一个候选 */ }
    }
    return null;
  }

  /* 写操作前确保令牌可用; 令牌已加密时要求输入写作口令 */
  function ensureToken() {
    if (cfg.token && isValidToken(cfg.token)) return Promise.resolve(cfg.token);
    if (!siteConfig.tokenEnc) return Promise.reject(new Error("站点未配置写入令牌（请联系站长在管理后台配置）"));
    var p = getPass();
    if (p) {
      var hit = tryUnlock(siteConfig.tokenEnc, p);
      if (hit) {
        cfg.token = hit.token;
        if (hit.pass !== p) setPass(hit.pass);
        return Promise.resolve(cfg.token);
      }
      /* 缓存口令已对不上云端密文: 清掉, 改为询问, 避免这台设备永久报「口令错误」 */
      cfg.token = "";
      clearPass();
    }
    return new Promise(function (resolve, reject) {
      modal("写作口令", "令牌已加密。请输入站长提供的【写作口令】以继续（注册 / 保存内容通用，本机只需输入一次）。<br><span class=\"dim\">口令区分大小写；建议直接粘贴，空格与全角字符会自动纠正。忘记口令请联系站长。</span>", "解锁", function (val) {
        var hit2 = val ? tryUnlock(siteConfig.tokenEnc, val) : null;
        if (hit2) {
          cfg.token = hit2.token;
          if (!setPass(hit2.pass)) {
            /* localStorage 被禁(例如在 iframe 内被当作第三方存储限制): 本次可用, 但下次会再问 */
            toast("本设备无法记住口令，下次还需再输入（建议直接打开创作端口原网址）", true);
          }
          resolve(hit2.token);
          return;
        }
        if (!val) { reject(new Error("未输入口令")); return; }
        /* 某台设备可能仍拿着旧的 site-config.json(旧密文): 强制拉一次最新配置再试一遍 */
        loadConfig().then(function () {
          var hit3 = tryUnlock(siteConfig.tokenEnc, val);
          if (!hit3) throw new Error("口令错误");
          cfg.token = hit3.token;
          if (!setPass(hit3.pass)) toast("本设备无法记住口令，下次还需再输入", true);
          resolve(hit3.token);
        }).catch(function () {
          reject(new Error("口令错误"));
        });
      }, false, true, "text", function () {
        reject(new Error("已取消输入口令"));
      });
    });
  }

  /* 读 site-config.json（404 视为默认） */
  function loadConfig() {
    if (SERVER_MODE) return serverConfig();
    return rawGet(cfg.path + "/" + CONFIG_FILE).then(function (text) {
      try {
        var o = JSON.parse(text);
        siteConfig = {
          site: o.site || { name: "GL 层群宇宙", allowRegister: true },
          setupKey: o.setupKey || "",
          token: o.token || "",
          tokenEnc: o.tokenEnc || ""
        };
      } catch (e) { /* 保持默认 */ }
      /* 修复: 旧的 decodeToken 未定义导致 boot 崩溃; 明文 token 直接使用, 加密令牌由 ensureToken() 用写作口令解密 */
      cfg.token = siteConfig.token || "";
      return siteConfig;
    }).catch(function (e) {
      if (e.status === 404) return siteConfig;
      throw e;
    });
  }

  /* 写 users.json（带并发合并重试） */
  function updateUsers(mutator, msg) {
    function read() {
      return ensureToken().then(function () {
        return getFile(cfg.path + "/" + USERS_FILE).then(function (data) {
          var obj = JSON.parse(b64Decode(data.content));
          if (!Array.isArray(obj.users)) obj.users = [];
          return { obj: obj, sha: data.sha };
        }).catch(function (e) {
          if (e.status === 404) return { obj: { version: 1, users: [] }, sha: null };
          throw e;
        });
      });
    }
    function attempt() {
      return read().then(function (r) {
        mutator(r.obj.users);
        return putFile(cfg.path + "/" + USERS_FILE, JSON.stringify(r.obj, null, 2) + "\n", r.sha, msg);
      });
    }
    return attempt().catch(function (e) {
      if (e.status === 409) return attempt();
      throw e;
    });
  }

  function persistSession(u) {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify({ u: u, at: Date.now() })); } catch (e) { /* 忽略 */ }
  }
  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* 忽略 */ }
  }

  /* ---- 头像判定: 上传的图片头像存为站内路径(/content/avatars/..), 文字头像为表情/字符 ---- */
  function avatarIsImage(av) {
    return typeof av === "string" && /^(data:image\/|\/|https?:\/\/)/i.test(av.trim());
  }
  function avatarSrc(av) {
    return avatarIsImage(av) ? av.trim() : "";
  }
  function chipHTML(user) {
    var av = (user && user.avatar) || "";
    var src = avatarSrc(av);
    var avHtml = src ? '<img class="chip-av" src="' + esc(src) + '" alt="">' : (av ? esc(av) + " " : "");
    return avHtml + esc((user && (user.display || user.u)) || "") + ' <span class="role">[' + esc(roleLabel(user && user.role)) + "]</span>";
  }
  /* 从 users 列表同步自己的头像(成员列表/账号列表可能比登录响应更新) */
  function syncAuthAvatar() {
    if (!auth) return;
    var mine = null;
    users.forEach(function (x) { if (x.u === auth.u) mine = x; });
    if (mine && typeof mine.avatar === "string" && mine.avatar !== auth.avatar) {
      auth.avatar = mine.avatar;
      $("#user-chip").innerHTML = chipHTML(auth);
    }
  }

  function setAuth(user) {
    auth = user;
    if (auth) {
      if (typeof auth.email !== "string") auth.email = "";
      auth.emailVerified = !!auth.emailVerified;
    }
    persistSession(user.u);
    $("#user-chip").innerHTML = chipHTML(user);
    $("#user-chip").classList.remove("hidden");
    $("#btn-admin").classList.toggle("hidden", !isAdmin());
    $("#topbar").classList.remove("hidden");
    $("#view-auth").classList.add("hidden");
    showView("list");
    loadList(true);
  }

  function logout() {
    auth = null;
    clearSession();
    if (SERVER_MODE) serverLogout();
    $("#topbar").classList.add("hidden");
    showView("auth");
    renderAuthUI();
  }

  function authError(msg) {
    var el = $("#auth-err");
    el.classList.remove("hidden");
    el.textContent = msg;
  }
  function clearAuthError() {
    $("#auth-err").classList.add("hidden");
  }

  /* ---------------- 登录 ---------------- */

  var loginBusy = false;
  function doLogin(u, pw) {
    clearAuthError();
    if (SERVER_MODE) {
      if (loginBusy) return;
      if (!u || !pw) { authError("请输入用户名与密码"); return; }
      var capEl = $("#a-cap");
      var cap = capEl ? capEl.value.trim() : "";
      if (!captchaId || !cap) { authError("请输入验证码（点击图片可刷新）"); loadCaptcha(); return; }
      loginBusy = true;
      var btn = $("#a-login");
      if (btn) { btn.disabled = true; btn.textContent = "登录中…"; }
      serverLogin(u, pw, captchaId, cap).then(function (j) {
        loginBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = "登 录"; }
        setAuth({ u: j.u, display: j.display || j.u, role: j.role, avatar: j.avatar || "", email: j.email || "", emailVerified: !!j.emailVerified });
        loadUsers().then(function () {
          syncAuthAvatar();
          if (isAdmin()) renderAdmin();
        }).catch(function () { /* 忽略 */ });
      }).catch(function (e) {
        loginBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = "登 录"; }
        authError("登录失败: " + (e && e.message ? e.message : e));
        /* 验证码是一次性的: 无论成败一律换新码, 避免用户改完密码仍报「验证码错误」 */
        loadCaptcha();
      });
      return;
    }
    /* 静态模式: 统一错误文案, 防止账号枚举 */
    var user = findUser(u);
    if (!users.length) {
      authError("账号数据未加载成功，请按 Ctrl+F5 强制刷新，或开无痕窗口重试");
      return;
    }
    if (!user || typeof pw !== "string" || hashPw(user.salt, pw) !== user.hash) {
      authError("用户名或密码错误");
      return;
    }
    setAuth(user);
  }

  /* ---------------- 注册 ---------------- */

  function validateUsername(u) {
    return /^[a-z0-9_-]{2,20}$/.test(u);
  }

  function resetRegisterForm() {
    ["#r-u", "#r-d", "#r-p", "#r-p2", "#r-key", "#r-pass"].forEach(function (s) {
      var el = $(s);
      if (el) el.value = "";
    });
  }

  var regBusy = false;
  function doRegister(u, display, pw, key, pass) {
    clearAuthError();
    if (SERVER_MODE) {
      if (regBusy) return;
      if (!validateUsername(u)) { authError("用户名需为 2-20 位小写字母/数字/_/-"); return; }
      if (!display || display.length > 20) { authError("昵称不能为空且不超过 20 字"); return; }
      if (!pw || pw.length < 6) { authError("密码至少 6 位"); return; }
      regBusy = true;
      var btn = $("#a-register");
      if (btn) { btn.disabled = true; btn.textContent = "提交中…"; }
      apiFetch("/register", { body: JSON.stringify({ u: u, display: display, pass: pw, setupKey: key || "" }) }).then(function (j) {
        regBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = "提交注册"; }
        loadUsers().catch(function () { /* 忽略 */ });
        if (j.role === "founder" || j.role === "admin") {
          toast("站长账号已创建");
          setAuth({ u: j.u, display: j.display || j.u, role: j.role, avatar: j.avatar || "", email: j.email || "", emailVerified: !!j.emailVerified });
          resetRegisterForm();
        } else {
          toast("注册成功，等待站长审核");
          resetRegisterForm(); /* 清空表单, 避免明文口令/设立密钥残留在公共电脑上 */
          $("#a-u").value = u;
          switchAuthTab("login");
          $("#a-p").focus();
        }
      }).catch(function (e) {
        regBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = "提交注册"; }
        authError("注册失败: " + (e && e.message ? e.message : e));
        var rp = $("#r-pass");
        if (rp) rp.value = ""; /* 失败只清口令字段 */
      });
      return;
    }
    if (!validateUsername(u)) { authError("用户名需为 2-20 位小写字母/数字/_/-"); return; }
    if (!display || display.length > 20) { authError("昵称不能为空且不超过 20 字"); return; }
    if (!pw || pw.length < 6) { authError("密码至少 6 位"); return; }
    if (findUser(u)) { authError("用户名已被占用"); return; }
    if (!siteConfig.site.allowRegister && !key) { authError("站点当前未开放注册，请联系站长"); return; }

    /* 作者在注册表单里直接填写作口令: 先就地校验并缓存, 免得提交后弹窗再出错 */
    if (pass) {
      var ur = tryUnlock(siteConfig.tokenEnc, pass);
      if (!ur) {
        authError("写作口令不正确，注册未提交。\n> 口令区分大小写，请让站长原样复制给你（粘贴最稳妥，空格/全角字符会自动纠正）。\n> 站长可在 管理后台 → 系统配置 点【验证令牌与口令】确认当前口令。");
        return;
      }
      cfg.token = ur.token;
      setPass(ur.pass);
    }

    var isFounder = !!(key && siteConfig.setupKey && key === siteConfig.setupKey);
    var hasAdmin = users.some(function (x) { return x.role === "admin"; });

    if (key && !isFounder) { authError("设立密钥不正确"); return; }
    if (isFounder && hasAdmin) { authError("站点已有站长账号，设立密钥仅用于首次创建"); return; }

    var salt = makeSalt();
    var newUser = {
      u: u,
      salt: salt,
      hash: hashPw(salt, pw),
      display: display,
      bio: "",
      role: isFounder ? "admin" : "pending",
      joined: today()
    };

    updateUsers(function (arr) {
      /* 去重后追加 */
      for (var i = arr.length - 1; i >= 0; i--) if (arr[i].u === u) arr.splice(i, 1);
      arr.push(newUser);
    }, "chore(gl-universe): 注册账号 " + u + (isFounder ? " (站长)" : " (待审核)") + " by " + u).then(function () {
      users.push(newUser);
      if (isFounder) {
        toast("站长账号已创建");
        setAuth(newUser);
      } else {
        toast("注册成功，等待站长审核");
        $("#a-u").value = u;
        switchAuthTab("login");
        $("#a-p").focus();
      }
    }).catch(function (e) {
      var m = (e && e.message ? String(e.message) : String(e || "未知错误"));
      var hint;
      if (e && e.hint) {
        hint = "\n> " + e.hint;
      } else if (/口令|未输入|Unlock/i.test(m)) {
        hint = "\n> 注册需要写入权限：请输入站长提供的【写作口令】（与作者保存内容时输入的同一口令）。\n> 口令区分大小写，粘贴最稳妥（空格/全角字符会自动纠正）。仍失败时请站长在 管理后台 → 系统配置 点【验证令牌与口令】。";
      } else if (e.status === 401 || /令牌无效|Bad credentials/i.test(m)) {
        hint = "\n> GitHub 令牌已失效（可能已过期或被吊销）。请站长在 管理后台 → 系统配置 填入新令牌并保存。";
      } else if (e.status === 403 || /权限不足|not accessible|Resource not accessible/i.test(m)) {
        hint = "\n> 令牌权限不足：请在 GitHub 确认令牌勾选了 Contents: Read and write 与 Actions: Read and write，且未被限流。";
      } else if (/Failed to fetch|NetworkError|无法连接|发布超时|超时|network|api\.github\.com/i.test(m)) {
        hint = "\n> 该设备网络无法连接 GitHub API（api.github.com）。请检查网络 / 代理后重试。";
      } else {
        hint = "\n> 站点写入令牌未配置或无效时无法注册，请联系站长（可让站长查看 GitHub Actions 日志定位原因）。";
      }
      authError("注册失败: " + m + hint);
    });
  }

  /* ---------------- 站长初始化 ---------------- */

  function doBootstrap(key, token, u, display, pw) {
    clearAuthError();
    if (SERVER_MODE) {
      if (!key || !u || !display || !pw) { authError("初始化需填写设立密钥、站长账号与密码"); return; }
      if (!validateUsername(u)) { authError("站长用户名需为 2-20 位小写字母/数字/_/-"); return; }
      if (pw.length < 6) { authError("密码至少 6 位"); return; }
      apiFetch("/register", { body: JSON.stringify({ u: u, display: display, pass: pw, setupKey: key }) }).then(function (j) {
        if (j.role !== "founder") throw new Error("站点已有站长账号，请直接注册或让现有站长添加");
        loadUsers().catch(function () { /* 忽略 */ });
        toast("站点初始化完成");
        setAuth({ u: j.u, display: j.display || j.u, role: "founder" });
      }).catch(function (e) {
        authError("初始化失败: " + (e && e.message ? e.message : e));
      });
      return;
    }
    if (!key || !token || !u || !display || !pw) { authError("初始化需填写全部字段"); return; }
    if (!validateUsername(u)) { authError("站长用户名需为 2-20 位小写字母/数字/_/-"); return; }
    if (pw.length < 6) { authError("密码至少 6 位"); return; }

    cfg.token = token;
    var salt = makeSalt();
    var founder = {
      u: u, salt: salt, hash: hashPw(salt, pw),
      display: display, bio: "站长", role: "admin", joined: today()
    };

    var configJson = JSON.stringify({
      version: 1,
      site: { name: siteConfig.site.name || "GL 层群宇宙", allowRegister: true },
      setupKey: key,
      token: "",
      tokenEnc: encryptToken(token, key)
    }, null, 2);

    putFile(cfg.path + "/" + CONFIG_FILE, configJson, null, "chore(gl-universe): 站点初始化 by " + u).then(function () {
      siteConfig.setupKey = key;
      siteConfig.token = token;
      siteConfig.tokenEnc = encryptToken(token, key);
      setPass(key);
      return updateUsers(function (arr) {
        for (var i = arr.length - 1; i >= 0; i--) if (arr[i].u === u) arr.splice(i, 1);
        arr.push(founder);
      }, "chore(gl-universe): 创建站长账号 " + u + " by " + u);
    }).then(function () {
      users.push(founder);
      toast("站点初始化完成");
      setAuth(founder);
    }).catch(function (e) {
      authError("初始化失败: " + (e.message || e) + "\n> 提示: 请确认令牌对 content/ 目录有读写权限。");
    });
  }

  /* ================= 视图切换 ================= */

  function showView(name, noPush) {
    ["auth", "list", "edit", "admin", "profile"].forEach(function (v) {
      $("#view-" + v).classList.toggle("hidden", v !== name);
    });
    var bar = $("#actionbar");
    bar.classList.toggle("hidden", name !== "list" && name !== "edit");
    if (name === "edit") {
      $("#bar-refresh").textContent = "预览";
      $("#bar-new").textContent = "保存";
    } else {
      $("#bar-refresh").textContent = "[↻] 刷新";
      $("#bar-new").textContent = "[+] 新建";
    }
    /* 进入子视图压一条历史, 浏览器/侧滑"返回"回到列表而不是直接离开编辑器 */
    if (!noPush && ["edit", "admin", "profile"].indexOf(name) >= 0) {
      var last = null;
      try { last = (history.state && history.state.glView) || null; } catch (e) { last = null; }
      if (last !== name) {
        try { history.pushState({ glView: name }, "", location.href); } catch (e) { /* 忽略 */ }
      }
    }
    window.scrollTo(0, 0);
  }

  /* 返回: 有压栈记录走 history.back(), 否则直接回列表 */
  function goBackFrom(viewName) {
    var has = false;
    try { has = !!(history.state && history.state.glView === viewName); } catch (e) { has = false; }
    if (has) history.back();
    else showView("list");
  }

  /* 浏览器/侧滑返回: 回到列表视图, 并保护未保存的内容 */
  window.addEventListener("popstate", function () {
    var st = null;
    try { st = history.state; } catch (e) { st = null; }
    var target = (st && st.glView) || "list";
    if (target === "edit" && draftDirty) {
      if (!window.confirm("有未保存的改动（已自动存为草稿），确定离开编辑页？")) {
        try { history.pushState({ glView: "edit" }, "", location.href); } catch (e2) { /* 忽略 */ }
        return;
      }
    }
    if (target === "profile" && (pendingAvatar || avatarRemove)) {
      if (!window.confirm("头像有未保存的改动，确定离开？")) {
        try { history.pushState({ glView: "profile" }, "", location.href); } catch (e2) { /* 忽略 */ }
        return;
      }
      pendingAvatar = null;
      avatarRemove = false;
    }
    if (target === "edit" && !editing) target = "list";
    showView(target, true);
    if (target === "list") loadList(false);
  });

  /* ================= 列表 ================= */

  function currentDir() { return cfg.path + "/" + DIRS[mode]; }

  /* 内容变更后清掉跨页缓存(档案库/首页/详情页共享的目录与最新归档缓存), 避免显示旧数据 */
  function bustContentCaches() {
    try {
      var ss = window.sessionStorage;
      var keys = [];
      for (var i = 0; i < ss.length; i++) keys.push(ss.key(i));
      keys.forEach(function (k) {
        if (k && (k.indexOf("gl_catalog_v1") === 0 || k.indexOf("gl_archive_cache_v2_") === 0)) ss.removeItem(k);
      });
    } catch (e) { /* 忽略 */ }
    try {
      ["gl_latest_v2", "gl_latest_v1", "gl_archive_index_v2"].forEach(function (k) {
        window.localStorage.removeItem(k);
      });
    } catch (e) { /* 忽略 */ }
  }

  var listSeq = 0;
  function loadList(showBusy) {
    var my = ++listSeq;
    var meta = $("#list-meta");
    var errBox = $("#list-error");
    var emptyEl = $("#empty-state");
    if (showBusy) meta.textContent = SERVER_MODE ? "正在从服务器拉取 ..." : "正在从 GitHub 拉取 ...";
    errBox.classList.add("hidden");
    return listDir(currentDir()).then(function (arr) {
      if (my !== listSeq) return null; /* 旧响应作废, 防止慢响应覆盖新列表 */
      var files = Array.isArray(arr) ? arr.filter(function (f) { return f.type === "file"; }) : [];
      listItems = files.map(function (f) { return { name: f.name, path: f.path, sha: f.sha, size: f.size || 0, authorU: f.authorU || "" }; });
      resetSelection(); /* 列表刷新后旧的勾选已无意义 */
      meta.textContent = "共 " + listItems.length + " 条 · " + currentDir() + " · " + new Date().toLocaleTimeString("zh-CN");
      emptyEl.classList.toggle("hidden", listItems.length > 0);
      renderList();
      handlePageParam();
      return listItems;
    }).catch(function (e) {
      if (my !== listSeq) return null;
      listItems = [];
      renderList();
      emptyEl.classList.add("hidden");
      errBox.classList.remove("hidden");
      errBox.innerHTML = "> 连接失败: " + esc(e.message || e) +
        "<br>→ 目录不存在是正常的，新建第一条内容会自动创建。" +
        "<br>→ 令牌失效或权限不足时请联系站长。";
      throw e;
    });
  }

  /* ---------------- 管理员批量删除 ---------------- */
  var selectedPaths = {};

  function updateBulkBtn() {
    var b = $("#bar-bulk");
    if (!b) return;
    var n = Object.keys(selectedPaths).length;
    var inList = !$("#view-list").classList.contains("hidden");
    b.classList.toggle("hidden", !(isAdmin() && inList && listItems.length > 0));
    b.textContent = n ? "删除所选 (" + n + ")" : "删除所选";
    b.disabled = !n;
  }
  function resetSelection() {
    selectedPaths = {};
    updateBulkBtn();
  }
  function bulkDelete() {
    var paths = Object.keys(selectedPaths);
    if (!paths.length) { toast("先勾选要删除的条目", true); return; }
    modal("批量删除", "确定删除选中的 <b>" + paths.length + "</b> 个条目？<br>该操作会提交到 GitHub，不可撤销。", "删除", function () {
      var names = listItems.filter(function (x) { return selectedPaths[x.path]; }).map(function (x) { return x.name; });
      /* 一次提交全部删除(服务端一组 payload / GitHub 一次工作流), 不再逐条发布 */
      actionPublish({ files: [], dels: paths, message: "chore(gl-universe): 批量删除 " + names.join(", ") + " by " + auth.u }).then(function () {
        toast("已删除 " + paths.length + " 条");
        resetSelection();
        bustContentCaches();
        return loadList(false);
      }).catch(function (e) {
        toast("批量删除失败: " + ((e && e.message) || e), true);
        resetSelection();
        return loadList(false);
      });
    }, true);
  }

  function renderList() {
    var ul = $("#item-list");
    ul.innerHTML = "";
    listItems.forEach(function (it) {
      var li = document.createElement("li");
      li.className = "item";
      var ext = it.name.split(".").pop();
      var size = it.size > 1024 ? (it.size / 1024).toFixed(1) + " KB" : it.size + " B";
      var mine = isAdmin() || !it.authorU || it.authorU === auth.u;
      if (!mine) li.classList.add("readonly");
      li.innerHTML =
        (isAdmin() ? '<label class="item-chk"><input type="checkbox" class="item-sel"></label>' : "") +
        '<div class="item-title">' + esc(it.name) + "</div>" +
        '<div class="item-meta">' + esc(ext.toUpperCase()) + " · " + size + (mine ? "" : " · 他人内容") + "</div>" +
        '<div class="item-ops">' +
        (mine
          ? '<button type="button" data-act="edit">编辑</button>' +
            '<button type="button" data-act="dl">备份</button>' +
            '<button type="button" data-act="del" class="op-del">删除</button>'
          : '<button type="button" data-act="dl">备份</button>') +
        "</div>";
      if (isAdmin()) li.classList.add("sel-mode");
      ul.appendChild(li);
      var cb = li.querySelector(".item-sel");
      if (cb) {
        cb.checked = !!selectedPaths[it.path];
        cb.addEventListener("click", function (e) { e.stopPropagation(); });
        cb.addEventListener("change", function () {
          if (cb.checked) selectedPaths[it.path] = true;
          else delete selectedPaths[it.path];
          updateBulkBtn();
        });
      }
    });
    updateBulkBtn();
  }

  /* 从 ?page=<id/slug> 直达编辑 */
  function handlePageParam() {
    var slug = params.get("page");
    if (!slug) return;
    params.delete("page");
    /* 清洗地址栏: 否则刷新会被再次带回编辑态, 复制出去的链接也会是编辑页 */
    try {
      var u = new URL(location.href);
      u.searchParams.delete("page");
      history.replaceState(null, "", u.pathname + u.search + u.hash);
    } catch (e) { /* 忽略 */ }
    var target = null;
    for (var i = 0; i < listItems.length; i++) {
      var it = listItems[i];
      if (it.name === slug || it.name === slug + ".json" || it.name === slug + ".md") { target = it; break; }
    }
    if (!target) { toast("未找到页面: " + slug, true); return; }
    openEdit(target);
  }

  /* ================= 编辑 ================= */

  function openNew() {
    editToken++; /* 使在途的 openEdit 响应作废 */
    editing = null;
    editingOldSlug = null;
    editingDate = null;
    previewOn = false;
    $("#save-banner").classList.add("hidden");
    showView("edit");
    if (mode === "archives") {
      $("#form-archive").classList.remove("hidden");
      $("#form-doc").classList.add("hidden");
      resetArchiveForm();
      $("#f-id").value = suggestId($("#f-cat").value, listItems);
      $("#edit-title").textContent = "新建档案卡片 · " + $("#f-id").value;
    } else {
      $("#form-doc").classList.remove("hidden");
      $("#form-archive").classList.add("hidden");
      resetDocForm();
      $("#d-id").value = suggestDocId(listItems);
      $("#edit-title").textContent = "新建长文档 · " + $("#d-id").value;
    }
    $("#preview-panel").classList.add("hidden");
    updateCount();
    restoreDraft();
  }

  /* 编辑请求代次: 快速切换条目/返回时, 在途响应作废, 防止把 A 的内容填进 B */
  var editToken = 0;

  function openEdit(it) {
    var my = ++editToken;
    editing = it;
    editingOldSlug = null;
    editingDate = null;
    previewOn = false;
    $("#save-banner").classList.add("hidden");
    showView("edit");
    $("#list-meta").textContent = "正在读取 " + it.name + " ...";
    getFile(it.path).then(function (data) {
      if (my !== editToken) return; /* 已切换条目或返回列表 */
      var content = b64Decode(data.content || "");
      if (mode === "archives") {
        $("#form-archive").classList.remove("hidden");
        $("#form-doc").classList.add("hidden");
        var card = parseArchive(content);
        fillArchiveForm(card);
        editingDate = card.date || null;
        editingOldSlug = slugOf(card);
        $("#edit-title").textContent = "编辑 · " + (card.title || it.name);
      } else {
        $("#form-doc").classList.remove("hidden");
        $("#form-archive").classList.add("hidden");
        var doc = parseDoc(content);
        fillDocForm(doc);
        editingDate = doc.date || null;
        editingOldSlug = slugOf(doc);
        $("#edit-title").textContent = "编辑 · " + (doc.title || it.name);
      }
      updateCount();
      restoreDraft();
      if (!isAdmin() && editing && editing.authorU && editing.authorU !== (auth && auth.u)) {
        toast("这是他人的内容，仅可查看/备份，保存会被拒绝", true);
      }
    }).catch(function (e) {
      if (my !== editToken) return;
      toast("读取失败: " + (e.message || e), true);
      showView("list");
    });
  }

  /* ---------------- 表单 ---------------- */

  function resetArchiveForm() {
    $("#f-title").value = "";
    $("#f-cat").value = CATS[0];
    $("#f-tags").value = "";
    $("#f-author").value = auth ? auth.display : "";
    $("#f-body").value = "";
    $("#kv-box").innerHTML = "";
    addKvRow("全称", "");
    addKvRow("性质", "");
  }

  function addKvRow(k, v) {
    var box = $("#kv-box");
    var row = document.createElement("div");
    row.className = "kv-row";
    row.innerHTML =
      '<input class="finput kv-k" type="text" placeholder="字段名" value="' + esc(k || "") + '" autocomplete="off">' +
      '<textarea class="finput kv-v" rows="2" placeholder="字段内容"></textarea>' +
      '<button type="button" class="kv-del" aria-label="删除字段">×</button>';
    var va = row.querySelector(".kv-v");
    if (v !== undefined && v !== null) va.value = v;
    row.querySelector(".kv-del").addEventListener("click", function () { row.remove(); });
    box.appendChild(row);
  }

  /* ---------------- 草稿自动保存 ---------------- */
  var DRAFT_KEY = "gl_draft_v1";
  var draftTimer = 0;
  var draftDirty = false;

  function draftId() {
    var key = mode;
    if (editing && editing.path) key += "|" + editing.path;
    else {
      var cur = (mode === "archives" ? $("#f-id").value : $("#d-id").value) || "";
      key += "|" + cur.trim();
    }
    return key;
  }
  function readDrafts() {
    try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}"); } catch (e) { return {}; }
  }
  function collectDraft() {
    var d = { t: Date.now() };
    if (mode === "archives") {
      d.id = $("#f-id").value;
      d.title = $("#f-title").value;
      d.cat = $("#f-cat").value;
      d.tags = $("#f-tags").value;
      d.author = $("#f-author").value;
      d.body = $("#f-body").value;
      d.fields = $$("#kv-box .kv-row").map(function (row) {
        return [row.querySelector(".kv-k").value, row.querySelector(".kv-v").value];
      });
    } else {
      d.id = $("#d-id").value;
      d.title = $("#d-title").value;
      d.cat = $("#d-cat").value;
      d.tags = $("#d-tags").value;
      d.author = $("#d-author").value;
      d.body = $("#d-content").value;
    }
    return d;
  }
  function saveDraftNow(key) {
    try {
      var all = readDrafts();
      all[key || draftId()] = collectDraft();
      localStorage.setItem(DRAFT_KEY, JSON.stringify(all));
    } catch (e) { /* 忽略 */ }
  }
  function scheduleDraft() {
    draftDirty = true;
    clearTimeout(draftTimer);
    /* 快照写入 key: 防抖期间若切换条目/返回, 草稿不会写错位置 */
    var key = draftId();
    draftTimer = setTimeout(function () { saveDraftNow(key); }, 700);
  }
  function clearCurrentDraft() {
    try {
      var all = readDrafts();
      delete all[draftId()];
      if (!Object.keys(all).length) localStorage.removeItem(DRAFT_KEY);
      else localStorage.setItem(DRAFT_KEY, JSON.stringify(all));
      draftDirty = false;
    } catch (e) { /* 忽略 */ }
  }
  /* 发现本机草稿: 询问后再恢复, 避免旧稿静默覆盖云端新内容 */
  function restoreDraft() {
    var d = null;
    try { d = readDrafts()[draftId()]; } catch (e) { d = null; }
    if (!d) return;
    var hasContent = !!(d.title || d.body || d.id || (d.fields && d.fields.some(function (f) { return f[0] || f[1]; })));
    if (!hasContent) return;
    var dtime = d.t ? new Date(d.t).toLocaleString("zh-CN") : "未知时间";
    var label = (d.title || d.id || "未命名").replace(/[<>&"']/g, "");
    modal("发现本机草稿", "本机有一份「<b>" + esc(label) + "</b>」的草稿（" + esc(dtime) + "）。<br>恢复会覆盖当前表单内容（云端不受影响，点保存才提交）。", "恢复本机草稿", function () {
      applyDraft(d);
    }, false, false, "password", function () {
      toast("已加载云端最新内容");
    });
  }
  function applyDraft(d) {
    if (mode === "archives") {
      $("#f-id").value = d.id || "";
      $("#f-title").value = d.title || "";
      if (d.cat) $("#f-cat").value = d.cat;
      $("#f-tags").value = d.tags || "";
      $("#f-author").value = d.author || "";
      $("#f-body").value = d.body || "";
      if (d.fields && d.fields.length) {
        $("#kv-box").innerHTML = "";
        d.fields.forEach(function (f) { addKvRow(f[0] || "", f[1] || ""); });
      }
    } else {
      $("#d-id").value = d.id || "";
      $("#d-title").value = d.title || "";
      if (d.cat) $("#d-cat").value = d.cat;
      $("#d-tags").value = d.tags || "";
      $("#d-author").value = d.author || "";
      $("#d-content").value = d.body || "";
    }
    updateCount();
    toast("已恢复本机草稿（保存后自动清除）");
  }
  function updateCount() {
    var ta = mode === "archives" ? $("#f-body") : $("#d-content");
    var el = mode === "archives" ? $("#f-count") : $("#d-count");
    if (!ta || !el) return;
    var v = ta.value || "";
    var lines = v ? v.split("\n").length : 0;
    el.textContent = "正文 " + v.replace(/\s/g, "").length + " 字 · " + lines + " 行";
  }

  function collectArchive() {
    var fields = [];
    $$("#kv-box .kv-row").forEach(function (row) {
      var k = row.querySelector(".kv-k").value.trim();
      var v = row.querySelector(".kv-v").value.trim();
      if (k) fields.push({ k: k, v: v });
    });
    return {
      id: $("#f-id").value.trim(),
      title: $("#f-title").value.trim(),
      category: $("#f-cat").value,
      tags: splitTags($("#f-tags").value),
      author: $("#f-author").value.trim(),
      date: editingDate || today(),
      fields: fields,
      body: $("#f-body").value
    };
  }

  function fillArchiveForm(card) {
    $("#f-id").value = card.id || "";
    $("#f-title").value = card.title || "";
    $("#f-cat").value = CATS.indexOf(card.category) >= 0 ? card.category : "其他";
    $("#f-tags").value = (card.tags || []).join(", ");
    $("#f-author").value = card.author || "";
    $("#f-body").value = card.body || "";
    $("#kv-box").innerHTML = "";
    var fs = card.fields && card.fields.length ? card.fields : [{ k: "", v: "" }];
    fs.forEach(function (f) { addKvRow(f.k, f.v); });
  }

  function parseArchive(text) {
    try {
      var o = JSON.parse(text);
      return {
        id: o.id || "", title: o.title || "", category: o.category || "",
        tags: Array.isArray(o.tags) ? o.tags : [],
        author: o.author || "", date: o.date || "",
        fields: Array.isArray(o.fields) ? o.fields : [], body: o.body || ""
      };
    } catch (e) {
      return { id: "", title: "", category: "", tags: [], author: "", fields: [], body: "" };
    }
  }

  function splitTags(s) {
    return String(s || "").split(/[,，;；\s]+/).map(function (t) { return t.trim(); }).filter(Boolean);
  }

  function parseFrontMatter(text) {
    var m = String(text).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (!m) return { meta: {}, body: text };
    var meta = {};
    m[1].split("\n").forEach(function (line) {
      var i = line.indexOf(":");
      if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    });
    return { meta: meta, body: m[2] };
  }

  function buildFrontMatter(meta) {
    return "---\n" + Object.keys(meta).map(function (k) { return k + ": " + meta[k]; }).join("\n") + "\n---\n\n";
  }

  function parseDoc(text) {
    var fm = parseFrontMatter(text);
    var m = fm.meta;
    return {
      id: m.id || "", title: m.title || "", category: m.category || "",
      tags: m.tags ? String(m.tags).split(/[,，]/).map(function (t) { return t.trim(); }).filter(Boolean) : [],
      author: m.author || "", date: m.date || "",
      body: fm.body
    };
  }

  function resetDocForm() {
    $("#d-title").value = "";
    $("#d-cat").value = CATS[0];
    $("#d-tags").value = "";
    $("#d-author").value = auth ? auth.display : "";
    $("#d-content").value = "";
  }

  function collectDoc() {
    return {
      id: $("#d-id").value.trim(),
      title: $("#d-title").value.trim(),
      category: $("#d-cat").value,
      tags: splitTags($("#d-tags").value),
      author: $("#d-author").value.trim(),
      date: editingDate || today(),
      body: $("#d-content").value
    };
  }

  function fillDocForm(doc) {
    $("#d-id").value = doc.id || "";
    $("#d-title").value = doc.title || "";
    $("#d-cat").value = CATS.indexOf(doc.category) >= 0 ? doc.category : "其他";
    $("#d-tags").value = (doc.tags || []).join(", ");
    $("#d-author").value = doc.author || "";
    $("#d-content").value = doc.body || "";
  }

  /* ---------------- ID 生成 ---------------- */

  function suggestId(cat, items) {
    var prefix = CAT_PREFIX[cat] || "GL-OTH";
    var max = 0;
    (items || []).forEach(function (f) {
      var m = f.name.match(/^GL-(\w+)-(\d+)/);
      if (m && "GL-" + m[1] === prefix) max = Math.max(max, parseInt(m[2], 10));
    });
    return prefix + "-" + String(max + 1).padStart(3, "0");
  }

  function suggestDocId(items) {
    var max = 0;
    (items || []).forEach(function (f) {
      var m = f.name.match(/^GL-DOC-(\d+)/);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    return "GL-DOC-" + String(max + 1).padStart(3, "0");
  }

  /* ---------------- 预览 ---------------- */

  function renderCardHTML(card) {
    var tags = (card.tags || []).map(function (t) { return "#" + esc(t); }).join(" ");
    var h =
      '<div class="pv-card">' +
      '<div class="pv-card-head"><span class="pv-id">' + esc(card.id || "?") + "</span>" +
      '<span class="pv-cat">' + esc(card.category || "其他") + "</span></div>" +
      '<div class="pv-title">' + esc(card.title || "(未命名)") + "</div>" +
      '<div class="pv-meta">作者: ' + esc(card.author || "佚名") + " · " + esc(card.date || "") + (tags ? " · " + tags : "") + "</div>";
    (card.fields || []).forEach(function (f) {
      if (!f || !f.k) return;
      h += '<div class="pv-fields"><span class="pv-k">' + esc(f.k) + ": </span><span class=\"pv-v\">" + esc(f.v) + "</span></div>";
    });
    if (card.body && card.body.trim()) h += '<div class="md-body">' + mdRender(card.body) + "</div>";
    h += "</div>";
    return h;
  }

  function renderDocHTML(doc) {
    var tags = (doc.tags || []).map(function (t) { return "#" + esc(t); }).join(" ");
    return (
      '<div class="pv-card">' +
      '<div class="pv-card-head"><span class="pv-id">' + esc(doc.id || "?") + "</span>" +
      '<span class="pv-cat">' + esc(doc.category || "其他") + "</span></div>" +
      '<div class="pv-title">' + esc(doc.title || "(未命名)") + "</div>" +
      '<div class="pv-meta">作者: ' + esc(doc.author || "佚名") + " · " + esc(doc.date || "") + (tags ? " · " + tags : "") + "</div>" +
      '<div class="md-body">' + mdRender(doc.body) + "</div>" +
      "</div>"
    );
  }

  function togglePreview() {
    var panel = $("#preview-panel");
    var isDoc = mode === "docs";
    if (previewOn) {
      previewOn = false;
      panel.classList.add("hidden");
      $("#form-" + (isDoc ? "doc" : "archive")).classList.remove("hidden");
      $("#bar-refresh").textContent = "预览";
      return;
    }
    var html = isDoc ? renderDocHTML(collectDoc()) : renderCardHTML(collectArchive());
    panel.innerHTML = '<div class="pv-tip mono dim">—— 预览 ——</div>' + html;
    panel.classList.remove("hidden");
    $("#form-" + (isDoc ? "doc" : "archive")).classList.add("hidden");
    $("#bar-refresh").textContent = "✎ 编辑";
    previewOn = true;
    window.scrollTo(0, 0);
  }

  /* ================= 保存 / 删除 / 备份 ================= */

  function buildFileName() {
    var id = window.GLPage.sanitize(mode === "archives" ? $("#f-id").value : $("#d-id").value);
    return (id || "untitled") + (mode === "archives" ? ".json" : ".md");
  }

  function buildContent() {
    if (mode === "archives") return JSON.stringify(collectArchive(), null, 2) + "\n";
    var d = collectDoc();
    var meta = {
      id: d.id, title: d.title, category: d.category,
      tags: (d.tags || []).join(", "), author: d.author, date: d.date
    };
    return buildFrontMatter(meta) + d.body.replace(/^\n+/, "");
  }

  function buildCommitMsg(action) {
    var id = mode === "archives" ? $("#f-id").value.trim() : $("#d-id").value.trim();
    var title = mode === "archives" ? $("#f-title").value.trim() : $("#d-title").value.trim();
    return "feat(gl-universe): " + action + " " + (id || "untitled") + (title ? " · " + title : "") + " by " + (auth ? auth.u : "?");
  }

  /* 生成并提交独立页面 w/<slug>.html; 返回最终 slug(可能因冲突追加了序号) */
  function publishPage(meta, contentHtml, isNew, oldSlug, forcedSlug) {
    var slug = forcedSlug || slugOf(meta);
    var path = wDir() + "/" + slug + ".html";
    var html = window.GLPage.buildPageHTML(meta, contentHtml, { siteName: siteConfig.site.name });
    var msg = "feat(gl-universe): 生成页面 " + slug + " by " + (auth ? auth.u : "?");
    return putFile(path, html, null, msg).then(function () {
      /* 标题改动时清理旧页面(用保存前快照的旧 slug, 而不是全局变量) */
      if (!isNew && oldSlug && oldSlug !== slug) {
        return listDir(wDir()).then(function (arr) {
          var old = null;
          if (Array.isArray(arr)) arr.forEach(function (f) {
            if (f.name === oldSlug + ".html") old = f;
          });
          if (old) return delFile(old.path, old.sha, "chore(gl-universe): 页面改名 " + oldSlug + " → " + slug);
        }).catch(function () { /* 忽略清理失败 */ });
      }
    }).then(function () { return slug; });
  }

  /* w/index.html 为动态索引(windex.js 运行时从 GitHub API 拉取),
     不再执行静态重建 - 避免覆盖丢失 CSP/版本参数与动态渲染 */
  function rebuildIndex() {
    return Promise.resolve([]);
  }

  function indexPageHTML(lis) {
    return '<!DOCTYPE html>\n' +
      '<html lang="zh-CN">\n<head>\n<meta charset="UTF-8">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">\n' +
      '<meta name="theme-color" content="#010402">\n' +
      '<title>页面索引 · ' + esc(siteConfig.site.name) + "</title>\n" +
      '<link rel="stylesheet" href="../css/style.css">\n' +
      '<style>\n' +
      ".ix{max-width:760px;margin:0 auto;padding:24px 14px;}\n" +
      ".ix h1{font-size:18px;color:var(--fg-bright);margin-bottom:14px;}\n" +
      ".ix ul{list-style:none;}\n" +
      ".ix li{border-bottom:1px dotted var(--line-dim);padding:10px 2px;}\n" +
      ".ix a{color:var(--fg-bright);font-size:15px;text-decoration:none;}\n" +
      ".ix-meta{color:var(--fg-dim);font-size:12px;margin-left:8px;}\n" +
      ".ix-foot{text-align:center;color:var(--fg-dim);font-size:12px;margin-top:20px;}\n" +
      ".ix-foot a{color:var(--fg-bright);}\n" +
      "</style>\n</head>\n<body>\n" +
      '<div class="ix mono">\n' +
      "<h1>$ ls 页面/</h1>\n" +
      (lis ? "<ul>\n" + lis + "\n</ul>" : '<p class="ix-foot">暂无页面</p>') +
      '<div class="ix-foot"><a href="../archive.html">← 档案库</a> · <a href="../index.html">R.O.R 终端</a></div>\n' +
      "</div>\n</body>\n</html>";
  }

  function showSaveBanner(slug) {
    var banner = $("#save-banner");
    var url = "../" + pageURL(slug);
    banner.innerHTML =
      '<button type="button" class="close-x" aria-label="关闭">×</button>' +
      "[ok] 已保存并生成独立页面<br>" +
      '<a href="' + url + '" target="_blank" rel="noopener">打开页面 → ' + esc(pageURL(slug)) + "</a>" +
      "<br><span class=\"dim\">完整网址: " + esc((GL.config && GL.config.siteUrl || "") + pageURL(slug)) + "</span>";
    banner.classList.remove("hidden");
  }

  var saving = false;
  function setSaving(on) {
    saving = on;
    var b = $("#bar-new");
    if (!b) return;
    b.disabled = on;
    if (on) b.textContent = "保存中…";
    else b.textContent = $("#view-edit").classList.contains("hidden") ? "[+] 新建" : "保存";
  }

  function doSave() {
    if (saving) return;
    if (!canWrite()) { toast("账号待审核，暂不能创作", true); return; }
    if (editing && !isAdmin() && editing.authorU && editing.authorU !== (auth && auth.u)) {
      toast("只能修改自己的内容", true);
      return;
    }
    var meta = mode === "archives" ? collectArchive() : collectDoc();
    /* 保存前校验: 编号/标题必填, 标题限长, 正文限长预警 */
    if (!meta.title) { toast("请先填写标题（用于生成页面网址）", true); return; }
    if (meta.title.length > 80) { toast("标题过长（最多 80 字）", true); return; }
    if (!meta.id) { toast("请先填写编号 ID（用于文件名与档案定位）", true); return; }
    var bodyLen = (meta.body || "").length;
    if (bodyLen > 40000) {
      modal("内容过长", "正文约 " + Math.round(bodyLen / 1024) + "KB，超过建议上限 40KB，继续保存可能因传输体积失败。建议拆分或精简。", "继续保存", function () {
        doSaveGo(meta);
      }, true);
      return;
    }
    doSaveGo(meta);
  }

  function doSaveGo(meta) {
    var fname = buildFileName();
    var path = currentDir() + "/" + fname;
    var content = buildContent();
    var isNew = !editing;
    var slug = slugOf(meta);
    var msg = buildCommitMsg(isNew ? "新增档案" : "更新档案");
    /* 改名清理旧页面依赖保存前的旧 slug: 在清空 editing 之前快照 */
    var oldSlug = editing ? editingOldSlug : null;

    setSaving(true);
    /* slug 冲突检测: 新页面避免覆盖他人页面; 编辑改标题撞了他人标题时追加序号 */
    listDir(wDir()).catch(function () { return []; }).then(function (arr) {
      var files = Array.isArray(arr) ? arr : [];
      var exists = files.some(function (f) { return f.type === "file" && f.name === slug + ".html"; });
      if (exists) {
        var isOwn = !isNew && oldSlug === slug; /* 改回原名 = 自己的页面, 覆盖即可 */
        if (!isOwn) {
          if (!isNew) toast("页面网址与现有页面冲突，已自动追加序号", true);
          slug = uniqueSlug(slug, files);
        }
      }
      return putFile(path, content, editing ? editing.sha : null, msg);
    }).then(function () {
      editing = null;
      editingOldSlug = null;
      return publishPage(meta, mode === "archives" ? renderCardHTML(meta) : renderDocHTML(meta), isNew, oldSlug, slug);
    }).then(function (finalSlug) {
      return rebuildIndex().catch(function () { /* 索引失败不阻塞 */ }).then(function () { return finalSlug; });
    }).then(function (finalSlug) {
      toast("已保存");
      clearCurrentDraft();
      draftDirty = false;
      bustContentCaches(); /* 内容已变: 清跨页缓存 */
      showSaveBanner(finalSlug);
      showView("list");
      loadList(false);
    }).catch(function (e) {
      var m = e && e.message ? String(e.message) : String(e || "");
      var hint = writeErrorHint(e);
      if (hint) {
        modal("保存失败", esc(m) + "<br>" + esc(hint), "知道了", null, false);
        return;
      }
      toast("保存失败: " + m, true);
    }).then(function () {
      setSaving(false);
    });
  }

  function uniqueSlug(base, files) {
    var n = 2;
    while (files.some(function (f) { return f.name === base + "-" + n + ".html"; })) n++;
    return base + "-" + n;
  }

  function doDelete(it) {
    if (!isAdmin() && it.authorU && it.authorU !== (auth && auth.u)) {
      toast("只能删除自己的内容", true);
      return;
    }
    modal("确认删除", "确定要删除 <b>" + esc(it.name) + "</b> 及其独立页面吗？\n此操作无法撤销。", "删除", function () {
      /* 独立页文件名来自标题(slugOf), 而条目文件名是编号: 先读内容算出 slug */
      getFile(it.path).then(function (data) {
        var raw = b64Decode(data.content || "");
        var meta = null;
        if (/\.md$/i.test(it.name)) {
          var fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
          if (fm) {
            meta = {};
            fm[1].split(/\r?\n/).forEach(function (l) {
              var i = l.indexOf(":");
              if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim();
            });
          }
        } else {
          try { meta = JSON.parse(raw); } catch (e) { meta = null; }
        }
        var slug = slugOf(meta || {});
        return delFile(it.path, it.sha, "chore(gl-universe): 删除档案 " + it.name + " by " + (auth ? auth.u : "?")).then(function () {
          return listDir(wDir()).catch(function () { return []; }).then(function (arr) {
            var wp = null;
            if (Array.isArray(arr)) arr.forEach(function (f) { if (f.name === slug + ".html") wp = f; });
            if (wp) return delFile(wp.path, wp.sha, "chore(gl-universe): 删除页面 " + slug + ".html");
          });
        });
      }).then(function () {
        return rebuildIndex().catch(function () {});
      }).then(function () {
        resetSelection();
        bustContentCaches();
        toast("已删除");
        return loadList(false);
      }).catch(function (e) {
        toast("删除失败: " + ((e && e.message) || e), true);
        return loadList(false); /* 失败也刷新, 让列表与仓库保持一致 */
      });
    }, true);
  }

  function download(name, content) {
    try {
      var blob = new Blob([content], { type: "text/plain;charset=utf-8" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
      toast("已下载备份: " + name);
    } catch (e) {
      toast("下载失败: " + (e.message || e), true);
    }
  }

  function backupCurrent() {
    if (!editing) {
      download(buildFileName(), buildContent());
      return;
    }
    getFile(editing.path).then(function (data) {
      download(editing.name, b64Decode(data.content || ""));
    }).catch(function (e) {
      toast("读取失败: " + (e.message || e), true);
    });
  }

  /* ================= 管理后台 ================= */

  function renderAdmin() {
    renderPending();
    renderUsers();
    fillConfigForm();
  }

  function renderPending() {
    var box = $("#admin-pending");
    var pend = users.filter(function (x) { return x.role === "pending"; });
    box.innerHTML = "";
    $("#admin-pending-empty").classList.toggle("hidden", pend.length > 0);
    pend.forEach(function (u2) {
      var el = document.createElement("div");
      el.className = "admin-user";
      el.innerHTML =
        '<div class="au-main"><span class="au-name">' + esc(u2.u) + "</span>" +
        '<span class="au-role pending">待审核</span></div>' +
        '<div class="au-meta">昵称: ' + esc(u2.display) + " · 注册于 " + esc(u2.joined) + "</div>" +
        '<div class="au-ops">' +
        '<button type="button" data-op="ok" data-u="' + esc(u2.u) + '" class="au-ok">批准</button>' +
        '<button type="button" data-op="rej" data-u="' + esc(u2.u) + '" class="au-del">拒绝</button>' +
        "</div>";
      box.appendChild(el);
    });
  }

  function renderUsers() {
    var box = $("#admin-users");
    box.innerHTML = "";
    var anyFounder = users.some(function (x) { return normRole(x.role) === "founder"; });
    users.forEach(function (u2) {
      if (u2.role === "pending") return;
      var isF = normRole(u2.role) === "founder";
      var canTouch = !isF || isFounder();
      var isSelf = u2.u === (auth && auth.u);
      var el = document.createElement("div");
      el.className = "admin-user";
      var ops = canTouch
        ? '<select data-op="role" data-u="' + esc(u2.u) + '"' + (isSelf ? ' disabled title="不能修改自己的角色"' : "") + ">" + roleOptionsHtml(u2.role, isFounder() || !anyFounder) + "</select>" +
          '<button type="button" data-op="pw" data-u="' + esc(u2.u) + '">重置密码</button>' +
          '<button type="button" data-op="del" data-u="' + esc(u2.u) + '" class="au-del"' + (isSelf ? ' disabled title="不能删除当前登录的账号"' : "") + ">删除</button>"
        : '<span class="au-role founder">站长</span>';
      var avSrc = avatarSrc(u2.avatar);
      el.innerHTML =
        '<div class="au-main">' +
        (avSrc ? '<img class="au-av" src="' + esc(avSrc) + '" alt="">' : "") +
        '<span class="au-name">' + esc(u2.display || u2.u) + "</span>" +
        '<span class="au-meta"> @' + esc(u2.u) + "</span>" +
        '<span class="au-role ' + esc(normRole(u2.role)) + '">' + esc(roleLabel(u2.role)) + "</span></div>" +
        '<div class="au-meta">' + esc(u2.bio || "") + " · 加入于 " + esc(u2.joined) +
        (u2.email ? " · 邮箱: " + esc(u2.email) + (u2.emailVerified ? " ✓" : "（未验证）") : "") + "</div>" +
        '<div class="au-ops">' + ops + "</div>";
      box.appendChild(el);
    });
  }

  function roleOptionsHtml(cur, allowFounder) {
    var c = normRole(cur || "member");
    var opts = [["member", "成员"], ["admin", "管理员"]];
    if (allowFounder) opts.push(["founder", "站长"]);
    return opts.map(function (p) {
      return '<option value="' + p[0] + '"' + (p[0] === c ? " selected" : "") + ">" + p[1] + "</option>";
    }).join("");
  }

  function adminOp(e) {
    var el = e.target.closest ? e.target.closest("[data-op]") : null;
    if (!el) return;
    var u2 = el.dataset.u;
    var op = el.dataset.op;
    if (SERVER_MODE) {
      var okCb = function (txt) { toast(txt); return loadUsers().then(function () { renderAdmin(); }); };
      var failCb = function (e2) { toast("操作失败: " + (e2.message || e2), true); };
      if (op === "role") {
        if (u2 === (auth && auth.u)) { toast("不能修改自己的角色", true); renderAdmin(); return; }
        var target = null;
        users.forEach(function (x) { if (x.u === u2) target = x; });
        var want = normRole(String(el.value || ""));
        if (target && normRole(target.role) === "founder" && want !== "founder" &&
            users.filter(function (x) { return normRole(x.role) === "founder"; }).length <= 1) {
          toast("不能撤销最后一位站长", true);
          renderAdmin();
          return;
        }
        /* 改角色是敏感操作: 二次确认, 取消时把下拉恢复原状 */
        modal("修改角色", "将 <b>" + esc(u2) + "</b> 的角色改为 <b>" + esc(roleLabel(el.value)) + "</b>？", "确认", function () {
          serverUserOp({ action: "role", u: u2, role: el.value }).then(function () { return okCb("已更新 " + u2); }).catch(failCb);
        }, false, false, "password", function () {
          renderAdmin();
        });
      } else if (op === "ok") {
        serverUserOp({ action: "approve", u: u2 }).then(function () { return okCb("已批准 " + u2); }).catch(failCb);
      } else if (op === "rej") {
        modal("拒绝注册", "确定拒绝 <b>" + esc(u2) + "</b> 的注册申请并删除记录？", "拒绝", function () {
          serverUserOp({ action: "reject", u: u2 }).then(function () { return okCb("已拒绝"); }).catch(failCb);
        }, true);
      } else if (op === "pw") {
        modal("重置密码", "为 <b>" + esc(u2) + "</b> 设置新密码（至少 6 位）:", "重置", function (pw) {
          if (!pw || pw.length < 6) { toast("密码至少 6 位", true); return; }
          serverUserOp({ action: "password", u: u2, pass: pw }).then(function () { return okCb("密码已重置"); }).catch(failCb);
        }, true, true);
      } else if (op === "del") {
        if (u2 === (auth && auth.u)) { toast("不能删除当前登录的账号", true); return; }
        modal("删除用户", "确定删除用户 <b>" + esc(u2) + "</b>？其页面将保留（作者署名不变）。", "删除", function () {
          serverUserOp({ action: "delete", u: u2 }).then(function () { return okCb("已删除"); }).catch(failCb);
        }, true);
      }
      return;
    }
    if (op === "ok") {
      updateUsers(function (arr) {
        arr.forEach(function (x) { if (x.u === u2) x.role = "author"; });
      }, "chore(gl-universe): 批准注册 " + u2 + " by " + auth.u).then(function () {
        users.forEach(function (x) { if (x.u === u2) x.role = "author"; });
        toast("已批准 " + u2);
        renderAdmin();
      }).catch(function (e2) { toast("操作失败: " + (e2.message || e2), true); });
    } else if (op === "rej") {
      modal("拒绝注册", "确定拒绝 <b>" + esc(u2) + "</b> 的注册申请并删除记录？", "拒绝", function () {
        updateUsers(function (arr) {
          for (var i = arr.length - 1; i >= 0; i--) if (arr[i].u === u2) arr.splice(i, 1);
        }, "chore(gl-universe): 拒绝注册 " + u2 + " by " + auth.u).then(function () {
          users = users.filter(function (x) { return x.u !== u2; });
          toast("已拒绝");
          renderAdmin();
        }).catch(function (e2) { toast("操作失败: " + (e2.message || e2), true); });
      }, true);
    } else if (op === "role") {
      if (u2 === (auth && auth.u)) { toast("不能修改自己的角色", true); renderAdmin(); return; }
      var role = el.value;
      modal("修改角色", "将 <b>" + esc(u2) + "</b> 的角色改为 <b>" + esc(roleLabel(role)) + "</b>？", "确认", function () {
        updateUsers(function (arr) {
          arr.forEach(function (x) { if (x.u === u2) x.role = role; });
        }, "chore(gl-universe): 修改权限 " + u2 + " → " + role + " by " + auth.u).then(function () {
          users.forEach(function (x) { if (x.u === u2) x.role = role; });
          toast("已更新 " + u2);
          renderAdmin();
        }).catch(function (e2) { toast("操作失败: " + (e2.message || e2), true); });
      }, false, false, "password", function () { renderAdmin(); });
    } else if (op === "pw") {
      modal("重置密码", "为 <b>" + esc(u2) + "</b> 设置新密码（至少 6 位）:", "重置", function (pw) {
        if (!pw || pw.length < 6) { toast("密码至少 6 位", true); return; }
        var salt = makeSalt();
        updateUsers(function (arr) {
          arr.forEach(function (x) { if (x.u === u2) { x.salt = salt; x.hash = hashPw(salt, pw); } });
        }, "chore(gl-universe): 重置密码 " + u2 + " by " + auth.u).then(function () {
          toast("密码已重置");
          renderAdmin();
        }).catch(function (e2) { toast("操作失败: " + (e2.message || e2), true); });
      }, true, true);
    } else if (op === "del") {
      if (u2 === (auth && auth.u)) { toast("不能删除当前登录的账号", true); return; }
      modal("删除用户", "确定删除用户 <b>" + esc(u2) + "</b>？其页面将保留（作者署名不变）。", "删除", function () {
        updateUsers(function (arr) {
          for (var i = arr.length - 1; i >= 0; i--) if (arr[i].u === u2) arr.splice(i, 1);
        }, "chore(gl-universe): 删除用户 " + u2 + " by " + auth.u).then(function () {
          users = users.filter(function (x) { return x.u !== u2; });
          toast("已删除");
          renderAdmin();
        }).catch(function (e2) { toast("操作失败: " + (e2.message || e2), true); });
      }, true);
    }
  }

  /* ---------------- 系统配置 ---------------- */

  function updatePassStatus() {
    var el = $("#c-pass-status");
    if (!el) return;
    var p = getPass();
    el.textContent = p ? "本机已缓存写作口令（" + p.length + " 个字符）· 其他设备要输入完全相同的口令" : "本机未缓存写作口令";
  }

  function fillConfigForm() {
    $("#c-name").value = siteConfig.site.name;
    $("#c-reg").checked = !!siteConfig.site.allowRegister;
    if ($("#c-lux")) $("#c-lux").checked = siteConfig.site.lux !== false;
    /* 服务端模式下, 令牌/写作口令/仓库/路径均不再需要, 隐藏对应输入组 */
    ["#c-token", "#c-pass", "#c-repo", "#c-path"].forEach(function (sel) {
      var el = $(sel);
      if (!el) return;
      var fg = el.closest(".fgroup");
      if (fg) fg.classList.toggle("hidden", SERVER_MODE);
    });
    $("#c-token").value = "";
    $("#c-token").placeholder = siteConfig.tokenEnc ? "已加密保存（留空=不修改；填入新令牌=更换）" : "github_pat_... 或 ghp_...";
    $("#c-pass").value = getPass() || "";
    $("#c-key").value = siteConfig.setupKey;
    $("#c-repo").value = cfg.repo;
    $("#c-path").value = cfg.path;
    updatePassStatus();
  }

  /* 把写入失败的原因翻译成可执行的下一步(尤其 Bad credentials = 令牌失效) */
  function writeErrorHint(e) {
    var m = e && e.message ? String(e.message) : String(e || "");
    var st = e && e.status;
    if (st === 401 || /Bad credentials|令牌无效/i.test(m)) {
      return "\n> 写入令牌已失效（GitHub 返回 Bad credentials：令牌过期或被吊销）。\n> 修复：GitHub → Settings → Developer settings → Personal access tokens 生成新令牌（经典令牌勾选 repo + workflow；Fine-grained 勾选本站仓库 + Contents/Actions 读写）→ 到 管理后台 → 系统配置 粘贴到「写入令牌」栏、填写作口令 → 点【验证令牌与口令】→ 保存配置。";
    }
    if (st === 403 || /Resource not accessible|权限不足|not accessible/i.test(m)) {
      return "\n> 令牌权限不足：需 Contents: Read and write 与 Actions: Read and write（经典令牌勾 repo + workflow）。";
    }
    if (/发布超时|Failed to fetch|network|timeout|超时/i.test(m)) {
      return "\n> 网络问题：该设备连不上 api.github.com 或等不到工作流结果，换网络/代理后重试。";
    }
    if (/发布失败/.test(m)) {
      return "\n> 工作流失败：去 GitHub Actions 看日志，常见原因是 GL_DEPLOY_TOKEN secret 未配置或已失效。";
    }
    return "";
  }

  var cfgSaving = false;
  function saveConfig() {
    var res = $("#c-result");
    if (cfgSaving) { toast("配置正在保存，请稍候", true); return; }
    if (SERVER_MODE) {
      var siteObj = {
        name: $("#c-name").value.trim() || "GL 层群宇宙",
        allowRegister: $("#c-reg").checked,
        lux: $("#c-lux").checked
      };
      cfgSaving = true;
      var cbtn = $("#c-save");
      if (cbtn) { cbtn.disabled = true; cbtn.textContent = "保存中…"; }
      apiFetch("/config", { method: "PUT", body: JSON.stringify({ site: siteObj, setupKey: $("#c-key").value.trim() }) }).then(function () {
        siteConfig.site = siteObj;
        siteConfig.setupKey = $("#c-key").value.trim();
        applyLux();
        res.className = "s-result ok";
        res.textContent = "> 配置已保存";
        toast("配置已保存");
      }).catch(function (e) {
        res.className = "s-result err";
        res.textContent = "> 保存失败: " + (e && e.message ? e.message : e);
      }).then(function () {
        cfgSaving = false;
        if (cbtn) { cbtn.disabled = false; cbtn.textContent = "保存配置"; }
      });
      return;
    }
    siteConfig.site.name = $("#c-name").value.trim() || "GL 层群宇宙";
    siteConfig.site.allowRegister = $("#c-reg").checked;
    siteConfig.site.lux = $("#c-lux").checked;
    var newToken = $("#c-token").value.trim();    var pass = normPass($("#c-pass").value);
    if (newToken && !pass) pass = normPass(getPass() || "");
    if (newToken && !pass) {
      res.className = "s-result err";
      res.textContent = "> 请输入写作口令（用于加密令牌）。";
      return;
    }

    /* 统一在此提交配置（口令处理完成后调用） */
    var doWrite = function () {
      if (cfgSaving) return;
      cfgSaving = true;
      var cbtn2 = $("#c-save");
      if (cbtn2) { cbtn2.disabled = true; cbtn2.textContent = "保存中…"; }
      siteConfig.setupKey = $("#c-key").value.trim();
      cfg.repo = cleanStr($("#c-repo").value) || DEFAULTS.repo;
      cfg.path = (cleanStr($("#c-path").value) || DEFAULTS.path).replace(/\/+$/, "");
      saveMeta();
      var configJson = JSON.stringify({
        version: 1,
        site: siteConfig.site,
        setupKey: siteConfig.setupKey,
        token: siteConfig.token,
        tokenEnc: siteConfig.tokenEnc
      }, null, 2);
      putFile(cfg.path + "/" + CONFIG_FILE, configJson, null, "chore(gl-universe): 更新站点配置 by " + auth.u).then(function () {
        res.className = "s-result ok";
        res.textContent = "> 配置已保存并提交到 GitHub";
        toast("配置已保存");
        updatePassStatus();
      }).catch(function (e) {
        var m = e && e.message ? String(e.message) : String(e || "");
        res.className = "s-result err";
        res.textContent = "> 保存失败: " + m + writeErrorHint(e);
        toast("配置保存失败", true);
      }).then(function () {
        cfgSaving = false;
        if (cbtn2) { cbtn2.disabled = false; cbtn2.textContent = "保存配置"; }
      });
    };

    if (newToken) {
      /* 换了新令牌: 直接用新口令加密 */
      siteConfig.tokenEnc = encryptToken(newToken, pass);
      siteConfig.token = "";
      cfg.token = newToken;
      setPass(pass);
      doWrite();
      return;
    }

    if (pass) {
      /* 仅更新写作口令: 必须先能解开现有令牌, 否则静默不生效(曾导致作者拿到错误口令) */
      var hit = tryUnlock(siteConfig.tokenEnc, pass);
      if (hit) {
        /* 栏内口令与当前令牌匹配: 原样重加密(结果不变, 无副作用) */
        siteConfig.tokenEnc = encryptToken(hit.token, hit.pass);
        cfg.token = hit.token;
        setPass(hit.pass);
        doWrite();
        return;
      }
      if (cfg.token && isValidToken(cfg.token)) {
        /* 本会话已解锁令牌: 用新口令重新加密 */
        siteConfig.tokenEnc = encryptToken(cfg.token, pass);
        setPass(pass);
        doWrite();
        return;
      }
      /* 会话未解锁且新口令解不开现有令牌: 必须索取当前口令 */
      modal("当前写作口令", "修改写作口令需要用【当前】口令解锁令牌（与作者保存内容时使用的口令相同）。请输入当前口令：", "确定", function (old) {
        var h0 = old ? tryUnlock(siteConfig.tokenEnc, old) : null;
        if (!h0) {
          res.className = "s-result err";
          res.textContent = "> 当前口令不正确，未修改写作口令。若已忘记口令，请在 GitHub 重新生成令牌，再在「写入令牌」栏填入新令牌并连同新口令一起保存。";
          return;
        }
        siteConfig.tokenEnc = encryptToken(h0.token, pass);
        cfg.token = h0.token;
        setPass(pass);
        res.className = "s-result";
        res.textContent = "> 写作口令已更新，正在提交配置 ...";
        doWrite();
      }, false, true, "text");
      return;
    }

    /* 未动口令: 直接保存其余配置 */
    doWrite();
  }

  /* 管理员自助诊断: 验证「写作口令 + 写入令牌」能否真正完成一次写入（空提交, 不改动任何文件） */
  function verifyTokenAndPass() {
    var res = $("#c-result");
    if (SERVER_MODE) {
      apiFetch("/health").then(function (j) {
        res.className = "s-result ok";
        res.textContent = "> 后端连接正常（" + (j.site || "GL 层群宇宙") + "，共 " + (j.pages || 0) + " 个页面）\n> 提示：服务端模式下写作权限由账号密码控制，不再需要写作口令。";
      }).catch(function (e) {
        res.className = "s-result err";
        res.textContent = "> 后端连接失败: " + (e && e.message ? e.message : e);
      });
      return;
    }
    var lines = [];    var aborted = false;
    function show(kind) {
      res.className = "s-result" + (kind === "err" ? " err" : kind === "ok" ? " ok" : "");
      res.textContent = lines.join("\n");
    }
    function stop(msg, tips) {
      lines.push("[x] " + msg);
      if (tips) lines.push("→ " + tips);
      show("err");
      aborted = true;
    }
    var pass = normPass($("#c-pass").value);
    var tok = $("#c-token").value.trim();
    if (tok) {
      lines.push("· 用输入框里的新令牌验证");
    } else if (siteConfig.tokenEnc) {
      var hit = tryUnlock(siteConfig.tokenEnc, pass);
      if (!hit) {
        stop("写作口令错误：本机输入的口令解不开云端加密令牌", "把站长本机能用的口令原样复制过来（半角、无首尾空格）；或直接填入新令牌再验证");
        return;
      }
      tok = hit.token;
      lines.push("[ok] 写作口令正确（已解锁云端令牌）");
    } else {
      stop("站点还没有配置写入令牌", "请先填入 GitHub 令牌再验证");
      return;
    }
    lines.push("… 正在检查令牌与仓库权限");
    show();
    var H = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" };
    function authGet(url) { return safeFetch(url, { headers: H }); }

    authGet("https://api.github.com/repos/" + cfg.repo).then(function (r) {
      if (r.status === 401) { stop("令牌无效：GitHub 不认识这个令牌（过期 / 吊销 / 粘贴不完整）", "GitHub → Settings → Developer settings → Personal access tokens 重新生成，勾选 repo 与 workflow"); return null; }
      if (r.status === 403) { stop("令牌无权访问仓库 " + cfg.repo + "（Resource not accessible）", "fine-grained 令牌要在 Repository access 里勾选 " + cfg.repo + "，并给 Contents、Actions 读写权限"); return null; }
      if (!r.ok) { stop("无法访问仓库 " + cfg.repo + "（HTTP " + r.status + "）", "检查「仓库」栏是否填错"); return null; }
      lines.push("[ok] 令牌有效，可访问仓库 " + cfg.repo);
      show();
      return authGet("https://api.github.com/repos/" + cfg.repo + "/contents/" + encPath(cfg.path));
    }).then(function (r) {
      if (aborted || r === null) return null;
      if (r.ok) lines.push("[ok] 令牌可读取 content 目录（Contents 权限正常）");
      else if (r.status === 404) lines.push("△ content 目录读取返回 404（目录还不存在时属正常）");
      else { stop("令牌读不到 content 目录（HTTP " + r.status + "）", "令牌缺少 Contents 权限"); return null; }
      lines.push("… 正在真实触发一次发布工作流（空提交，不会改动文件）");
      show();
      return dispatchPayload(tok, { files: [], dels: [], message: "chore(gl-universe): 写入令牌自检 by " + auth.u }).then(function () {
        return waitForRun(90000);
      });
    }).then(function () {
      if (aborted) return;
      lines.push("[ok] 发布工作流运行成功：令牌 → 工作流 → 提交 全链路可用");
      lines.push("→ 勾选「显示明文」核对口令，再用【复制口令】发给作者");
      show("ok");
    }).catch(function (e) {
      if (aborted || !e) return;
      if (e.status === 401 || e.status === 403 || e.status === 404) {
        stop("无法触发发布工作流（HTTP " + e.status + "）", "令牌缺少 Actions: Read and write，或 publish.yml 不在默认分支");
      } else if (/发布超时/.test(e.message || "")) {
        lines.push("△ 工作流 90 秒内未完成（网络慢或 GitHub 繁忙），稍后再点一次验证");
        show();
      } else {
        stop(e.message || String(e));
      }
    });
  }

  function clearLocalCache() {
    clearPass();
    clearSession();
    cfg.token = "";
    if ($("#c-pass")) $("#c-pass").value = "";
    if ($("#c-token")) $("#c-token").value = "";
    updatePassStatus();
    $("#c-result").className = "s-result ok";
    $("#c-result").textContent = "> 已清除本机缓存的口令与登录状态。刷新页面后需重新登录，本设备需要重新输入写作口令。";
    toast("本机缓存已清除");
  }

  /* ---------------- 我的资料 ---------------- */

  var pendingAvatar = null;    /* 待保存的新头像 dataURL; null = 未改动 */
  var avatarRemove = false;    /* 用户点了「移除」 */
  var avatarTextDirty = false; /* 用户改过文字头像输入框 */

  /* 把用户选择的图片裁剪成正方形并压缩为 dataURL（160×160，通常 5–40KB） */
  function compressAvatar(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//i.test(file.type || "")) { reject(new Error("请选择图片文件")); return; }
      if (file.size > 10 * 1024 * 1024) { reject(new Error("图片不能超过 10MB")); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      var finish = function (err, data) {
        URL.revokeObjectURL(url);
        if (err) reject(err); else resolve(data);
      };
      img.onload = function () {
        try {
          var size = 160;
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          if (!w || !h) { finish(new Error("无法读取图片尺寸")); return; }
          var side = Math.min(w, h);
          var sx = (w - side) / 2, sy = (h - side) / 2;
          var cv = document.createElement("canvas");
          cv.width = size; cv.height = size;
          var ctx = cv.getContext("2d");
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          var out = "";
          try { out = cv.toDataURL("image/webp", 0.85); } catch (e) { out = ""; }
          if (!/^data:image\/webp/i.test(out)) out = cv.toDataURL("image/jpeg", 0.85);
          if (out.length > 512 * 1024) { finish(new Error("压缩后仍过大，请换一张图片")); return; }
          finish(null, out);
        } catch (e) { finish(e); }
      };
      img.onerror = function () { finish(new Error("图片读取失败")); };
      img.src = url;
    });
  }

  function renderAvatarPreview() {
    var box = $("#p-avatar-preview");
    if (!box) return;
    var src = "";
    if (pendingAvatar) src = pendingAvatar;
    else if (!avatarRemove && auth) src = avatarSrc(auth.avatar);
    if (src) {
      box.innerHTML = '<img src="' + esc(src) + '" alt="头像预览">';
      return;
    }
    var txt = "";
    if (!avatarRemove && auth) {
      var cur = auth.avatar || "";
      txt = !avatarIsImage(cur) && cur ? cur : String(auth.display || auth.u || "?").slice(0, 1);
    }
    box.innerHTML = '<span class="avatar-txt">' + esc(txt || "?") + '</span>';
  }

  function fillProfile() {
    if (pendingAvatar || avatarRemove) {
      /* 防误丢: 有未保存的头像改动时先确认 */
      modal("未保存的头像", "资料页还有未保存的头像改动（新头像预览 / 移除标记）。确定丢弃并重新加载？", "丢弃并重新加载", doFillProfile, true, false, "password", null);
      return;
    }
    doFillProfile();
  }
  function doFillProfile() {
    $("#p-u").value = auth.u;
    $("#p-d").value = auth.display || "";
    $("#p-bio").value = auth.bio || "";
    if ($("#p-avatar")) $("#p-avatar").value = avatarIsImage(auth.avatar) ? "" : (auth.avatar || "");
    pendingAvatar = null;
    avatarRemove = false;
    avatarTextDirty = false;
    var em = $("#p-email");
    if (em) em.value = (auth && auth.email) || "";
    renderAvatarPreview();
    refreshEmailStatus();
    /* 静态镜像(GitHub 模式)没有 /api 后端, 无法上传图片; 文字头像仍可用 */
    if ($("#p-avatar-upload")) $("#p-avatar-upload").classList.toggle("hidden", !SERVER_MODE);
    if ($("#p-avatar-clear")) $("#p-avatar-clear").textContent = SERVER_MODE ? "移除" : "清空文字头像";
  }

  function refreshEmailStatus() {
    var el = $("#p-email-status");
    if (!el) return;
    var em = (auth && auth.email) || "";
    if (em) el.textContent = "已绑定: " + em + (auth.emailVerified ? "（已验证，可用于找回密码）" : "（未验证）");
    else el.textContent = "未绑定（未绑定将无法通过邮箱找回密码，可联系站长重置）";
    var ub = $("#p-email-unbind");
    if (ub) ub.disabled = !em;
  }

  var profileSaving = false;
  function saveProfile() {
    if (profileSaving) return;
    var display = $("#p-d").value.trim();
    var bio = $("#p-bio").value.trim();
    var avatar = $("#p-avatar") ? $("#p-avatar").value.replace(/[<>&"']/g, "").trim() : "";
    var res = $("#p-result");
    if (!display) { res.className = "s-result err"; res.textContent = "> 昵称不能为空"; return; }
    if (SERVER_MODE) {
      var body = { display: display, bio: bio };
      if (pendingAvatar) body.avatarData = pendingAvatar;
      else if (avatarRemove) body.avatar = "";
      else if (avatarTextDirty) body.avatar = avatar;
      profileSaving = true;
      var pbtn = $("#p-save");
      if (pbtn) { pbtn.disabled = true; pbtn.textContent = "保存中…"; }
      apiFetch("/profile", { method: "PUT", body: JSON.stringify(body) }).then(function (j) {
        var av = typeof j.avatar === "string" ? j.avatar : "";
        auth.display = display;
        auth.bio = bio;
        auth.avatar = av;
        pendingAvatar = null;
        avatarRemove = false;
        avatarTextDirty = false;
        var mine = null;
        users.forEach(function (x) { if (x.u === auth.u) mine = x; });
        if (mine) { mine.display = display; mine.bio = bio; mine.avatar = av; }
        $("#user-chip").innerHTML = chipHTML(auth);
        renderAvatarPreview();
        res.className = "s-result ok";
        res.textContent = "> 资料已更新";
        toast("资料已更新");
      }).catch(function (e) {
        res.className = "s-result err";
        res.textContent = "> 保存失败: " + (e && e.message ? e.message : e) + "（你的修改仍保留在表单里，可重试）";
      }).then(function () {
        profileSaving = false;
        if (pbtn) { pbtn.disabled = false; pbtn.textContent = "保存"; }
      });
      return;
    }
    /* 静态镜像模式: 头像只支持文字(图片需 /api 后端), 变更后的文字头像写入 users.json */
    updateUsers(function (arr) {
      arr.forEach(function (x) {
        if (x.u !== auth.u) return;
        x.display = display;
        x.bio = bio;
        if (avatarRemove) x.avatar = "";
        else if (avatarTextDirty) x.avatar = avatar;
      });
    }, "chore(gl-universe): 更新资料 " + auth.u + " by " + auth.u).then(function () {
      auth.display = display;
      auth.bio = bio;
      auth.avatar = avatarRemove ? "" : (avatarTextDirty ? avatar : (auth.avatar || ""));
      pendingAvatar = null;
      avatarRemove = false;
      avatarTextDirty = false;
      users.forEach(function (x) { if (x.u === auth.u) { x.display = display; x.bio = bio; x.avatar = auth.avatar; } });
      $("#user-chip").innerHTML = chipHTML(auth);
      renderAvatarPreview();
      res.className = "s-result ok";
      res.textContent = "> 资料已更新";
      toast("资料已更新");
    }).catch(function (e) {
      var m = e && e.message ? String(e.message) : String(e || "");
      res.className = "s-result err";
      res.textContent = "> 保存失败: " + m + writeErrorHint(e);
    });
  }

  /* ================= 弹窗（支持输入） ================= */

  var modalCb = null;        /* 确认回调 */
  var modalCancelCb = null;  /* 取消/遮罩/Esc 回调(用于 reject 挂起的 Promise) */
  var modalPrevFocus = null; /* 打开弹窗前的焦点, 关闭后还原 */

  function modal(title, msgHtml, okLabel, onOk, danger, withInput, inputType, onCancel) {
    if (!$("#modal").classList.contains("hidden")) {
      /* 已有弹窗未关: 先取消旧的, 避免回调互相覆盖导致操作挂起 */
      var oldCancel = modalCancelCb;
      closeModal();
      if (oldCancel) oldCancel();
    }
    $("#modal-title").textContent = title;
    $("#modal-msg").innerHTML = msgHtml;
    $("#modal-ok").textContent = okLabel || "确认";
    $("#modal-ok").className = "btn" + (danger ? " btn-danger" : " btn-primary");
    var inp = $("#modal-input");
    /* 写作口令用明文输入框: 能看清输入内容, 也能躲开浏览器把登录密码自动填进来 */
    inp.type = inputType === "text" ? "text" : "password";
    inp.spellcheck = false;
    inp.setAttribute("autocapitalize", "off");
    inp.placeholder = withInput ? (inputType === "text" ? "粘贴或输入写作口令" : "输入新密码") : "";
    inp.classList.toggle("hidden", !withInput);
    if (withInput) inp.value = "";
    modalCb = onOk || null;
    modalCancelCb = onCancel || null;
    try { modalPrevFocus = document.activeElement; } catch (e) { modalPrevFocus = null; }
    $("#modal").classList.remove("hidden");
    if (withInput) {
      /* 双帧后聚焦, 软键盘能稳定弹出 */
      try {
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            try { inp.focus({ preventScroll: true }); } catch (e2) { inp.focus(); }
          });
        });
      } catch (e) { inp.focus(); }
    }
  }
  function closeModal() {
    $("#modal").classList.add("hidden");
    modalCb = null;
    modalCancelCb = null;
    if (modalPrevFocus && document.contains(modalPrevFocus)) {
      try { modalPrevFocus.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
    }
    modalPrevFocus = null;
  }
  function cancelModal() {
    var cb = modalCancelCb;
    closeModal();
    if (cb) cb();
  }

  /* ================= 事件绑定 ================= */

  /* 登录/注册页签 */
  function switchAuthTab(name) {
    $$(".auth-tab").forEach(function (t) { t.classList.toggle("active", t.dataset.auth === name); });
    $("#form-login").classList.toggle("hidden", name !== "login");
    $("#form-register").classList.toggle("hidden", name !== "register");
    var ff = $("#form-forgot");
    if (ff) ff.classList.add("hidden");
    clearAuthError();
  }
  $$(".auth-tab").forEach(function (tab) {
    tab.addEventListener("click", function () { switchAuthTab(tab.dataset.auth); });
  });

  $("#form-login").addEventListener("submit", function (e) {
    e.preventDefault();
    doLogin($("#a-u").value.trim().toLowerCase(), $("#a-p").value);
  });
  $("#form-register").addEventListener("submit", function (e) {
    e.preventDefault();
    var pw = $("#r-p").value;
    if (pw !== $("#r-p2").value) { authError("两次输入的密码不一致"); return; }
    doRegister($("#r-u").value.trim().toLowerCase(), $("#r-d").value.trim(), pw, $("#r-key").value.trim(), $("#r-pass").value);
  });
  $("#form-bootstrap").addEventListener("submit", function (e) {
    e.preventDefault();
    doBootstrap($("#b-key").value.trim(), $("#b-token").value.trim(), $("#b-u").value.trim().toLowerCase(), $("#b-d").value.trim(), $("#b-p").value);
  });

  /* ---- 忘记密码（邮箱验证码重置） ---- */
  function showForgot() {
    $("#form-login").classList.add("hidden");
    $("#form-register").classList.add("hidden");
    $("#form-forgot").classList.remove("hidden");
    $$(".auth-tab").forEach(function (t) { t.classList.remove("active"); });
    $("#fg-result").textContent = "";
    $("#fg-u").value = $("#a-u").value.trim();
    $("#fg-u").focus();
  }
  if ($("#a-forgot-link")) $("#a-forgot-link").addEventListener("click", showForgot);
  if ($("#fg-back")) $("#fg-back").addEventListener("click", function () { switchAuthTab("login"); });
  if ($("#fg-send")) $("#fg-send").addEventListener("click", function () {
    var res = $("#fg-result");
    var u = $("#fg-u").value.trim();
    var email = $("#fg-email").value.trim();
    if (!SERVER_MODE) { res.className = "s-result err"; res.textContent = "> 当前为静态镜像模式，不支持邮箱找回密码"; return; }
    if (!u || !email) { res.className = "s-result err"; res.textContent = "> 请填写用户名与绑定邮箱"; return; }
    var btn = this;
    btn.disabled = true;
    apiFetch("/password/forgot", { body: JSON.stringify({ u: u, email: email }) }).then(function (j) {
      res.className = "s-result ok";
      res.textContent = "> " + ((j && j.note) || "如果账号与邮箱匹配，重置验证码已发送");
      toast("已提交，请查收邮箱");
    }).catch(function (e) {
      res.className = "s-result err";
      res.textContent = "> " + ((e && e.message) || e);
      toast("发送失败", true);
    }).then(function () { btn.disabled = false; });
  });
  if ($("#form-forgot")) $("#form-forgot").addEventListener("submit", function (e) {
    e.preventDefault();
    var res = $("#fg-result");
    var u = $("#fg-u").value.trim();
    var code = $("#fg-code").value.trim();
    var pass = $("#fg-p").value;
    if (!SERVER_MODE) { res.className = "s-result err"; res.textContent = "> 当前为静态镜像模式，不支持邮箱找回密码"; return; }
    if (!u || !code || !pass) { res.className = "s-result err"; res.textContent = "> 请填写用户名 / 验证码 / 新密码"; return; }
    if (pass.length < 6) { res.className = "s-result err"; res.textContent = "> 新密码至少 6 位"; return; }
    var btn = $("#fg-reset");
    btn.disabled = true;
    apiFetch("/password/reset", { body: JSON.stringify({ u: u, code: code, pass: pass }) }).then(function (j) {
      toast("密码已重置，正在登录");
      setAuth({ u: j.u, display: j.display || j.u, role: j.role, avatar: j.avatar || "", email: j.email || "", emailVerified: !!j.emailVerified });
      loadUsers().then(function () { syncAuthAvatar(); if (isAdmin()) renderAdmin(); }).catch(function () { /* 忽略 */ });
    }).catch(function (e2) {
      btn.disabled = false;
      res.className = "s-result err";
      res.textContent = "> " + ((e2 && e2.message) || e2);
    });
  });

  /* 验证码刷新 */
  $("#captcha-img").addEventListener("click", loadCaptcha);
  $("#captcha-refresh").addEventListener("click", loadCaptcha);

  /* 列表页签 */
  $$(".tab").forEach(function (tab) {
    tab.addEventListener("click", function () {
      $$(".tab").forEach(function (t) { t.classList.remove("active"); });
      tab.classList.add("active");
      mode = tab.dataset.mode;
      editing = null;
      editToken++; /* 使在途的 openEdit 响应作废 */
      resetSelection(); /* C2: 切换页签时清掉旧勾选 */
      showView("list");
      loadList(true);
    });
  });

  /* 列表操作 */
  $("#item-list").addEventListener("click", function (e) {
    var btn = e.target.closest ? e.target.closest("button[data-act]") : null;
    if (!btn) return;
    var li = btn.closest(".item");
    var idx = Array.prototype.indexOf.call($("#item-list").children, li);
    var it = listItems[idx];
    if (!it) return;
    var act = btn.dataset.act;
    if (act === "edit") openEdit(it);
    else if (act === "dl") {
      getFile(it.path).then(function (data) {
        download(it.name, b64Decode(data.content || ""));
      }).catch(function (err) { toast("读取失败: " + (err.message || err), true); });
    }
    else if (act === "del") doDelete(it);
  });

  /* 底部栏 */
  $("#bar-refresh").addEventListener("click", function () {
    if (!$("#view-edit").classList.contains("hidden")) { togglePreview(); return; }
    loadList(true);
  });
  $("#bar-bulk").addEventListener("click", function () { bulkDelete(); });
  $("#bar-new").addEventListener("click", function () {
    if (!$("#view-edit").classList.contains("hidden")) { doSave(); return; }
    if (!canWrite()) { toast("账号待审核，暂不能创作", true); return; }
    openNew();
  });

  /* 草稿自动保存 + 字数统计（表单任何输入都会触发） */
  ["#form-archive", "#form-doc"].forEach(function (sel) {
    var f = $(sel);
    if (!f) return;
    ["input", "change"].forEach(function (ev) {
      f.addEventListener(ev, function () { updateCount(); scheduleDraft(); });
    });
  });
  window.addEventListener("beforeunload", function (e) {
    if (!draftDirty && !pendingAvatar && !avatarRemove) return;
    e.preventDefault();
    e.returnValue = "";
  });

  /* 桌面快捷键: Ctrl/⌘+S 保存, Ctrl/⌘+Enter 保存 */
  document.addEventListener("keydown", function (e) {
    var mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    var isSave = (e.key === "s" || e.key === "S") || e.key === "Enter";
    if (!isSave) return;
    if ($("#view-edit").classList.contains("hidden")) return;
    e.preventDefault();
    doSave();
  });

  /* 编辑页头部 */
  $("#btn-back").addEventListener("click", function () {
    editToken++; /* 使在途的 openEdit 响应作废 */
    if (draftDirty) { clearTimeout(draftTimer); saveDraftNow(draftId()); draftDirty = false; }
    editing = null;
    editingOldSlug = null;
    previewOn = false;
    $("#save-banner").classList.add("hidden");
    goBackFrom("edit");
    loadList(false);
  });
  $("#btn-dl").addEventListener("click", backupCurrent);
  $("#kv-add").addEventListener("click", function () { addKvRow("", ""); });

  ["#f-cat", "#d-cat"].forEach(function (sel) {
    $(sel).addEventListener("change", function () {
      if (sel === "#f-cat") {
        var idEl = $("#f-id");
        if (!idEl.value.trim()) idEl.value = suggestId(this.value, listItems);
      }
    });
  });

  $("#save-banner").addEventListener("click", function (e) {
    if (e.target.classList.contains("close-x")) this.classList.add("hidden");
  });

  /* 顶栏 */
  $("#btn-admin").addEventListener("click", function () {
    showView("admin");
    /* D3: 进后台先拉最新用户列表, 避免待审核列表过期 */
    loadUsers().then(function () { renderAdmin(); }).catch(function () { renderAdmin(); });
  });
  $("#btn-admin-back").addEventListener("click", function () { goBackFrom("admin"); loadList(false); });
  $("#btn-logout").addEventListener("click", function () {
    modal("退出登录", "确定退出当前账号？", "退出", logout, false);
  });

  /* 管理后台操作（事件委托） */
  $("#view-admin").addEventListener("change", adminOp);
  $("#view-admin").addEventListener("click", function (e) {
    var el = e.target.closest ? e.target.closest("button[data-op]") : null;
    if (el) adminOp(e);
  });

  $("#c-save").addEventListener("click", saveConfig);
  $("#c-verify").addEventListener("click", verifyTokenAndPass);
  $("#c-clear").addEventListener("click", clearLocalCache);
  $("#c-show").addEventListener("change", function () {
    var t = this.checked ? "text" : "password";
    $("#c-token").type = t;
    $("#c-pass").type = t;
  });
  $("#c-copy").addEventListener("click", function () {
    var p = normPass($("#c-pass").value) || normPass(getPass() || "");
    if (!p) { toast("本机没有缓存口令，请先在上方填写", true); return; }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(p).then(function () { toast("写作口令已复制"); }, function () { toast("复制失败，请手动选中复制", true); });
      } else {
        $("#c-pass").select();
        toast("已选中，请按 Ctrl+C 复制");
      }
    } catch (e) { toast("复制失败，请手动选中复制", true); }
  });
  $("#c-reset").addEventListener("click", function () {
    cfg = { repo: DEFAULTS.repo, path: DEFAULTS.path, token: siteConfig.token };
    saveMeta();
    fillConfigForm();
    $("#c-result").className = "s-result ok";
    $("#c-result").textContent = "> 已恢复默认仓库与路径（站点配置不变）。";
  });

  /* 资料 */
  $("#btn-profile-back").addEventListener("click", function () {
    if (pendingAvatar || avatarRemove) {
      modal("未保存的头像", "头像有未保存的改动（新头像预览 / 移除标记）。确定离开并丢弃？", "丢弃并离开", function () {
        pendingAvatar = null;
        avatarRemove = false;
        goBackFrom("profile");
      }, true);
      return;
    }
    goBackFrom("profile");
  });
  $("#p-save").addEventListener("click", saveProfile);
  $("#p-logout").addEventListener("click", function () {
    modal("退出登录", "确定退出当前账号？", "退出", logout, false);
  });
  $("#p-avatar-upload").addEventListener("click", function () { $("#p-avatar-file").click(); });
  $("#p-avatar-file").addEventListener("change", function () {
    var f = this.files && this.files[0];
    this.value = "";
    if (!f) return;
    compressAvatar(f).then(function (dataUrl) {
      pendingAvatar = dataUrl;
      avatarRemove = false;
      if ($("#p-avatar")) $("#p-avatar").value = "";
      renderAvatarPreview();
      var res = $("#p-result");
      if (res) { res.className = "s-result"; res.textContent = "> 头像预览已更新，点【保存】生效"; }
    }).catch(function (e) {
      toast("头像处理失败: " + ((e && e.message) || e), true);
      var res = $("#p-result");
      if (res) {
        res.className = "s-result err";
        res.textContent = "> 头像处理失败: " + ((e && e.message) || e) + "（支持 JPG/PNG/WebP/GIF，图片需 <10MB，建议 ≥160×160）";
      }
    });
  });
  $("#p-avatar-clear").addEventListener("click", function () {
    if (pendingAvatar) {
      /* 有未保存的新图时, 「移除」= 撤销本次选择, 不误删已有头像 */
      pendingAvatar = null;
      avatarRemove = false;
      if ($("#p-avatar")) $("#p-avatar").value = avatarIsImage(auth && auth.avatar) ? "" : ((auth && auth.avatar) || "");
      renderAvatarPreview();
      toast("已撤销本次选择");
      return;
    }
    pendingAvatar = null;
    avatarRemove = true;
    if ($("#p-avatar")) $("#p-avatar").value = "";
    renderAvatarPreview();
    toast("已标记移除，点【保存】生效");
  });
  if ($("#p-avatar")) $("#p-avatar").addEventListener("input", function () { avatarTextDirty = true; });

  /* ---- 绑定邮箱 ---- */
  function emailRes(ok, msg) {
    var r = $("#p-result");
    if (!r) return;
    r.className = "s-result" + (ok ? " ok" : " err");
    r.textContent = "> " + msg;
  }
  if ($("#p-email-send")) $("#p-email-send").addEventListener("click", function () {
    var email = $("#p-email").value.trim();
    var btn = this;
    if (!SERVER_MODE) { emailRes(false, "当前为静态镜像模式，不支持绑定邮箱"); return; }
    if (!email) { emailRes(false, "请先填写邮箱"); return; }
    btn.disabled = true;
    apiFetch("/email/send-code", { body: JSON.stringify({ email: email }) }).then(function (j) {
      emailRes(true, (j && j.note) || "验证码已发送");
      toast("验证码已发送");
    }).catch(function (e) {
      emailRes(false, (e && e.message) || e);
      toast("发送失败", true);
    }).then(function () { btn.disabled = false; });
  });
  if ($("#p-email-bind")) $("#p-email-bind").addEventListener("click", function () {
    var email = $("#p-email").value.trim();
    var code = $("#p-email-code").value.trim();
    var btn = this;
    if (!SERVER_MODE) { emailRes(false, "当前为静态镜像模式，不支持绑定邮箱"); return; }
    if (!email || !code) { emailRes(false, "请填写邮箱与验证码"); return; }
    btn.disabled = true;
    apiFetch("/email/verify", { body: JSON.stringify({ code: code }) }).then(function (j) {
      var bound = (j && j.email) || email;
      if (auth) { auth.email = bound; auth.emailVerified = true; }
      refreshEmailStatus();
      $("#p-email-code").value = "";
      emailRes(true, "邮箱绑定成功: " + bound);
      toast("邮箱绑定成功");
    }).catch(function (e) {
      emailRes(false, (e && e.message) || e);
    }).then(function () { btn.disabled = false; });
  });
  if ($("#p-email-unbind")) $("#p-email-unbind").addEventListener("click", function () {
    if (!SERVER_MODE) { toast("当前为静态镜像模式，不支持解绑邮箱", true); return; }
    modal("解绑邮箱", "解绑后将不能用邮箱找回密码。请输入当前登录密码确认。", "解绑", function (pw) {
      if (!pw) { toast("请输入密码", true); return; }
      apiFetch("/email/unbind", { body: JSON.stringify({ pass: pw }) }).then(function () {
        if (auth) { auth.email = ""; auth.emailVerified = false; }
        refreshEmailStatus();
        $("#p-email").value = "";
        $("#p-email-code").value = "";
        emailRes(true, "邮箱已解绑");
        toast("邮箱已解绑");
      }).catch(function (e) {
        toast((e && e.message) || "解绑失败", true);
      });
    }, true, true);
  });

  $("#user-chip").addEventListener("click", function () {
    fillProfile();
    $("#p-result").className = "s-result";
    $("#p-result").textContent = "";
    showView("profile");
  });
  $("#user-chip").addEventListener("keydown", function (e) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.click(); }
  });

  /* 弹窗 */
  $("#modal-cancel").addEventListener("click", cancelModal);
  $("#modal-ok").addEventListener("click", function () {
    var cb = modalCb;
    var inp = $("#modal-input");
    var val = inp.classList.contains("hidden") ? null : inp.value;
    closeModal();
    if (cb) cb(val);
  });
  $("#modal").addEventListener("click", function (e) {
    if (e.target === this) cancelModal();
  });
  $("#modal-input").addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) $("#modal-ok").click();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !$("#modal").classList.contains("hidden")) { e.preventDefault(); cancelModal(); }
  });

  /* 软键盘 */
  var isTouch = ("ontouchstart" in window) || navigator.maxTouchPoints > 0;
  if (isTouch) {
    document.addEventListener("focusin", function (e) {
      var t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) document.body.classList.add("kb-open");
    });
    document.addEventListener("focusout", function (e) {
      var t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) document.body.classList.remove("kb-open");
    });
  }

  /* ================= 启动 ================= */

  function renderAuthUI() {
    var hasAdmin = users.some(function (x) { return x.role === "admin"; });
    var st = $("#auth-status");
    if (!hasAdmin) {
      st.textContent = "> 站点尚未初始化：请使用下方「站长初始化」创建站长账号";
      $("#bootstrap").classList.remove("hidden");
    } else {
      st.textContent = "> " + esc(siteConfig.site.name || "GL 层群宇宙") +
        " · 注册: " + (siteConfig.site.allowRegister ? "开放(需审核)" : "关闭") +
        " · 已有 " + users.filter(function (x) { return ["founder", "admin", "member"].indexOf(normRole(x.role)) >= 0; }).length + " 位作者";
      $("#bootstrap").classList.add("hidden");
    }
    switchAuthTab("login");
    if (SERVER_MODE) loadCaptcha();
  }

  /* 服务端模式下, 隐藏 GitHub/写作口令 专用的 UI */
  function hideGithubUi() {
    ["#b-token", "#r-pass"].forEach(function (sel) {
      var el = $(sel);
      if (!el) return;
      var fg = el.closest(".fgroup");
      if (fg) fg.classList.add("hidden");
    });
    var note = $("#bootstrap .bootstrap-note");
    if (note) note.textContent = "作为站长，请完成一次性初始化：设置设立密钥 + 创建站长账号。之后一切管理都在后台完成。";
  }

  /* 奢华金边框开关: 根据站点配置给 body 加 .lux 类 */
  function applyLux() {
    try {
      document.body.classList.toggle("lux", !(siteConfig.site && siteConfig.site.lux === false));
    } catch (e) { /* 忽略 */ }
  }

  function boot() {
    loadMeta();
    detectServer().then(function () {
      if (SERVER_MODE) {
        hideGithubUi();
        return serverConfig().then(function () {
          applyLux();
          return loadUsers().catch(function () { return []; });
        }).then(function () {
          return serverMe();
        }).then(function (sess) {
          if (sess) {
            setAuth({ u: sess.u, display: sess.display || sess.u, role: sess.role, avatar: sess.avatar || "", email: sess.email || "", emailVerified: !!sess.emailVerified });
            syncAuthAvatar();
            return;
          }
          showView("auth");
          renderAuthUI();
        });
      }
      /* 静态镜像(GitHub Pages 等, 无 /api 后端)时验证码不适用 */
      if ($("#captcha-row")) $("#captcha-row").classList.add("hidden");
      if ($("#a-forgot-link")) $("#a-forgot-link").classList.add("hidden"); /* 静态模式无邮件服务 */
      return loadConfig().then(function () {
        applyLux();
        return loadUsers();
      }).then(function () {
        /* 会话恢复 */
        var sess = null;
        try { sess = JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch (e) { sess = null; }
        if (sess && sess.u) {
          var user = findUser(sess.u);
          if (user) {
            setAuth(user);
            return;
          }
        }
        showView("auth");
        renderAuthUI();
      });
    }).catch(function (e) {
      var st = $("#auth-status");
      st.textContent = "> 站点初始化失败: " + (e.message || e) + "\n> 请检查网络后刷新页面。";
      showView("auth");
      switchAuthTab("login");
    });
  }

  /* 初始化分类下拉 */
  var catSel = $("#f-cat");
  var dcatSel = $("#d-cat");
  CATS.forEach(function (c) {
    catSel.insertAdjacentHTML("beforeend", '<option value="' + c + '">' + c + "</option>");
    dcatSel.insertAdjacentHTML("beforeend", '<option value="' + c + '">' + c + "</option>");
  });

  boot();
})();
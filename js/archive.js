/* ==========================================================
   GL 档案库 · 展示脚本
   自建服务(/api)优先, 失败回退 GitHub Contents API;
   sessionStorage 缓存 10 分钟(缓存键含数据源, 防止换源读旧缓存)。
   筛选/搜索/页签状态写入 URL hash, 刷新/分享/返回可还原。
   ========================================================== */
(function () {
  "use strict";

  var CFG = (window.GL && window.GL.config) || {};
  var REPO = CFG.repo || "lmxylyc/gl-backrooms";
  var CONTENT_PATH = CFG.contentPath || "content";
  var CACHE_TTL = 10 * 60 * 1000;

  var params = new URLSearchParams(window.location.search);

  /* 清洗外部输入(URL 参数/localStorage): 去掉 ASCII 控制字符 */
  function cleanStr(s) {
    return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  }
  if (params.get("repo")) REPO = cleanStr(params.get("repo"));
  if (params.get("path")) CONTENT_PATH = cleanStr(params.get("path"));

  /* 缓存键拼上数据源, 避免 ?repo/?path 换源后读到旧缓存 */
  function cacheKey() {
    var s = REPO + "|" + CONTENT_PATH;
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return "gl_archive_cache_v2_" + h.toString(36);
  }

  var state = {
    tab: "all",
    q: "",
    cat: "",
    author: "",
    items: [],   /* {type:'archives'|'docs', name, path, meta, body, hay} */
    open: {},    /* 展开过的卡片 key -> true */
    fromCache: false
  };

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function encPath(p) { return p.split("/").map(encodeURIComponent).join("/"); }

  function safeFetch(url, init) {
    try {
      var u = cleanStr(url);
      if (!u) return Promise.reject(new Error("请求 URL 无效"));
      new URL(u, window.location.href);
      return fetch(u, init);
    } catch (e) {
      return Promise.reject(e);
    }
  }

  /* ================= 数据获取 ================= */

  function apiContents(dir) {
    if (!REPO || typeof REPO !== "string") return Promise.reject(new Error("仓库配置无效，请检查 config.js 中的 repo 设置"));
    if (!dir || typeof dir !== "string") return Promise.reject(new Error("目录路径无效"));
    /* 自建服务优先; 静态镜像无 /api 时回退 GitHub Contents API */
    return safeFetch("/api/list?dir=" + encodeURIComponent(dir), { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("no-api");
      return r.json();
    }).then(function (j) {
      if (!j || !Array.isArray(j.files)) throw new Error("no-api");
      return j.files.map(function (f) { return { name: f.name, path: f.path, type: "file", size: f.size || 0 }; });
    }).catch(function () {
      return safeFetch("https://api.github.com/repos/" + REPO + "/contents/" + encPath(dir), {
        headers: { Accept: "application/vnd.github+json" }
      }).then(function (r) {
        if (r.status === 404) return []; /* 目录不存在 = 空, 其余按错误抛给上层 */
        if (!r.ok) throw new Error("GitHub 接口 HTTP " + r.status + (r.status === 403 ? "（可能已被限流）" : ""));
        return r.json();
      }).then(function (arr) {
        return Array.isArray(arr) ? arr.filter(function (f) { return f.type === "file"; }) : [];
      });
    });
  }

  function rawContent(path) {
    if (!path || typeof path !== "string") return Promise.reject(new Error("文件路径无效"));
    if (!REPO || typeof REPO !== "string") return Promise.reject(new Error("仓库配置无效，请检查 config.js 中的 repo 设置"));
    var rel = "";
    if (CONTENT_PATH && path.indexOf(CONTENT_PATH + "/") === 0) {
      rel = "content/" + path.slice(CONTENT_PATH.length + 1);
    }
    if (rel) {
      return safeFetch(rel, { cache: "no-store" }).then(function (r) {
        if (r.ok) return r.text();
        throw new Error("HTTP " + r.status);
      }).catch(function () {
        return safeFetch("https://raw.githubusercontent.com/" + REPO + "/HEAD/" + encPath(path), { cache: "no-store" })
          .then(function (r2) {
            if (!r2.ok) throw new Error("HTTP " + r2.status);
            return r2.text();
          });
      });
    }
    return safeFetch("https://raw.githubusercontent.com/" + REPO + "/HEAD/" + encPath(path), { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.text();
      });
  }

  function loadCache() {
    try {
      var raw = sessionStorage.getItem(cacheKey());
      if (!raw) return null;
      var c = JSON.parse(raw);
      if (!c || !c.t || Date.now() - c.t > CACHE_TTL) return null;
      return c;
    } catch (e) { return null; }
  }
  function saveCache(data) {
    try { sessionStorage.setItem(cacheKey(), JSON.stringify({ t: Date.now(), items: data })); }
    catch (e) { /* 容量不足时忽略 */ }
  }

  /* 解析 */
  function parseArchive(text) {
    try {
      var o = JSON.parse(text);
      return {
        id: o.id || "", title: o.title || "", category: o.category || "",
        tags: Array.isArray(o.tags) ? o.tags : [], author: o.author || "", date: o.date || "",
        fields: Array.isArray(o.fields) ? o.fields : [], body: o.body || ""
      };
    } catch (e) { return null; }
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
  function parseDoc(text) {
    var fm = parseFrontMatter(text);
    var m = fm.meta;
    return {
      id: m.id || "", title: m.title || "", category: m.category || "",
      tags: m.tags ? String(m.tags).split(/[,，]/).map(function (t) { return t.trim(); }).filter(Boolean) : [],
      author: m.author || "", date: m.date || "", fields: [], body: fm.body
    };
  }
  /* 搜索串预计算(数据不变就不再重建) */
  function hayOf(m) {
    return [m.id, m.title, m.category, m.author, m.date,
      (m.tags || []).join(" "),
      (m.fields || []).map(function (f) { return f.k + f.v; }).join(" "),
      m.body].join(" ").toLowerCase();
  }

  function showError(e) {
    var err = $("#arc-err");
    $("#arc-list").innerHTML = "";
    $("#arc-empty").classList.add("hidden");
    $("#arc-count").textContent = "同步失败";
    err.classList.remove("hidden");
    err.innerHTML = "> 加载失败: " + esc(e && e.message ? e.message : e) +
      ' <button type="button" class="chip mono" id="arc-retry">重试</button>';
    var btn = document.getElementById("arc-retry");
    if (btn) btn.addEventListener("click", function () {
      try { sessionStorage.removeItem(cacheKey()); } catch (e2) { /* 忽略 */ }
      err.classList.add("hidden");
      loadAll();
    });
  }

  function loadAll() {
    var cached = loadCache();
    if (cached && cached.items && cached.items.length) {
      state.items = cached.items;
      state.fromCache = true;
      render();
      return;
    }

    $("#arc-list").innerHTML = '<div class="arc-loading mono">> 正在连接业力场 ...</div>';

    var dirs = { archives: "archives", docs: "docs" };
    Promise.all([apiContents(CONTENT_PATH + "/archives"), apiContents(CONTENT_PATH + "/docs")])
      .then(function (results) {
        var all = results[0].map(function (f) { return { type: "archives", name: f.name, path: f.path }; })
          .concat(results[1].map(function (f) { return { type: "docs", name: f.name, path: f.path }; }));
        if (!all.length) {
          state.items = [];
          render();
          return;
        }
        return Promise.all(all.map(function (it) {
          return rawContent(it.path).then(function (text) {
            it.meta = it.type === "archives" ? parseArchive(text) : parseDoc(text);
            it.body = it.meta ? it.meta.body : "";
            it.hay = it.meta ? hayOf(it.meta) : "";
            return it;
          }).catch(function () {
            it.meta = null;
            it.body = "";
            it.hay = "";
            return it;
          });
        })).then(function (items) {
          state.items = items.filter(function (it) { return it.meta; });
          saveCache(state.items);
          render();
        });
      })
      .catch(showError);
  }

  /* ================= 渲染 ================= */

  function dateTs(d) {
    var t = Date.parse(String(d || ""));
    return isNaN(t) ? 0 : t;
  }

  function cardHTML(it) {
    var m = it.meta;
    var cat = m.category || "其他";
    var tags = (m.tags || []).map(function (t) { return "#" + esc(t); }).join(" ");
    var h =
      '<div class="arc-id">' + esc(m.id || it.name) + "</div>" +
      '<span class="arc-cat">' + esc(cat) + "</span>" +
      '<span class="arc-arrow">▶</span>' +
      '<div class="arc-title">' + esc(m.title || "(未命名)") + "</div>" +
      '<div class="arc-meta">作者: ' + esc(m.author || "佚名") + " · " + esc(m.date || "?") + (tags ? " · " + tags : "") + "</div>" +
      '<div class="arc-body">';
    (m.fields || []).forEach(function (f) {
      if (!f || !f.k) return;
      h += '<div class="arc-fields"><span class="arc-k">' + esc(f.k) + ": </span><span class=\"arc-v\">" + esc(f.v) + "</span></div>";
    });
    if (m.body && m.body.trim()) h += '<div class="md-body">' + mdRender(m.body) + "</div>";
    var eid = m.id || it.name.replace(/\.json$/i, "");
    var slug = window.GLPage ? window.GLPage.slugOf(m) : (m.title || eid || "untitled").replace(/[\\/:*?"<>|\s]+/g, "-");
    /* Wikidot 式网址：/层级:gl-lvl-001（档案用编号，文档用标题 slug） */
    var openUrl = (window.GL && GL.pageUrl)
      ? GL.pageUrl({ category: m.category, id: m.id || "", slug: slug, title: m.title || "" })
      : (it.type === "docs"
        ? "w/" + encodeURIComponent(slug) + ".html"
        : "entry.html?id=" + encodeURIComponent(eid));
    h += '<div><a class="arc-open" href="' + openUrl + '">打开档案页 ▸</a></div>';
    h += "</div>";
    return h;
  }

  function render() {
    var items = state.items.filter(function (it) {
      if (state.tab !== "all" && it.type !== state.tab) return false;
      if (state.cat && it.meta.category !== state.cat) return false;
      if (state.author && (it.meta.author || "佚名") !== state.author) return false;
      if (state.q && it.hay.indexOf(state.q) < 0) return false;
      return true;
    });

    items.sort(function (a, b) {
      var da = dateTs(a.meta.date), db = dateTs(b.meta.date);
      if (da !== db) return db - da;
      return String(a.name).localeCompare(String(b.name));
    });

    var list = $("#arc-list");
    list.innerHTML = "";
    items.forEach(function (it) {
      var el = document.createElement("article");
      el.className = "arc-card mono";
      el.innerHTML = cardHTML(it);
      /* 键盘可展开: role=button + Enter/Space; 点链接不折叠卡片 */
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      var key = it.path || it.name;
      function setOpen(on) {
        el.classList.toggle("open", on);
        el.setAttribute("aria-expanded", on ? "true" : "false");
        if (on) state.open[key] = true; else delete state.open[key];
      }
      el.addEventListener("click", function (e) {
        if (e.target.closest && e.target.closest("a")) return;
        setOpen(!el.classList.contains("open"));
      });
      el.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(!el.classList.contains("open")); }
      });
      if (state.open[key]) setOpen(true);
      list.appendChild(el);
    });

    var anyFilter = state.tab !== "all" || state.cat || state.author || state.q;
    var emptyEl = $("#arc-empty");
    emptyEl.classList.toggle("hidden", items.length > 0);
    if (items.length === 0) {
      if (anyFilter) {
        emptyEl.innerHTML = '没有匹配的档案。<button type="button" class="chip mono" id="arc-clear">清除搜索与筛选</button>';
        var cb = document.getElementById("arc-clear");
        if (cb) cb.addEventListener("click", clearFilters);
      } else {
        emptyEl.textContent = "档案库为空，等待第一位作者的投稿。";
      }
    }

    $("#arc-count").textContent = "共 " + state.items.length + " 条 · 显示 " + items.length + " 条" + (state.fromCache ? " · 缓存" : "");
    renderChips();
    syncHash();
  }

  function clearFilters() {
    state.q = "";
    state.cat = "";
    state.author = "";
    state.tab = "all";
    if ($("#arc-search")) $("#arc-search").value = "";
    $$(".arc-tab").forEach(function (t) { t.classList.toggle("active", t.dataset.tab === "all"); });
    render();
  }

  /* chips 只在条目集合变化时重建(避免焦点丢失); 选中态单独同步, 筛选切换不重建 DOM */
  var chipsSig = null;
  function renderChips() {
    var sig = state.items.length + "|" + (state.items[0] ? state.items[0].path : "") + "|" + (state.items[state.items.length - 1] ? state.items[state.items.length - 1].path : "");
    if (sig === chipsSig) { updateChipActive(); return; }
    chipsSig = sig;

    var cats = [];
    state.items.forEach(function (it) {
      var c = it.meta.category || "其他";
      if (cats.indexOf(c) < 0) cats.push(c);
    });
    cats.sort();
    var box = $("#chips");
    box.innerHTML = "";
    box.appendChild(chipEl("", "全部", "cat"));
    cats.forEach(function (c) { box.appendChild(chipEl(c, c, "cat")); });

    var authors = [];
    state.items.forEach(function (it) {
      var a = it.meta.author || "佚名";
      if (authors.indexOf(a) < 0) authors.push(a);
    });
    authors.sort();
    var abox = $("#chips-author");
    if (abox) {
      abox.innerHTML = "";
      if (authors.length <= 1) { abox.style.display = "none"; }
      else {
        abox.style.display = "";
        var lb = document.createElement("span");
        lb.className = "chip-label mono";
        lb.textContent = "作者";
        abox.appendChild(lb);
        abox.appendChild(chipEl("", "全部", "author"));
        authors.forEach(function (a) { abox.appendChild(chipEl(a, a, "author")); });
      }
    }
    updateChipActive();
  }

  /* 只同步 .active 选中态(芯片可能被跳过重建, 不能靠创建时的状态) */
  function updateChipActive() {
    $$(".chip[data-val]").forEach(function (b) {
      var cur = b.dataset.group === "author" ? state.author : state.cat;
      b.classList.toggle("active", (b.dataset.val || "") === cur);
    });
  }

  function chipEl(val, label, group) {
    var b = document.createElement("button");
    b.type = "button";
    b.dataset.val = val;
    b.dataset.group = group;
    b.className = "chip mono";
    b.textContent = label;
    b.addEventListener("click", function () {
      if (group === "author") state.author = state.author === val ? "" : val;
      else state.cat = state.cat === val ? "" : val;
      render();
    });
    return b;
  }

  /* ================= URL hash 状态同步 ================= */

  function stateToHash() {
    var p = [];
    if (state.tab !== "all") p.push("t=" + encodeURIComponent(state.tab));
    if (state.q) p.push("q=" + encodeURIComponent(state.q));
    if (state.cat) p.push("c=" + encodeURIComponent(state.cat));
    if (state.author) p.push("a=" + encodeURIComponent(state.author));
    return p.length ? "#" + p.join("&") : "#";
  }
  function applyHash() {
    var o = {};
    location.hash.replace(/^#/, "").split("&").forEach(function (kv) {
      var i = kv.indexOf("=");
      if (i > 0) { try { o[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) { /* 忽略 */ } }
    });
    if (o.t === "archives" || o.t === "docs" || o.t === "all") state.tab = o.t;
    if (typeof o.q === "string") state.q = o.q.toLowerCase().trim();
    if (typeof o.c === "string") state.cat = o.c;
    if (typeof o.a === "string") state.author = o.a;
  }
  function syncHash() {
    try { history.replaceState(null, "", location.pathname + location.search + stateToHash()); } catch (e) { /* 忽略 */ }
  }
  window.addEventListener("hashchange", function () {
    applyHash();
    if ($("#arc-search")) $("#arc-search").value = state.q;
    $$(".arc-tab").forEach(function (t) { t.classList.toggle("active", t.dataset.tab === state.tab); });
    render();
  });

  /* ================= 事件 ================= */

  $$(".arc-tab").forEach(function (tab) {
    tab.addEventListener("click", function () {
      $$(".arc-tab").forEach(function (t) { t.classList.remove("active"); });
      tab.classList.add("active");
      state.tab = tab.dataset.tab;
      render();
    });
  });

  var searchTimer = 0;
  var searchEl = $("#arc-search");
  if (searchEl) {
    function runSearch() {
      state.q = searchEl.value.trim().toLowerCase();
      render();
    }
    searchEl.addEventListener("input", function () {
      if (this.isComposing) return; /* 中文输入法拼字中间态不触发 */
      clearTimeout(searchTimer);
      searchTimer = setTimeout(runSearch, 200);
    });
    searchEl.addEventListener("compositionend", function () {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(runSearch, 200);
    });
    searchEl.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { this.value = ""; state.q = ""; render(); }
    });
  }

  /* 初始化: 从 hash 还原筛选状态 */
  applyHash();
  if (searchEl) searchEl.value = state.q;
  $$(".arc-tab").forEach(function (t) { t.classList.toggle("active", t.dataset.tab === state.tab); });

  loadAll();
})();

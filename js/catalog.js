/* ==========================================================
   GL 层群宇宙 · 内容目录共享加载器
   GET /api/catalog 优先(sessionStorage 缓存 10 分钟, 一次请求拿全部摘要),
   失败时回退逐文件读取(兼容无 /api 的静态镜像)。
   用法: GL.catalog.load() -> Promise<{archives:[item], docs:[item]}>

   item = {name, id, title, category, author, date, tags, slug, path}
   ========================================================== */
(function (root) {
  "use strict";

  var CACHE_KEY = "gl_catalog_v1";
  var TTL = 10 * 60 * 1000;

  function cleanStr(s) {
    return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  }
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
  function loadCached() {
    try {
      var raw = sessionStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var c = JSON.parse(raw);
      if (!c || !c.t || Date.now() - c.t > TTL) return null;
      /* 空目录不算有效缓存: 内容服务刚重启/断网时算出来的「空」不能赖 10 分钟 */
      if (!((c.archives || []).length + (c.docs || []).length)) return null;
      return c;
    } catch (e) { return null; }
  }
  function saveCache(data) {
    try {
      var n = ((data && data.archives) || []).length + ((data && data.docs) || []).length;
      if (!n) { sessionStorage.removeItem(CACHE_KEY); return; } /* 空结果一律不缓存 */
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), archives: data.archives, docs: data.docs }));
    } catch (e) { /* 容量不足时忽略 */ }
  }
  function parseTags(m) {
    if (Array.isArray(m.tags)) return m.tags;
    if (m.tags) return String(m.tags).split(/[,，]/).map(function (t) { return t.trim(); }).filter(Boolean);
    return [];
  }
  function parseFrontMatter(text) {
    var m = String(text).match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) return null;
    var meta = {};
    m[1].split(/\r?\n/).forEach(function (line) {
      var i = line.indexOf(":");
      if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    });
    return meta;
  }

  /* 回退: 目录枚举 + 逐文件读取(GitHub Pages 等静态镜像) */
  function fromFiles() {
    var cfg = (window.GL && window.GL.config) || {};
    var REPO = cleanStr(cfg.repo || "lmxylyc/gl-backrooms");
    var CONTENT = cleanStr(cfg.contentPath || "content");

    function listDir(dir) {
      return safeFetch("/api/list?dir=" + encodeURIComponent(dir), { cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { return j && Array.isArray(j.files) ? j.files : null; })
        .catch(function () { return null; })
        .then(function (files) {
          if (files) return files;
          return safeFetch("https://api.github.com/repos/" + REPO + "/contents/" + encodeURIComponent(dir), {
            headers: { Accept: "application/vnd.github+json" }
          }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
        });
    }
    function readTextOf(rel) {
      /* 用绝对路径, 页面在任意深度的地址下都不会取错 */
      return safeFetch("/" + String(rel).replace(/^\/+/, ""), { cache: "no-store" })
        .then(function (r) { if (r.ok) return r.text(); throw new Error("HTTP " + r.status); })
        .catch(function () {
          return safeFetch("https://raw.githubusercontent.com/" + REPO + "/HEAD/" + encodeURIComponent(CONTENT + "/" + rel.split("/").slice(1).join("/")), { cache: "no-store" })
            .then(function (r2) { return r2.ok ? r2.text() : ""; })
            .catch(function () { return ""; });
        });
    }
    function makeItem(type, f, meta) {
      if (!meta) return null;
      var title = String(meta.title || ""), id = String(meta.id || "");
      return {
        name: f, id: id, title: title,
        category: String(meta.category || ""), author: String(meta.author || ""),
        date: String(meta.date || ""), tags: parseTags(meta),
        slug: (title || id || f.replace(/\.(json|md)$/i, "")).replace(/[\\/:*?"<>|\s]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60),
        path: CONTENT + "/" + type + "/" + f
      };
    }
    return Promise.all([
      listDir(CONTENT + "/archives").then(function (files) {
        return Promise.all(files.filter(function (f) { return /\.json$/i.test(f.name); }).map(function (f) {
          return readTextOf(CONTENT + "/archives/" + f.name).then(function (text) {
            var meta = null;
            try { meta = JSON.parse(text); } catch (e) { meta = null; }
            return makeItem("archives", f.name, meta);
          });
        }));
      }),
      listDir(CONTENT + "/docs").then(function (files) {
        return Promise.all(files.filter(function (f) { return /\.md$/i.test(f.name); }).map(function (f) {
          return readTextOf(CONTENT + "/docs/" + f.name).then(function (text) {
            return makeItem("docs", f.name, parseFrontMatter(text));
          });
        }));
      })
    ]).then(function (r) {
      var out = { archives: r[0].filter(Boolean), docs: r[1].filter(Boolean) };
      saveCache(out);
      return out;
    });
  }

  root.GL = root.GL || {};
  root.GL.catalog = {
    load: function (force) {
      var c = force ? null : loadCached();
      if (c && (Array.isArray(c.archives) || Array.isArray(c.docs))) return Promise.resolve(c);
      return safeFetch("/api/catalog", { cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (j && j.ok && (Array.isArray(j.archives) || Array.isArray(j.docs))) {
            saveCache(j);
            return j;
          }
          throw new Error("no-api");
        })
        .catch(function () { return fromFiles(); });
    },
    /* 常用: 合并两种类型并自然排序(日期倒序) */
    allSorted: function (cat) {
      var items = (cat.archives || []).concat(cat.docs || []);
      function dts(d) {
        var t = Date.parse(String(d || ""));
        return isNaN(t) ? 0 : t;
      }
      items.sort(function (a, b) {
        var da = dts(a.date), db = dts(b.date);
        if (da !== db) return db - da;
        return String(a.name).localeCompare(String(b.name));
      });
      return items;
    }
  };
})(window);

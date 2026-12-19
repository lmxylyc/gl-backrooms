/* ==========================================================
   独立页面：上一篇 / 下一篇
   优先 GL.catalog（共享 sessionStorage 缓存, 一次请求）,
   失败回退目录枚举（兼容静态镜像）。
   按档案编号自然序排序，统一指向 entry.html?id=...
   ========================================================== */
(function () {
  "use strict";
  var box = document.querySelector(".p-siblings");
  if (!box) return;

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /* 当前页面对应的档案编号：优先 ?id=，否则从 slug 反查 */
  var params = new URLSearchParams(location.search);
  var wantId = (params.get("id") || "").trim();
  var slug = "";
  try { slug = decodeURIComponent((location.pathname.split("/").pop() || "")).replace(/\.html$/i, ""); }
  catch (e) { slug = ""; }

  /* 自然序排序: 数字段按数值(GL-LVL-9 排在 GL-LVL-10 前) */
  function naturalCompare(a, b) {
    var na = String(a).match(/\d+|\D+/g) || [String(a)];
    var nb = String(b).match(/\d+|\D+/g) || [String(b)];
    var n = Math.min(na.length, nb.length);
    for (var i = 0; i < n; i++) {
      var da = parseInt(na[i], 10), db = parseInt(nb[i], 10);
      var ca = isNaN(da) ? na[i] : da, cb = isNaN(db) ? nb[i] : db;
      if (ca < cb) return -1;
      if (ca > cb) return 1;
    }
    return na.length - nb.length;
  }

  function renderNeighbors(list) {
    var ids = [];
    var seen = {};
    list.forEach(function (m) {
      var id = String(m.id || "");
      if (id && !seen[id]) { seen[id] = true; ids.push(id); }
    });
    ids.sort(naturalCompare);
    var cur = wantId;
    if (!cur) {
      var hit = null;
      list.forEach(function (m) {
        if (!hit && m.slug && m.slug === slug) hit = m;
      });
      cur = hit ? String(hit.id || "") : "";
    }
    if (!cur || ids.indexOf(cur) < 0) {
      /* 保留分隔线, 显示中性提示而不是整个隐藏 */
      box.innerHTML = '<span class="p-sib none">◄ 导航不可用</span><span class="p-sib none">导航不可用 ►</span>';
      return;
    }
    var i = ids.indexOf(cur);
    var prev = ids[i - 1], next = ids[i + 1];
    var h = "";
    h += prev
      ? '<a class="p-sib prev" href="../entry.html?id=' + encodeURIComponent(prev) + '">◄ ' + esc(prev) + "</a>"
      : '<span class="p-sib none">◄ 已是第一篇</span>';
    h += next
      ? '<a class="p-sib next" href="../entry.html?id=' + encodeURIComponent(next) + '">' + esc(next) + " ►</a>"
      : '<span class="p-sib none">已是最新一篇 ►</span>';
    box.innerHTML = h;
  }

  /* ---- 回退: 无 GL.catalog 或目录接口不可用时的逐文件读取(静态镜像) ---- */
  function legacy() {
    function enc(p) { return p.split("/").map(encodeURIComponent).join("/"); }
    var cfg = (window.GL && window.GL.config) || {};
    var REPO = cfg.repo || "lmxylyc/gl-backrooms";
    var CONTENT = cfg.contentPath || "content";
    fetch("/api/list?dir=" + encodeURIComponent(CONTENT + "/archives"), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("no-api"); return r.json(); })
      .then(function (j) {
        if (!j || !Array.isArray(j.files)) throw new Error("no-api");
        return j.files.filter(function (f) { return /\.json$/i.test(f.name); });
      })
      .catch(function () {
        return fetch("https://api.github.com/repos/" + REPO + "/contents/" + enc(CONTENT + "/archives"), {
          headers: { Accept: "application/vnd.github+json" }, cache: "no-store"
        }).then(function (r) { return r.ok ? r.json() : []; }).then(function (arr) {
          return (arr || []).filter(function (f) { return f.type === "file" && /\.json$/i.test(f.name); });
        });
      })
      .then(function (files) {
        return Promise.all(files.map(function (f) {
          return fetch("/content/archives/" + encodeURIComponent(f.name), { cache: "no-store" })
            .then(function (r) { return r.ok ? r.json() : null; })
            .catch(function () { return null; });
        }));
      })
      .then(function (list) {
        var meta = list.filter(Boolean);
        var items = meta.map(function (m) {
          return { id: String(m.id || ""), slug: (m.title || m.id || "").replace(/[\\/:*?"<>|\s]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) };
        });
        renderNeighbors(items);
      })
      .catch(function () {
        box.innerHTML = '<span class="p-sib none">◄ 导航不可用</span><span class="p-sib none">导航不可用 ►</span>';
      });
  }

  var GL = window.GL || {};
  if (GL.catalog && GL.catalog.load) {
    GL.catalog.load().then(function (cat) {
      renderNeighbors((cat.archives || []).concat(cat.docs || []));
    }).catch(function () { legacy(); });
  } else {
    legacy();
  }
})();

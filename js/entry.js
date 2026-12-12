/* ==========================================================
   单条档案页 entry.html?id=<档案编号>
   唯一链接规则：每个档案一个稳定地址，不依赖 w/ 静态页是否已生成
   ========================================================== */
(function () {
  "use strict";

  var $ = function (s) { return document.querySelector(s); };
  var params = new URLSearchParams(location.search);
  var wantId = (params.get("id") || params.get("page") || "").trim();
  var box = $("#entry");
  var crumbId = $("#crumb-id");

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function enc(p) { return p.split("/").map(encodeURIComponent).join("/"); }

  var cfg = (window.GL && window.GL.config) || {};
  var REPO = cfg.repo || "lmxylyc/gl-backrooms";
  var CONTENT = cfg.contentPath || "content";

  function fail(msg) {
    box.innerHTML = '<div class="e-err">' + esc(msg) + '</div>' +
      '<p style="margin-top:16px"><a href="archive.html">← 返回档案库</a></p>';
  }

  function listDir(dir) {
    /* 自建服务优先: 同源 /api/list; 静态镜像无 /api 时回退 GitHub Contents API */
    return fetch("/api/list?dir=" + encodeURIComponent(dir), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("no-api"); return r.json(); })
      .then(function (j) {
        if (!j || !Array.isArray(j.files)) throw new Error("no-api");
        return j.files;
      })
      .catch(function () {
        return fetch("https://api.github.com/repos/" + REPO + "/contents/" + enc(dir), {
          headers: { Accept: "application/vnd.github+json" }, cache: "no-store"
        }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
      });
  }

  function readJson(dir, name) {
    return fetch(enc(dir + "/" + name), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }

  function entryURL(id) { return "entry.html?id=" + encodeURIComponent(id); }

  function render(meta, list) {
    var id = meta.id || "?";
    var cat = meta.category || "其他";
    var tags = (meta.tags || []).map(function (t) { return "#" + t; }).join(" ");
    crumbId.innerHTML = "<b>" + esc(id) + "</b>";

    var h = '<div class="e-head"><span class="e-id">' + esc(id) + "</span>" +
      '<span class="e-cat">' + esc(cat) + "</span></div>" +
      '<h1 class="e-title">' + esc(meta.title || "(未命名)") + "</h1>" +
      '<div class="e-meta">作者: ' + esc(meta.author || "佚名") +
      " · " + esc(meta.date || "") + (tags ? " · " + esc(tags) : "") + "</div>";

    var fields = (meta.fields || []).filter(function (f) { return f && f.k; });
    if (fields.length) {
      h += '<div class="e-fields">';
      fields.forEach(function (f) {
        h += '<div><span class="e-k">' + esc(f.k) + ": </span><span class=\"e-v\">" + esc(f.v) + "</span></div>";
      });
      h += "</div>";
    }

    if (meta.body && String(meta.body).trim()) {
      h += '<div class="e-body">' + (window.mdRender ? window.mdRender(meta.body) : esc(meta.body)) + "</div>";
    }

    /* 上一篇 / 下一篇（按编号排序） */
    var ids = list.map(function (x) { return x.id; }).filter(Boolean).sort();
    var i = ids.indexOf(id);
    var prev = i > 0 ? ids[i - 1] : "";
    var next = (i >= 0 && i < ids.length - 1) ? ids[i + 1] : "";
    h += '<nav class="e-sibs" aria-label="档案导航">';
    h += prev
      ? '<a class="prev" href="' + entryURL(prev) + '">◄ ' + esc(prev) + "</a>"
      : '<span class="none prev">◄ 已是第一篇</span>';
    h += next
      ? '<a class="next" href="' + entryURL(next) + '">' + esc(next) + " ►</a>"
      : '<span class="none next">已是最新一篇 ►</span>';
    h += "</nav>";

    box.innerHTML = h;
    document.title = (meta.title || id) + " · GL 层群宇宙";
    try {
      var link = document.createElement("link");
      link.rel = "canonical";
      link.href = location.origin + location.pathname + "?id=" + encodeURIComponent(id);
      document.head.appendChild(link);
    } catch (e) { /* 忽略 */ }
  }

  if (!wantId) { fail("缺少档案参数。\n用法：entry.html?id=GL-LVL-001"); return; }

  listDir(CONTENT + "/archives")
    .then(function (arr) {
      var files = (arr || []).filter(function (f) { return f.type === "file" && /\.json$/.test(f.name); });
      return Promise.all(files.map(function (f) {
        return readJson(CONTENT + "/archives", f.name).catch(function () { return null; });
      })).then(function (all) {
        var list = all.filter(Boolean);
        var hit = list.filter(function (m) { return String(m.id || "") === wantId; })[0];
        if (!hit) return { miss: true, list: list };
        return { hit: hit, list: list };
      });
    })
    .then(function (res) {
      if (res.miss) {
        fail("没有找到编号为「" + wantId + "」的档案。\n" +
          (res.list.length ? "现有编号：" + res.list.map(function (m) { return m.id; }).join("、") : "档案库还是空的。"));
        return;
      }
      render(res.hit, res.list);
    })
    .catch(function (e) {
      fail("读取档案失败：" + (e && e.message ? e.message : e) + "\n（多半是网络或 GitHub 限流，稍后重试）");
    });
})();

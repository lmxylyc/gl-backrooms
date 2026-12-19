/* ==========================================================
   w/ 页面索引脚本
   优先 /api/pages(w/index.json, 文件名是真实存在的),
   用 GL.catalog 补充分类/作者/日期摘要; 都失败时给出明确错误
   ========================================================== */
(function () {
  "use strict";

  var listEl = document.getElementById("ix-list");
  if (!listEl) return;

  function esc(s) {
    if (window.GLPage && window.GLPage.esc) return window.GLPage.esc(s);
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function dateTs(d) {
    var t = Date.parse(String(d || ""));
    return isNaN(t) ? 0 : t;
  }
  function failMsg(msg) {
    listEl.innerHTML = '<div class="ix-loading">' + esc(msg) + '</div><div class="ix-loading"><a href="' + location.pathname + '">重试</a></div>';
  }

  function render(pages) {
    if (!pages || !pages.length) {
      listEl.innerHTML = '<div class="ix-loading">暂无页面</div>';
      return;
    }
    pages.sort(function (a, b) {
      var da = dateTs(a.meta && a.meta.date), db = dateTs(b.meta && b.meta.date);
      if (da !== db) return db - da;
      return String(a.file).localeCompare(String(b.file));
    });
    var lis = pages.map(function (p) {
      if (!p.file) return "";
      var m = p.meta || {};
      return "<li><a href=\"" + encodeURIComponent(p.file.replace(/\.html$/i, "")) + '.html">' + esc(p.title || m.title || m.id || p.file) + "</a>" +
        '<span class="ix-meta">' + esc(m.category || "其他") + " · " + esc(m.author || "") + " · " + esc(m.date || "") + "</span></li>";
    }).filter(Boolean).join("");
    listEl.innerHTML = lis ? "<ul>" + lis + "</ul>" : "暂无页面";
  }

  var GL = window.GL || {};
  var manifestP = fetch("/api/pages", { cache: "no-store" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .catch(function () { return null; });
  var catalogP = (GL.catalog && GL.catalog.load)
    ? GL.catalog.load().catch(function () { return null; })
    : Promise.resolve(null);

  Promise.all([manifestP, catalogP]).then(function (res) {
    var manifest = res[0];
    var cat = res[1];
    var metas = cat ? (cat.archives || []).concat(cat.docs || []) : [];
    var bySlug = {};
    metas.forEach(function (m) { if (m.slug) bySlug[m.slug] = m; });

    if (manifest && Array.isArray(manifest.pages)) {
      render(manifest.pages.map(function (p) {
        var meta = bySlug[p.file.replace(/\.html$/i, "")] || {};
        return { file: p.file, title: p.title || "", meta: meta };
      }));
      return;
    }
    if (cat) {
      render(metas.map(function (m) {
        return { file: m.slug ? m.slug + ".html" : "", title: m.title || m.id || "", meta: m };
      }));
      return;
    }
    failMsg("加载失败: 无法连接内容服务。请稍后重试。");
  }).catch(function () {
    failMsg("加载失败: 无法连接内容服务。请稍后重试。");
  });
})();

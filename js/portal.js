/* ==========================================================
   GL 层群宇宙 · 主页（总入口）脚本
   数据只来自本站: GL.catalog → /api/catalog(失败回退静态清单 content/manifest.json)
   作用: ① 给「分类分流卡」填页面数量 ② 渲染「最近归档」列表
   ========================================================== */
(function () {
  "use strict";

  var CAT_KEYS = ["lvl", "org", "psn", "tech", "evt", "trm", "oth"];

  function $(s) { return document.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function catKeyOf(it) {
    var cfg = (window.GL && window.GL.catKey) ? window.GL.catKey : null;
    if (cfg) return cfg(it.category || it.cat || it.id || "");
    return "oth";
  }
  function pageUrlOf(it) {
    if (window.GL && window.GL.pageUrl) return window.GL.pageUrl(it);
    return "/archive.html";
  }

  function setCounts(counts) {
    $$("[data-count]").forEach(function (el) {
      var k = el.getAttribute("data-count");
      if (CAT_KEYS.indexOf(k) < 0) return;
      var n = counts[k] || 0;
      el.textContent = n ? n + " 条" : "暂无";
      el.classList.toggle("is-zero", !n);
    });
    $$(".nl-count").forEach(function (el) {
      var k = el.getAttribute("data-cat");
      if (CAT_KEYS.indexOf(k) < 0) return;
      var n = counts[k] || 0;
      el.textContent = n ? String(n) : "";
    });
  }

  function renderLatest(items) {
    var box = $("#latest-list");
    if (!box) return;
    if (!items.length) {
      box.innerHTML = '<li class="ll-empty">还没有归档条目 —— <a class="cmd-link" href="editor/index.html">去创作端口写第一篇</a></li>';
      return;
    }
    box.innerHTML = items.slice(0, 10).map(function (it) {
      var id = it.id || "";
      var title = it.title || id || it.name || "(未命名)";
      var meta = [it.author || "", it.date || ""].filter(Boolean).join(" · ");
      return '<li>' +
        '<span class="ll-id mono">' + esc(id || "—") + '</span>' +
        '<a class="ll-title" href="' + esc(pageUrlOf(it)) + '">' + esc(title) + '</a>' +
        '<span class="ll-meta">' + esc(meta) + '</span>' +
        '</li>';
    }).join("");
  }

  function fail(msg) {
    var box = $("#latest-list");
    if (box) box.innerHTML = '<li class="ll-empty">' + esc(msg) + '</li>';
    $$("[data-count]").forEach(function (el) { el.textContent = "—"; });
  }

  function run() {
    if (!(window.GL && GL.catalog && GL.catalog.load)) {
      fail("目录加载器未就绪（缺少 catalog.js）");
      return;
    }
    GL.catalog.load().then(function (cat) {
      var items = (cat.archives || []).concat(cat.docs || []);
      var counts = {};
      items.forEach(function (it) {
        var k = catKeyOf(it);
        counts[k] = (counts[k] || 0) + 1;
      });
      setCounts(counts);
      var sorted = (GL.catalog.allSorted ? GL.catalog.allSorted(cat) : items);
      renderLatest(sorted);
      var total = $("#portal-total");
      if (total) total.textContent = String(items.length);
    }).catch(function (e) {
      fail("内容读取失败: " + ((e && e.message) || e) + "（请稍后刷新重试）");
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run);
  } else {
    run();
  }

  /* 移动端菜单（与 main.js 一致: #nav-toggle ↔ body.nav-open） */
  var toggle = $("#nav-toggle");
  var mask = $("#mask");
  if (toggle) toggle.addEventListener("click", function () { document.body.classList.toggle("nav-open"); });
  if (mask) mask.addEventListener("click", function () { document.body.classList.remove("nav-open"); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") document.body.classList.remove("nav-open");
  });
})();

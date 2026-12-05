/* ==========================================================
   独立页面：上一篇 / 下一篇
   用 GitHub 目录列表(一次请求)按 slug 排序, 无需读文件内容
   ========================================================== */
(function () {
  "use strict";
  var box = document.querySelector(".p-siblings");
  if (!box) return;

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  var cfg = (window.GL && window.GL.config) || {};
  var REPO = cfg.repo || "lmxylyc/gl-backrooms";

  var slug = decodeURIComponent((location.pathname.split("/").pop() || ""))
    .replace(/\.html$/i, "");

  fetch("https://api.github.com/repos/" + REPO + "/contents/w", {
    headers: { Accept: "application/vnd.github+json" },
    cache: "no-store"
  })
    .then(function (r) { return r.ok ? r.json() : []; })
    .then(function (arr) {
      var names = (arr || [])
        .filter(function (f) { return f.type === "file" && /\.html$/i.test(f.name) && f.name !== "index.html"; })
        .map(function (f) { return f.name.replace(/\.html$/i, ""); });
      names.sort();
      var i = names.indexOf(slug);
      if (i < 0) { box.style.display = "none"; return; }
      var prev = names[i - 1], next = names[i + 1];
      var h = "";
      h += prev
        ? '<a class="p-sib prev" href="' + encodeURIComponent(prev) + '.html">◄ ' + esc(prev) + "</a>"
        : '<span class="p-sib none">◄ 已是第一篇</span>';
      h += next
        ? '<a class="p-sib next" href="' + encodeURIComponent(next) + '.html">' + esc(next) + " ►</a>"
        : '<span class="p-sib none">已是最新一篇 ►</span>';
      box.innerHTML = h;
    })
    .catch(function () { box.style.display = "none"; });
})();

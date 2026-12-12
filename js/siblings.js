/* ==========================================================
   独立页面：上一篇 / 下一篇
   按档案编号排序，统一指向 entry.html?id=...（每个档案一个稳定链接）
   ========================================================== */
(function () {
  "use strict";
  var box = document.querySelector(".p-siblings");
  if (!box) return;

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function enc(p) { return p.split("/").map(encodeURIComponent).join("/"); }

  var cfg = (window.GL && window.GL.config) || {};
  var REPO = cfg.repo || "lmxylyc/gl-backrooms";
  var CONTENT = cfg.contentPath || "content";

  /* 当前页面对应的档案编号：优先 ?id=，否则从 slug 反查 */
  var params = new URLSearchParams(location.search);
  var wantId = (params.get("id") || "").trim();
  var slug = decodeURIComponent((location.pathname.split("/").pop() || "")).replace(/\.html$/i, "");

  /* 自建服务优先: 同源 /api/list; 静态镜像无 /api 时回退 GitHub Contents API */
  function apiList(dir) {
    return fetch("/api/list?dir=" + encodeURIComponent(dir), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("no-api"); return r.json(); })
      .then(function (j) {
        if (!j || !Array.isArray(j.files)) throw new Error("no-api");
        return j.files.filter(function (f) { return /\.json$/i.test(f.name); });
      })
      .catch(function () {
        return fetch("https://api.github.com/repos/" + REPO + "/contents/" + enc(dir), {
          headers: { Accept: "application/vnd.github+json" },
          cache: "no-store"
        }).then(function (r) { return r.ok ? r.json() : []; }).then(function (arr) {
          return (arr || []).filter(function (f) { return f.type === "file" && /\.json$/i.test(f.name); });
        });
      });
  }

  apiList(CONTENT + "/archives")
    .then(function (files) {
      return Promise.all(files.map(function (f) {
        return fetch(enc(CONTENT + "/archives/" + f.name), { cache: "no-store" })
          .then(function (r) { return r.ok ? r.json() : null; })
          .catch(function () { return null; });
      }));
    })
    .then(function (list) {
      var meta = list.filter(Boolean);
      var ids = meta.map(function (m) { return String(m.id || ""); }).filter(Boolean).sort();
      var cur = wantId;
      if (!cur) {
        var hit = meta.filter(function (m) {
          try { return window.GLPage && GLPage.slugOf(m) === slug; } catch (e) { return false; }
        })[0];
        cur = hit ? String(hit.id || "") : "";
      }
      var i = ids.indexOf(cur);
      if (i < 0) { box.style.display = "none"; return; }
      var prev = ids[i - 1], next = ids[i + 1];
      var h = "";
      h += prev
        ? '<a class="p-sib prev" href="../entry.html?id=' + encodeURIComponent(prev) + '">◄ ' + esc(prev) + "</a>"
        : '<span class="p-sib none">◄ 已是第一篇</span>';
      h += next
        ? '<a class="p-sib next" href="../entry.html?id=' + encodeURIComponent(next) + '">' + esc(next) + " ►</a>"
        : '<span class="p-sib none">已是最新一篇 ►</span>';
      box.innerHTML = h;
    })
    .catch(function () { box.style.display = "none"; });
})();

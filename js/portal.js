/* ==========================================================
   GL 层群宇宙 · 主页（总入口）脚本
   数据只来自本站: GL.catalog → /api/catalog(失败回退静态清单 content/manifest.json)
   作用:
     ① 分类分流卡 / 侧栏 的页面数量(带数字滚动)
     ② 「最近归档」列表
     ③ 交互细节: 顶部进度条、逐个揭示、悬停预取、离页淡出
   ========================================================== */
(function () {
  "use strict";

  var CAT_KEYS = ["lvl", "org", "psn", "tech", "evt", "trm", "oth"];
  var reduced = false;
  try { reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { reduced = false; }

  function $(s) { return document.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function catKeyOf(it) {
    if (window.GL && window.GL.catKey) return window.GL.catKey(it.category || it.cat || it.id || "");
    return "oth";
  }
  function pageUrlOf(it) {
    if (window.GL && window.GL.pageUrl) return window.GL.pageUrl(it);
    return "/archive.html";
  }

  /* ---------------- 顶部进度条 ---------------- */
  function progress(p) {
    var el = $("#progress-bar");
    if (!el) return;
    if (p >= 100) {
      el.style.opacity = "1";
      el.style.width = "100%";
      setTimeout(function () {
        el.style.opacity = "0";
        setTimeout(function () { el.style.width = "0%"; el.style.opacity = "1"; }, 320);
      }, 240);
    } else {
      el.style.opacity = "1";
      el.style.width = p + "%";
    }
  }

  /* ---------------- 逐个揭示 ---------------- */
  function revealAll() {
    var els = $$(".ru");
    if (!els.length) return;
    if (reduced || !("IntersectionObserver" in window)) {
      els.forEach(function (e) { e.classList.add("in"); });
      return;
    }
    /* 同组内错开 delay, 避免整屏同时飞出 */
    els.forEach(function (el) {
      var parent = el.parentNode;
      var idx = 0;
      if (parent) {
        var sibs = Array.prototype.filter.call(parent.children, function (c) {
          return c.classList && c.classList.contains("ru");
        });
        idx = Math.max(0, sibs.indexOf(el));
      }
      el.style.setProperty("--d", Math.min(idx, 7) * 55 + "ms");
    });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        en.target.classList.add("in");
        io.unobserve(en.target);
      });
    }, { rootMargin: "0px 0px -6% 0px", threshold: 0.06 });
    els.forEach(function (el) { io.observe(el); });
  }

  /* ---------------- 数字滚动 ---------------- */
  function countUp(el, target, suffix) {
    if (reduced) { el.textContent = target + suffix; return; }
    var start = 0, dur = 520;
    function step(t) {
      if (!start) start = t;
      var p = Math.min(1, (t - start) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * eased) + suffix;
      if (p < 1) requestAnimationFrame(step);
      else el.textContent = target + suffix;
    }
    requestAnimationFrame(step);
  }

  /* ---------------- 分类计数 ---------------- */
  function setCounts(counts) {
    $$("[data-count]").forEach(function (el) {
      var k = el.getAttribute("data-count");
      if (CAT_KEYS.indexOf(k) < 0) return;
      var n = counts[k] || 0;
      el.classList.remove("skel");
      if (!n) { el.textContent = "暂无"; el.classList.add("is-zero"); return; }
      el.classList.remove("is-zero");
      countUp(el, n, " 条");
    });
    $$(".nl-count").forEach(function (el) {
      var k = el.getAttribute("data-cat");
      if (CAT_KEYS.indexOf(k) < 0) return;
      var n = counts[k] || 0;
      el.classList.remove("skel");
      el.textContent = n ? String(n) : "";
    });
  }

  /* ---------------- 最近归档 ---------------- */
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
      return "<li>" +
        '<span class="ll-id mono">' + esc(id || "—") + "</span>" +
        '<a class="ll-title" href="' + esc(pageUrlOf(it)) + '">' + esc(title) + "</a>" +
        '<span class="ll-meta">' + esc(meta) + "</span>" +
        "</li>";
    }).join("");
    if (!reduced) {
      Array.prototype.forEach.call(box.children, function (li, i) {
        li.style.opacity = "0";
        li.style.transform = "translateY(6px)";
        setTimeout(function () {
          li.style.transition = "opacity .3s ease, transform .3s cubic-bezier(.2,.8,.2,1)";
          li.style.opacity = "1";
          li.style.transform = "none";
        }, 30 + i * 40);
      });
    }
  }

  function fail(msg) {
    var box = $("#latest-list");
    if (box) box.innerHTML = '<li class="ll-empty">' + esc(msg) + "</li>";
    $$("[data-count]").forEach(function (el) { el.classList.remove("skel"); el.textContent = "—"; });
    $$(".nl-count").forEach(function (el) { el.classList.remove("skel"); el.textContent = ""; });
  }

  /* ---------------- 悬停/触摸预取, 点击后瞬间进入 ---------------- */
  var prefetched = {};
  function prefetch(url) {
    try {
      if (!url || prefetched[url]) return;
      if (/^(#|javascript:|mailto:|tel:)/i.test(url)) return;
      var u = new URL(url, location.href);
      if (u.origin !== location.origin) return;
      prefetched[url] = 1;
      var l = document.createElement("link");
      l.rel = "prefetch";
      l.href = u.href;
      document.head.appendChild(l);
    } catch (e) { /* 忽略 */ }
  }
  function bindPrefetch() {
    $$(".cat-card, .banner-card, .pa-btn, .latest-list a, #sidebar .nav-link").forEach(function (a) {
      var url = a.getAttribute("href");
      if (!url) return;
      a.addEventListener("mouseenter", function () { prefetch(url); }, { passive: true });
      a.addEventListener("touchstart", function () { prefetch(url); }, { passive: true });
    });
  }

  /* ---------------- 离页淡出(同源链接) ---------------- */
  function bindPageLeave() {
    document.addEventListener("click", function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (!a) return;
      if (a.target && a.target !== "_self") return;
      if (a.hasAttribute("download")) return;
      var href = a.getAttribute("href");
      if (!href || href.charAt(0) === "#" || /^(mailto:|tel:|javascript:)/i.test(href)) return;
      var u;
      try { u = new URL(a.href, location.href); } catch (e2) { return; }
      if (u.origin !== location.origin) return;
      if (u.pathname === location.pathname && u.search === location.search) return;
      if (reduced) return; /* 减弱动效时直接跳转 */
      e.preventDefault();
      document.body.classList.add("page-leave");
      setTimeout(function () { location.href = u.href; }, 130);
    });
  }

  /* ---------------- 启动 ---------------- */
  function run() {
    progress(18);
    setTimeout(function () { progress(62); }, 90);
    revealAll();
    bindPrefetch();
    bindPageLeave();

    if (!(window.GL && GL.catalog && GL.catalog.load)) {
      progress(100);
      fail("目录加载器未就绪（缺少 catalog.js）");
      return;
    }
    GL.catalog.load().then(function (cat) {
      progress(88);
      var items = (cat.archives || []).concat(cat.docs || []);
      var counts = {};
      items.forEach(function (it) {
        var k = catKeyOf(it);
        counts[k] = (counts[k] || 0) + 1;
      });
      setCounts(counts);
      renderLatest(GL.catalog.allSorted ? GL.catalog.allSorted(cat) : items);
      var total = $("#portal-total");
      if (total) {
        total.classList.remove("skel");
        countUp(total, items.length, "");
      }
      progress(100);
    }).catch(function (e) {
      progress(100);
      fail("内容读取失败: " + ((e && e.message) || e) + "（请稍后刷新重试）");
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
  else run();

  /* 移动端菜单（与 main.js 一致: #nav-toggle ↔ body.nav-open） */
  var toggle = $("#nav-toggle");
  var mask = $("#mask");
  if (toggle) toggle.addEventListener("click", function () { document.body.classList.toggle("nav-open"); });
  if (mask) mask.addEventListener("click", function () { document.body.classList.remove("nav-open"); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") document.body.classList.remove("nav-open");
  });
})();

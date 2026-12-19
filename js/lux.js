/* ==========================================================
   GL 层群宇宙 · 奢华金边框开关
   读取站点配置（/api/config 优先, 静态镜像回退 content/site-config.json），
   决定是否给 body 加 .lux 类。由管理后台「奢华金边框」控制。

   为避免"金框后贴上去"的首屏跳动: 先用 localStorage 里的上次结果渲染,
   fetch 返回后仅在值变化时修正。
   ========================================================== */
(function () {
  "use strict";
  var KEY = "gl_lux_v1";

  function apply(on) {
    var set = function () {
      try { document.body.classList.toggle("lux", !!on); } catch (e) { /* 忽略 */ }
    };
    if (document.body) set();
    else document.addEventListener("DOMContentLoaded", set);
  }

  /* 第一帧: 用上次结果渲染(无缓存时按默认关闭, 服务端返回后修正) */
  var cached = null;
  try { cached = localStorage.getItem(KEY); } catch (e) { cached = null; }
  if (cached === "1") apply(true);
  else if (cached === "0") apply(false);

  function settle(on) {
    try { localStorage.setItem(KEY, on ? "1" : "0"); } catch (e) { /* 忽略 */ }
    if (cached === (on ? "1" : "0")) return;
    cached = on ? "1" : "0";
    apply(on);
  }

  /* 带超时的 fetch: 弱网/离线时不会长期挂起拖慢后续脚本 */
  function fetchJson(url) {
    try {
      if (typeof AbortController === "function") {
        var ctrl = new AbortController();
        var t = setTimeout(function () { try { ctrl.abort(); } catch (e) { /* 忽略 */ } }, 1500);
        return fetch(url, { cache: "no-store", signal: ctrl.signal }).then(function (r) {
          clearTimeout(t);
          return r.ok ? r.json() : null;
        }).catch(function () {
          clearTimeout(t);
          return null;
        });
      }
    } catch (e) { /* 忽略 */ }
    return fetch(url, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }

  fetchJson("/api/config").then(function (j) {
    if (j && j.site && typeof j.site.lux === "boolean") {
      settle(j.site.lux);
      return;
    }
    /* API 不可达或字段缺失: 回退静态配置; 字段缺失时保持默认(开启) */
    return fetchJson("content/site-config.json").then(function (s) {
      if (s && s.site && typeof s.site.lux === "boolean") settle(s.site.lux);
      else settle(true);
    });
  }).catch(function (e) {
    try { if (window.console && console.warn) console.warn("[lux]", e); } catch (e2) { /* 忽略 */ }
  });
})();

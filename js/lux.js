/* ==========================================================
   GL 层群宇宙 · 奢华金边框开关
   读取站点配置（/api/config 优先, 静态镜像回退 content/site-config.json），
   决定是否给 body 加 .lux 类。由管理后台「奢华金边框」控制。
   ========================================================== */
(function () {
  "use strict";
  function apply(on) {
    var set = function () {
      try { document.body.classList.toggle("lux", !!on); } catch (e) { /* 忽略 */ }
    };
    if (document.body) set();
    else document.addEventListener("DOMContentLoaded", set);
  }
  function fromApi() {
    return fetch("/api/config", { cache: "no-store" }).then(function (r) {
      return r.ok ? r.json() : null;
    }).catch(function () { return null; });
  }
  function fromStatic() {
    return fetch("content/site-config.json", { cache: "no-store" }).then(function (r) {
      return r.ok ? r.json() : null;
    }).catch(function () { return null; });
  }
  fromApi().then(function (j) {
    if (j && j.site) { apply(j.site.lux !== false); return; }
    return fromStatic().then(function (s) {
      apply(!(s && s.site && s.site.lux === false));
    });
  });
})();

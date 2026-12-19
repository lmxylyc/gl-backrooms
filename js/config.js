/* ==========================================================
   GL 层群宇宙 · 通用配置
   站点自建于 gl-backroom.cn(自建服务 /api + 静态文件), 已完全脱离 GitHub:
   数据只来自本站 —— 优先自建服务 /api, 不可用时回退同源静态文件
   (content/manifest.json + content/archives 与 content/docs), 不再访问任何外部内容接口。
   编辑与展示共用本文件
   ========================================================== */
(function (root) {
  "use strict";
  root.GL = root.GL || {};
  root.GL.config = {
    basePath: "",
    contentPath: "content",
    siteUrl: "https://gl-backroom.cn/"
  };

  /* ---------- 目录枚举(全站统一入口) ----------
     GET /api/list?dir=content/archives → { files:[{name,path,size}] }
     回退: 同源静态清单 content/manifest.json(服务端每次写入内容时重建)
     返回 Promise<[{name, path, size, type:'file'}]> */
  root.GL.fetchDir = function (dir) {
    var d = String(dir == null ? "" : dir).replace(/^\/+|\/+$/g, "");
    function viaApi() {
      return fetch("/api/list?dir=" + encodeURIComponent(d), { cache: "no-store" }).then(function (r) {
        if (!r.ok) throw new Error("no-api");
        return r.json();
      }).then(function (j) {
        if (!j || !Array.isArray(j.files)) throw new Error("no-api");
        return j.files.map(function (f) { return { name: f.name, path: f.path || (d + "/" + f.name), size: f.size || 0, type: "file" }; });
      });
    }
    function viaManifest() {
      return fetch("/" + (root.GL.config.contentPath || "content") + "/manifest.json", { cache: "no-store" }).then(function (r) {
        if (!r.ok) throw new Error("manifest HTTP " + r.status);
        return r.json();
      }).then(function (m) {
        var seg = d.split("/").pop();              /* archives / docs */
        var names = (m && m[seg]) || [];           /* 清单里就是该目录的文件名数组 */
        if (!Array.isArray(names)) names = [];
        return names.map(function (n) { return { name: n, path: d + "/" + n, size: 0, type: "file" }; });
      });
    }
    return viaApi().catch(viaManifest);
  };

  /* ---------- Wikidot 式网址：/<分类>:<页面名> ----------
     与服务端 server/wiki.js 的 CATS 表保持一致：
       lvl 层级 / org 组织 / psn 人物 / tech 科技 / evt 事件 / trm 术语 / oth 其他 */
  var CAT_KEYS = {
    "层级": "lvl", "组织": "org", "人物": "psn",
    "科技": "tech", "事件": "evt", "术语": "trm", "其他": "oth"
  };

  /* 中文分类名或前缀 → 分类前缀 */
  root.GL.catKey = function (cat) {
    var s = String(cat == null ? "" : cat).trim();
    if (!s) return "oth";
    var low = s.toLowerCase();
    if (/^(lvl|org|psn|tech|evt|trm|oth)$/.test(low)) return low;
    if (CAT_KEYS[s]) return CAT_KEYS[s];
    var m = /^gl-([a-z]{3})(?:-|$)/i.exec(s); /* GL-LVL-001 这类编号也能推出分类 */
    if (m && /^(lvl|org|psn|tech|evt|trm|oth)$/.test(m[1].toLowerCase())) return m[1].toLowerCase();
    return "oth";
  };

  /* 页面地址：档案用编号，文档用标题 slug
     meta = { id, category, slug, title } → "/lvl:gl-lvl-001" */
  root.GL.pageUrl = function (meta) {
    meta = meta || {};
    var cat = root.GL.catKey(meta.category || meta.cat);
    var name = String(meta.id || meta.slug || meta.title || "").trim();
    if (!name) return "/archive";
    return "/" + cat + ":" + encodeURIComponent(name.toLowerCase());
  };

  /* 分类页地址：/lvl:index */
  root.GL.catIndexUrl = function (cat) {
    return "/" + root.GL.catKey(cat) + ":index";
  };
})(window);

/* ==========================================================
   GL 层群宇宙 · 通用配置
   站点已迁移至 gl-backroom.cn(仓库 lmxylyc/gl-backrooms, 站点位于仓库根目录)
   编辑与展示共用本文件
   ========================================================== */
(function (root) {
  "use strict";
  root.GL = root.GL || {};
  root.GL.config = {
    repo: "lmxylyc/gl-backrooms",
    basePath: "",
    contentPath: "content",
    siteUrl: "https://gl-backroom.cn/"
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

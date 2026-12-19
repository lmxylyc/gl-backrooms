/* ==========================================================
   GL 层群宇宙 · 页面生成器
   每个创作页面对应一个独立子网址: w/<slug>.html
   编辑保存时调用 buildPageHTML 生成完整静态页面
   ========================================================== */
(function (root) {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /* 属性上下文转义(额外转义引号, 防 meta/og 属性注入) */
  function escAttr(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /* 文件名安全化 */
  function sanitize(name) {
    return String(name || "").replace(/[\\/:*?"<>|\s]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  }

  /* 页面 slug: 优先标题, 其次编号 */
  function slugOf(meta) {
    var s = sanitize(meta && meta.title);
    if (s) return s;
    s = sanitize(meta && meta.id);
    return s || "untitled";
  }

  function pageURL(slug) {
    return "w/" + encodeURIComponent(slug) + ".html";
  }

  /* 字段区 HTML */
  function fieldsHTML(fields) {
    if (!fields || !fields.length) return "";
    var h = '<div class="p-fields">';
    fields.forEach(function (f) {
      if (!f || !f.k) return;
      h += '<div class="p-field"><span class="p-k">' + esc(f.k) + ": </span><span class=\"p-v\">" + esc(f.v) + "</span></div>";
    });
    h += "</div>";
    return h;
  }

  /* 完整独立页面 */
  function buildPageHTML(meta, bodyHtml, opts) {
    opts = opts || {};
    var title = (meta && meta.title) || "(未命名)";
    var id = (meta && meta.id) || "";
    var cat = (meta && meta.category) || "其他";
    var author = (meta && meta.author) || "佚名";
    var date = (meta && meta.date) || "";
    var tags = (meta && meta.tags || []).map(function (t) { return "#" + esc(t); }).join(" ");
    var slug = slugOf(meta);
    var desc = String(bodyHtml || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    var siteName = opts.siteName || "GL 层群宇宙";
    var editParam = encodeURIComponent((meta && meta.id) || slug);

    return '<!DOCTYPE html>\n' +
      '<html lang="zh-CN">\n' +
      '<head>\n' +
      '<meta charset="UTF-8">\n' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data:; connect-src \'self\' https://api.github.com https://raw.githubusercontent.com; font-src \'self\' data:; object-src \'none\'; base-uri \'self\'; form-action \'self\'">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">\n' +
      '<meta name="theme-color" content="#05080a">\n' +
      '<meta name="description" content="' + escAttr(desc) + '">\n' +
      '<meta property="og:title" content="' + escAttr(title) + ' · ' + escAttr(siteName) + '">\n' +
      '<meta property="og:description" content="' + escAttr(desc) + '">\n' +
      '<meta property="og:type" content="article">\n' +
      '<title>' + esc(title) + " · " + esc(siteName) + "</title>\n" +
      '<!-- 站标: R.O.R / GL 荧光绿标志 -->\n' +
      '<link rel="icon" href="../favicon.ico" sizes="any">\n' +
      '<link rel="icon" type="image/png" sizes="32x32" href="../favicon-32.png">\n' +
      '<link rel="icon" type="image/png" sizes="16x16" href="../favicon-16.png">\n' +
      '<link rel="icon" type="image/png" sizes="192x192" href="../favicon-192.png">\n' +
      '<link rel="apple-touch-icon" href="../apple-touch-icon.png">\n' +
      '<link rel="stylesheet" href="../css/style.css?v=20261212e">\n' +
      '<style>\n' +
      /* ---- 页面专属样式 ---- */
      ".p-top{position:fixed;top:0;left:0;right:0;height:calc(52px + env(safe-area-inset-top,0px));padding-top:env(safe-area-inset-top,0px);z-index:2400;background:rgba(5,8,10,.92);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border-bottom:1px solid var(--line-soft);display:flex;align-items:center;gap:.8rem;padding-left:.9rem;padding-right:.9rem;font-size:12.5px;}\n" +
      ".p-top a{color:var(--fg-bright);text-decoration:none;white-space:nowrap;}\n" +
      ".p-brand{letter-spacing:.18em;font-size:13px;}\n" +
      ".p-brand i{color:var(--jade);font-style:normal;margin:0 6px;opacity:.65;}\n" +
      ".p-brand .tb-logo{height:26px;width:auto;display:block;}\n" +
      ".p-nav{display:flex;gap:2px;margin-left:14px;flex:1;}\n" +
      ".p-nav a{padding:6px 10px;color:var(--fg-dim);font-size:12px;border-radius:2px;}\n" +
      ".p-nav a:hover{color:var(--fg-bright);background:rgba(120,214,174,.05);}\n" +
      ".p-nav a.active{color:var(--jade);}\n" +
      ".p-crumb{color:var(--fg-faint);font-size:11px;letter-spacing:.06em;white-space:nowrap;}\n" +
      ".p-main{max-width:820px;margin:0 auto;padding:calc(52px + 34px + env(safe-area-inset-top,0px)) clamp(16px,5vw,40px) 48px;}\n" +
      ".p-id{font-size:10.5px;letter-spacing:.08em;color:var(--amber);border:1px solid rgba(230,182,120,.28);border-radius:2px;padding:0 6px;}\n" +
      ".p-cat{font-size:10.5px;letter-spacing:.06em;color:#04120c;background:var(--jade);border-radius:2px;padding:0 6px;margin-left:6px;}\n" +
      ".p-title{font-family:var(--serif);font-weight:600;font-size:clamp(21px,2.6vw,28px);color:var(--fg-bright);margin:12px 0 8px;line-height:1.35;}\n" +
      ".p-meta{font-size:12px;color:var(--fg-dim);margin-bottom:16px;word-break:break-all;}\n" +
      ".p-fields{margin-bottom:14px;}\n" +
      ".p-field{padding:4px 0;border-bottom:1px dotted var(--line-dim);word-break:break-word;}\n" +
      ".p-k{color:var(--fg-dim);}\n" +
      ".p-v{white-space:pre-wrap;}\n" +
      ".p-body{font-size:clamp(13px,.5vw + 11.5px,14.5px);line-height:1.95;word-break:break-word;}\n" +
      ".p-body h2,.p-body h3,.p-body h4{font-family:var(--serif);font-weight:600;color:var(--fg-bright);margin:1.2em 0 .5em;line-height:1.4;}\n" +
      ".p-body h2{font-size:19px;border-bottom:1px solid var(--line-dim);padding-bottom:6px;}\n" +
      ".p-body h3{font-size:17px;}\n" +
      ".p-body h4{font-size:15px;}\n" +
      ".p-body p{margin:.5em 0;}\n" +
      ".p-body strong{color:var(--fg-bright);}\n" +
      ".p-body em{color:var(--amber);font-style:normal;}\n" +
      ".p-body code{background:var(--bg-2);border:1px solid var(--line-dim);border-radius:2px;padding:1px 5px;font-size:13px;color:var(--amber);}\n" +
      ".p-body pre.md-code{background:#03060a;border:1px solid var(--line-soft);border-radius:3px;padding:12px;overflow-x:auto;margin:.6em 0;}\n" +
      ".p-body pre.md-code code{border:none;background:none;padding:0;color:var(--fg);}\n" +
      ".p-body blockquote{border-left:3px solid var(--fg-dim);padding:4px 12px;margin:.6em 0;color:var(--fg-dim);}\n" +
      ".p-body ul,.p-body ol{margin:.5em 0 .5em 1.4em;}\n" +
      ".p-body li{margin:.2em 0;}\n" +
      ".p-body hr{border:none;border-top:1px dashed var(--line);margin:1em 0;}\n" +
      ".p-body a{color:var(--fg-bright);text-decoration:underline;}\n" +
      ".p-body img{max-width:100%;border-radius:3px;}\n" +
      ".md-table-wrap{overflow-x:auto;margin:.6em 0;}\n" +
      ".md-table{border-collapse:collapse;font-size:13px;min-width:100%;}\n" +
      ".md-table th,.md-table td{border:1px solid var(--line);padding:7px 10px;text-align:left;vertical-align:top;}\n" +
      ".md-table th{background:var(--bg-2);color:var(--fg-bright);white-space:nowrap;}\n" +
      ".p-siblings{max-width:820px;margin:26px auto 0;padding:14px clamp(16px,5vw,40px) 0;display:flex;justify-content:space-between;gap:12px;border-top:1px solid var(--line-soft);font-size:12px;}\n" +
      ".p-sib{color:var(--fg-bright);text-decoration:none;border:1px solid var(--hair,var(--line-soft));border-radius:2px;padding:6px 12px;max-width:48%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}\n" +
      ".p-sib:hover{color:var(--jade);border-color:var(--line-dim);}\n" +
      ".p-sib.none{color:var(--fg-faint);border-style:dashed;cursor:default;}\n" +
      ".p-foot{max-width:820px;margin:0 auto;padding:8px clamp(16px,5vw,40px) 40px;text-align:center;font-size:11.5px;color:var(--fg-faint);line-height:2;border-top:1px solid var(--line-soft);}\n" +
      ".p-foot a{color:var(--fg-bright);}\n" +
      "@media(max-width:760px){.p-nav{display:none;}.p-crumb{display:none;}}\n" +
      "</style>\n" +
      "</head>\n" +
      "<body>\n" +
      '<header class="p-top mono">\n' +
      '<a class="p-brand" href="../index.html" aria-label="R.O.R / GL 首页"><img class="tb-logo" src="../logo.png" width="384" height="150" alt="R.O.R / GL"></a>\n' +
      '<nav class="p-nav">\n' +
      '<a href="index.html#hero">概览</a>\n' +
      '<a href="index.html#ror">档案</a>\n' +
      '<a href="../archive.html" class="active">图书馆</a>\n' +
      '<a href="../editor/index.html?page=' + editParam + '">编辑本页</a>\n' +
      "</nav>\n" +
      '<span class="p-crumb dim">' + esc(cat) + " / " + esc(id || "") + "</span>\n" +
      "</header>\n" +
      '<main class="p-main">\n' +
      '<div class="p-id mono">' + esc(id || "?") + "</div><span class=\"p-cat mono\">" + esc(cat) + "</span>\n" +
      '<h1 class="p-title mono">' + esc(title) + "</h1>\n" +
      '<div class="p-meta mono">作者: ' + esc(author) + " · " + esc(date) + (tags ? " · " + tags : "") + "</div>\n" +
      '<article class="p-body">\n' +
      fieldsHTML(meta && meta.fields) +
      (bodyHtml || "") +
      "</article>\n" +
      '<nav class="p-siblings" aria-label="归档导航"></nav>\n' +
      "</main>\n" +
      '<footer class="p-foot mono">\n' +
      '<div>— EOF · ' + esc(siteName) + " 档案库 —</div>\n" +
      '<div><a href="../archive.html">← 返回档案库</a> · <a href="index.html">R.O.R 终端</a></div>\n' +
      "</footer>\n" +
      '<script src="../js/config.js?v=20261213a"></script>\n' +
      '<script src="../js/md.js?v=20261213a"></script>\n' +
      '<script src="../js/pagemaker.js?v=20261213a"></script>\n' +
      '<script src="../js/catalog.js?v=20261213a"></script>\n' +
      '<script src="../js/siblings.js?v=20261213a"></script>\n' +
      '<script src="../js/lux.js?v=20261213a"></script>\n' +
      '<script src="../js/chat.js?v=20261213a"></script>\n' +
      "</body>\n" +
      "</html>";
  }

  root.GLPage = {
    esc: esc,
    sanitize: sanitize,
    slugOf: slugOf,
    pageURL: pageURL,
    fieldsHTML: fieldsHTML,
    buildPageHTML: buildPageHTML
  };
})(window);
/* ==========================================================
   GL 层群宇宙 · 通用 Markdown 渲染器（零依赖）
   支持: 标题 / 粗斜体 / 行内代码 / 代码块 / 引用 / 列表 /
        表格 / 图片 / 超链接 / 分隔线 / 段落（自动转义 HTML）

   ── 超链接写法全表（改这里时，server/wiki.js 的 inline() 要同步改）──
   1. [显示文字](https://example.com)              行内链接
   2. [显示文字](https://example.com "悬停提示")     带标题
   3. [显示文字][标签]  +  [标签]: https://...       引用式链接
   4. https://example.com                         裸网址自动成链接
   5. [[[页面名]]] / [[[页面名|显示文字]]]          Wikidot 三重括号
   6. [[页面名]] / [[页面名|显示文字]]              双括号（与 5 等效）
   7. [[#锚点]]                                    页内锚点
   8. [[/lvl:index]] / [[lvl:gl-lvl-001]]          站内页面（开头 / 写不写都一样）
   9. [[https://example.com|显示文字]]             外链（走 [[ ]] 也可以）

   用法: mdRender(markdownText) -> HTML 字符串
   ========================================================== */
(function (root) {
  "use strict";

  /* 正文转义: & < > 转义, 引号留着给链接/属性规则处理 */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  /* 反转义: 把 esc() 的结果还原成原文（从已转义文本里取网址 / 页面名用） */
  function unesc(s) {
    return String(s == null ? "" : s)
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  }
  /* 属性值转义: 入参是原始文本 */
  function escAttrRaw(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /* URL 安全校验: 仅允许 http/https/mailto/锚点/站内相对路径,
     禁止 javascript: data: vbscript: 等可执行协议(防存储型 XSS); 拒绝协议相对(//)外链 */
  function safeUrl(u) {
    var t = String(u == null ? "" : u).trim();
    if (!t) return "";
    if (t.indexOf("//") === 0) return ""; /* 协议相对, 按外链拒绝 */
    if (/^(https?:|mailto:)/i.test(t)) return t;
    if (t.charAt(0) === "#" || t.charAt(0) === "/") return t;
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return ""; /* 其他协议一律拒绝 */
    return t; /* 相对路径 */
  }

  /* 占位符: 链接 / 图片 / 代码生成的 HTML 先存起来, 不参与后续规则,
     避免 **粗体** 之类的规则去改网址里的字符, 也避免裸网址规则重复匹配 */
  var ph = [];
  function phEmit(html) {
    ph.push(html);
    return "\u0001" + (ph.length - 1) + "\u0001";
  }

  /* 链接文字里的粗体 / 斜体 */
  function fmtLabel(t) {
    return String(t == null ? "" : t)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  }

  /* 拼一个 <a>: url 传原始文本, 属性里统一做完整转义 */
  function anchor(rawUrl, labelHtml, rawTitle) {
    var u = safeUrl(rawUrl);
    if (!u) return "";
    var external = /^https?:/i.test(u);
    return '<a href="' + escAttrRaw(u) + '"' +
      (rawTitle ? ' title="' + escAttrRaw(rawTitle) + '"' : "") +
      (external ? ' target="_blank" rel="noopener nofollow"' : "") +
      ">" + labelHtml + "</a>";
  }

  /* 内部页面链接 (wiki 链接)
     target 可以是: 页面名 / 分类:编号 / #页内锚点 / https:// 外链
     开头的 / 写不写都一样(不剥掉会拼出 "//页面" 这种协议相对网址, 浏览器会当成域名) */
  function wikiLink(rawTarget, labelEsc) {
    var t = String(rawTarget == null ? "" : rawTarget).trim();
    if (!t) return "";
    var page = t.replace(/^\/+/, "");   /* 开头的 / 写不写都一样 */
    var labelHtml = labelEsc && String(labelEsc).trim()
      ? fmtLabel(labelEsc)
      : fmtLabel(esc(page || t));
    if (t.charAt(0) === "#") { /* 页内锚点 */
      return '<a class="w-wikilink" href="' + escAttrRaw(t) + '">' + labelHtml + "</a>";
    }
    if (/^https?:\/\//i.test(t)) { /* 外链 */
      return anchor(t, labelHtml, "");
    }
    var href = "/" + encodeURIComponent(page).replace(/%3A/gi, ":").replace(/%2F/gi, "/");
    return '<a class="w-wikilink" href="' + escAttrRaw(href) + '">' + labelHtml + "</a>";
  }

  /* 引用式链接定义: [标签]: 网址 "标题" */
  var REF_RE = /^\s{0,3}\[([^\[\]]+)\]:\s*(\S+)(?:\s+"([^"]*)")?\s*$/;
  var refs = {};

  /* 行内格式 */
  function inline(s) {
    ph = [];
    s = esc(s);

    /* 行内代码 */
    s = s.replace(/`([^`]+)`/g, function (m, c) { return phEmit("<code>" + c + "</code>"); });

    /* 图片 ![alt](src "标题") */
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, function (m, alt, src, title) {
      var u = safeUrl(unesc(src));
      if (!u || u.charAt(0) === "#") return alt;
      return phEmit('<img src="' + escAttrRaw(u) + '" alt="' + escAttrRaw(unesc(alt)) + '"' +
        (title ? ' title="' + escAttrRaw(unesc(title)) + '"' : "") + ' loading="lazy">');
    });

    /* wiki 链接: 三重括号先跑, 再跑双括号, 免得 [[[页面]]] 被双括号规则截断 */
    s = s.replace(/\[\[\[([^\[\]|]+)(?:\s*\|\s*([^\]]+))?\]\]\]/g, function (m, target, label) {
      return phEmit(wikiLink(unesc(target), label || ""));
    });
    s = s.replace(/\[\[([^\[\]|]+)(?:\s*\|\s*([^\[\]]+))?\]\]/g, function (m, target, label) {
      return phEmit(wikiLink(unesc(target), label || ""));
    });

    /* 引用式链接 [显示文字][标签] */
    s = s.replace(/\[([^\[\]]+)\]\[([^\[\]]*)\]/g, function (m, label, id) {
      var key = String(id || label).trim().toLowerCase();
      var ref = refs[key];
      if (!ref) return m; /* 没有对应定义, 原样留着 */
      var html = anchor(ref.url, fmtLabel(label), ref.title || "");
      return html ? phEmit(html) : fmtLabel(label);
    });

    /* 行内链接 [显示文字](网址 "标题") */
    s = s.replace(/\[([^\[\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, function (m, label, href, title) {
      var html = anchor(unesc(href), fmtLabel(label), title ? unesc(title) : "");
      return html ? phEmit(html) : fmtLabel(label); /* 危险协议: 降级为纯文本 */
    });

    /* 裸网址自动成链接
       用严格的 URL 字符集匹配, 免得把后面的中文 / 句号一起吞进网址;
       句末标点再单独剥一层 */
    s = s.replace(/https?:\/\/[A-Za-z0-9\-._~%!$&()*+,;=:@\/?#\[\]]+/gi, function (m) {
      var url = m, tail = "";
      while (url.length && /[.,;:!?)\]}]$/.test(url)) {
        tail = url.charAt(url.length - 1) + tail;
        url = url.slice(0, -1);
      }
      if (!/^https?:\/\/[^\/?#\s]+/i.test(url)) return m; /* 至少得有主机名 */
      var html = anchor(unesc(url), url, "");
      return html ? phEmit(html) + tail : m;
    });

    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");

    /* 回填占位符（可能嵌套, 循环几次直到没有） */
    for (var guard = 0; guard < 5 && /\u0001\d+\u0001/.test(s); guard++) {
      s = s.replace(/\u0001(\d+)\u0001/g, function (m, i) { return ph[+i] || ""; });
    }
    return s;
  }

  function headingLevel(h) {
    var n = h.length;
    if (n <= 1) return 2;
    if (n === 2) return 3;
    return 4;
  }

  function isTableSep(line) {
    /* 分隔行必须含至少一个 "-", 避免把 "-" / "|" 普通行误判为表格 */
    return /^\s*\|?[\s:|-]*--+[\s:|-]*\|?\s*$/.test(line);
  }

  function renderTable(rows) {
    var html = '<div class="md-table-wrap"><table class="md-table"><thead><tr>';
    var header = rows[0].replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|");
    header.forEach(function (c) { html += "<th>" + inline(c.trim()) + "</th>"; });
    html += "</tr></thead><tbody>";
    for (var i = 2; i < rows.length; i++) {
      var cells = rows[i].replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|");
      html += "<tr>";
      cells.forEach(function (c) { html += "<td>" + inline(c.trim()) + "</td>"; });
      html += "</tr>";
    }
    html += "</tbody></table></div>";
    return html;
  }

  function mdRender(md) {
    if (!md) return "";
    var lines = String(md).replace(/\r\n/g, "\n").split("\n");
    var out = [];
    var i = 0;
    var listStack = []; // 栈: "ul" | "ol" | null

    /* 先抽走引用式链接的定义行（代码块里的不算）, 正文里不再显示它们 */
    refs = {};
    var body = [];
    var inFence = false;
    lines.forEach(function (ln) {
      if (/^\s*```/.test(ln)) { inFence = !inFence; body.push(ln); return; }
      if (!inFence) {
        var m = REF_RE.exec(ln);
        if (m) {
          var key = String(m[1]).trim().toLowerCase();
          if (!refs[key]) refs[key] = { url: m[2], title: m[3] || "" };
          return;
        }
      }
      body.push(ln);
    });
    lines = body;

    function closeListsTo(depth) {
      while (listStack.length > depth) {
        out.push("</" + listStack.pop() + ">");
      }
    }
    function openList(type) {
      listStack.push(type);
      out.push("<" + type + ">");
    }

    while (i < lines.length) {
      var line = lines[i];

      /* 代码围栏 */
      if (/^\s*```/.test(line)) {
        closeListsTo(0);
        var code = [];
        i++;
        while (i < lines.length && !/^\s*```/.test(lines[i])) { code.push(lines[i]); i++; }
        i++; // 跳过结束围栏
        out.push("<pre class=\"md-code\"><code>" + esc(code.join("\n")) + "</code></pre>");
        continue;
      }

      /* 表格 */
      if (/^\s*\|.*\|\s*$/.test(line) && lines[i + 1] && isTableSep(lines[i + 1])) {
        closeListsTo(0);
        var rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { rows.push(lines[i]); i++; }
        out.push(renderTable(rows));
        continue;
      }

      /* 标题 */
      var hm = line.match(/^(#{1,6})\s+(.*)$/);
      if (hm) {
        closeListsTo(0);
        var lv = headingLevel(hm[1]);
        out.push("<h" + lv + ">" + inline(hm[2]) + "</h" + lv + ">");
        i++;
        continue;
      }

      /* 分隔线 */
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        closeListsTo(0);
        out.push("<hr>");
        i++;
        continue;
      }

      /* 引用 */
      if (/^\s*>\s?/.test(line)) {
        closeListsTo(0);
        var q = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, "")); i++; }
        out.push("<blockquote>" + q.map(inline).join("<br>") + "</blockquote>");
        continue;
      }

      /* 无序列表 */
      var um = line.match(/^\s*[-*•]\s+(.*)$/);
      if (um) {
        if (!listStack.length || listStack[listStack.length - 1] !== "ul") { closeListsTo(0); openList("ul"); }
        out.push("<li>" + inline(um[1]) + "</li>");
        i++;
        continue;
      }

      /* 有序列表 */
      var om = line.match(/^\s*(\d+)[.、)]\s+(.*)$/);
      if (om) {
        if (!listStack.length || listStack[listStack.length - 1] !== "ol") { closeListsTo(0); openList("ol"); }
        out.push("<li>" + inline(om[2]) + "</li>");
        i++;
        continue;
      }

      closeListsTo(0);

      /* 空行 */
      if (/^\s*$/.test(line)) { i++; continue; }

      /* 段落（逐行 inline 后再拼 <br>, 否则 <br> 会被当成正文转义掉） */
      var para = [];
      while (i < lines.length &&
             !/^\s*$/.test(lines[i]) &&
             !/^\s*```/.test(lines[i]) &&
             !/^(#{1,6})\s+/.test(lines[i]) &&
             !/^\s*\|.*\|\s*$/.test(lines[i]) &&
             !/^\s*[-*•]\s+/.test(lines[i]) &&
             !/^\s*(\d+)[.、)]\s+/.test(lines[i]) &&
             !/^\s*>\s?/.test(lines[i])) {
        para.push(lines[i]);
        i++;
      }
      /* 兜底: 当前行像表格行(以 | 开头结尾)但没有 --- 分隔行时, 上面的表格分支不会命中,
         而这个 while 也会立刻退出 —— 不收下它就会一直不前, 死循环。
         这里把它当普通段落收下, 保证外层循环一定推进。 */
      if (!para.length && i < lines.length) { para.push(lines[i]); i++; }
      out.push("<p>" + para.map(inline).join("<br>") + "</p>");
    }

    closeListsTo(0);
    return out.join("\n");
  }

  root.mdRender = mdRender;
})(window);

/* ==========================================================
   GL 层群宇宙 · 通用 Markdown 渲染器（零依赖）
   支持: 标题 / 粗斜体 / 行内代码 / 代码块 / 引用 / 列表 /
        表格 / 链接 / 分隔线 / 段落（自动转义 HTML）
   用法: mdRender(markdownText) -> HTML 字符串
   ========================================================== */
(function (root) {
  "use strict";

  function esc(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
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

  /* 行内格式: 先抽出「行内代码 / 图片」为占位符, 其余规则处理完再回填,
     避免 `**x**` 在代码里被二次格式化 */
  var phInline = [];
  function inline(s) {
    phInline = [];
    s = esc(s);
    /* Wikidot 的 wiki 链接：[[[页面名]]] / [[[页面名 | 显示文字]]]
       目标页不存在时加 w-wikilink-new（服务端渲染时判断，这里先按链接输出） */
    s = s.replace(/\[\[\[([^\]|]+)(?:\s*\|\s*([^\]]+))?\]\]\]/g, function (m, target, label) {
      var t = String(target).trim();
      if (!t) return m;
      var href = "/" + encodeURIComponent(t).replace(/%3A/gi, ":").replace(/%2F/gi, "/");
      return '<a class="w-wikilink" href="' + esc(href).replace(/"/g, "&quot;") + '">' + (label ? label : t) + "</a>";
    });
    s = s.replace(/`([^`]+)`/g, function (m, c) {
      phInline.push("<code>" + c + "</code>");
      return "\u0001C" + (phInline.length - 1) + "\u0001";
    });
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, function (m, alt, href) {
      var u = safeUrl(href);
      if (!u || u.charAt(0) === "#") return esc(alt || "");
      phInline.push('<img src="' + esc(u) + '" alt="' + esc(alt) + '" loading="lazy">');
      return "\u0001I" + (phInline.length - 1) + "\u0001";
    });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, label, href) {
      var u = safeUrl(href);
      if (!u) return label;
      var external = /^https?:/i.test(u);
      return '<a href="' + esc(u) + '"' + (external ? ' target="_blank" rel="noopener nofollow"' : "") + ">" + label + "</a>";
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
    s = s.replace(/\u0001([IC])(\d+)\u0001/g, function (m, t, i) {
      return phInline[+i] || "";
    });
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

      /* 段落 */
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
      out.push("<p>" + inline(para.join("<br>")) + "</p>");
    }

    closeListsTo(0);
    return out.join("\n");
  }

  root.mdRender = mdRender;
})(window);
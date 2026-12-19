/* ==========================================================
   单条档案页 entry.html?id=<档案编号>
   唯一链接规则：每个档案一个稳定地址，不依赖 w/ 静态页是否已生成
   数据源: GL.catalog(共享缓存) 优先; 失败回退逐文件读取
   ========================================================== */
(function () {
  "use strict";

  var $ = function (s) { return document.querySelector(s); };
  var params = new URLSearchParams(location.search);
  var wantId = (params.get("id") || params.get("page") || "").trim();
  var box = $("#entry");
  var crumbId = $("#crumb-id");

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function enc(p) { return p.split("/").map(encodeURIComponent).join("/"); }

  function fail(msg) {
    box.innerHTML = '<div class="e-err">' + esc(msg) + '</div>' +
      '<p style="margin-top:16px"><a href="/archive">← 返回档案库</a>' +
      ' · <a href="/">维基主页</a>' +
      ' · <a href="' + location.pathname + location.search + '">重试</a></p>';
    document.title = "档案 · GL 层群宇宙";
  }

  /* 找不到档案时的提示：区分「真的没这编号」和「档案库读不到（服务在重启）」 */
  function notFoundMsg(wantId, list) {
    var ids = (list || []).map(function (m) { return m.id; }).filter(Boolean);
    if (!ids.length) {
      return "没有找到编号为「" + wantId + "」的档案。\n" +
        "档案库现在是空的 —— 若内容服务（/api/catalog）正在重启或不可用，稍后点下面的「重试」即可。";
    }
    return "没有找到编号为「" + wantId + "」的档案。\n现有编号：" + ids.join("、") +
      "\n档案页地址是 /分类:编号（例如 /lvl:" + String(ids[0]).toLowerCase() + "）。";
  }

  /* 自然序排序: 数字段按数值(GL-LVL-9 排在 GL-LVL-10 前) */
  function naturalCompare(a, b) {
    var na = String(a).match(/\d+|\D+/g) || [String(a)];
    var nb = String(b).match(/\d+|\D+/g) || [String(b)];
    var n = Math.min(na.length, nb.length);
    for (var i = 0; i < n; i++) {
      var da = parseInt(na[i], 10), db = parseInt(nb[i], 10);
      var ca = isNaN(da) ? na[i] : da, cb = isNaN(db) ? nb[i] : db;
      if (ca < cb) return -1;
      if (ca > cb) return 1;
    }
    return na.length - nb.length;
  }

  function readBody(hit) {
    var cfg = (window.GL && window.GL.config) || {};
    var REPO = cfg.repo || "lmxylyc/gl-backrooms";
    var base = String(hit.path || "");
    return fetch("/" + enc(base).replace(/^\/+/, ""), { cache: "no-store" })
      .then(function (r) { if (r.ok) return r.text(); throw new Error("HTTP " + r.status); })
      .catch(function () {
        return fetch("https://raw.githubusercontent.com/" + REPO + "/HEAD/" + enc(base), { cache: "no-store" })
          .then(function (r2) { if (r2.ok) return r2.text(); throw new Error("HTTP " + r2.status); });
      })
      .then(function (text) {
        if (/\.md$/i.test(base)) {
          var fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
          if (!fm) return null;
          var m = {};
          fm[1].split(/\r?\n/).forEach(function (line) {
            var i = line.indexOf(":");
            if (i > 0) m[line.slice(0, i).trim()] = line.slice(i + 1).trim();
          });
          m.body = text.replace(fm[0], "").replace(/^\n+/, "");
          return m;
        }
        try { return JSON.parse(text); } catch (e) { return null; }
      });
  }

  function render(meta, list) {
    var id = meta.id || "?";
    var cat = meta.category || "其他";
    var tags = (meta.tags || []).map(function (t) { return "#" + t; }).join(" ");
    crumbId.innerHTML = "<b>" + esc(id) + "</b>";

    var h = '<div class="e-head"><span class="e-id">' + esc(id) + "</span>" +
      '<span class="e-cat">' + esc(cat) + "</span></div>" +
      '<h1 class="e-title">' + esc(meta.title || "(未命名)") + "</h1>" +
      '<div class="e-meta">作者: ' + esc(meta.author || "佚名") +
      " · " + esc(meta.date || "") + (tags ? " · " + esc(tags) : "") + "</div>";

    var fields = (meta.fields || []).filter(function (f) { return f && f.k; });
    if (fields.length) {
      h += '<div class="e-fields">';
      fields.forEach(function (f) {
        h += '<div><span class="e-k">' + esc(f.k) + ": </span><span class=\"e-v\">" + esc(f.v) + "</span></div>";
      });
      h += "</div>";
    }

    if (meta.body && String(meta.body).trim()) {
      h += '<div class="e-body">' + (window.mdRender ? window.mdRender(meta.body) : esc(meta.body)) + "</div>";
    }

    /* 上一篇 / 下一篇（按编号自然序, 去重） */
    var seen = {};
    var ids = [];
    list.forEach(function (x) {
      var v = String(x.id || "");
      if (v && !seen[v]) { seen[v] = true; ids.push(v); }
    });
    ids.sort(naturalCompare);
    var i = ids.indexOf(String(id));
    h += '<nav class="e-sibs" aria-label="档案导航">';
    if (i < 0) {
      h += '<span class="none prev">◄ 导航不可用</span><span class="none next">导航不可用 ►</span>';
    } else {
      h += i > 0
        ? '<a class="prev" href="' + "entry.html?id=" + encodeURIComponent(ids[i - 1]) + '">◄ ' + esc(ids[i - 1]) + "</a>"
        : '<span class="none prev">◄ 已是第一篇</span>';
      h += i < ids.length - 1
        ? '<a class="next" href="' + "entry.html?id=" + encodeURIComponent(ids[i + 1]) + '">' + esc(ids[i + 1]) + " ►</a>"
        : '<span class="none next">已是最新一篇 ►</span>';
    }
    h += "</nav>";

    box.innerHTML = h;
    document.title = (meta.title || id) + " · GL 层群宇宙";
    var link = document.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "canonical";
      document.head.appendChild(link);
    }
    link.href = location.origin + location.pathname + "?id=" + encodeURIComponent(id);
  }

  if (!wantId) { fail("缺少档案参数。\n用法：entry.html?id=GL-LVL-001"); return; }

  /* ---- 回退: 无 GL.catalog 时(旧页面/静态镜像)逐文件读取 ---- */
  function legacy() {
    var cfg = (window.GL && window.GL.config) || {};
    var REPO = cfg.repo || "lmxylyc/gl-backrooms";
    var CONTENT = cfg.contentPath || "content";
    fetch("/api/list?dir=" + encodeURIComponent(CONTENT + "/archives"), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("no-api"); return r.json(); })
      .then(function (j) {
        if (!j || !Array.isArray(j.files)) throw new Error("no-api");
        return j.files;
      })
      .catch(function () {
        return fetch("https://api.github.com/repos/" + REPO + "/contents/" + enc(CONTENT + "/archives"), {
          headers: { Accept: "application/vnd.github+json" }, cache: "no-store"
        }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
      })
      .then(function (arr) {
        var files = (arr || []).filter(function (f) { return f.type === "file" && /\.json$/.test(f.name); });
        return Promise.all(files.map(function (f) {
          return fetch(enc(CONTENT + "/archives/" + f.name), { cache: "no-store" })
            .then(function (r) { return r.ok ? r.json() : null; })
            .catch(function () { return null; });
        })).then(function (all) {
          var list = all.filter(Boolean);
          var hit = list.filter(function (m) { return String(m.id || "") === wantId; })[0];
          if (!hit) { fail(notFoundMsg(wantId, list)); return; }
          render(hit, list);
        });
      })
      .catch(function (e) {
        fail("读取档案失败：" + (e && e.message ? e.message : e) + "\n（多半是网络或服务暂不可用，稍后重试）");
      });
  }

  var GL = window.GL || {};
  if (GL.catalog && GL.catalog.load) {
    GL.catalog.load().then(function (cat) {
      var items = (cat.archives || []).concat(cat.docs || []);
      var hit = null;
      items.forEach(function (m) { if (!hit && String(m.id || "") === wantId) hit = m; });
      if (!hit) {
        fail(notFoundMsg(wantId, items));
        return;
      }
      return readBody(hit).then(function (meta) {
        if (!meta) { fail("档案「" + wantId + "」内容读取失败，请重试。"); return; }
        render(meta, items);
      });
    }).catch(function () { legacy(); });
  } else {
    legacy();
  }
})();

/* ==========================================================
   GL 层群宇宙 · 写作沙盒
   左边写 Markdown，右边用 js/md.js 实时渲染。
   内容只存在本机 localStorage，不提交、不进仓库、不进档案库。
   ========================================================== */
(function () {
  "use strict";

  var KEY = "gl_sandbox_v1";

  function $(id) { return document.getElementById(id); }

  var ta = $("sb-src");
  var out = $("sb-out");
  var stat = $("sb-stat");
  if (!ta || !out) return;

  /* 载入用的示例模板：把常用写法和链接写法都摆一遍 */
  var TEMPLATE_FULL = [
    "# 页面标题（一级标题会渲染成页面的二级标题）",
    "",
    "这里是正文。第一段直接写就行，空行分段；同一段里换行会原样折行。",
    "站内互链写双括号：[[GL-LVL-001]] 或 [[GL-LVL-001|第一层级]]；",
    "Wikidot 的三重括号 [[[GL-LVL-001]]] 也照样认，两种随意混用。",
    "",
    "## 一、正文里怎么放链接",
    "",
    "行内链接 [R.O.R 终端](https://gl-backroom.cn/)，加悬停提示 [Backrooms 中文维基](https://backrooms-wiki-cn.wikidot.com/ \"参考的维基站\")。",
    "裸网址也能自己变成链接：https://gl-backroom.cn/ ，后面直接接中文也没事。",
    "同一个网址要写好几遍，就用引用式：[档案库][arc] 和 [沙盒][arc]，定义放哪儿都行。",
    "",
    "## 二、列表",
    "",
    "- 无序条目一",
    "- 无序条目二，里面塞个链接 [[lvl:gl-lvl-001|第一层级]]",
    "",
    "1. 有序条目一",
    "2. 有序条目二",
    "",
    "## 三、引用与强调",
    "",
    "> 引用块适合放教义、摘录或对白。",
    "",
    "**粗体**强调结论，*斜体*在站内渲染成琥珀色高亮，`行内代码`放专有名词。",
    "",
    "## 四、表格",
    "",
    "| 项目 | 说明 |",
    "| --- | --- |",
    "| 层级 | [[GL-LVL-001]] |",
    "| 外部 | [官网](https://gl-backroom.cn/) |",
    "",
    "## 五、图表（代码块）",
    "",
    "```",
    "+--------+--------+",
    "|  业    | 业力   |",
    "| 质料   | 形式   |",
    "+--------+--------+",
    "```",
    "",
    "---",
    "",
    "> 这一段在左边随便改，右边会立刻跟着变。",
    "",
    "[arc]: https://gl-backroom.cn/archive.html \"档案库\""
  ].join("\n");

  /* 首页嵌的迷你版用短一点的引导模板，别一上来就糊一大段 */
  var TEMPLATE_MINI = [
    "## 试着写两句",
    "",
    "左边随你改，右边立刻跟着变。",
    "",
    "站内互链：[[GL-LVL-001]] 或 [[GL-LVL-001|第一层级]]；",
    "外链：[R.O.R 终端](https://gl-backroom.cn/)，带提示也行 [维基](https://backrooms-wiki-cn.wikidot.com/ \"参考站\")；",
    "裸网址也认：https://gl-backroom.cn/ ，后面直接接中文也没事。",
    "",
    "- 列表一",
    "- 列表二，里面塞个链接 [[lvl:gl-lvl-001|第一层级]]",
    "",
    "> 引用块：归来并非抵达终点，而是朝向真如的永恒运动。",
    "",
    "**粗体** / *斜体（渲染成琥珀色）* / `行内代码`"
  ].join("\n");

  /* data-tpl="mini" → 首页迷你版 */
  var USE_MINI = ta.getAttribute("data-tpl") === "mini";
  var TEMPLATE = USE_MINI ? TEMPLATE_MINI : TEMPLATE_FULL;

  /* ---------------- 渲染 ---------------- */

  var flashTimer = null;

  function countStat(v) {
    if (!stat) return;
    var lines = v ? v.split("\n").length : 0;
    stat.textContent = "正文 " + v.length + " 字 · " + lines + " 行 · 草稿自动存本机";
  }

  function flash(msg) {
    if (!stat) return;
    stat.textContent = msg;
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(function () { flashTimer = null; countStat(ta.value); }, 2200);
  }

  function render() {
    var v = ta.value;
    if (typeof window.mdRender === "function") {
      out.innerHTML = v.trim()
        ? window.mdRender(v)
        : '<p class="sb-empty">← 左边随便写点什么，这里立刻出效果。</p>';
    } else {
      /* md.js 没加载成功时退化成纯文本，不让沙盒整个瘫掉 */
      out.textContent = v;
    }
    if (!flashTimer) countStat(v);
  }

  /* ---------------- 草稿存取 ---------------- */

  function save() {
    try { localStorage.setItem(KEY, ta.value); } catch (e) { /* 隐私模式等：忽略 */ }
  }

  function load() {
    var v = null;
    try { v = localStorage.getItem(KEY); } catch (e) { v = null; }
    return v;
  }

  /* ---------------- 光标处插入 ---------------- */

  function insert(text) {
    var s = ta.selectionStart, e = ta.selectionEnd;
    if (typeof s !== "number" || typeof e !== "number") {
      ta.value += text;
    } else {
      ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
      ta.selectionStart = ta.selectionEnd = s + text.length;
    }
    try { ta.focus(); } catch (err) { /* 忽略 */ }
    render();
    save();
  }

  /* ---------------- 按钮 ---------------- */

  ta.addEventListener("input", function () { save(); render(); });

  var btnTpl = $("sb-tpl");
  if (btnTpl) btnTpl.addEventListener("click", function () {
    if (ta.value.trim() && ta.value !== TEMPLATE) {
      if (!window.confirm("载入示例模板会覆盖当前的草稿，继续吗？")) return;
    }
    ta.value = TEMPLATE;
    render();
    save();
    flash("已载入示例模板");
  });

  var btnClear = $("sb-clear");
  if (btnClear) btnClear.addEventListener("click", function () {
    if (ta.value.trim() && !window.confirm("清空当前草稿？清空后无法撤销。")) return;
    ta.value = "";
    render();
    save();
    flash("已清空");
    try { ta.focus(); } catch (err) { /* 忽略 */ }
  });

  var btnCopy = $("sb-copy");
  if (btnCopy) btnCopy.addEventListener("click", function () {
    var v = ta.value;
    if (!v.trim()) { flash("还没有内容可以复制"); return; }
    var done = function () { flash("已复制 Markdown，可直接粘到创作端口"); };
    var fallback = function () {
      try {
        ta.focus();
        ta.select();
        var ok = document.execCommand("copy");
        if (ok) done(); else flash("复制失败，请手动选中复制");
      } catch (err) {
        flash("复制失败，请手动选中复制");
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(v).then(done, fallback);
    } else {
      fallback();
    }
  });

  /* ---------------- 速查表：实时渲染 + 一键插入 ---------------- */

  function renderDemos() {
    if (typeof window.mdRender !== "function") return;
    var demos = document.querySelectorAll(".sb-demo");
    for (var i = 0; i < demos.length; i++) {
      var md = demos[i].getAttribute("data-md");
      if (md == null) continue;
      demos[i].innerHTML = window.mdRender(md);
    }
  }

  function bindInserters() {
    var btns = document.querySelectorAll(".sb-ins");
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener("click", function () {
        var text = this.getAttribute("data-ins");
        if (text == null) return;
        insert(text);
      });
    }
  }

  /* ---------------- 启动 ---------------- */

  var draft = load();
  ta.value = (draft != null && draft !== "") ? draft : TEMPLATE;
  render();
  countStat(ta.value);
  renderDemos();
  bindInserters();
})();

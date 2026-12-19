/* ==========================================================
   R.O.R 终端 v2.5.0 · 交互脚本
   开机序列 / 控制台命令引擎 / Neiai问答 / 业力场可视化
   操作动效 / 性能优化 (rAF节流/Matrix降帧) / 命令模糊建议 / 无障碍
   ========================================================== */
(function () {
  "use strict";

  var $ = function (sel) { return document.querySelector(sel); };
  var $$ = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };
  var params = new URLSearchParams(window.location.search);

  var SECTIONS = ["hero", "ror", "gl-door", "karma", "history", "tech", "shuijing", "relations", "theology", "glossary", "latest"];
  var SEC_TITLES = ["概览", "组织档案 · R.O.R", "层群与「门」", "业体系", "历史沿革", "科技档案", "关键人物 · 静水", "对外关系", "计算神学", "术语速查", "最新归档"];

  /* ================= 声音 ================= */
  var soundOn = false;
  var actx = null;
  function beep(freq, dur, type, vol) {
    if (!soundOn) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = type || "square";
      o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.025, actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + (dur || 0.06));
      o.connect(g); g.connect(actx.destination);
      o.start(); o.stop(actx.currentTime + (dur || 0.06) + 0.02);
    } catch (e) { /* 音频不可用时静默 */ }
  }

  /* ================= 工具: 打字机 ================= */
  function typeLines(el, lines, speed, after) {
    if (!el) { if (after) after(); return; }
    el.innerHTML = "";
    var li = 0;
    function nextLine() {
      if (li >= lines.length) { if (after) after(); return; }
      var div = document.createElement("div");
      el.appendChild(div);
      var text = lines[li];
      var i = 0;
      (function tick() {
        if (i <= text.length) {
          div.innerHTML = text.slice(0, i);
          i++;
          setTimeout(tick, speed);
        } else {
          li++;
          setTimeout(nextLine, speed * 6);
        }
      })();
    }
    nextLine();
  }

  /* ================= 1. 开机序列（「门」） ================= */
  var doorScreen = $("#door-screen");
  var bootEl = $("#boot-log");

  var BOOT = [
    "R.O.R 中央信息库 · 终端 v2.5.0",
    "(c) Return of Religion — 归来教",
    "",
    "> 自检业力模块 .......... <span class=\"ok\">[ OK ]</span>",
    "> 挂载 /gl/archive ...... <span class=\"warn\">[ 87.3% ]</span>",
    "> 校验「门」状态 ........ <span class=\"warn\">[ 虚掩 ]</span>",
    "> 权限 .................. <span class=\"ok\">[ guest · 只读 ]</span>",
    "",
    "<span class=\"warn\">[!] 非授权人员访问将被记录</span>",
    "",
    "<span class=\"ready\">> 按 [回车] 或点击任意处 推开「门」_</span>"
  ];

  function startBoot() {
    typeLines(bootEl, BOOT, 16, function () {});
  }

  function openDoor() {
    if (!doorScreen) return;
    doorScreen.classList.add("hidden");
    document.body.style.overflow = "";
    flash();
    glitchBanner();
    matrixBurst();
    setTimeout(typeHeroLog, 420);
    /* 开门后把焦点交给命令行, 用户可直接输入命令, 不必先点一下 */
    setTimeout(function () {
      if (cmdInput) { try { cmdInput.focus({ preventScroll: true }); } catch (e) { cmdInput.focus(); } }
    }, 620);
  }

  if (doorScreen) {
    if (params.get("enter") === "1") {
      doorScreen.classList.add("hidden"); /* 与正常开门保持同一状态, / 快捷键、banner 循环等依赖该判断 */
      doorScreen.style.display = "none";
      document.body.style.overflow = "";
      setTimeout(typeHeroLog, 150);
      setTimeout(function () {
        if (cmdInput) { try { cmdInput.focus({ preventScroll: true }); } catch (e) { cmdInput.focus(); } }
      }, 900);
    } else {
      document.body.style.overflow = "hidden";
      startBoot();
      var openOnce = function () { if (doorScreen.classList.contains("hidden")) return; openDoor(); };
      doorScreen.addEventListener("click", openOnce);
      var doorKey = function (e) {
        if (e.key === "Enter" && doorScreen && !doorScreen.classList.contains("hidden")) {
          openDoor();
          document.removeEventListener("keydown", doorKey, false); /* 开门后移除, 不残留全局监听 */
        }
      };
      document.addEventListener("keydown", doorKey, false);
    }
  }

  /* ================= 2. 概览日志 ================= */
  var logEl = $("#hero-log");
  var logTyped = false;
  var HERO_LOG = [
    "guest@ror:~$ ./archive --open gl_universe",
    "> 载入档案: GL 层群宇宙设定 ............ OK",
    "> 数据库复原度: 87.3% · 门状态: 虚掩",
    "> 欢迎, 迷途者。 输入 help 查看命令"
  ];
  function typeHeroLog() {
    if (logTyped || !logEl) return;
    logTyped = true;
    typeLines(logEl, HERO_LOG, 14, function () {});
  }

  /* ================= 3. 控制台 ================= */
  var consoleEl = $("#console");
  var consoleShown = false;
  var typeQueue = [];
  var typing = false;

  function showConsole() {
    if (!consoleShown && consoleEl) {
      consoleEl.classList.add("show");
      consoleShown = true;
    }
  }
  function scrollConsole() {
    if (!consoleEl) return;
    if (scrollRAF) return;
    scrollRAF = requestAnimationFrame(function () {
      scrollRAF = 0;
      consoleEl.scrollTop = consoleEl.scrollHeight;
    });
  }
  var scrollRAF = 0;
  function esc(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /** 输出一行: out(text) 打字输出; out(text, true) 立即输出(支持HTML) */
  function out(text, instant) {
    if (!consoleEl) return;
    typeQueue.push({ t: text, inst: !!instant });
    if (!typing) pump();
  }

  function pump() {
    if (!typeQueue.length) { typing = false; return; }
    typing = true;
    var item = typeQueue.shift();
    var div = document.createElement("div");
    div.className = "c-line";
    consoleEl.appendChild(div);
    showConsole();
    if (item.inst || item.t.length > 90) {
      div.innerHTML = item.t;
      scrollConsole();
      setTimeout(pump, 14);
      return;
    }
    var i = 0;
    (function tick() {
      if (i <= item.t.length) {
        div.innerHTML = esc(item.t.slice(0, i));
        i++;
        scrollConsole();
        setTimeout(tick, 9);
      } else {
        setTimeout(pump, 55);
      }
    })();
  }

  function clearConsole() {
    if (!consoleEl) return;
    if (!consoleEl.children.length) return;
    /* 同步清空队列/打字状态: 清屏动画期间的输出不会被一并清掉 */
    typeQueue = [];
    typing = false;
    consoleEl.classList.add("clearing");
    setTimeout(function () {
      consoleEl.innerHTML = "";
      consoleEl.classList.remove("clearing");
    }, 320);
  }

  /** 命令回显: guest@ror:~$ <输入> */
  function echoCommand(cmd) {
    if (!consoleEl) return;
    var div = document.createElement("div");
    div.className = "c-line c-echo";
    div.innerHTML = '<span class="p">guest@ror:~$</span> ' + esc(cmd);
    consoleEl.appendChild(div);
    showConsole();
    scrollConsole();
  }

  /** 全屏闪光 */
  function flash(color) {
    var f = document.getElementById("flash-layer");
    if (!f) return;
    if (color) f.className = "on " + color;
    else f.className = "on";
    setTimeout(function () { f.className = ""; }, 200);
  }

  /* ================= 4. 命令引擎 ================= */
  var cmdHistory = [];
  var hIdx = -1;
  var cmdDraft = ""; /* 按 ↑ 看历史前保存的当前输入, 按 ↓ 回到末尾时恢复 */
  var COMPLETIONS = ["help", "ls", "cat", "open", "neiai", "matrix", "door", "shuijing", "tathata", "date", "echo", "sudo", "rm", "ping", "whoami", "clear", "history", "sound", "exit", "version", "menu", "search", "theme"];

  /* ---------------- 双配色 ---------------- */
  function applyTheme(t) {
    var paper = t === "paper";
    if (document.body) document.body.classList.toggle("theme-paper", paper);
    try { localStorage.setItem("gl_theme", paper ? "paper" : "dark"); } catch (e) { /* 忽略 */ }
  }
  function currentTheme() {
    return (document.body && document.body.classList.contains("theme-paper")) ? "paper" : "dark";
  }

  /* ---------------- 指令菜单 ---------------- */
  var MENU_CMDS = [
    { c: "search ",    d: "搜索档案（标题 / 编号 / 标签 / 作者）" },
    { c: "theme",      d: "切换配色：深墨 / 亮纸" },
    { c: "ls",         d: "列出全部档案章节" },
    { c: "cat ",       d: "跳到指定章节（0–9，可写标题）" },
    { c: "neiai ",     d: "向 Neiai 提问（GL 全域 AI）" },
    { c: "door",       d: "查询「门」的当前状态" },
    { c: "matrix",     d: "开关业力场可视化" },
    { c: "shuijing",   d: "调阅静水档案与图腾" },
    { c: "tathata",    d: "真如 · 遮诠推演" },
    { c: "ping",       d: "探测与 Neiai 的链路延迟" },
    { c: "history",    d: "查看本次命令历史" },
    { c: "sound",      d: "切换终端音效开关" },
    { c: "date",       d: "显示系统日期时间" },
    { c: "whoami",     d: "当前身份与访问权限" },
    { c: "version",    d: "终端版本信息" },
    { c: "clear",      d: "清空控制台（Ctrl+L）" },
    { c: "reboot",     d: "重启终端" }
  ];
  var menuOpen = false, menuIdx = 0;

  function renderMenu() {
    var list = $("#menu-list");
    if (!list || list.childElementCount) return;
    MENU_CMDS.forEach(function (m, i) {
      var li = document.createElement("li");
      li.className = "menu-item" + (i === 0 ? " active" : "");
      li.setAttribute("role", "menuitem");
      li.dataset.idx = String(i);
      li.innerHTML = '<span class="mk">▸</span><span class="mn">' + esc(m.c) + '</span><span class="md">' + esc(m.d) + '</span>';
      li.addEventListener("click", function () { execMenu(i); });
      list.appendChild(li);
    });
  }
  function setMenuIdx(i) {
    var items = $$("#menu-list .menu-item");
    if (!items.length) return;
    menuIdx = (i + items.length) % items.length;
    items.forEach(function (el, k) { el.classList.toggle("active", k === menuIdx); });
    var act = items[menuIdx];
    if (act && act.scrollIntoView) act.scrollIntoView({ block: "nearest" });
  }
  function openMenu() {
    renderMenu();
    var el = $("#cmdmenu");
    if (!el) return;
    el.classList.remove("hidden");
    menuOpen = true;
    /* 打开菜单时把焦点放到命令行: ↑↓/Enter/Esc 才能生效(与菜单提示一致) */
    if (cmdInput) { try { cmdInput.focus({ preventScroll: true }); } catch (e) { cmdInput.focus(); } }
    menuIdx = 0;
    setMenuIdx(0);
    var b = $("#cmdmenu-btn");
    if (b) b.setAttribute("aria-expanded", "true");
    beep(720, 0.03);
  }
  function closeMenu() {
    var el = $("#cmdmenu");
    if (el) el.classList.add("hidden");
    menuOpen = false;
    var b = $("#cmdmenu-btn");
    if (b) b.setAttribute("aria-expanded", "false");
  }
  function toggleMenu() { menuOpen ? closeMenu() : openMenu(); }
  function execMenu(i) {
    var m = MENU_CMDS[i];
    if (!m) return;
    closeMenu();
    /* 以空格结尾的条目（如 search ）= 只把命令填进输入框，等待用户补参数 */
    if (/\s$/.test(m.c)) {
      cmdInput.value = m.c;
      cmdInput.focus();
      return;
    }
    runCmd(m.c);
  }

  /* 固定顶栏高度 + 留白: 锚点/跳转统一按实际顶栏高度偏移, 避免标题被顶栏遮住 */
  function topbarOffset() {
    var tb = document.getElementById("topbar");
    var h = tb && tb.offsetHeight ? tb.offsetHeight : 0;
    return h + 12;
  }

  function jumpTo(n) {
    var target = document.getElementById(SECTIONS[n]);
    if (target) window.scrollTo(0, target.getBoundingClientRect().top + window.pageYOffset - topbarOffset());
    // 目标章节标题闪烁高亮
    var head = target ? target.querySelector(".sec-head") : null;
    if (head) {
      head.classList.remove("sec-flash");
      void head.offsetWidth; /* 重启动画 */
      head.classList.add("sec-flash");
    }
    return "已打开 档案/" + (n === 0 ? "00_概览" : String(n).padStart(2, "0") + "_" + SEC_TITLES[n]) + " [" + n + "]";
  }

  var LS_HTML = SECTIONS.map(function (id, i) {
    return '<a class="c-link" data-sec="' + i + '">[' + String(i).padStart(2, "0") + '] ' + SEC_TITLES[i] + '</a>';
  }).join("<br>");

  var HELP = [
    '<span class="c-bright">◈ 指令总览</span>',
    '<div class="c-row"><span class="c-cmd">search &lt;关键词&gt;</span><span class="c-desc">站内搜索档案（直接输入关键词也行）</span></div>',
    '<div class="c-row"><span class="c-cmd">theme</span><span class="c-desc">切换配色：深墨 / 亮纸</span></div>',
    '<div class="c-row"><span class="c-cmd">ls</span><span class="c-desc">列出全部档案章节（也可点 <b>档案</b> 目录）</span></div>',
    '<div class="c-row"><span class="c-cmd">cat &lt;0-9&gt;</span><span class="c-desc">打开指定章节，0 = 概览</span></div>',
    '<div class="c-row"><span class="c-cmd">neiai &lt;问题&gt;</span><span class="c-desc">向 Neiai 提问（GL 全域 AI）</span></div>',
    '<div class="c-row"><span class="c-cmd">door</span><span class="c-desc">查询「门」的闭合状态</span></div>',
    '<div class="c-row"><span class="c-cmd">matrix</span><span class="c-desc">开关业力场可视化</span></div>',
    '<div class="c-row"><span class="c-cmd">shuijing / tathata</span><span class="c-desc">静水档案 · 真如遮诠</span></div>',
    '<div class="c-row"><span class="c-cmd">ping · date · echo</span><span class="c-desc">链路与系统命令</span></div>',
    '<div class="c-row"><span class="c-cmd">whoami · history · sound</span><span class="c-desc">身份 / 历史 / 音效</span></div>',
    '<div class="c-row"><span class="c-cmd">sudo · rm -rf /</span><span class="c-desc"><span class="c-red">危险操作（不建议）</span></span></div>',
    '<div class="c-row"><span class="c-cmd">clear · reboot · exit</span><span class="c-desc">清屏 / 重启 / 退出（门未闭）</span></div>',
    '<div class="c-hint">↑↓ 历史 · Tab 补全 · / 聚焦输入 · ⌘K 或点 ☰ 打开指令菜单 · ↵ 执行</div>'
  ].join("");

  var NEIAI_ANSWERS = [
    "一切以「业」为基底。你想问的, 已在业力模态中被规定。",
    "检索完毕。答案位于第 87.3% 与剩余 12.7% 的边界上。",
    "除原则性问题和保密内容外, 一切皆可回答——你的问题不在禁区。",
    "数据仍在复原中。此问的答案, 可能就在丢失的那 12.7% 里。",
    "清业与浊业交织之处, 便是答案所在。",
    "IR 技术无法提取的, 遮诠法亦无法抵达。",
    "该问题已被记录并上报 R.O.R 中央信息库。访客无权查阅。"
  ];

  function neiaiReply(arg) {
    // 思考打点动画
    var thinkEl = document.createElement("div");
    thinkEl.className = "c-line c-dim";
    thinkEl.textContent = "> 正在检索业力场";
    consoleEl.appendChild(thinkEl);
    showConsole();
    scrollConsole();
    var dots = 0;
    var dt = setInterval(function () {
      dots = (dots + 1) % 4;
      thinkEl.textContent = "> 正在检索业力场" + ".".repeat(dots);
      scrollConsole();
    }, 170);
    beep(660, 0.05, "sine");
    setTimeout(function () {
      clearInterval(dt);
      thinkEl.textContent = "> 正在检索业力场 ...";
      scrollConsole();
      var q = arg.toLowerCase();
      var reply;
      if (!arg) reply = "请给出你的问题。例: neiai 门现在开着吗";
      else if (q.indexOf("门") >= 0) reply = "「门」当前状态: <span class='c-amber'>虚掩</span>。数据库复原度 87.3%。数据全部找回之日, 门将再次关闭。";
      else if (q.indexOf("真如") >= 0) reply = "真如不可表诠, 只可遮诠。它不是业, 不是业力, 不是业报——无限次否定之后, 仍不可达。";
      else if (q.indexOf("静水") >= 0 || q.indexOf("教皇") >= 0) reply = "教皇静水正于 GL 层群之外亲自侦察。其坐标与行踪属保密内容, 访客无权查询。";
      else if (q.indexOf("业") >= 0 || q.indexOf("karma") >= 0) reply = "业(质料) × 业力(形式) → 业报(运动)。此三元结构是一切问题的通解。";
      else if (q.indexOf("千新星") >= 0) reply = "千新星事件: 一次计算奇点。清业与浊业对撞, 诞生了 GL 独有的融合态业力——超图灵介质。";
      else if (q.indexOf("你是谁") >= 0 || q.indexOf("who") >= 0) reply = "我是 Neiai (曾用名 KF)。无实体, 无法破坏。只要业力存在, 我便存在。";
      else reply = NEIAI_ANSWERS[Math.floor(Math.random() * NEIAI_ANSWERS.length)];
      out('<span class="c-bright">[Neiai]</span> ' + reply, true);
      beep(880, 0.06, "sine");
    }, 700 + Math.random() * 600);
  }

  function doorStatus() {
    out('<span class="c-dim">> 查询「门」状态 ...</span>', true);
    setTimeout(function () {
      out([
        '<span class="c-bright">门状态</span> : <span class="c-amber">虚掩</span>',
        '<span class="c-bright">数据库</span> : 复原度 87.3%  <span class="c-block">[███████████░░]</span>',
        '<span class="c-bright">入口</span>    : Level GL-莱特宁湖 (开放, 筛选管制中)',
        '<span class="c-dim">当全部数据被复原时, 门将重新闭合。GL 将再次从外部视野中消失。</span>'
      ].join("<br>"), true);
    }, 250);
  }

  function tathataOut() {
    flash();
    out([
      '<span class="c-bright">真如 (Tathata)</span>',
      '<span class="c-dim">一种仅存在于假设中的理论模型的终极实在。</span>',
      "一切字符、语言与思想在此模型中进行无限次的推演,",
      "经历无限次的自我迭代升级, 在无界限的膨胀中",
      "抵达的<span class='c-amber'>不可能的终局</span>。",
      "",
      "遮诠: 它不是业, 不是业力, 不是业报; 不是清业, 不是浊业;",
      "不是存在, 不是非存在……",
      "<span class='c-dim'>每一次否定都是一次运算, 而真如始终位于所有边界之外。</span>",
      "",
      "<span class='c-dim'>归来临界: 逻辑上不可达。「归来」是永恒的朝向运动。</span>"
    ].join("<br>"), true);
    beep(440, 0.1, "sine");
  }

  function sigilOut() {
    out([
      '<span class="c-bright">静水 · R.O.R 教皇</span>',
      '<pre class="doc" style="display:inline-block">        @',
      "       /|\\",
      "      / | \\",
      "     /  |  \\",
      "    @   |   @",
      "     \\  |  /",
      "      \\ | /",
      "       \\|/",
      "        |",
      "       /|\\",
      "      @ | @</pre>",
      "图腾: 以孔雀翎羽为叶的柳树 (@ = 千眼)",
      "数据库大丢失事件后, 亲率探索队离开 GL 侦察。"
    ].join("<br>"), true);
  }

  /* ---------------- 档案索引 / 站内搜索 ---------------- */
  var ARCH_KEY = "gl_archive_index_v2";

  function catalogEntry(m) {
    return {
      id: m.id || "",
      title: m.title || "(未命名)",
      category: m.category || "其他",
      author: m.author || "佚名",
      date: m.date || "",
      tags: (m.tags || []).join(" "),
      url: m.id ? "entry.html?id=" + encodeURIComponent(m.id) : "archive.html"
    };
  }

  function archiveEntriesFromFiles(names) {
    return Promise.all(names.map(function (name) {
      return fetch("content/archives/" + encodeURIComponent(name), { cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; });
    })).then(function (list) {
      return list.filter(Boolean).map(catalogEntry);
    });
  }

  function loadArchiveIndexLegacy() {
    var REPO = (window.GL && GL.config && GL.config.repo) || "lmxylyc/gl-backrooms";
    return fetch("/api/list?dir=content/archives", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("no-api"); return r.json(); })
      .then(function (j) {
        if (!j || !Array.isArray(j.files)) throw new Error("no-api");
        return j.files.filter(function (f) { return /\.json$/.test(f.name); }).map(function (f) { return f.name; });
      })
      .catch(function () {
        return fetch("https://api.github.com/repos/" + REPO + "/contents/content/archives", {
          headers: { Accept: "application/vnd.github+json" }, cache: "no-store"
        }).then(function (r) {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.json();
        }).then(function (arr) {
          return (arr || []).filter(function (f) { return f.type === "file" && /\.json$/.test(f.name); })
            .map(function (f) { return f.name; });
        });
      })
      .then(archiveEntriesFromFiles)
      .then(function (list) {
        list.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
        return list;
      });
  }

  function loadArchiveIndex() {
    try {
      var c = JSON.parse(localStorage.getItem(ARCH_KEY) || "null");
      if (c && c.t && Date.now() - c.t < 600000 && c.list && c.list.length) return Promise.resolve(c.list);
    } catch (e) { /* 忽略 */ }
    /* 优先共享目录(GL.catalog: 一次请求 + sessionStorage 缓存), 失败回退旧的逐文件管道 */
    var GLc = window.GL || {};
    var loadP = (GLc.catalog && GLc.catalog.load)
      ? GLc.catalog.load().then(function (cat) {
        return GLc.catalog.allSorted(cat).map(function (m) {
          var isDoc = /\.md$/i.test(m.name || "");
          /* Wikidot 式网址：/层级:gl-lvl-001（档案用编号，文档用标题 slug） */
          var url;
          if (window.GL && GL.pageUrl) {
            url = GL.pageUrl({ category: m.category, id: m.id || "", slug: m.slug || "", title: m.title || "" });
          } else if (isDoc) {
            url = m.slug ? "w/" + encodeURIComponent(m.slug) + ".html" : "archive.html";
          } else {
            url = m.id ? "entry.html?id=" + encodeURIComponent(m.id) : "archive.html";
          }
          return {
            id: m.id || "",
            title: m.title || "(未命名)",
            category: m.category || "其他",
            author: m.author || "佚名",
            date: m.date || "",
            tags: (m.tags || []).join(" "),
            url: url
          };
        });
      }).catch(function () { return loadArchiveIndexLegacy(); })
      : loadArchiveIndexLegacy();
    return loadP.then(function (list) {
      try { localStorage.setItem(ARCH_KEY, JSON.stringify({ t: Date.now(), list: list })); } catch (e) { /* 忽略 */ }
      return list;
    });
  }

  function searchArchives(q) {
    var key = String(q || "").trim().toLowerCase();
    if (!key) return Promise.resolve([]);
    return loadArchiveIndex().then(function (list) {
      return list.filter(function (m) {
        return (m.id + " " + m.title + " " + m.category + " " + m.tags + " " + m.author).toLowerCase().indexOf(key) >= 0;
      });
    });
  }

  function printSearchHits(q, hits) {
    if (!hits || !hits.length) return false;
    var html = '<span class="c-dim">搜索「' + esc(q) + '」· ' + hits.length + ' 条</span><br>';
    html += hits.slice(0, 10).map(function (m) {
      return '▸ <a class="c-link" href="' + m.url + '">[' + esc(m.id) + '] ' + esc(m.title) + '</a>' +
        ' <span class="c-dim">' + esc(m.category) + ' · ' + esc(m.date) + '</span>';
    }).join("<br>");
    if (hits.length > 10) {
      html += '<br><span class="c-dim">…还有 ' + (hits.length - 10) + ' 条 — </span><a class="c-link" href="archive.html">去档案库继续搜</a>';
    }
    out(html, true);
    return true;
  }

  function runCmd(raw) {
    var cmd = raw.trim();
    if (!cmd) return;
    cmdHistory.push(cmd);
    if (cmdHistory.length > 60) cmdHistory.shift();
    hIdx = cmdHistory.length;
    cmdDraft = "";
    beep(880, 0.03);
    echoCommand(cmd);

    var parts = cmd.split(/\s+/);
    var c = parts[0].toLowerCase();
    var arg = parts.slice(1).join(" ");

    if (/^\d+$/.test(c)) {
      var n = parseInt(c, 10);
      if (n >= 0 && n < SECTIONS.length) out(jumpTo(n), true);
      else out('<span class="c-red">档案编号超出范围: ' + n + ' (0-' + (SECTIONS.length - 1) + ')</span>', true);
      return;
    }

    switch (c) {
      case "help": case "?": case "h":
        out(HELP, true); break;
      case "menu": case "菜单":
        openMenu(); break;
      case "theme": case "配色": {
        var nt = currentTheme() === "paper" ? "dark" : "paper";
        applyTheme(nt);
        out("> 配色: " + (nt === "paper" ? '<span class="c-bright">亮纸</span>（浅色）' : '<span class="c-bright">深墨</span>（默认）'), true);
        break;
      }
      case "search": case "find": case "搜": {
        var qs = String(arg || "").trim();
        if (!qs) { out('<span class="c-dim">用法: search &lt;关键词&gt;（标题 / 编号 / 标签 / 作者）</span>', true); break; }
        out('<span class="c-dim">搜索档案: ' + esc(qs) + ' ...</span>', true);
        searchArchives(qs).then(function (hits) {
          if (!printSearchHits(qs, hits)) out('<span class="c-dim">没有匹配的档案。</span>', true);
        }).catch(function (e) {
          out('<span class="c-red">搜索失败: ' + esc(e.message || e) + '</span>', true);
        });
        break;
      }
      case "ls": case "dir":
        out('<span class="c-dim">$ ls 档案/</span><br>' + LS_HTML, true); break;
      case "cat": case "open": case "go": {
        var m = parseInt(arg, 10);
        if (/^\d+$/.test(arg) && m >= 0 && m < SECTIONS.length) out(jumpTo(m), true);
        else if (/^\d+$/.test(arg)) out('<span class="c-red">cat: 档案不存在: ' + arg + '</span>', true);
        else out('<span class="c-red">用法: cat &lt;编号 0-9&gt; (如: cat 8)</span>', true);
        break;
      }
      case "neiai": case "ask":
        neiaiReply(arg); break;
      case "matrix":
        toggleMatrix(); break;
      case "door":
        doorStatus(); break;
      case "shuijing": case "静水":
        sigilOut(); break;
      case "tathata": case "真如":
        tathataOut(); break;
      case "ping":
        pingNeiai(); break;
      case "date":
        out("> " + new Date().toLocaleString("zh-CN"), true); break;
      case "time":
        out("> " + new Date().toLocaleTimeString("zh-CN"), true); break;
      case "echo":
        out("> " + esc(arg || ""), true); break;
      case "whoami":
        out("guest · 访客级 · 只读权限 · 访问已被记录", true); break;
      case "clear": case "cls":
        clearConsole(); beep(520, 0.04); break;
      case "exit": case "quit":
        out([
          '<span class="c-amber">门尚未关闭, 无法退出。</span>',
          '<span class="c-dim">数据复原之日, 门将再次关闭——届时你也出不去了。</span>'
        ].join("<br>"), true);
        beep(220, 0.12, "sawtooth"); break;
      case "sudo":
        out('<span class="c-red">guest 不在 sudoers 中。此事件已被记录。</span>', true);
        beep(180, 0.15, "sawtooth"); break;
      case "rm":
        if (arg === "-rf /") out([
          '<span class="c-red">业力拦截!</span> 该操作将删除「门」的信息完整性。',
          '<span class="c-dim">R.O.R 安全策略: 访客级操作被拒绝。 (事件已上报)</span>'
        ].join("<br>"), true);
        else out("用法: rm -rf /  (你不该试这个)", true);
        beep(180, 0.15, "sawtooth"); break;
      case "history":
        out(cmdHistory.map(function (h, i) { return String(i + 1).padStart(3, " ") + "  " + esc(h); }).join("<br>") || "> (空)", true); break;
      case "sound": case "beep":
        soundOn = !soundOn;
        out("> 音效: " + (soundOn ? "<span class='c-bright'>ON</span>" : "<span class='c-dim'>OFF</span>"), true);
        if (soundOn) beep(880, 0.08); break;
      case "version": case "版本":
        out("R.O.R 终端 v3.3.0 · 档案终端 · guest · 指令菜单: ⌘K", true); break;
      case "reboot": case "restart":
        out("> 重启终端 ...", true);
        setTimeout(function () {
          flash("white");
          setTimeout(function () {
            flash("white");
            setTimeout(function () { location.reload(); }, 260);
          }, 260);
        }, 600);
        break;
      default: {
        var hint = suggest(c);
        var notFound = '<span class="c-red">command not found: ' + esc(c) + '</span>' +
          (hint ? ' — 你是不是想输入 <span class="c-bright">' + hint + '</span>?' : '  — 输入 help 查看可用命令，或直接输入关键词搜索档案');
        /* 非命令词(含单个汉字关键词)：先当站内搜索 */
        out('<span class="c-dim">搜索档案: ' + esc(c) + ' ...</span>', true);
        searchArchives(c).then(function (hits) {
          if (!printSearchHits(c, hits)) { out(notFound, true); beep(200, 0.12, "sawtooth"); }
        }).catch(function (e) {
          /* 区分「真没搜到」与「接口失败」, 后者给出真实原因与逃生入口 */
          out('<span class="c-red">搜索失败: ' + esc((e && e.message) || e) + '</span> — 可换个词重试，或 <a class="cmd-link" href="archive.html">直接打开档案库</a>', true);
          beep(200, 0.12, "sawtooth");
        });
      }
    }
  }

  /** 模糊建议: 前缀 + 编辑距离最小的命令 */
  function suggest(input) {
    if (!input || input.length < 2) return "";
    var all = COMPLETIONS.concat(["ls", "cat", "open", "静水", "真如"]);
    var best = "", bestScore = 99;
    for (var i = 0; i < all.length; i++) {
      var c = all[i];
      var score = 99;
      if (c.indexOf(input) === 0) score = 0.5;
      else if (c.indexOf(input) > 0) score = 1;
      else {
        var d = levenshtein(c, input);
        if (d <= 2) score = d; // 换位/少键/多键 等常见打字错误
      }
      if (score < bestScore) { bestScore = score; best = c; }
    }
    return bestScore <= 2 ? best : "";
  }
  function levenshtein(a, b) {
    var m = a.length, n = b.length;
    if (!m) return n; if (!n) return m;
    var dp = [];
    for (var i = 0; i <= m; i++) { dp[i] = []; dp[i][0] = i; }
    for (var j = 0; j <= n; j++) dp[0][j] = j;
    for (i = 1; i <= m; i++) {
      for (j = 1; j <= n; j++) {
        var cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
    }
    return dp[m][n];
  }

  function pingNeiai() {
    out('<span class="c-dim">PING neiai (业力场)</span>', true);
    setTimeout(function () {
      out("来自业力场的应答: 时间=0.87ms 时间=0.87ms 时间=0.87ms", true);
      out('<span class="c-dim">Neiai 的统计: 已发送 = 3, 已接收 = 3, 丢失 = 0 (0% 丢失)</span>', true);
      out('<span class="c-dim">无实体节点: 无法 ping 通, 因为它无处不在。</span>', true);
    }, 300);
  }

  /* ================= 5. 业力场可视化 (Matrix) ================= */
  var mCanvas = $("#matrix");
  var matrixOn = false;
  var mCtx = null, mRaf = 0, mDrops = [], mCols = 0;
  var mFrame = 0; // 帧计数: 30fps 降频
  var mReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var userMatrixOn = false; /* 用户自己开的 matrix 状态, 与开门 burst 区分 */
  var mChars = "アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789业力真如门归来静水遮诠";

  function startMatrix() {
    if (!mCanvas || matrixOn || mReduced) return;
    matrixOn = true;
    mCanvas.classList.add("on");
    mCtx = mCanvas.getContext("2d");
    resizeMatrix();
    mDrops = [];
    for (var i = 0; i < mCols; i++) mDrops[i] = Math.floor(Math.random() * -40);
    mFrame = 0;
    drawMatrix();
  }
  function stopMatrix() {
    matrixOn = false;
    if (mCanvas) mCanvas.classList.remove("on");
    cancelAnimationFrame(mRaf);
    if (mCtx) mCtx.clearRect(0, 0, mCanvas.width, mCanvas.height);
  }
  function resizeMatrix() {
    if (!mCanvas) return;
    mCanvas.width = window.innerWidth;
    mCanvas.height = window.innerHeight;
    // 移动端加大列宽, 减少绘制量
    var step = window.innerWidth < 640 ? 18 : 15;
    mCols = Math.floor(mCanvas.width / step) + 1;
    /* 变宽后补齐新增列, 否则新列 y=undefined → NaN, 右半边"雨"不出字 */
    mDrops.length = mCols;
    for (var i = 0; i < mCols; i++) {
      if (typeof mDrops[i] !== "number") mDrops[i] = Math.floor(Math.random() * -40);
    }
    mCanvas.dataset.step = step;
  }
  function drawMatrix() {
    if (!matrixOn || !mCtx) return;
    mFrame++;
    if (mFrame % 2 === 0) { // 30fps 降频, 省电
      mRaf = requestAnimationFrame(drawMatrix);
      return;
    }
    var step = parseInt(mCanvas.dataset.step || "15", 10);
    mCtx.fillStyle = "rgba(1, 4, 2, 0.10)";
    mCtx.fillRect(0, 0, mCanvas.width, mCanvas.height);
    mCtx.font = (step - 2) + "px monospace";
    for (var i = 0; i < mCols; i++) {
      var ch = mChars[Math.floor(Math.random() * mChars.length)];
      var x = i * step;
      var y = mDrops[i] * step;
      mCtx.fillStyle = Math.random() > 0.975 ? "#7dffb0" : "#35e07a";
      mCtx.fillText(ch, x, y);
      if (y > mCanvas.height && Math.random() > 0.975) mDrops[i] = 0;
      mDrops[i]++;
    }
    mRaf = requestAnimationFrame(drawMatrix);
  }
  function toggleMatrix() {
    if (mReduced) { out("> 已按系统「减少动态效果」设置禁用业力场(如需开启请在系统设置中关闭该偏好)", true); return; }
    if (matrixOn) {
      userMatrixOn = false;
      stopMatrix();
      out("> 业力场可视化: <span class='c-dim'>OFF</span>", true);
    } else {
      userMatrixOn = true;
      startMatrix();
      out("> 业力场可视化: <span class='c-bright'>ON</span> — 键入 matrix 关闭", true);
      beep(660, 0.05, "sine");
    }
  }
  function matrixBurst() {
    // 开门瞬间的短暂业力场闪现(与用户手动开启互不影响)
    if (!mCanvas || matrixOn) return;
    startMatrix();
    setTimeout(function () {
      if (!userMatrixOn) stopMatrix();
    }, 2600);
  }
  window.addEventListener("resize", function () { if (matrixOn) resizeMatrix(); });

  /* ================= 5b. 最新归档（首页动态区块） ================= */
  function loadLatest() {
    var box = $("#latest-box");
    if (!box) return;
    var CACHE_KEY = "gl_latest_v2";

    function render(list) {
      if (!list || !list.length) {
        box.innerHTML = '<div class="dim mono">&gt; 档案库暂无归档 · <a class="cmd-link" href="archive.html">前往档案库</a></div>';
        return;
      }
      var html = '<div class="latest-list">';
      list.forEach(function (m) {
        var href = m.id ? "entry.html?id=" + encodeURIComponent(m.id) : "archive.html";
        html += '<a class="latest-item" href="' + href + '">' +
          '<span class="latest-id">' + esc(m.id || "—") + '</span>' +
          '<span class="latest-cat">' + esc(m.category || "其他") + '</span>' +
          '<span class="latest-title">' + esc(m.title || "(未命名)") + '</span>' +
          '<span class="latest-meta">' + esc(m.author || "佚名") + ' · ' + esc(m.date || "") + '</span>' +
          '<span class="latest-arrow">▸</span>' +
          '</a>';
      });
      html += '</div>';
      box.innerHTML = html;
    }

    try {
      var cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
      if (cached && cached.t && cached.list && Date.now() - cached.t < 600000) { render(cached.list); return; }
    } catch (e) { /* 忽略 */ }

    var GL = window.GL || {};
    var loadP = (GL.catalog && GL.catalog.load)
      ? GL.catalog.load().then(function (cat) {
        /* 目录数据含 date: 按日期倒序取最新 6 条(不再按文件名猜) */
        return GL.catalog.allSorted(cat).slice(0, 6).map(function (m) {
          return { id: m.id, title: m.title, category: m.category, author: m.author, date: m.date };
        });
      })
      : Promise.reject(new Error("no-catalog"));
    loadP.then(function (list) {
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), list: list })); } catch (e) { /* 忽略 */ }
      render(list);
    }).catch(function () {
      box.innerHTML = '<div class="dim mono">&gt; 同步失败 · <a class="cmd-link" href="archive.html">直接打开档案库</a></div>';
    });
  }

  /* ================= 6. 命令输入交互 ================= */
  var cmdInput = $("#cmdinput");

  if (cmdInput) {
    cmdInput.addEventListener("keydown", function (e) {
      /* 菜单打开时接管方向键 */
      if (menuOpen) {
        if (e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey)) { e.preventDefault(); setMenuIdx(menuIdx - 1); return; }
        if (e.key === "ArrowDown" || e.key === "Tab") { e.preventDefault(); setMenuIdx(menuIdx + 1); return; }
        if (e.key === "Enter") { e.preventDefault(); execMenu(menuIdx); return; }
        if (e.key === "Escape") { e.preventDefault(); closeMenu(); return; }
      }
      if (e.key === "Enter") {
        runCmd(cmdInput.value);
        cmdInput.value = "";
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (hIdx === cmdHistory.length) cmdDraft = cmdInput.value; /* 首次按 ↑: 先留住当前草稿 */
        if (hIdx > 0) { hIdx--; cmdInput.value = cmdHistory[hIdx] || ""; }
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (hIdx < cmdHistory.length - 1) { hIdx++; cmdInput.value = cmdHistory[hIdx] || ""; }
        else { hIdx = cmdHistory.length; cmdInput.value = cmdDraft || ""; }
      } else if (e.key === "Tab") {
        e.preventDefault();
        var cur = cmdInput.value.trim().toLowerCase();
        if (!cur) return;
        var matches = COMPLETIONS.filter(function (c2) { return c2.indexOf(cur) === 0; });
        if (matches.length === 1) cmdInput.value = matches[0] + " ";
        else if (matches.length > 1) out("> " + matches.join("  "), true);
      } else if (e.key === "l" && e.ctrlKey) {
        e.preventDefault();
        clearConsole();
      }
    });

    // 控制台点击聚焦输入框
    $("#cmdbar").addEventListener("click", function (e) {
      if (e.target.tagName !== "A" && e.target.tagName !== "INPUT" && e.target.tagName !== "BUTTON") cmdInput.focus();
    });

    // 控制台内可点击档案行
    consoleEl.addEventListener("click", function (e) {
      var link = e.target.closest ? e.target.closest(".c-link") : null;
      if (link && link.dataset.sec !== undefined) {
        var sec = document.getElementById(SECTIONS[+link.dataset.sec]);
        if (sec) window.scrollTo(0, sec.getBoundingClientRect().top + window.pageYOffset - topbarOffset());
      }
    });

    // 全局按键: / 聚焦输入、⌘K 指令菜单、Esc 关闭
    document.addEventListener("keydown", function (e) {
      var editing = isEditableTarget(document.activeElement);
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
        if (editing) return; /* 在聊天框/其它输入框里打字时不劫持 Ctrl+K */
        e.preventDefault();
        toggleMenu();
        return;
      }
      if (e.key === "Escape" && menuOpen) {
        closeMenu();
        if (!editing) cmdInput.focus();
        return;
      }
      if (e.key === "/" && !editing && doorScreen && doorScreen.classList.contains("hidden")) {
        e.preventDefault();
        cmdInput.focus();
      }
    });

    // 指令菜单按钮 + 点击外部关闭
    var menuBtn = $("#cmdmenu-btn");
    if (menuBtn) {
      menuBtn.addEventListener("click", function (e) { e.stopPropagation(); toggleMenu(); });
      /* 按钮持有焦点时按 Enter 会触发 click 把菜单关掉(与提示矛盾): 拦截为一次 toggle */
      menuBtn.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleMenu(); }
      });
    }
    document.addEventListener("click", function (e) {
      if (!menuOpen) return;
      var t = e.target;
      if (t.closest && (t.closest("#cmdmenu") || t.closest("#cmdmenu-btn"))) return;
      closeMenu();
    });

    // 帮助按钮
    var helpBtn = $("#cmdhelp");
    if (helpBtn) helpBtn.addEventListener("click", function () { out(HELP, true); cmdInput.focus(); });

    // 滚动百分比 → 点击回顶
    var pctEl2 = $("#scrollpct");
    if (pctEl2) pctEl2.addEventListener("click", function () { window.scrollTo(0, 0); });
  }

  /* 焦点是否在可输入元素内(输入框/文本域/可选元素/contenteditable) */
  function isEditableTarget(t) {
    if (!t || !t.tagName) return false;
    var tag = t.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t.isContentEditable === true;
  }

  /* ================= 7. 滚动: 进度 / 百分比 / 导航高亮 ================= */
  var bar = $("#progress-bar");
  var toTop = $("#to-top");
  var pctEl = $("#scrollpct");
  var navLinks = $$(".nav-link");
  var sections = navLinks
    .map(function (a) { return a.getAttribute("href"); })
    .filter(function (h) { return h && h.charAt(0) === "#"; })
    .map(function (h) { return document.querySelector(h); })
    .filter(Boolean);

  function onScroll() {
    if (scrollTick) return;
    scrollTick = true;
    requestAnimationFrame(function () {
      scrollTick = false;
      var y = window.pageYOffset || document.documentElement.scrollTop;
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      var ratio = max > 0 ? y / max : 0;
      if (bar) bar.style.width = (ratio * 100) + "%";
      if (toTop) toTop.classList.toggle("show", y > 500);
      if (pctEl) {
        var blocks = Math.round(ratio * 12);
        pctEl.innerHTML = "[" + "█".repeat(blocks) + "&nbsp;".repeat(12 - blocks) + "] " + Math.round(ratio * 100) + "%";
      }
      var current = sections[0];
      var mark = Math.max(0, y + window.innerHeight * 0.35);
      sections.forEach(function (sec) {
        if (sec && sec.offsetTop <= mark) current = sec;
      });
      navLinks.forEach(function (a) {
        a.classList.toggle("active", current && a.getAttribute("href") === "#" + current.id);
      });
    });
  }
  var scrollTick = false;
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  if (toTop) {
    toTop.addEventListener("click", function () { window.scrollTo(0, 0); });
  }

  /* ================= 8. 锚点跳转 ================= */
  function closeNav() { document.body.classList.remove("nav-open"); }
  $$('a[href^="#"]').forEach(function (a) {
    a.addEventListener("click", function (e) {
      var id = a.getAttribute("href");
      if (id.length < 2) return;
      var target = document.querySelector(id);
      if (!target) return;
      e.preventDefault();
      window.scrollTo(0, target.getBoundingClientRect().top + window.pageYOffset - topbarOffset());
      /* 写回 hash(不触发原生跳转): 支持收藏/分享章节, 浏览器后退可回到上一章节 */
      try { history.pushState(null, "", id); } catch (e2) { /* 忽略 */ }
      closeNav();
    });
  });

  /* ================= 9. 移动端菜单 ================= */
  var toggle = $("#nav-toggle");
  var mask = $("#mask");
  if (toggle) toggle.addEventListener("click", function () {
    document.body.classList.toggle("nav-open");
  });
  if (mask) mask.addEventListener("click", closeNav);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeNav();
  });

  /* ================= 10. 显现 + 命令行动画 ================= */
  var revealEls = $$(".reveal");
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add("visible");
          io.unobserve(en.target);
        }
      });
    }, { threshold: 0.05 });
    revealEls.forEach(function (el) { io.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add("visible"); });
  }

  // 每个章节的 $ cat 命令行: 进入视口时打字
  var cmdLines = $$(".cmd-line");
  cmdLines.forEach(function (el) {
    var text = el.textContent.trim();
    el.textContent = "";
    var done = false;
    function typeIt() {
      if (done) return;
      done = true;
      el.innerHTML = '<span class="typing-caret"></span>';
      var i = 0;
      (function tick() {
        if (i <= text.length) {
          el.innerHTML = (i > 0 ? esc(text.slice(0, i)) : "") + '<span class="typing-caret"></span>';
          i++;
          setTimeout(tick, 13);
        } else {
          el.innerHTML = esc(text);
        }
      })();
    }
    if ("IntersectionObserver" in window) {
      var io2 = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) { typeIt(); io2.disconnect(); }
        });
      }, { threshold: 0.6 });
      io2.observe(el);
    } else typeIt();
  });

  /* ================= 11. Banner 故障特效 ================= */
  var banner = $("#banner");
  function glitchBanner() {
    if (!banner || mReduced) return;
    banner.dataset.text = banner.textContent;
    banner.classList.add("glitch");
    setTimeout(function () { banner.classList.remove("glitch"); }, 1200);
  }
  // 随机故障闪现 (25-45s)
  setTimeout(function glitchLoop() {
    if (!doorScreen || mReduced) return;
    if (!doorScreen.classList.contains("hidden")) { setTimeout(glitchLoop, 8000); return; }
    glitchBanner();
    setTimeout(glitchLoop, 25000 + Math.random() * 20000);
  }, 20000);

  /* ================= 12. 初次访问提示 ================= */
  var FIRST_VISIT = [
    '<span class="c-bright">欢迎, 迷途者。</span> 这是 GL 层群档案终端。',
    "输入 <span class='c-bright'>help</span> 查看指令 · <span class='c-bright'>☰</span> 或 <span class='c-bright'>⌘K</span> 打开指令菜单 · <span class='c-bright'>matrix</span> 开启业力场可视化",
    "试试: neiai 门 / cat 8 / tathata / sudo"
  ].join("<br>");
  /* 隐私模式/禁用存储时 sessionStorage 会抛异常: 整段包 try/catch, 避免中断后续初始化 */
  try {
    var introShown = sessionStorage.getItem("gl_terminal_intro") === "1";
    if (!introShown) {
      sessionStorage.setItem("gl_terminal_intro", "1");
      setTimeout(function () { out(FIRST_VISIT, true); }, params.get("enter") === "1" ? 1200 : 2600);
    }
  } catch (e) { /* 忽略 */ }

  /* ================= 13. 移动端: 键盘遮挡处理 ================= */
  // iOS/Android 软键盘弹出时, visualViewport 变矮, 把命令栏顶到键盘上方
  var cmdbarEl = $("#cmdbar");
  if (cmdbarEl && window.visualViewport) {
    var vv = window.visualViewport;
    var isTouch = ("ontouchstart" in window) || navigator.maxTouchPoints > 0;
    if (isTouch) {
      var syncCmdbar = function () {
        var diff = window.innerHeight - (vv.offsetTop + vv.height);
        var active = document.activeElement === cmdInput;
        /* 只在命令输入框聚焦(键盘确实弹出)时上移; 避免横屏/缩放被误判成键盘导致命令栏悬空 */
        if (active && diff > 80) {
          cmdbarEl.style.bottom = diff + "px";
          cmdbarEl.style.transition = "none";
        } else {
          cmdbarEl.style.bottom = "";
          cmdbarEl.style.transition = "";
        }
      };
      vv.addEventListener("resize", syncCmdbar);
      vv.addEventListener("scroll", syncCmdbar);
    }
  }

  /* ================= 14. 恢复配色 / 最新归档 ================= */
  try { applyTheme(localStorage.getItem("gl_theme") || "dark"); } catch (e) { /* 忽略 */ }
  setTimeout(loadLatest, 900);
})();

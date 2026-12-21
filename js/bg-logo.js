/* ==========================================================
   GL 层群宇宙 · 背景站标小玩具（v2 · 不抢点击版）
   · 背景层飘着几个站标(logo-mark.png)，互相碰撞、撞边反弹
   · 鼠标：按住图标拖 / 甩出去（拖动超过 6px 才算拖，普通点击照常走）
   · 手机：长按图标 180ms 后拖；手指一上来就滑动页面 = 正常滚动，不会被抢
   · 陀螺仪：手机倾斜 → 图标往倾斜方向漂；摇一摇 → 全场弹开
   · 只有「真的拖动过」才吞掉紧随的那一次 click，其余点击一律放行
   · 左下角有开关 chip（记忆在 localStorage），关掉就彻底停
   · 关闭动效偏好(prefers-reduced-motion)时默认不启用
   ========================================================== */
(function () {
  "use strict";

  var canvas = document.getElementById("bg-logo-canvas");
  if (!canvas || typeof canvas.getContext !== "function") return;
  var ctx = canvas.getContext("2d");
  if (!ctx) return;

  var SRC = canvas.getAttribute("data-src") || "logo-mark.png";
  var STORE_ON = "gl_bg_logo_on";
  var STORE_HINT = "gl_bg_logo_hint";

  var reduced = false;
  try { reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { reduced = false; }

  var enabled = !reduced;
  try {
    var saved = localStorage.getItem(STORE_ON);
    if (saved === "1") enabled = !reduced;
    else if (saved === "0") enabled = false;
  } catch (e) { /* 忽略 */ }

  var img = new Image();
  var imgReady = false;
  img.onload = function () { imgReady = true; if (enabled) start(); };
  img.src = SRC;

  var DPR = Math.max(1, Math.min(window.devicePixelRatio || 1, 1.75));
  var W = 0, H = 0;
  var sprites = [];
  var spriteCache = {};
  var pending = null;      /* 按下但还没算拖动 */
  var drag = null;         /* 正在拖 */
  var suppressClick = false;
  var gyro = { x: 0, y: 0, on: false };
  var lastShake = 0;
  var gyroReady = false;
  var rafId = 0, lastT = 0, running = false;
  var chip = document.getElementById("bg-chip");
  var hint = document.getElementById("bg-hint");

  function now() { return performance.now ? performance.now() : Date.now(); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  /* ---------- 尺寸 ---------- */
  function resize() {
    W = Math.max(1, window.innerWidth);
    H = Math.max(1, window.innerHeight);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (ctx.imageSmoothingQuality) ctx.imageSmoothingQuality = "high";
    sprites.forEach(function (s) {
      s.x = clamp(s.x, s.r, W - s.r);
      s.y = clamp(s.y, s.r, H - s.r);
    });
  }

  /* ---------- 建图标 ---------- */
  function spawn() {
    var small = Math.min(W, H);
    var base = clamp(Math.round(small * 0.065), 24, 46);
    var n = W < 620 ? 4 : (W < 1100 ? 5 : 6);
    sprites = [];
    for (var i = 0; i < n; i++) {
      var r = base * rnd(0.8, 1.2);
      sprites.push({
        x: rnd(r, Math.max(r + 1, W - r)),
        y: rnd(r, Math.max(r + 1, H - r)),
        vx: rnd(-0.18, 0.18),
        vy: rnd(-0.18, 0.18),
        r: r,
        a: rnd(-0.5, 0.5),
        va: rnd(-0.003, 0.003),
        held: false,
        alpha: rnd(0.18, 0.3)
      });
    }
  }

  /* ---------- 预渲染光晕精灵（避免每帧 shadowBlur, 省电省卡） ---------- */
  function spriteOf(r) {
    var key = Math.round(r);
    if (spriteCache[key]) return spriteCache[key];
    var pad = Math.ceil(r * 0.28);
    var size = Math.round((r * 2 + pad * 2) * DPR);
    var c = document.createElement("canvas");
    c.width = c.height = size;
    var g = c.getContext("2d");
    if (!g) return null;
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.shadowColor = "rgba(163, 240, 55, 0.38)";
    g.shadowBlur = r * 0.2;
    g.drawImage(img, pad, pad, r * 2, r * 2);
    var sp = { c: c, size: r * 2 + pad * 2 };
    spriteCache[key] = sp;
    return sp;
  }

  /* ---------- 物理 ---------- */
  function physics(dt) {
    var k = clamp(dt / 16.667, 0, 2.2);
    var ax = gyro.on ? gyro.x * 0.07 : 0;
    var ay = gyro.on ? gyro.y * 0.07 : 0;
    var i, j, s, o;

    for (i = 0; i < sprites.length; i++) {
      s = sprites[i];
      if (s.held) continue;
      s.vx += ax * k;
      s.vy += ay * k;
      s.vx *= Math.pow(0.992, k);
      s.vy *= Math.pow(0.992, k);
      if (Math.abs(s.vx) < 0.012 && Math.abs(s.vy) < 0.012) {
        s.vx += rnd(-0.004, 0.004) * k;
        s.vy += rnd(-0.004, 0.004) * k;
      }
      s.x += s.vx * k;
      s.y += s.vy * k;
      s.a += s.va * k;
      s.va *= Math.pow(0.988, k);

      if (s.x < s.r) { s.x = s.r; s.vx = Math.abs(s.vx) * 0.82; s.va += rnd(-0.006, 0.006); }
      else if (s.x > W - s.r) { s.x = W - s.r; s.vx = -Math.abs(s.vx) * 0.82; s.va += rnd(-0.006, 0.006); }
      if (s.y < s.r) { s.y = s.r; s.vy = Math.abs(s.vy) * 0.82; s.va += rnd(-0.006, 0.006); }
      else if (s.y > H - s.r) { s.y = H - s.r; s.vy = -Math.abs(s.vy) * 0.82; s.va += rnd(-0.006, 0.006); }
    }

    for (i = 0; i < sprites.length; i++) {
      for (j = i + 1; j < sprites.length; j++) {
        s = sprites[i]; o = sprites[j];
        var dx = o.x - s.x, dy = o.y - s.y;
        var dist = Math.sqrt(dx * dx + dy * dy) || 0.0001;
        var minD = s.r + o.r;
        if (dist >= minD) continue;
        var nx = dx / dist, ny = dy / dist;
        var overlap = (minD - dist) / 2;
        if (!s.held) { s.x -= nx * overlap; s.y -= ny * overlap; }
        if (!o.held) { o.x += nx * overlap; o.y += ny * overlap; }
        var vn = (o.vx - s.vx) * nx + (o.vy - s.vy) * ny;
        if (vn > 0) continue;
        var imp = -(1 + 0.86) * vn / 2;
        if (!s.held) { s.vx -= imp * nx; s.vy -= imp * ny; }
        if (!o.held) { o.vx += imp * nx; o.vy += imp * ny; }
        s.va += rnd(-0.005, 0.005);
        o.va += rnd(-0.005, 0.005);
      }
    }
  }

  /* ---------- 绘制 ---------- */
  function draw() {
    ctx.clearRect(0, 0, W, H);
    if (!imgReady) return;
    for (var i = 0; i < sprites.length; i++) {
      var s = sprites[i];
      var sp = spriteOf(s.r);
      if (!sp) continue;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.a);
      ctx.globalAlpha = s.held ? 0.92 : s.alpha;
      ctx.drawImage(sp.c, -sp.size / 2, -sp.size / 2, sp.size, sp.size);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- 循环 ---------- */
  function loop(t) {
    if (!running) return;
    if (!lastT) lastT = t;
    var dt = t - lastT;
    lastT = t;
    if (dt > 120) dt = 16.667;
    physics(dt);
    draw();
    rafId = requestAnimationFrame(loop);
  }
  function start() {
    if (!enabled || running) return;
    running = true;
    lastT = 0;
    rafId = requestAnimationFrame(loop);
  }
  function stop() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }
  function clearCanvas() {
    try { ctx.clearRect(0, 0, W, H); } catch (e) { /* 忽略 */ }
  }

  /* ---------- 命中测试 ---------- */
  function hitTest(x, y) {
    for (var i = sprites.length - 1; i >= 0; i--) {
      var s = sprites[i];
      var dx = x - s.x, dy = y - s.y;
      if (dx * dx + dy * dy <= s.r * s.r * 0.9) return s;
    }
    return null;
  }

  /* 开机「门」还盖着的时候不要抢交互 */
  function covered() {
    var d = document.getElementById("door-screen");
    if (!d) return false;
    if (d.style.display === "none") return false;
    return !d.classList.contains("hidden");
  }

  function clearPending() {
    if (pending && pending.timer) clearTimeout(pending.timer);
    pending = null;
  }

  function startDrag() {
    if (!pending || drag) return;
    drag = pending;
    pending = null;
    drag.lastX = drag.x0; drag.lastY = drag.y0; drag.lastT = now();
    drag.vx = 0; drag.vy = 0;
    drag.s.held = true;
    drag.s.va = 0;
    if (drag.timer) { clearTimeout(drag.timer); drag.timer = 0; }
    document.body.classList.add("bg-dragging");
    ensureGyro();      /* 抓图标 = 用户手势, 正好用来申请 iOS 动作权限 */
    start();
  }

  /* ---------- 指针事件（不拦默认行为, 只有确定在拖时才接管） ---------- */
  function onDown(e) {
    if (!enabled || !imgReady || covered()) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType !== "touch") return;
    if (pending || drag) return;
    var s = hitTest(e.clientX, e.clientY);
    if (!s) return;
    var touch = (e.pointerType === "touch" || e.pointerType === "pen");
    pending = {
      s: s, id: e.pointerId, x0: e.clientX, y0: e.clientY,
      ox: s.x - e.clientX, oy: s.y - e.clientY,
      touch: touch, timer: 0
    };
    if (touch) {
      /* 手机：长按 180ms 才抓，否则当作正常滑动 */
      pending.timer = setTimeout(function () {
        if (pending && !drag) startDrag(); else clearPending();
      }, 180);
    }
  }

  function onMove(e) {
    if (pending) {
      var dx0 = e.clientX - pending.x0, dy0 = e.clientY - pending.y0;
      var d2 = dx0 * dx0 + dy0 * dy0;
      if (pending.touch) {
        if (d2 > 81) clearPending();       /* 手指先动了 = 在滚页面, 不抓 */
        return;
      }
      if (d2 > 36) startDrag();            /* 鼠标: 移动 >6px 才算拖 */
    }
    if (!drag) return;
    var t = now();
    var dt = Math.max(1, t - drag.lastT);
    var s = drag.s;
    s.x = clamp(e.clientX + drag.ox, s.r, W - s.r);
    s.y = clamp(e.clientY + drag.oy, s.r, H - s.r);
    var nx = (e.clientX - drag.lastX) / dt * 16.667;
    var ny = (e.clientY - drag.lastY) / dt * 16.667;
    drag.vx = drag.vx * 0.6 + nx * 0.4;
    drag.vy = drag.vy * 0.6 + ny * 0.4;
    drag.lastX = e.clientX; drag.lastY = e.clientY; drag.lastT = t;
    s.va = clamp(nx * 0.0012, -0.05, 0.05);
    start();
  }

  function endDrag() {
    if (pending) clearPending();
    if (!drag) return;
    var s = drag.s;
    s.held = false;
    s.vx = clamp(drag.vx, -26, 26);
    s.vy = clamp(drag.vy, -26, 26);
    drag = null;
    document.body.classList.remove("bg-dragging");
    /* 只有真的拖过, 才吞掉紧随的一次 click */
    suppressClick = true;
    setTimeout(function () { suppressClick = false; }, 120);
  }

  function onClickCapture(e) {
    if (!suppressClick) return;
    suppressClick = false;
    try { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); } catch (e2) { /* 忽略 */ }
  }

  /* 拖动期间才阻止触摸滚动（其他时候完全放行） */
  function onTouchMove(e) {
    if (drag && e.cancelable) { try { e.preventDefault(); } catch (e2) { /* 忽略 */ } }
  }

  /* ---------- 手机: 陀螺仪 / 摇一摇 ---------- */
  function onOrient(e) {
    if (e.gamma == null && e.beta == null) return;
    gyro.x = clamp((e.gamma || 0) / 45, -1, 1);
    gyro.y = clamp(((e.beta || 0) - 40) / 45, -1, 1);   /* 40° 为手持自然角 */
    gyro.on = true;
    start();
  }
  function onMotion(e) {
    var a = e.accelerationIncludingGravity || e.acceleration;
    if (!a || a.x == null) return;
    var mag = Math.sqrt((a.x || 0) * (a.x || 0) + (a.y || 0) * (a.y || 0) + (a.z || 0) * (a.z || 0));
    var t = now();
    if (mag > 16 && t - lastShake > 260) { lastShake = t; shakeImpulse(); }
  }
  function shakeImpulse() {
    sprites.forEach(function (s) {
      var ang = rnd(0, Math.PI * 2), p = rnd(4, 11);
      s.vx += Math.cos(ang) * p;
      s.vy += Math.sin(ang) * p;
      s.va += rnd(-0.02, 0.02);
    });
    start();
  }
  function startOrientation() {
    if (gyroReady) return;
    gyroReady = true;
    try {
      window.addEventListener("deviceorientation", onOrient, { passive: true });
      window.addEventListener("devicemotion", onMotion, { passive: true });
    } catch (e) { /* 忽略 */ }
    if (!("ontouchstart" in window) && !(navigator.maxTouchPoints > 0)) gyro.on = false;
  }
  function ensureGyro() {
    if (gyroReady) return;
    var DOE = window.DeviceOrientationEvent;
    if (!DOE) return;
    if (typeof DOE.requestPermission === "function") {
      DOE.requestPermission().then(function (st) { if (st === "granted") startOrientation(); }).catch(function () { /* 忽略 */ });
    } else {
      startOrientation();
    }
  }

  /* ---------- 开关 ---------- */
  function paintChip() {
    if (!chip) return;
    chip.classList.toggle("off", !enabled);
    chip.setAttribute("aria-pressed", enabled ? "true" : "false");
    var t = chip.querySelector(".bg-label");
    if (t) t.textContent = enabled ? "背景图标 · 开" : "背景图标 · 关";
  }
  function applyEnabled(on) {
    enabled = !!on;
    try { localStorage.setItem(STORE_ON, enabled ? "1" : "0"); } catch (e) { /* 忽略 */ }
    paintChip();
    if (enabled) {
      if (!sprites.length) { resize(); spawn(); }
      start();
    } else {
      stop();
      clearCanvas();
    }
  }

  /* ---------- 调试钩子 ---------- */
  try {
    window.__bgLogoSprite = function () {
      return sprites.map(function (s) {
        return { x: Math.round(s.x), y: Math.round(s.y), r: Math.round(s.r), vx: +s.vx.toFixed(2), vy: +s.vy.toFixed(2), held: s.held };
      });
    };
    window.__bgLogoShake = shakeImpulse;
    window.__bgLogoToggle = applyEnabled;
  } catch (e) { /* 忽略 */ }

  /* ---------- 事件 ---------- */
  window.addEventListener("pointerdown", onDown, true);
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", endDrag, true);
  window.addEventListener("pointercancel", endDrag, true);
  window.addEventListener("blur", endDrag);
  window.addEventListener("click", onClickCapture, true);
  window.addEventListener("touchmove", onTouchMove, { passive: false });
  window.addEventListener("resize", function () { if (enabled) { resize(); start(); } }, { passive: true });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stop(); else if (enabled) start();
  });
  if (chip) chip.addEventListener("click", function () { applyEnabled(!enabled); });

  /* ---------- 初始化 ---------- */
  resize();
  spawn();
  paintChip();
  if (enabled) draw(); else clearCanvas();

  function kick() {
    if (!enabled) return;
    start();
    if (!hint) return;
    try {
      if (localStorage.getItem(STORE_HINT) === "1") return;
      localStorage.setItem(STORE_HINT, "1");
    } catch (e) { /* 忽略 */ }
    hint.classList.add("show");
    setTimeout(function () { hint.classList.remove("show"); }, 5600);
  }
  if (document.readyState === "complete") setTimeout(kick, 500);
  else window.addEventListener("load", function () { setTimeout(kick, 500); });
})();

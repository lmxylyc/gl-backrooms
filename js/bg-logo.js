/* ==========================================================
   GL 层群宇宙 · 背景站标物理玩具
   - 背景层飘着几个站标(logo-mark.png), 会互相碰撞、撞墙反弹
   - 鼠标/手指按住就能拖, 甩手扔出去(带惯性、摩擦力)
   - 手机: 陀螺仪倾斜 → 朝倾斜方向漂; 摇一摇 → 全场弹开
   只依赖 canvas 2D, 无第三方库; 关闭动效偏好时自动不启用。
   ========================================================== */
(function () {
  "use strict";

  /* 减弱动效偏好: 不启用 */
  try {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  } catch (e) { /* 忽略 */ }

  var canvas = document.getElementById("bg-logo-canvas");
  if (!canvas || typeof canvas.getContext !== "function") return;
  var ctx = canvas.getContext("2d");
  if (!ctx) return; /* 无 canvas 能力(或组件测试环境)时静默跳过 */
  var SRC = canvas.getAttribute("data-src") || "logo-mark.png";

  var img = new Image();
  var imgReady = false;
  img.onload = function () { imgReady = true; };
  img.src = SRC;

  var DPR = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
  var W = 0, H = 0;
  var sprites = [];
  var drag = null;
  var suppressClickUntil = 0;
  var gyro = { x: 0, y: 0, on: false };
  var lastShake = 0;
  var rafId = 0, lastT = 0;
  var running = false;

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  /* ---------------- 尺寸 ---------------- */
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

  /* ---------------- 建立图标 ---------------- */
  function spawn() {
    var small = Math.min(W, H);
    var base = clamp(Math.round(small * 0.085), 30, 74);
    var n = W < 620 ? 5 : (W < 1100 ? 6 : 8);
    sprites = [];
    for (var i = 0; i < n; i++) {
      var r = base * rnd(0.72, 1.18);
      sprites.push({
        x: rnd(r, Math.max(r + 1, W - r)),
        y: rnd(r, Math.max(r + 1, H - r)),
        vx: rnd(-0.22, 0.22),
        vy: rnd(-0.22, 0.22),
        r: r,
        a: rnd(-0.5, 0.5),
        va: rnd(-0.0035, 0.0035),
        held: false,
        alpha: rnd(0.34, 0.5)
      });
    }
  }

  /* ---------------- 物理 ---------------- */
  function physics(dt) {
    var k = clamp(dt / 16.667, 0, 2.5); /* 归一化到 60fps 步长 */
    var i, j, s, o;

    /* 陀螺仪: 倾斜 = 重力方向 (手机端) */
    var ax = gyro.on ? gyro.x * 0.075 : 0;
    var ay = gyro.on ? gyro.y * 0.075 : 0;

    for (i = 0; i < sprites.length; i++) {
      s = sprites[i];
      if (s.held) continue;
      s.vx += ax * k;
      s.vy += ay * k;
      /* 空气阻力 + 极慢的自身漂移, 避免画面死寂 */
      s.vx *= Math.pow(0.9925, k);
      s.vy *= Math.pow(0.9925, k);
      if (Math.abs(s.vx) < 0.012 && Math.abs(s.vy) < 0.012) {
        s.vx += rnd(-0.005, 0.005) * k;
        s.vy += rnd(-0.005, 0.005) * k;
      }
      s.x += s.vx * k;
      s.y += s.vy * k;
      s.a += s.va * k;
      s.va *= Math.pow(0.988, k);

      /* 撞墙反弹 */
      if (s.x < s.r) { s.x = s.r; s.vx = Math.abs(s.vx) * 0.82; s.va += rnd(-0.008, 0.008); }
      else if (s.x > W - s.r) { s.x = W - s.r; s.vx = -Math.abs(s.vx) * 0.82; s.va += rnd(-0.008, 0.008); }
      if (s.y < s.r) { s.y = s.r; s.vy = Math.abs(s.vy) * 0.82; s.va += rnd(-0.008, 0.008); }
      else if (s.y > H - s.r) { s.y = H - s.r; s.vy = -Math.abs(s.vy) * 0.82; s.va += rnd(-0.008, 0.008); }
    }

    /* 图标之间弹性碰撞 */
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
        var rvx = o.vx - s.vx, rvy = o.vy - s.vy;
        var vn = rvx * nx + rvy * ny;
        if (vn > 0) continue;
        var imp = -(1 + 0.88) * vn / 2;
        if (!s.held) { s.vx -= imp * nx; s.vy -= imp * ny; }
        if (!o.held) { o.vx += imp * nx; o.vy += imp * ny; }
        s.va += rnd(-0.006, 0.006);
        o.va += rnd(-0.006, 0.006);
      }
    }
  }

  /* ---------------- 绘制 ---------------- */
  function draw() {
    ctx.clearRect(0, 0, W, H);
    if (!imgReady) return;
    for (var i = 0; i < sprites.length; i++) {
      var s = sprites[i];
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.a);
      ctx.globalAlpha = s.held ? 0.95 : s.alpha;
      ctx.shadowColor = "rgba(163, 240, 55, 0.35)";
      ctx.shadowBlur = s.held ? 26 : 16;
      ctx.drawImage(img, -s.r, -s.r, s.r * 2, s.r * 2);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }

  /* ---------------- 主循环 ---------------- */
  function loop(t) {
    if (!running) return;
    if (!lastT) lastT = t;
    var dt = t - lastT;
    lastT = t;
    if (dt > 120) dt = 16.667; /* 切回标签页时不要瞬移 */
    physics(dt);
    draw();
    rafId = requestAnimationFrame(loop);
  }
  function start() {
    if (running) return;
    running = true;
    lastT = 0;
    rafId = requestAnimationFrame(loop);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(rafId);
  }

  /* ---------------- 拖拽 / 甩出 ---------------- */
  function hitTest(x, y) {
    for (var i = sprites.length - 1; i >= 0; i--) {
      var s = sprites[i];
      var dx = x - s.x, dy = y - s.y;
      if (dx * dx + dy * dy <= s.r * s.r * 0.92) return s;
    }
    return null;
  }

  function onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType !== "touch") return;
    var x = e.clientX, y = e.clientY;
    var s = hitTest(x, y);
    if (!s) return; /* 没点到图标: 完全不影响页面正常点击 */
    drag = {
      s: s,
      ox: s.x - x, oy: s.y - y,
      lastX: x, lastY: y, lastT: performance.now(),
      vx: 0, vy: 0,
      id: e.pointerId
    };
    s.held = true;
    s.va = 0;
    suppressClickUntil = performance.now() + 500;
    try { e.preventDefault(); e.stopPropagation(); } catch (e2) { /* 忽略 */ }
    try { if (e.target && e.target.setPointerCapture) e.target.setPointerCapture(e.pointerId); } catch (e3) { /* 忽略 */ }
    document.body.classList.add("bg-dragging");
    start();
    ensureGyro();
  }

  function onPointerMove(e) {
    if (!drag) return;
    var x = e.clientX, y = e.clientY;
    var now = performance.now();
    var dt = Math.max(1, now - drag.lastT);
    var s = drag.s;
    s.x = clamp(x + drag.ox, s.r, W - s.r);
    s.y = clamp(y + drag.oy, s.r, H - s.r);
    /* 用最近一次位移估算速度(像素/帧) */
    var nx = (x - drag.lastX) / dt * 16.667;
    var ny = (y - drag.lastY) / dt * 16.667;
    drag.vx = drag.vx * 0.6 + nx * 0.4;
    drag.vy = drag.vy * 0.6 + ny * 0.4;
    drag.lastX = x; drag.lastY = y; drag.lastT = now;
    s.va = clamp(nx * 0.0012, -0.05, 0.05);
    try { e.preventDefault(); } catch (e2) { /* 忽略 */ }
    start();
  }

  function endDrag(e) {
    if (!drag) return;
    var s = drag.s;
    s.held = false;
    s.vx = clamp(drag.vx, -30, 30);
    s.vy = clamp(drag.vy, -30, 30);
    drag = null;
    suppressClickUntil = performance.now() + 500;
    document.body.classList.remove("bg-dragging");
    if (e && e.preventDefault) { try { e.preventDefault(); } catch (e2) { /* 忽略 */ } }
  }

  /* 拖动时拦掉链接点击(否则松手会误触发页面跳转) */
  function onClickCapture(e) {
    if (performance.now() < suppressClickUntil) {
      try { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); } catch (e2) { /* 忽略 */ }
    }
  }

  /* 触摸拖动时阻止页面滚动 */
  function onTouchMove(e) {
    if (drag) { try { e.preventDefault(); } catch (e2) { /* 忽略 */ } }
  }

  /* ---------------- 手机: 陀螺仪 / 摇晃 ---------------- */
  function onOrient(e) {
    if (e.gamma == null && e.beta == null) return;
    var g = e.gamma || 0;
    var b = e.beta || 0;
    gyro.x = clamp(g / 45, -1, 1);
    gyro.y = clamp((b - 40) / 45, -1, 1); /* 40° 是手持的自然倾角 */
    gyro.on = true;
    if (!running) start();
  }

  function onMotion(e) {
    var a = e.accelerationIncludingGravity || e.acceleration;
    if (!a || a.x == null) return;
    var mag = Math.sqrt((a.x || 0) * (a.x || 0) + (a.y || 0) * (a.y || 0) + (a.z || 0) * (a.z || 0));
    var now = performance.now();
    if (mag > 16 && now - lastShake > 260) {
      lastShake = now;
      shakeImpulse();
    }
  }

  function shakeImpulse() {
    sprites.forEach(function (s) {
      var ang = rnd(0, Math.PI * 2);
      var p = rnd(5, 13);
      s.vx += Math.cos(ang) * p;
      s.vy += Math.sin(ang) * p;
      s.va += rnd(-0.02, 0.02);
    });
    start();
  }

  var gyroReady = false;
  function startOrientation() {
    if (gyroReady) return;
    gyroReady = true;
    try {
      window.addEventListener("deviceorientation", onOrient, { passive: true });
      window.addEventListener("devicemotion", onMotion, { passive: true });
    } catch (e) { /* 忽略 */ }
    /* 桌面端没有陀螺仪, 用指针倾斜模拟不了, 就只用鼠标玩 */
    if (!("ontouchstart" in window) && !(navigator.maxTouchPoints > 0)) gyro.on = false;
  }
  function ensureGyro() {
    if (gyroReady) return;
    var DOE = window.DeviceOrientationEvent;
    if (!DOE) return;
    if (typeof DOE.requestPermission === "function") {
      /* iOS 13+: 必须在用户手势里申请 */
      DOE.requestPermission().then(function (st) {
        if (st === "granted") startOrientation();
      }).catch(function () { /* 用户拒绝就不启用 */ });
    } else {
      startOrientation();
    }
  }

  /* ---------------- 事件绑定 ---------------- */
  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("pointermove", onPointerMove, true);
  window.addEventListener("pointerup", endDrag, true);
  window.addEventListener("pointercancel", endDrag, true);
  window.addEventListener("click", onClickCapture, true);
  window.addEventListener("touchmove", onTouchMove, { passive: false });
  window.addEventListener("resize", function () { resize(); start(); }, { passive: true });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stop(); else start();
  });

  /* ---------------- 调试钩子（控制台里可查看/调参, 不影响页面） ---------------- */
  try {
    window.__bgLogoSprite = function () {
      return sprites.map(function (s) {
        return { x: Math.round(s.x), y: Math.round(s.y), r: Math.round(s.r), vx: +s.vx.toFixed(2), vy: +s.vy.toFixed(2), held: s.held };
      });
    };
    window.__bgLogoShake = shakeImpulse;
  } catch (e) { /* 忽略 */ }

  /* ---------------- 初始化 ---------------- */
  resize();
  spawn();
  draw();
  /* 等首屏内容出来后再生效, 避免影响首屏渲染 */
  var kick = function () {
    start();
    var hint = document.getElementById("bg-hint");
    if (hint) {
      hint.classList.add("show");
      setTimeout(function () { hint.classList.remove("show"); }, 5200);
    }
  };
  if (document.readyState === "complete") setTimeout(kick, 400);
  else window.addEventListener("load", function () { setTimeout(kick, 400); });
})();

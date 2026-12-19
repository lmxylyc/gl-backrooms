/* ==========================================================
   GL 层群宇宙 · 大厅（公开聊天室）v2
   游客可浏览消息；登录用户实时发言（SSE）
   ========================================================== */
(function () {
  "use strict";
  var API = "/api";
  var me = null;
  var hall = [];
  var members = [];
  var es = null;
  var poll = null;

  var listEl = document.getElementById("hall-msgs");
  var onlineEl = document.getElementById("hall-online");
  var countEl = document.getElementById("hall-count");
  var inputEl = document.getElementById("hall-input");
  var barEl = document.getElementById("hall-bar");
  var guestEl = document.getElementById("hall-guest");
  if (!listEl) return;

  function h(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function ts(t) {
    var d = new Date(t || Date.now());
    return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }
  function avatarImage(av) {
    return /^(data:image\/|\/|https?:\/\/)/i.test(String(av || ""));
  }
  function avatarHTML(u, display, avatar) {
    if (avatar) {
      if (avatarImage(avatar)) return '<img class="hav" src="' + h(avatar) + '" alt="">';
      return '<span class="hav">' + h(avatar) + "</span>";
    }
    var base = display || u || "?";
    var hue = 0;
    for (var i = 0; i < String(u || "").length; i++) hue = (hue * 31 + String(u).charCodeAt(i)) % 360;
    return '<span class="hav" style="background:hsl(' + hue + ',42%,24%);color:#fff;border-color:rgba(255,255,255,.2)">' + h(String(base).slice(0, 1)) + "</span>";
  }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
    return fetch(API + path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) {
          var e = new Error((j && (j.error || j.message)) || ("HTTP " + r.status));
          e.status = r.status;
          throw e;
        }
        return j;
      });
    });
  }

  function render() {
    if (!hall.length) {
      listEl.innerHTML = '<div class="hall-empty mono">大厅还没有消息，登录后来说第一句吧</div>';
      return;
    }
    listEl.innerHTML = hall.map(function (m) {
      var own = !!(me && m.from === me.u);
      return '<div class="hmsg' + (own ? " own" : "") + '">' + avatarHTML(m.from, m.display || m.from, m.avatar) +
        '<div class="hbody"><div class="hname mono">' + h(m.display || m.from) +
        '<span class="htime">' + ts(m.ts) + "</span></div>" +
        '<div class="hbubble">' + h(m.text) + "</div></div></div>";
    }).join("");
    listEl.scrollTop = listEl.scrollHeight;
  }

  function renderOnline() {
    var on = members.filter(function (m) { return m.online; });
    onlineEl.innerHTML = on.length
      ? on.map(function (m) {
        return '<span class="online-chip mono"><span class="dot"></span>' + h(m.display || m.u) + "</span>";
      }).join("")
      : '<span class="online-none">暂无人在线</span>';
    if (countEl) countEl.textContent = "在线 " + on.length + " 人";
  }

  function loadHall() {
    return api("/chat/history?kind=hall").then(function (j) {
      hall = Array.isArray(j.messages) ? j.messages : [];
      render();
    }).catch(function () {
      listEl.innerHTML = '<div class="hall-empty mono">大厅暂时无法加载（服务器不可用）</div>';
    });
  }

  function loadMembers() {
    return api("/chat/members").then(function (j) {
      members = Array.isArray(j.members) ? j.members : [];
      renderOnline();
    }).catch(function () { /* 忽略 */ });
  }

  /* 去重: 发送成功的响应与 SSE 广播会带回同一条消息(同一 id),
     发送者本地只应渲染一次 */
  function pushOne(m) {
    if (!m) return false;
    if (m.id) {
      for (var i = 0; i < hall.length; i++) if (hall[i] && hall[i].id === m.id) return false;
    }
    hall.push(m);
    if (hall.length > 200) hall = hall.slice(-200);
    return true;
  }

  function send() {
    var t = (inputEl.value || "").trim();
    if (!t) return;
    inputEl.value = "";
    api("/chat/send", { method: "POST", body: JSON.stringify({ kind: "hall", text: t }) }).then(function (j) {
      if (j && j.msg && pushOne(j.msg)) render();
    }).catch(function (e) {
      listEl.insertAdjacentHTML("beforeend", '<div class="hall-empty mono">发送失败: ' + h(e.message || e) + "</div>");
    });
  }

  function startPoll() {
    if (poll) return;
    poll = setInterval(function () { loadHall(); loadMembers(); }, 20000);
  }

  function connectSSE() {
    if (es) return;
    es = new EventSource(API + "/chat/stream");
    es.addEventListener("msg", function (ev) {
      try {
        var m = JSON.parse(ev.data);
        if (m.kind !== "hall") return;
        if (!pushOne(m)) return;
        render();
      } catch (e) { /* 忽略 */ }
    });
    es.addEventListener("online", function (ev) {
      try {
        var list = JSON.parse(ev.data) || [];
        var map = {};
        list.forEach(function (x) { map[x.u] = true; });
        members.forEach(function (m) { m.online = !!map[m.u]; });
        renderOnline();
      } catch (e) { /* 忽略 */ }
    });
    es.addEventListener("cdelete", function (ev) {
      try {
        var d = JSON.parse(ev.data);
        hall = hall.filter(function (m) { return m.id !== d.id; });
        render();
      } catch (e) { /* 忽略 */ }
    });
    es.onerror = function () { /* 浏览器自动重连 */ };
  }

  function init() {
    api("/me").then(function (j) {
      if (j && j.u) {
        me = { u: j.u, display: j.display || j.u, avatar: j.avatar || "" };
        barEl.classList.remove("hidden");
        guestEl.classList.add("hidden");
        connectSSE();
      } else {
        guestEl.classList.remove("hidden");
        barEl.classList.add("hidden");
        startPoll();
      }
    }).catch(function () {
      guestEl.classList.remove("hidden");
      barEl.classList.add("hidden");
      startPoll();
    });
    loadHall();
    loadMembers();

    if (inputEl) {
      inputEl.addEventListener("keydown", function (e) {
        /* 中文输入法上屏的 Enter(isComposing/229) 不发送 */
        if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); }
      });
    }
    var sendBtn = document.getElementById("hall-send");
    if (sendBtn) sendBtn.addEventListener("click", send);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

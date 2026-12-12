/* ==========================================================
   GL 层群宇宙 · 站内聊天（大厅 + 私信）
   依赖: 服务端 /api/chat/*（SSE 实时消息, 文件存储, 零依赖）
   页面引用: <script src="js/chat.js?v=20261212g"></script>
   用法: 登录后在右下角出现 ◈ 按钮, 点击打开聊天面板
   ========================================================== */
(function () {
  "use strict";
  var API = "/api";
  var me = null;
  var es = null;
  var hall = [];      /* 大厅消息 */
  var pm = {};        /* peer -> 消息数组 */
  var peer = "";      /* 当前私信对象 */
  var members = [];
  var unread = 0;
  var panelOpen = false;
  var view = "hall";  /* hall | pm */

  function h(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function avatarHTML(u, display, avatar) {
    if (avatar) return '<span class="gc-av">' + h(avatar) + "</span>";
    var base = display || u || "?";
    var ch = String(base).slice(0, 1);
    var hue = 0;
    for (var i = 0; i < String(u || "").length; i++) hue = (hue * 31 + String(u).charCodeAt(i)) % 360;
    return '<span class="gc-av" style="background:hsl(' + hue + ',42%,26%);color:#fff">' + h(ch) + "</span>";
  }
  function ts(t) {
    var d = new Date(t || Date.now());
    return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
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

  /* ---------------- 渲染 ---------------- */
  function injectStyle() {
    if (document.getElementById("gc-style")) return;
    var st = document.createElement("style");
    st.id = "gc-style";
    st.textContent = [
      "#gc-btn{position:fixed;right:18px;bottom:18px;z-index:2900;width:52px;height:52px;border-radius:50%;border:1px solid rgba(230,182,120,.66);background:rgba(5,8,10,.92);color:#e6b678;font-size:20px;line-height:52px;text-align:center;cursor:pointer;box-shadow:0 0 18px rgba(230,182,120,.25);font-family:Consolas,monospace}",
      "#gc-btn:hover{border-color:#e6b678;box-shadow:0 0 26px rgba(230,182,120,.45)}",
      "#gc-btn .gc-badge{position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;border-radius:9px;background:#e5484d;color:#fff;font-size:11px;line-height:18px;text-align:center;padding:0 4px;display:none}",
      "#gc-panel{position:fixed;right:18px;bottom:82px;z-index:2900;width:min(360px,calc(100vw - 36px));height:min(480px,calc(100vh - 120px));background:rgba(5,8,10,.97);border:1px solid rgba(230,182,120,.5);outline:1px solid rgba(230,182,120,.2);outline-offset:4px;display:none;flex-direction:column;font-family:Consolas,monospace;color:#c3d5cc;box-shadow:0 8px 40px rgba(0,0,0,.6)}",
      "#gc-panel.open{display:flex}",
      "#gc-head{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid rgba(120,214,174,.12);font-size:12px;color:#e6b678}",
      "#gc-tabs{display:flex;gap:4px;margin-left:auto}",
      "#gc-tabs button{background:none;border:1px solid rgba(230,182,120,.3);color:#9fe3c0;font-size:11px;padding:3px 8px;cursor:pointer;border-radius:2px}",
      "#gc-tabs button.active{background:rgba(230,182,120,.18);color:#e6b678;border-color:rgba(230,182,120,.6)}",
      "#gc-close{background:none;border:none;color:#6d8479;font-size:14px;cursor:pointer;padding:0 4px}",
      "#gc-body{flex:1;overflow-y:auto;padding:8px 10px;font-size:12px;line-height:1.7}",
      "#gc-foot{display:flex;gap:6px;padding:8px;border-top:1px solid rgba(120,214,174,.12)}",
      "#gc-input{flex:1;background:rgba(255,255,255,.04);border:1px solid rgba(120,214,174,.25);color:#eef7f1;font-size:12px;padding:7px 8px;border-radius:2px;outline:none}",
      "#gc-send{background:rgba(230,182,120,.15);border:1px solid rgba(230,182,120,.55);color:#e6b678;font-size:12px;padding:7px 12px;cursor:pointer;border-radius:2px}",
      ".gc-msg{display:flex;gap:6px;margin-bottom:8px;align-items:flex-start}",
      ".gc-av{flex:none;width:22px;height:22px;border-radius:50%;background:rgba(120,214,174,.15);display:inline-block;text-align:center;line-height:22px;font-size:11px;color:#9fe3c0}",
      ".gc-mt{flex:1;min-width:0}",
      ".gc-mn{color:#9fe3c0;font-size:11px}",
      ".gc-mn .gc-time{color:#6d8479;margin-left:6px}",
      ".gc-mx{color:#eef7f1;word-break:break-word;white-space:pre-wrap}",
      ".gc-mx.gc-own{color:#e6b678}",
      ".gc-pmitem{display:flex;align-items:center;gap:8px;padding:6px 4px;border-bottom:1px dotted rgba(120,214,174,.1);cursor:pointer;font-size:12px}",
      ".gc-pmitem:hover{background:rgba(230,182,120,.06)}",
      ".gc-dot{width:6px;height:6px;border-radius:50%;background:#2a3d33;display:inline-block;margin-left:auto}",
      ".gc-dot.on{background:#62d8a6;box-shadow:0 0 6px rgba(98,216,166,.8)}",
      ".gc-empty{color:#6d8479;text-align:center;padding:30px 0;font-size:12px}",
      ".gc-notice{color:#6d8479;font-size:11px;margin-bottom:8px}",
      ".gc-back{background:none;border:none;color:#9fe3c0;cursor:pointer;font-size:11px;padding:0;margin-bottom:6px}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(st);
  }

  function ensureUI() {
    if (document.getElementById("gc-btn")) return;
    injectStyle();
    var btn = document.createElement("div");
    btn.id = "gc-btn";
    btn.innerHTML = "◈<span class=\"gc-badge\"></span>";
    btn.title = "站内聊天";
    document.body.appendChild(btn);

    var panel = document.createElement("div");
    panel.id = "gc-panel";
    panel.innerHTML =
      '<div id="gc-head">◈ 通讯<div id="gc-tabs">' +
      '<button type="button" data-v="hall" class="active">大厅</button>' +
      '<button type="button" data-v="pm">私信</button>' +
      '</div><button id="gc-close" type="button" aria-label="关闭">×</button></div>' +
      '<div id="gc-body"></div>' +
      '<div id="gc-foot"><input id="gc-input" type="text" maxlength="500" placeholder="输入消息，回车发送"><button id="gc-send" type="button">发送</button></div>';
    document.body.appendChild(panel);

    btn.addEventListener("click", toggle);
    document.getElementById("gc-close").addEventListener("click", toggle);
    document.getElementById("gc-send").addEventListener("click", sendCurrent);
    document.getElementById("gc-input").addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); sendCurrent(); }
    });
    panel.addEventListener("click", function (e) {
      var tab = e.target.closest ? e.target.closest("[data-v]") : null;
      if (tab) { view = tab.dataset.v; render(); return; }
      var item = e.target.closest ? e.target.closest(".gc-pmitem") : null;
      if (item) { peer = item.dataset.u || ""; if (peer) { loadPM(peer); } render(); return; }
      var back = e.target.closest ? e.target.closest(".gc-back") : null;
      if (back) { peer = ""; render(); return; }
    });
  }

  function toggle() {
    var panel = document.getElementById("gc-panel");
    panelOpen = !panelOpen;
    panel.classList.toggle("open", panelOpen);
    if (panelOpen) {
      unread = 0;
      updateBadge();
      if (view === "hall") loadHall(); else render();
      render();
    }
  }

  function updateBadge() {
    var b = document.querySelector("#gc-btn .gc-badge");
    if (!b) return;
    b.style.display = unread > 0 ? "inline-block" : "none";
    b.textContent = unread > 99 ? "99+" : String(unread);
  }

  function pushMsg(m) {
    if (m.kind === "hall") {
      hall.push(m);
      if (hall.length > 300) hall = hall.slice(-300);
    } else {
      var other = m.from === me.u ? m.to : m.from;
      if (!pm[other]) pm[other] = [];
      pm[other].push(m);
      if (pm[other].length > 300) pm[other] = pm[other].slice(-300);
    }
  }

  function render() {
    var body = document.getElementById("gc-body");
    if (!body) return;
    var tabs = document.querySelectorAll("#gc-tabs button");
    tabs.forEach(function (t) { t.classList.toggle("active", t.dataset.v === view); });
    var foot = document.getElementById("gc-foot");
    foot.style.display = "";
    if (view === "hall") {
      body.innerHTML = hall.length ? hall.map(function (m) { return msgHTML(m); }).join("") : '<div class="gc-empty">大厅还没有消息</div>';
    } else if (!peer) {
      body.innerHTML = membersHTML();
      foot.style.display = "none";
    } else {
      var list = pm[peer] || [];
      var mem = members.filter(function (x) { return x.u === peer; })[0] || {};
      body.innerHTML = '<button type="button" class="gc-back">← 返回</button>' +
        '<div class="gc-notice">与 ' + h(mem.display || peer) + ' 的私信' + (mem.online ? ' · 在线' : '') + "</div>" +
        (list.length ? list.map(function (m) { return msgHTML(m, peer); }).join("") : '<div class="gc-empty">还没有聊天记录</div>');
    }
    body.scrollTop = body.scrollHeight;
  }

  function msgHTML(m, peerU) {
    var own = !!(me && m.from === me.u);
    var name = own ? (me.display || me.u) : (m.display || m.from);
    var text = m.text;
    return '<div class="gc-msg">' + avatarHTML(own ? me.u : m.from, name, own ? me.avatar : m.avatar) +
      '<div class="gc-mt"><div class="gc-mn">' + h(name) + '<span class="gc-time">' + ts(m.ts) + "</span></div>" +
      '<div class="gc-mx' + (own ? " gc-own" : "") + '">' + h(text) + "</div></div></div>";
  }

  function membersHTML() {
    var others = members.filter(function (x) { return x.u !== me.u; });
    if (!others.length) return '<div class="gc-empty">还没有其他成员</div>';
    return others.map(function (m) {
      var unreadN = 0;
      if (pm[m.u]) {
        var seen = pm[m.u].length;
        if (peer !== m.u && view === "hall") { /* 未读以 badge 计 */ }
      }
      return '<div class="gc-pmitem" data-u="' + h(m.u) + '">' + avatarHTML(m.u, m.display, m.avatar) +
        "<span>" + h(m.display) + ' <span class="gc-time">' + h(m.role || "") + "</span></span>" +
        '<span class="gc-dot' + (m.online ? " on" : "") + '"></span></div>';
    }).join("");
  }

  function loadHall() {
    api("/chat/history?kind=hall").then(function (j) {
      hall = Array.isArray(j.messages) ? j.messages : [];
      if (view === "hall") render();
    }).catch(function () { /* 忽略 */ });
  }

  function loadPM(u) {
    api("/chat/history?kind=pm&with=" + encodeURIComponent(u)).then(function (j) {
      pm[u] = Array.isArray(j.messages) ? j.messages : [];
      render();
    }).catch(function () { /* 忽略 */ });
  }

  function refreshMembers() {
    return api("/chat/members").then(function (j) {
      members = Array.isArray(j.members) ? j.members : [];
      if (view === "pm" && !peer) render();
    }).catch(function () { /* 忽略 */ });
  }

  function sendCurrent() {
    var inp = document.getElementById("gc-input");
    var text = (inp.value || "").trim();
    if (!text) return;
    inp.value = "";
    var body = { text: text };
    if (view === "pm" && peer) { body.kind = "pm"; body.to = peer; }
    else { body.kind = "hall"; }
    api("/chat/send", { method: "POST", body: JSON.stringify(body) }).then(function (j) {
      if (j.msg) pushMsg(j.msg);
      if (view === "pm" && peer) render(); else if (view === "hall") render();
    }).catch(function (e) {
      var bodyEl = document.getElementById("gc-body");
      if (bodyEl) bodyEl.insertAdjacentHTML("beforeend", '<div class="gc-notice">发送失败: ' + h(e.message || e) + "</div>");
    });
  }

  /* ---------------- SSE ---------------- */
  function connectSSE() {
    if (es) return;
    es = new EventSource(API + "/chat/stream");
    es.addEventListener("msg", function (ev) {
      try {
        var m = JSON.parse(ev.data);
        if (m.kind === "pm" && m.from !== me.u && m.to !== me.u) return;
        pushMsg(m);
        if (panelOpen) {
          if (m.kind === "hall" && view === "hall") render();
          else if (m.kind === "pm") {
            var other = m.from === me.u ? m.to : m.from;
            if (view === "pm" && peer === other) render();
          }
        } else {
          unread++;
          updateBadge();
        }
      } catch (e) { /* 忽略 */ }
    });
    es.addEventListener("online", function (ev) {
      try {
        var list = JSON.parse(ev.data) || [];
        var map = {};
        list.forEach(function (x) { map[x.u] = true; });
        members.forEach(function (m) { m.online = !!map[m.u]; });
        if (panelOpen && view === "pm" && !peer) render();
      } catch (e) { /* 忽略 */ }
    });
    es.addEventListener("cdelete", function (ev) {
      try {
        var d = JSON.parse(ev.data);
        hall = hall.filter(function (m) { return m.id !== d.id; });
        if (view === "hall") render();
      } catch (e) { /* 忽略 */ }
    });
    es.onerror = function () {
      /* 断线由浏览器自动重连 */
    };
  }

  /* ---------------- 启动 ---------------- */
  function init() {
    api("/me").then(function (j) {
      if (!j || !j.u) { /* 未登录: 不显示聊天按钮 */ return; }
      me = { u: j.u, display: j.display || j.u, avatar: j.avatar || "", role: j.role };
      ensureUI();
      connectSSE();
      refreshMembers();
      loadHall();
    }).catch(function () { /* 静态镜像或未登录: 不显示 */ });
  }

  /* 供成员页调用: 打开与某人的私信 */
  window.GLChat = {
    openPM: function (u) {
      if (!me) { location.href = "editor/index.html"; return; }
      peer = u;
      view = "pm";
      loadPM(u);
      var panel = document.getElementById("gc-panel");
      if (panel) { panelOpen = true; panel.classList.add("open"); render(); }
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

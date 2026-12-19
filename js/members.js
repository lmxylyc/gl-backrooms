/* ==========================================================
   GL 层群宇宙 · 成员列表页
   读取 /api/chat/members 渲染站长/管理员/成员, 支持一键私信
   ========================================================== */
(function () {
  "use strict";
  var box = document.getElementById("mem-list");
  if (!box) return;

  function h(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  var roles = { founder: "站长", admin: "管理员", member: "成员" };
  var order = { founder: 0, admin: 1, member: 2 };

  var myU = "";
  Promise.all([
    fetch("/api/me", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
    fetch("/api/chat/members", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
  ]).then(function (res) {
    var me = res[0], j = res[1];
    myU = (me && me.u) || "";
    if (!j || !Array.isArray(j.members)) {
      box.innerHTML = '<div class="mem-empty mono">成员列表需要站点服务器可用（当前可能是静态镜像页面）。</div>';
      return;
    }
    var list = j.members.slice().sort(function (a, b) {
      return (order[a.role] || 9) - (order[b.role] || 9) || String(a.display).localeCompare(String(b.display));
    });
    box.innerHTML = list.map(function (m) {
      var isImg = /^(data:image\/|\/|https?:\/\/)/i.test(String(m.avatar || ""));
      var av = isImg
        ? '<img class="mem-av" src="' + h(m.avatar) + '" alt="">'
        : '<span class="mem-av">' + (m.avatar ? h(m.avatar) : h(String(m.display || m.u).slice(0, 1))) + "</span>";
      var isSelf = m.u === myU;
      var pmBtn = isSelf
        ? '<span class="mem-pm mem-self" aria-disabled="true">自己</span>'
        : '<button type="button" class="mem-pm" data-u="' + h(m.u) + '">私信</button>';
      return '<div class="mem-card mono">' +
        av +
        '<div class="mem-main">' +
        '<div class="mem-name">' + h(m.display) +
        '<span class="mem-role ' + h(m.role) + '">' + h(roles[m.role] || m.role) + "</span>" +
        (m.online ? '<span class="mem-on">● 在线</span>' : "") + "</div>" +
        '<div class="mem-bio">' + h(m.bio || "") + "</div>" +
        "</div>" +
        pmBtn +
        "</div>";
    }).join("");
    box.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest(".mem-pm") : null;
      if (!b || b.dataset.u === undefined) return;
      if (window.GLChat) window.GLChat.openPM(b.dataset.u);
      else location.href = "editor/index.html";
    });
  });
})();

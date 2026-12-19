/* ==========================================================
   GL 层群宇宙 · wiki 页面维护（新建 / 编辑 / 预览 / 移动 / 删除 / 回退）
   页面由 server/wiki.js 服务端渲染，这里只负责把表单 POST 到
   /api/page/*，成功后跳到新地址。预览用站点自己的 js/md.js。
   ========================================================== */
(function () {
  "use strict";

  function $(sel, root) { return (root || document).querySelector(sel); }
  function val(el) { return el ? String(el.value == null ? "" : el.value) : ""; }
  function say(el, text, ok) {
    if (!el) return;
    el.textContent = text || "";
    el.className = "w-msg" + (ok ? " wiki-msg-ok" : "");
  }
  function escHtml(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function post(url, body) {
    return fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, data: j || {} }; },
        function () { return { ok: false, data: {} }; });
    }, function () { return { ok: false, data: { error: "网络异常，请稍后重试" } }; });
  }

  /* ---------- 预览（Wikidot 的 Preview 按钮） ---------- */
  document.addEventListener("click", function (ev) {
    var t = ev.target;
    var btn = t && t.closest ? t.closest("[data-wiki-preview]") : null;
    if (!btn) return;
    ev.preventDefault();
    var form = btn.closest("form");
    if (!form) return;
    var box = $("#wc-preview", form);
    var src = $("#wc-body", form);
    if (!box || !src) return;
    box.hidden = false;
    box.innerHTML = (typeof window.mdRender === "function")
      ? window.mdRender(val(src))
      : "<pre>" + escHtml(val(src)) + "</pre>";
    box.scrollIntoView({ block: "nearest" });
  });

  /* ---------- 页面评分（▲ 加分 / ▼ 减分，再点一次取消） ---------- */
  document.addEventListener("click", function (ev) {
    var t = ev.target;
    var btn = t && t.closest ? t.closest("[data-wiki-rate]") : null;
    if (!btn) return;
    ev.preventDefault();
    var box = btn.closest(".w-rate");
    var name = box ? box.getAttribute("data-name") : "";
    var value = parseInt(btn.getAttribute("data-wiki-rate"), 10) || 0;
    var msg = $("#wr-msg", box);
    btn.disabled = true;
    post("/api/page/rate", { name: name, value: value }).then(function (res) {
      if (!res.ok || !res.data.ok) {
        btn.disabled = false;
        say(msg, (res.data && res.data.error) || "评分失败");
        return;
      }
      /* 就地更新分数与按钮状态，不刷新整页 */
      var d = res.data;
      var score = $("#wr-score", box);
      if (score) score.textContent = (d.score > 0 ? "+" : "") + d.score;
      box.querySelectorAll("[data-wiki-rate]").forEach(function (b) { b.disabled = false; b.classList.remove("on"); });
      if (d.mine === 1) box.querySelector('[data-wiki-rate="1"]').classList.add("on");
      if (d.mine === -1) box.querySelector('[data-wiki-rate="-1"]').classList.add("on");
      var mineEl = box.querySelector(".w-rate-mine");
      if (mineEl) mineEl.textContent = d.mine ? "你的评分: " + (d.mine > 0 ? "+1" : "-1") + "（再点一次取消）" : "你还没评分";
      var votesEl = box.querySelector(".w-rate-votes");
      if (votesEl) votesEl.textContent = "（" + d.votes + " 人评分）";
      say(msg, "已记录", true);
    });
  });

  /* ---------- 页面讨论：发帖 / 回复 ---------- */
  var cmtForm = $("#wiki-comment");
  if (cmtForm) {
    var parentInput = $("#wc-parent", cmtForm);
    var replyTo = $("#wc-reply-to", cmtForm);
    var cancelBtn = $("#wc-reply-cancel", cmtForm);
    var cmtBody = $("#wc-body", cmtForm);

    document.addEventListener("click", function (ev) {
      var t = ev.target;
      var reply = t && t.closest ? t.closest("[data-wiki-reply]") : null;
      if (!reply) return;
      ev.preventDefault();
      var id = reply.getAttribute("data-wiki-reply") || "0";
      if (parentInput) parentInput.value = id;
      if (replyTo) replyTo.textContent = " · 回复 #" + id;
      if (cancelBtn) cancelBtn.hidden = false;
      if (cmtBody) cmtBody.focus();
    });
    if (cancelBtn) {
      cancelBtn.addEventListener("click", function () {
        if (parentInput) parentInput.value = "0";
        if (replyTo) replyTo.textContent = "";
        cancelBtn.hidden = true;
      });
    }
    cmtForm.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var msg = $("#wc-msg", cmtForm);
      var btn = cmtForm.querySelector('button[type="submit"]');
      var body = val(cmtBody).trim();
      if (!body) { say(msg, "请先写点内容"); if (cmtBody) cmtBody.focus(); return; }
      if (btn) btn.disabled = true;
      say(msg, "正在发表…");
      post("/api/page/comment", {
        name: cmtForm.getAttribute("data-name") || "",
        body: body,
        parent: parentInput ? parentInput.value : "0"
      }).then(function (res) {
        if (res.ok && res.data.ok) { location.reload(); return; }
        if (btn) btn.disabled = false;
        say(msg, (res.data && res.data.error) || "发表失败");
      });
    });
  }

  /* ---------- 页面讨论：删自己的评论（管理员可删任意） ---------- */
  document.addEventListener("click", function (ev) {
    var t = ev.target;
    var btn = t && t.closest ? t.closest("[data-wiki-cmt-del]") : null;
    if (!btn) return;
    ev.preventDefault();
    if (!window.confirm("确认删除这条评论（连同它下面的回复）？")) return;
    btn.disabled = true;
    post("/api/page/comment/delete", {
      name: btn.getAttribute("data-name") || "",
      id: parseInt(btn.getAttribute("data-wiki-cmt-del"), 10) || 0
    }).then(function (res) {
      if (res.ok && res.data.ok) { location.reload(); return; }
      btn.disabled = false;
      window.alert((res.data && res.data.error) || "删除失败");
    });
  });

  /* ---------- 回退到某个历史版本 ---------- */
  document.addEventListener("click", function (ev) {
    var t = ev.target;
    var btn = t && t.closest ? t.closest("[data-wiki-revert]") : null;
    if (!btn) return;
    ev.preventDefault();
    if (!window.confirm("确认回退到这一版？当前的正文会被覆盖（但仍可在历史里找回）。")) return;
    var rev = parseInt(btn.getAttribute("data-wiki-revert"), 10) || 0;
    var name = btn.getAttribute("data-name") || "";
    var msg = $("#wc-msg");
    btn.disabled = true;
    say(msg, "正在回退…");
    post("/api/page/revert", { name: name, rev: rev }).then(function (res) {
      if (res.ok && res.data.ok) { location.href = res.data.url || "/"; return; }
      btn.disabled = false;
      say(msg, (res.data && res.data.error) || "回退失败");
    });
  });

  /* ---------- 新建页面 ---------- */
  var createForm = $("#wiki-create");
  if (createForm) {
    createForm.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var msg = $("#wc-msg", createForm);
      var btn = createForm.querySelector('button[type="submit"]');
      var title = val($("#wc-title", createForm)).trim();
      if (!title) { say(msg, "请先填写页面标题"); var t = $("#wc-title", createForm); if (t) t.focus(); return; }
      if (btn) btn.disabled = true;
      say(msg, "正在创建页面…");
      post("/api/page/create", {
        cat: val($("#wc-cat", createForm)),
        title: title,
        tags: val($("#wc-tags", createForm)),
        body: val($("#wc-body", createForm))
      }).then(function (res) {
        if (res.ok && res.data.ok) { say(msg, "创建成功，正在跳转…", true); location.href = res.data.url || "/"; return; }
        if (btn) btn.disabled = false;
        say(msg, (res.data && res.data.error) || "创建失败，请稍后重试");
      });
    });
  }

  /* ---------- 编辑已有页面 ---------- */
  var editForm = $("#wiki-edit");
  if (editForm) {
    editForm.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var msg = $("#wc-msg", editForm);
      var btn = editForm.querySelector('button[type="submit"]');
      var name = editForm.getAttribute("data-name") || "";
      var title = val($("#wc-title", editForm)).trim();
      if (!title) { say(msg, "请先填写页面标题"); return; }
      if (btn) btn.disabled = true;
      say(msg, "正在保存…");
      post("/api/page/update", {
        name: name,
        title: title,
        cat: val($("#wc-cat", editForm)),
        tags: val($("#wc-tags", editForm)),
        fields: val($("#wc-fields", editForm)),
        body: val($("#wc-body", editForm))
      }).then(function (res) {
        if (res.ok && res.data.ok) { say(msg, "已保存，正在跳转…", true); location.href = res.data.url || "/"; return; }
        if (btn) btn.disabled = false;
        say(msg, (res.data && res.data.error) || "保存失败，请稍后重试");
      });
    });
  }

  /* ---------- 移动 / 改名 / 改分类 ---------- */
  var moveForm = $("#wiki-move");
  if (moveForm) {
    moveForm.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var msg = $("#wc-msg", moveForm);
      var btn = moveForm.querySelector('button[type="submit"]');
      var name = moveForm.getAttribute("data-name") || "";
      var newName = val($("#wm-name", moveForm)).trim();
      if (!newName) { say(msg, "请填写新的页面名"); return; }
      if (btn) btn.disabled = true;
      say(msg, "正在移动…");
      post("/api/page/move", { name: name, newName: newName, cat: val($("#wm-cat", moveForm)) }).then(function (res) {
        if (res.ok && res.data.ok) { say(msg, "已移动，正在跳转…", true); location.href = res.data.url || "/"; return; }
        if (btn) btn.disabled = false;
        say(msg, (res.data && res.data.error) || "移动失败");
      });
    });
  }

  /* ---------- 删除页面 ---------- */
  var delForm = $("#wiki-delete");
  if (delForm) {
    delForm.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var msg = $("#wc-msg", delForm);
      var btn = delForm.querySelector('button[type="submit"]');
      var name = delForm.getAttribute("data-name") || "";
      var typed = val($("#wd-confirm", delForm)).trim();
      if (typed.toLowerCase() !== name.toLowerCase()) {
        say(msg, "请先输入 " + name + " 确认");
        return;
      }
      if (btn) btn.disabled = true;
      say(msg, "正在删除…");
      post("/api/page/delete", { name: name }).then(function (res) {
        if (res.ok && res.data.ok) { say(msg, "已删除，正在跳转…", true); location.href = res.data.url || "/"; return; }
        if (btn) btn.disabled = false;
        say(msg, (res.data && res.data.error) || "删除失败");
      });
    });
  }
})();

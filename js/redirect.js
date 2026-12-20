/* 旧地址保底跳转: overview.html → index.html（保留 #锚点） */
(function () {
  try { location.replace("index.html" + (location.hash || "")); } catch (e) { /* 忽略 */ }
})();

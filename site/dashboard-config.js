(function () {
  "use strict";

  /*
   * 公开看板设置。
   *
   * 当前已连接公开仓库 liuchenyu26131/dcwenjuan 的脱敏汇总 JSON。
   * 仓库文件目前为 sample；正式同步后把 dataMode 改为 live 并更新统计数字。
   *
   * 读取策略参考 H5 小店索引站：
   * 1) GitHub Contents API 实时主源；失败重试 2 次；
   * 2) API 不可用时才切换 jsDelivr 多节点和 gh-proxy 镜像；
   * 3) 页面用 localStorage 保存上次成功数据，并以 updatedAt 阻止旧镜像覆盖新数据。
   *
   * 这里只能填写公开数据地址。不要把腾讯文档令牌、GitHub PAT、
   * 原始实名表地址或者带访问口令的链接写入本文件。
   */
  window.OWNER_DASHBOARD_CONFIG = Object.freeze({
    apiBaseUrl: "https://hexi.ominivita.ltd:8443",
    directProgressUrl: "https://hexi.ominivita.ltd:8443/api/progress",
    dataApi: "https://api.github.com/repos/liuchenyu26131/dcwenjuan/contents/dashboard/progress.json?ref=main",
    dataMirrorUrls: [
      "https://fastly.jsdelivr.net/gh/liuchenyu26131/dcwenjuan@main/dashboard/progress.json",
      "https://gcore.jsdelivr.net/gh/liuchenyu26131/dcwenjuan@main/dashboard/progress.json",
      "https://cdn.jsdelivr.net/gh/liuchenyu26131/dcwenjuan@main/dashboard/progress.json",
      "https://gh-proxy.com/https://raw.githubusercontent.com/liuchenyu26131/dcwenjuan/main/dashboard/progress.json",
    ],
    apiRetries: 3,
    retryDelayMs: 700,
    refreshSeconds: 1800,
    requestTimeoutMs: 8000,

    // 正式发布腾讯文档收集表后替换。留空时使用发布包内的交互预览。
    surveyUrl: "./survey.html",
  });
})();

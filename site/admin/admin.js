(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  let token = "";
  let records = [];

  function toast(message) {
    const node = $("toast");
    node.textContent = message;
    node.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => node.classList.remove("show"), 2200);
  }

  async function request(path, options) {
    const response = await fetch(path, {
      ...options,
      headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: "Bearer " + token, ...((options && options.headers) || {}) },
      credentials: "omit",
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || "请求失败 HTTP " + response.status);
    return data;
  }

  function escapeHtml(value) {
    return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  }

  function render() {
    const verified = records.filter((item) => item.status === "verified").length;
    $("statTotal").textContent = records.length;
    $("statVerified").textContent = verified;
    $("statPending").textContent = records.length - verified;
    $("statArea").textContent = records.filter((item) => item.certificateArea > 0).length;
    $("emptyRecords").hidden = records.length > 0;
    const body = $("recordsBody");
    body.replaceChildren();
    records.forEach((record) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td><span class="badge ${record.status}">${record.status === "verified" ? "已核验" : "待核验"}</span></td><td>${escapeHtml(record.phase)}</td><td>${escapeHtml(record.buildingDisplay)}</td><td>${record.floor}层</td><td>${escapeHtml(record.roomDisplay)}</td><td>${Number(record.certificateArea).toLocaleString("zh-CN",{maximumFractionDigits:2})}㎡</td><td>${escapeHtml(record.participantName)}</td><td>${escapeHtml(record.participantCapacity)}</td><td>${new Date(record.createdAt).toLocaleString("zh-CN")}</td><td><button class="btn mini" data-verify="${record.id}">${record.status === "verified" ? "取消核验" : "核验"}</button><button class="btn mini danger" data-delete="${record.id}">作废</button></td>`;
      body.appendChild(tr);
    });
  }

  async function loadRecords() {
    const data = await request("/api/admin/list", { method: "GET" });
    records = data.records || [];
    render();
    return data;
  }

  async function login(candidateValue) {
    const candidate = (candidateValue !== undefined ? candidateValue : $("adminToken").value).trim();
    if (!candidate) {
      $("loginStatus").textContent = "请输入管理员令牌";
      $("loginStatus").className = "status error";
      return;
    }
    token = candidate;
    $("loginStatus").textContent = "正在验证…";
    try {
      const data = await loadRecords();
      $("loginStatus").textContent = `已连接 SQLite 台账（${data.actor}）`;
      $("loginStatus").className = "status ok";
      $("adminToken").value = "";
      $("dashboardPanel").hidden = false;
      $("settingsPanel").hidden = false;
      $("auditPanel").hidden = false;
      await loadAudit();
    } catch (error) {
      token = "";
      $("loginStatus").textContent = error.message;
      $("loginStatus").className = "status error";
    }
  }

  $("loginButton").addEventListener("click", () => login());
  $("adminToken").addEventListener("keydown", (event) => { if (event.key === "Enter") login(); });
  $("adminTokenFile").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const content = (await file.text()).trim();
      await login(content);
    } catch (_) {
      $("loginStatus").textContent = "令牌文件读取失败";
      $("loginStatus").className = "status error";
    }
    event.target.value = "";
  });
  $("refreshButton").addEventListener("click", async () => {
    try { await loadRecords(); $("actionMessage").textContent = "已刷新"; toast("台账已刷新"); }
    catch (error) { $("actionMessage").textContent = error.message; }
  });

  async function loadAudit() {
    const data = await request("/api/admin/audit", { method: "GET" });
    const box = $("auditList");
    box.replaceChildren();
    (data.logs || []).forEach((entry) => {
      const row = document.createElement("div");
      row.className = "audit-row";
      row.innerHTML = `<strong>${escapeHtml(entry.action)}</strong><span>${new Date(entry.createdAt).toLocaleString("zh-CN")} · ${escapeHtml(entry.actor)}（${escapeHtml(entry.role)}）</span><p>对象：${escapeHtml(entry.targetType)} #${escapeHtml(entry.targetId)}${entry.reason ? "；原因：" + escapeHtml(entry.reason) : ""}</p>`;
      box.appendChild(row);
    });
    if (!data.logs || !data.logs.length) box.textContent = "暂无审计记录";
  }
  $("refreshAudit").addEventListener("click", () => loadAudit().then(() => toast("审计日志已刷新")).catch((error) => toast(error.message)));

  $("recordsBody").addEventListener("click", async (event) => {
    const verifyId = Number(event.target.dataset.verify);
    const deleteId = Number(event.target.dataset.delete);
    try {
      if (verifyId) {
        const record = records.find((item) => item.id === verifyId);
        await request("/api/admin/status", { method: "POST", body: JSON.stringify({ id: verifyId, status: record.status === "verified" ? "pending" : "verified" }) });
        await loadRecords();
        toast("核验状态已更新");
      }
      if (deleteId) {
        const reason = prompt("请输入作废原因（必填），例如：房号填写错误，经核对正式清册后重新登记。");
        if (!reason) return;
        await request("/api/admin/delete", { method: "POST", body: JSON.stringify({ id: deleteId, reason }) });
        await loadRecords();
        toast("登记已作废并写入审计日志");
      }
    } catch (error) { toast(error.message); }
  });

  $("saveSettings").addEventListener("click", async () => {
    const eligibleTotal = Number($("eligibleTotal").value);
    const totalArea = Number($("totalArea").value);
    const totalBuildings = Number($("totalBuildings").value);
    const totalHouseholds = Number($("totalHouseholds").value);
    const soldHouseholds = Number($("soldHouseholds").value);
    const unsoldHouseholds = Number($("unsoldHouseholds").value);
    const soldArea = Number($("soldArea").value);
    const unsoldArea = Number($("unsoldArea").value);
    if (![totalBuildings, totalHouseholds, eligibleTotal].every((v) => Number.isInteger(v) && v > 0)) { toast("总楼栋、总户数、总业主代表数必须为正整数"); return; }
    if (![soldHouseholds, unsoldHouseholds].every((v) => Number.isInteger(v) && v >= 0)) { toast("已售户数、未售户数必须为非负整数"); return; }
    if (![totalArea, soldArea, unsoldArea].every((v) => Number.isFinite(v) && v >= 0) || totalArea <= 0) { toast("面积必须为有效数字"); return; }
    if (soldHouseholds + unsoldHouseholds !== totalHouseholds) { toast(`户数不闭合：${soldHouseholds} + ${unsoldHouseholds} 不等于 ${totalHouseholds}`); return; }
    if (Math.abs(totalArea - soldArea - unsoldArea) >= 0.1) { toast("面积不闭合：已售面积 + 未售面积应等于总面积"); return; }
    try {
      await request("/api/admin/settings", { method: "POST", body: JSON.stringify({ eligibleTotal, totalArea, totalBuildings, totalHouseholds, soldHouseholds, unsoldHouseholds, soldArea, unsoldArea }) });
      $("settingsMessage").textContent = "正式基数已保存，户数与面积均通过闭合校验";
      $("settingsMessage").className = "message ok";
      toast("正式基数已保存");
    } catch (error) { $("settingsMessage").textContent = error.message; $("settingsMessage").className = "message error"; }
  });

  $("resetSettings").addEventListener("click", async () => {
    if (!confirm("确定重置公开看板基数？总业主代表数和专有部分总面积将恢复为“待设置”，不会删除登记记录。")) return;
    try {
      await request("/api/admin/settings/reset", { method: "POST", body: "{}" });
      ["eligibleTotal", "totalArea", "totalBuildings", "totalHouseholds", "soldHouseholds", "unsoldHouseholds", "soldArea", "unsoldArea"].forEach((id) => { $(id).value = ""; });
      $("settingsMessage").textContent = "基数已重置，公开看板恢复为待设置";
      $("settingsMessage").className = "message ok";
      toast("公开看板基数已重置");
    } catch (error) {
      $("settingsMessage").textContent = error.message;
      $("settingsMessage").className = "message error";
    }
  });

  $("exportCsv").addEventListener("click", async () => {
    try {
      await request("/api/admin/export-log", { method: "POST", body: JSON.stringify({ kind: "CSV" }) });
    } catch (error) {
      toast(error.message);
      return;
    }
    const rows = [["状态", "期数", "栋数", "楼层", "标准房号", "房产证面积", "参与人姓名", "参与人身份", "提交时间", "核验时间"]];
    records.forEach((r) => rows.push([r.status === "verified" ? "已核验" : "待核验", r.phase, r.buildingDisplay, r.floor + "层", r.roomDisplay, r.certificateArea, r.participantName, r.participantCapacity, r.createdAt, r.updatedAt]));
    const csv = "\ufeff" + rows.map((row) => row.map((cell) => `"${String(cell ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `一户一档登记_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
})();

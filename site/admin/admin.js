(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const STORE_KEY = "owner_household_records_v1";
  const ELIGIBLE_KEY = "owner_household_eligible_total_v1";
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let privateKey = null;
  let records = loadRecords();

  function toast(message) {
    const node = $("toast");
    node.textContent = message;
    node.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => node.classList.remove("show"), 2400);
  }

  function loadRecords() {
    try {
      const value = JSON.parse(localStorage.getItem(STORE_KEY) || "[]");
      return Array.isArray(value) ? value : [];
    } catch (_) {
      return [];
    }
  }

  function saveRecords() {
    localStorage.setItem(STORE_KEY, JSON.stringify(records));
    render();
  }

  function b64urlToBytes(text) {
    const normalized = text.replaceAll("-", "+").replaceAll("_", "/");
    const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
    const binary = atob(padded);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  }

  function bytesToBase64(bytes) {
    let binary = "";
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return btoa(binary);
  }

  function textToBase64(text) {
    return bytesToBase64(encoder.encode(text));
  }

  function householdKey(record) {
    return [record.household.phase, record.household.building, record.household.floor, record.household.roomSuffix].join("|");
  }

  function validatePayload(payload) {
    if (!payload || payload.schema !== "owner-household-registration" || payload.version !== 1) throw new Error("登记码内容版本不支持");
    const h = payload.household || {};
    const p = payload.participant || {};
    if (!["一期", "二期"].includes(h.phase)) throw new Error("期数无效");
    if (!Number.isInteger(h.building) || h.building < 1 || h.building > 50) throw new Error("栋数无效");
    if (!Number.isInteger(h.floor) || h.floor < 1 || h.floor > 20) throw new Error("楼层无效");
    if (!/^(0[1-8])$/.test(h.roomSuffix)) throw new Error("房号尾号无效");
    if (h.roomNumber !== String(h.floor) + h.roomSuffix) throw new Error("标准化房号不匹配");
    if (!Number.isFinite(h.certificateArea) || h.certificateArea <= 0) throw new Error("面积无效");
    if (!p.name || typeof p.name !== "string" || p.name.length > 30) throw new Error("参与人姓名无效");
    const capacities = ["业主本人", "共有权人推选代表", "单位业主授权代表", "业主书面委托代理人"];
    if (!capacities.includes(p.capacity)) throw new Error("参与人身份无效");
    return payload;
  }

  async function decryptCode(rawCode) {
    if (!privateKey) throw new Error("请先载入管理员私钥");
    const code = rawCode.trim();
    if (!code.startsWith("HJYT1.")) throw new Error("不是 HJYT1 登记码");
    let envelope;
    try {
      envelope = JSON.parse(decoder.decode(b64urlToBytes(code.slice(6))));
    } catch (_) {
      throw new Error("登记码格式损坏");
    }
    if (envelope.v !== 1 || envelope.alg !== "RSA-OAEP-256+A256GCM") throw new Error("登记码加密版本不支持");
    try {
      const rawAesKey = await crypto.subtle.decrypt({ name: "RSA-OAEP" }, privateKey, b64urlToBytes(envelope.key));
      const aesKey = await crypto.subtle.importKey("raw", rawAesKey, { name: "AES-GCM" }, false, ["decrypt"]);
      const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64urlToBytes(envelope.iv) }, aesKey, b64urlToBytes(envelope.data));
      return validatePayload(JSON.parse(decoder.decode(plaintext)));
    } catch (error) {
      if (error.message && error.message.includes("无效")) throw error;
      throw new Error("解密失败：私钥不匹配或者登记码被修改");
    }
  }

  $("privateKeyFile").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    const status = $("keyStatus");
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const jwk = parsed.privateKey || parsed;
      if (!jwk || jwk.kty !== "RSA" || !jwk.d) throw new Error("文件中没有有效 RSA 私钥");
      privateKey = await crypto.subtle.importKey("jwk", jwk, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]);
      status.textContent = "私钥已载入当前页面内存";
      status.className = "status ok";
      toast("管理员私钥载入成功");
    } catch (error) {
      privateKey = null;
      status.textContent = error.message;
      status.className = "status error";
    }
  });

  $("importCodes").addEventListener("click", async () => {
    const message = $("importMessage");
    message.className = "message";
    if (!privateKey) {
      message.textContent = "请先载入管理员私钥";
      message.classList.add("error");
      return;
    }
    const codes = $("codesInput").value.split(/\s+/).map((item) => item.trim()).filter((item) => item.startsWith("HJYT1."));
    if (!codes.length) {
      message.textContent = "没有找到以 HJYT1. 开头的登记码";
      message.classList.add("error");
      return;
    }
    let added = 0;
    let duplicates = 0;
    const errors = [];
    for (const code of codes) {
      try {
        const payload = await decryptCode(code);
        const key = householdKey(payload);
        const existing = records.find((item) => householdKey(item) === key);
        if (existing) {
          duplicates += 1;
          continue;
        }
        records.push({
          id: crypto.randomUUID(),
          status: "pending",
          importedAt: new Date().toISOString(),
          submittedAt: payload.submittedAt,
          household: payload.household,
          participant: payload.participant,
        });
        added += 1;
      } catch (error) {
        errors.push(error.message);
      }
    }
    saveRecords();
    $("codesInput").value = "";
    message.textContent = `新增 ${added} 户，跳过重复 ${duplicates} 户${errors.length ? "；失败 " + errors.length + " 段：" + errors[0] : ""}`;
    message.classList.add(errors.length ? "error" : "ok");
  });

  function escapeHtml(value) {
    return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  }

  function render() {
    const verified = records.filter((item) => item.status === "verified").length;
    $("statTotal").textContent = records.length;
    $("statVerified").textContent = verified;
    $("statPending").textContent = records.length - verified;
    $("statSubmittedArea").textContent = records.filter((item) => item.household.certificateArea > 0).length;
    $("emptyRecords").hidden = records.length > 0;
    const body = $("recordsBody");
    body.replaceChildren();
    records.forEach((record) => {
      const tr = document.createElement("tr");
      const h = record.household;
      const p = record.participant;
      tr.innerHTML = `<td><span class="badge ${record.status}">${record.status === "verified" ? "已核验" : "待核验"}</span></td><td>${escapeHtml(h.phase)}</td><td>${escapeHtml(h.buildingDisplay)}</td><td>${h.floor}层</td><td>${escapeHtml(h.roomDisplay)}</td><td>${Number(h.certificateArea).toLocaleString("zh-CN",{maximumFractionDigits:2})}㎡</td><td>${escapeHtml(p.name)}</td><td>${escapeHtml(p.capacity)}</td><td>${new Date(record.importedAt).toLocaleString("zh-CN")}</td><td><button class="btn mini" data-verify="${record.id}">${record.status === "verified" ? "取消核验" : "核验"}</button><button class="btn mini danger" data-delete="${record.id}">删除</button></td>`;
      body.appendChild(tr);
    });
    renderSummary();
  }

  $("recordsBody").addEventListener("click", (event) => {
    const verifyId = event.target.dataset.verify;
    const deleteId = event.target.dataset.delete;
    if (verifyId) {
      const record = records.find((item) => item.id === verifyId);
      if (record) record.status = record.status === "verified" ? "pending" : "verified";
      saveRecords();
    }
    if (deleteId && confirm("确定删除这条本机登记记录？此操作不会影响业主已保存的登记码。")) {
      records = records.filter((item) => item.id !== deleteId);
      saveRecords();
    }
  });

  function getEligibleTotal() {
    const value = Number($("eligibleTotal").value);
    return Number.isInteger(value) && value > 0 ? value : null;
  }

  function buildProgress() {
    const eligible = getEligibleTotal();
    if (!eligible) throw new Error("请先填写应登记业主代表总数");
    const verifiedRecords = records.filter((item) => item.status === "verified");
    const byPhaseMap = new Map();
    const byBuildingMap = new Map();
    const capacities = new Map([["业主本人", 0], ["共有权人推选代表", 0], ["单位业主授权代表", 0], ["业主书面委托代理人", 0]]);
    records.forEach((item) => {
      const v = item.status === "verified" ? 1 : 0;
      const p = byPhaseMap.get(item.household.phase) || { phase: item.household.phase, submitted: 0, verified: 0 };
      p.submitted += 1;
      p.verified += v;
      byPhaseMap.set(p.phase, p);
      const b = byBuildingMap.get(item.household.building) || { building: item.household.building, buildingDisplay: item.household.buildingDisplay, submitted: 0, verified: 0 };
      b.submitted += 1;
      b.verified += v;
      byBuildingMap.set(b.building, b);
      if (item.status === "verified") capacities.set(item.participant.capacity, (capacities.get(item.participant.capacity) || 0) + 1);
    });
    const now = new Date();
    return {
      schemaVersion: 2,
      dataMode: "live",
      updatedAt: now.toISOString(),
      sourceLabel: "管理员解密、核验后的公开汇总",
      scopeLabel: "和喜御南台一二期",
      registration: {
        submitted: records.length,
        verified: verifiedRecords.length,
        eligibleTotal: eligible,
        coverageRate: Number((verifiedRecords.length / eligible).toFixed(6)),
      },
      byPhase: Array.from(byPhaseMap.values()).sort((a, b) => a.phase.localeCompare(b.phase, "zh-CN")),
      byBuilding: Array.from(byBuildingMap.values()).sort((a, b) => a.building - b.building),
      area: {
        reportedCount: records.filter((item) => item.household.certificateArea > 0).length,
        verifiedCount: verifiedRecords.filter((item) => item.household.certificateArea > 0).length,
        note: "自报房产证面积只作核验登记，不公开逐户面积，也不直接作为法定表决面积。",
      },
      participantTypes: Array.from(capacities.entries()).map(([capacity, count]) => ({ capacity, count })),
    };
  }

  function renderSummary() {
    try {
      const data = buildProgress();
      const verified = data.registration.verified;
      $("summaryPreview").textContent = `待核验 ${data.registration.submitted - verified} 户；已核验 ${verified} 户，占正式基数 ${(data.registration.coverageRate * 100).toFixed(1)}%；涉及 ${data.byBuilding.length} 栋。`;
    } catch (_) {
      $("summaryPreview").textContent = "等待登记数据和应登记总数";
    }
  }

  $("eligibleTotal").value = localStorage.getItem(ELIGIBLE_KEY) || "";
  $("eligibleTotal").addEventListener("input", () => {
    localStorage.setItem(ELIGIBLE_KEY, $("eligibleTotal").value);
    renderSummary();
  });

  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  $("exportCsv").addEventListener("click", () => {
    const rows = [["状态", "期数", "栋数", "楼层", "房号", "房产证面积", "参与人姓名", "参与人身份", "导入时间", "加密登记提交时间"]];
    records.forEach((r) => rows.push([r.status === "verified" ? "已核验" : "待核验", r.household.phase, r.household.buildingDisplay, r.household.floor + "层", r.household.roomDisplay, r.household.certificateArea, r.participant.name, r.participant.capacity, r.importedAt, r.submittedAt]));
    const csv = "\ufeff" + rows.map((row) => row.map((cell) => `"${String(cell ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
    download(`一户一档登记_${new Date().toISOString().slice(0, 10)}.csv`, csv, "text/csv;charset=utf-8");
  });

  $("exportBackup").addEventListener("click", () => {
    download(`一户一档登记备份_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), eligibleTotal: getEligibleTotal(), records }, null, 2), "application/json;charset=utf-8");
  });

  $("importBackup").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const backup = JSON.parse(await file.text());
      if (!Array.isArray(backup.records)) throw new Error("备份文件缺少 records");
      backup.records.forEach((record) => validatePayload({ schema: "owner-household-registration", version: 1, household: record.household, participant: record.participant }));
      const existingIds = new Set(records.map((item) => item.id));
      backup.records.forEach((item) => { if (!existingIds.has(item.id)) records.push(item); });
      if (backup.eligibleTotal) $("eligibleTotal").value = backup.eligibleTotal;
      saveRecords();
      toast("备份已合并导入");
    } catch (error) {
      toast("备份导入失败：" + error.message);
    }
    event.target.value = "";
  });

  $("clearRecords").addEventListener("click", () => {
    if (!confirm("确定清空当前浏览器中的全部登记台账？请确认已经导出 CSV 和 JSON 备份。")) return;
    records = [];
    saveRecords();
  });

  $("downloadProgress").addEventListener("click", () => {
    try {
      download("progress.json", JSON.stringify(buildProgress(), null, 2) + "\n", "application/json;charset=utf-8");
    } catch (error) {
      toast(error.message);
    }
  });

  async function githubRequest(path, options, token) {
    const response = await fetch(`https://api.github.com/repos/liuchenyu26131/dcwenjuan/${path}`, {
      ...options,
      headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + token, "Content-Type": "application/json", ...(options.headers || {}) },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.message || "GitHub API " + response.status);
    return body;
  }

  async function putGithubFile(path, content, message, token) {
    let sha = null;
    const existing = await fetch(`https://api.github.com/repos/liuchenyu26131/dcwenjuan/${path}?ref=main&t=${Date.now()}`, { headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + token }, cache: "no-store" });
    if (existing.ok) sha = (await existing.json()).sha;
    else if (existing.status !== 404) throw new Error("读取现有文件失败 " + existing.status);
    await githubRequest(path, { method: "PUT", body: JSON.stringify({ message, content: textToBase64(content), branch: "main", ...(sha ? { sha } : {}) }) }, token);
  }

  $("publishGithub").addEventListener("click", async () => {
    const button = $("publishGithub");
    const message = $("publishMessage");
    message.textContent = "";
    const token = $("githubToken").value.trim();
    if (!token) { message.textContent = "请输入只授权 dcwenjuan 仓库 Contents 读写的细粒度令牌"; message.className = "message error"; return; }
    let progress;
    try { progress = buildProgress(); } catch (error) { message.textContent = error.message; message.className = "message error"; return; }
    button.disabled = true;
    message.textContent = "正在提交公开汇总…";
    message.className = "message";
    try {
      const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
      const rendered = JSON.stringify(progress, null, 2) + "\n";
      await putGithubFile(`dashboard/history/${date}.json`, rendered, `data: publish sanitized registry snapshot ${date}`, token);
      await putGithubFile("dashboard/progress.json", rendered, "data: publish sanitized registry progress", token);
      $("githubToken").value = "";
      message.textContent = "汇总已发布。公开看板不包含姓名、房号或逐户面积。";
      message.className = "message ok";
    } catch (error) {
      message.textContent = "发布失败：" + error.message;
      message.className = "message error";
    } finally { button.disabled = false; }
  });

  render();
})();

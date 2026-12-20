(function () {
  "use strict";

  const config = window.OWNER_DASHBOARD_CONFIG || {};
  const byId = (id) => document.getElementById(id);
  const content = byId("dashboardContent");
  const loading = byId("dashboardLoading");
  const errorBox = byId("dashboardError");
  const errorText = byId("dashboardErrorText");
  const refreshButton = byId("refreshDashboard");
  const modeBadge = byId("dashboardMode");
  const updatedText = byId("dashboardUpdated");
  const sourceText = byId("dashboardSource");

  document.querySelectorAll("[data-survey-link]").forEach((link) => {
    if (config.surveyUrl) link.href = config.surveyUrl;
  });

  let lastGoodData = null;
  let lastFetchAt = 0;
  let refreshTimer = null;
  let requestSequence = 0;
  const cacheKey = "owner_dashboard_progress_v1";

  function readCachedData() {
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (!cached) return null;
      requireStructure(cached);
      return cached;
    } catch (_) {
      return null;
    }
  }

  function cacheData(data) {
    try {
      localStorage.setItem(cacheKey, JSON.stringify(data));
    } catch (_) {
      // Private browsing may deny localStorage; the in-memory snapshot still works.
    }
  }

  function number(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  }

  function optionalNumber(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }

  function integer(value, fallback = "—") {
    const parsed = optionalNumber(value);
    return parsed === null ? fallback : Math.round(parsed).toLocaleString("zh-CN");
  }

  function decimal(value, digits = 2, fallback = "—") {
    const parsed = optionalNumber(value);
    return parsed === null
      ? fallback
      : parsed.toLocaleString("zh-CN", { minimumFractionDigits: 0, maximumFractionDigits: digits });
  }

  function percentage(rate, fallback = "—") {
    const parsed = optionalNumber(rate);
    return parsed === null ? fallback : (parsed * 100).toFixed(1).replace(/\.0$/, "") + "%";
  }

  function computeRate(numerator, denominator, supplied) {
    const explicit = optionalNumber(supplied);
    if (explicit !== null) return Math.min(1, explicit);
    const top = optionalNumber(numerator);
    const bottom = optionalNumber(denominator);
    return top !== null && bottom ? Math.min(1, top / bottom) : null;
  }

  function clampPercent(value) {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(100, value));
  }

  function setText(id, value) {
    const element = byId(id);
    if (element) element.textContent = value;
  }

  function setBar(id, rate) {
    const element = byId(id);
    if (!element) return;
    element.style.width = clampPercent((optionalNumber(rate) || 0) * 100) + "%";
  }

  function formatTimestamp(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "更新时间未提供";
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date).replace(/\//g, "-");
  }

  function requireStructure(data) {
    if (!data || typeof data !== "object") throw new Error("数据不是有效对象");
    if (number(data.schemaVersion) !== 2) throw new Error("不支持的数据结构版本");
    if (!data.registration || !Array.isArray(data.byPhase) || !Array.isArray(data.byBuilding)) {
      throw new Error("汇总文件缺少必要模块");
    }
    if (!data.updatedAt || Number.isNaN(new Date(data.updatedAt).getTime())) {
      throw new Error("汇总文件缺少有效更新时间");
    }
    if (optionalNumber(data.registration.verified) === null || optionalNumber(data.registration.eligibleTotal) === null) {
      throw new Error("登记人数或应联系基数缺失");
    }
    if (optionalNumber(data.registration.submitted) === null) throw new Error("已提交登记数缺失");
  }

  function renderForecast(forecast) {
    const people = forecast.people || {};
    const area = forecast.area || {};
    const peopleRequired = number(people.required);
    const peopleLow = number(people.low);
    const peopleHigh = number(people.high);
    const areaRequired = number(area.required);
    const areaLow = number(area.low);
    const areaHigh = number(area.high);

    setText("forecastPeopleLow", integer(peopleLow));
    setText("forecastPeopleHigh", integer(peopleHigh));
    setText("requiredPeople", integer(peopleRequired));
    setText("forecastAreaLow", decimal(areaLow));
    setText("forecastAreaHigh", decimal(areaHigh));
    setText("requiredArea", decimal(areaRequired));

    const peopleScale = Math.max(peopleRequired, peopleHigh, 1) * 1.1;
    const peopleStart = clampPercent((peopleLow / peopleScale) * 100);
    const peopleEnd = Math.max(peopleStart, clampPercent((peopleHigh / peopleScale) * 100));
    const peopleBar = byId("forecastPeopleBar");
    peopleBar.style.setProperty("--range-start", peopleStart + "%");
    peopleBar.style.setProperty("--range-end", peopleEnd + "%");
    byId("requiredPeopleMark").style.left = clampPercent((peopleRequired / peopleScale) * 100) + "%";

    const areaScale = Math.max(areaRequired, areaHigh, 1) * 1.1;
    const areaStart = clampPercent((areaLow / areaScale) * 100);
    const areaEnd = Math.max(areaStart, clampPercent((areaHigh / areaScale) * 100));
    const areaBar = byId("forecastAreaBar");
    areaBar.style.setProperty("--range-start", areaStart + "%");
    areaBar.style.setProperty("--range-end", areaEnd + "%");
    byId("requiredAreaMark").style.left = clampPercent((areaRequired / areaScale) * 100) + "%";

    const peopleGap = Math.max(0, Math.ceil(peopleRequired - peopleHigh));
    const areaGap = Math.max(0, areaRequired - areaHigh);
    byId("peopleGap").textContent = peopleRequired > 0
      ? peopleGap > 0
        ? `目标情景距人数参考门槛约差 ${integer(peopleGap)} 人。${people.note || ""}`
        : `目标情景已达到人数门槛参考值，仍需以正式签到和选票确认。${people.note || ""}`
      : "尚未提供人数门槛参考值。";
    byId("areaGap").textContent = areaRequired > 0
      ? areaGap > 0
        ? `目标情景距面积参考门槛约差 ${decimal(areaGap)} ㎡。${area.note || ""}`
        : `目标情景已达到面积门槛参考值，仍需以正式核定面积和有效选票确认。${area.note || ""}`
      : "尚未提供面积门槛参考值。";
    setText("forecastMethod", forecast.method || "预测口径由数据汇总脚本提供；实际结果以法定记录为准。");
  }

  function renderAssistance(assistance) {
    const container = byId("dashAssistance");
    const definitions = [
      ["materials", "查阅材料"],
      ["proxy", "委托办理"],
      ["onsite", "现场引导"],
      ["home", "入户帮助"],
      ["phone", "电话解释"],
    ];
    const entries = definitions.filter(([key]) => optionalNumber(assistance && assistance[key]) !== null);
    container.replaceChildren();
    entries.forEach(([key, label]) => {
      const chip = document.createElement("span");
      const name = document.createElement("b");
      const value = document.createElement("strong");
      name.textContent = label;
      value.textContent = integer(assistance[key]) + " 人";
      chip.append(name, value);
      container.appendChild(chip);
    });
    if (!entries.length) {
      const empty = document.createElement("em");
      empty.textContent = "暂无分类汇总";
      container.appendChild(empty);
    }
  }

  function renderDashboard(data) {
    const registration = data.registration;
    const coverageRate = computeRate(registration.verified, registration.eligibleTotal, registration.coverageRate);
    setText("dashVerified", integer(registration.verified));
    setText("dashSubmitted", integer(registration.submitted));
    setText("dashPending", integer(Math.max(0, number(registration.submitted) - number(registration.verified))));
    setText("dashEligible", number(registration.eligibleTotal) > 0 ? integer(registration.eligibleTotal) : "待设置");
    setText("dashCoverage", number(registration.eligibleTotal) > 0 ? percentage(coverageRate) : "待设置");
    setBar("dashVerifiedBar", coverageRate);
    setText("dashBuildings", integer(data.byBuilding.length));
    setText("dashPhases", data.byPhase.length ? data.byPhase.map((item) => item.phase).join("、") : "暂无");
    setText("dashAreaCount", integer(data.area && data.area.reportedCount));
    setText("dashAreaVerified", integer(data.area && data.area.verifiedCount));
    const totalPeople = number(registration.eligibleTotal);
    const totalArea = number(registration.totalArea);
    const quorum = data.quorumReference || {};
    setText("refTotalPeople", totalPeople > 0 ? integer(totalPeople) : "待设置");
    setText("refTotalArea", totalArea > 0 ? decimal(totalArea) : "待设置");
    setText("refRequiredPeople", totalPeople > 0 ? integer(quorum.requiredPeople) + " 人" : "待设置");
    setText("refRequiredArea", totalPeople > 0 && totalArea > 0 ? decimal(quorum.requiredArea) + " ㎡" : "待设置");
    setText("quorumReferenceNote", totalPeople > 0 && totalArea > 0
      ? "按当前正式清册基数计算：参与人数不得少于 " + integer(quorum.requiredPeople) + " 人，且参与专有部分面积不得少于 " + decimal(quorum.requiredArea) + "㎡。这只是参与门槛，最终是否通过还须满足参与者同意比例。"
      : "正式清册基数尚未填写完整，暂不能计算参与门槛。");
    const inventory = data.inventory || {};
    const invBuildings = number(inventory.totalBuildings);
    const invHouseholds = number(inventory.totalHouseholds);
    const invSoldHouseholds = number(inventory.soldHouseholds);
    const invUnsoldHouseholds = number(inventory.unsoldHouseholds);
    const invTotalArea = number(inventory.totalArea);
    const invSoldArea = number(inventory.soldArea);
    const invUnsoldArea = number(inventory.unsoldArea);
    setText("invBuildings", invBuildings > 0 ? integer(invBuildings) : "待设置");
    setText("invHouseholds", invHouseholds > 0 ? integer(invHouseholds) : "待设置");
    setText("invSoldHouseholds", invHouseholds > 0 ? integer(invSoldHouseholds) : "待设置");
    setText("invUnsoldHouseholds", invHouseholds > 0 ? integer(invUnsoldHouseholds) : "待设置");
    setText("invTotalArea", invTotalArea > 0 ? decimal(invTotalArea) : "待设置");
    setText("invSoldArea", invTotalArea > 0 ? decimal(invSoldArea) : "待设置");
    setText("invUnsoldArea", invTotalArea > 0 ? decimal(invUnsoldArea) : "待设置");
    const householdsCheck = byId("householdsCheck");
    const areaCheck = byId("areaCheck");
    if (invHouseholds > 0) {
      const ok = Boolean(inventory.householdsReconciled);
      householdsCheck.className = ok ? "ok" : "fail";
      householdsCheck.textContent = ok ? "✓ 户数闭合：已售 " + integer(invSoldHouseholds) + " + 未售 " + integer(invUnsoldHouseholds) + " = " + integer(invHouseholds) + " 户" : "× 户数不闭合，请核对分类口径";
    } else {
      householdsCheck.className = "";
      householdsCheck.textContent = "户数闭合校验：待录入";
    }
    if (invTotalArea > 0) {
      const ok = Boolean(inventory.areaReconciled);
      areaCheck.className = ok ? "ok" : "fail";
      areaCheck.textContent = ok ? "✓ 面积闭合：已售 " + decimal(invSoldArea) + " + 未售 " + decimal(invUnsoldArea) + " = " + decimal(invTotalArea) + "㎡" : "× 面积不闭合，请核对面积口径";
    } else {
      areaCheck.className = "";
      areaCheck.textContent = "面积闭合校验：待录入";
    }
    if (inventory.note) setText("inventoryNote", inventory.note + " 如含安置房、自持房等其他类别，应先按正式分类说明口径，不能强行凑数。");
    const phaseBox = byId("phaseBreakdown");
    const capacityBox = byId("capacityBreakdown");
    phaseBox.replaceChildren();
    capacityBox.replaceChildren();
    data.byPhase.forEach((item) => {
      const row = document.createElement("div");
      const label = document.createElement("span");
      const value = document.createElement("strong");
      label.textContent = item.phase;
      value.textContent = "已核验 " + integer(item.verified) + " / 提交 " + integer(item.submitted);
      row.append(label, value);
      phaseBox.appendChild(row);
    });
    if (!data.byPhase.length) {
      const empty = document.createElement("div");
      empty.textContent = "暂无登记汇总";
      phaseBox.appendChild(empty);
    }
    (data.participantTypes || []).forEach((item) => {
      const row = document.createElement("div");
      const label = document.createElement("span");
      const value = document.createElement("strong");
      label.textContent = item.capacity;
      value.textContent = integer(item.count) + " 户";
      row.append(label, value);
      capacityBox.appendChild(row);
    });
    setText("dashAreaNote", data.area && data.area.note
      ? data.area.note
      : "自报面积只作登记和核验，不公开逐户面积，也不直接作为法定表决面积。");
  }

  function updateMode(data) {
    if (data.dataMode === "live") {
      modeBadge.textContent = "公开汇总";
      modeBadge.className = "dashboard-badge live";
    } else {
      modeBadge.textContent = "示例数据";
      modeBadge.className = "dashboard-badge sample";
    }
  }

  function setRefreshing(refreshing) {
    refreshButton.disabled = refreshing;
    refreshButton.classList.toggle("refreshing", refreshing);
  }

  async function fetchWithTimeout(url) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), number(config.requestTimeoutMs, 8000));
    try {
      const separator = url.includes("?") ? "&" : "?";
      const response = await fetch(url + separator + "_=" + Date.now(), {
        method: "GET",
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("数据服务器返回 HTTP " + response.status);
      const text = await response.text();
      try {
        return JSON.parse(text);
      } catch (_) {
        throw new Error("返回内容不是有效的 JSON，请检查仓库文件或分支地址");
      }
    } catch (error) {
      if (error.name === "AbortError") throw new Error("读取数据超时");
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function decodeBase64Utf8(base64) {
    const binary = atob(String(base64).replace(/\s/g, ""));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new TextDecoder("utf-8").decode(bytes);
  }

  function wait(milliseconds) {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  }

  async function fetchFromGitHubApi() {
    if (!config.dataApi) throw new Error("未配置 GitHub API 主源");
    const attempts = Math.max(1, number(config.apiRetries, 3));
    let lastError = null;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), number(config.requestTimeoutMs, 8000));
      try {
        const url = config.dataApi + (config.dataApi.includes("?") ? "&" : "?") + "_=" + Date.now();
        const response = await fetch(url, {
          method: "GET",
          mode: "cors",
          credentials: "omit",
          cache: "no-store",
          headers: {
            Accept: "application/vnd.github+json",
          },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("GitHub API 返回 HTTP " + response.status);
        const envelope = await response.json();
        if (!envelope || typeof envelope.content !== "string") {
          throw new Error("GitHub API 返回内容缺少文件数据");
        }
        return JSON.parse(decodeBase64Utf8(envelope.content));
      } catch (error) {
        lastError = error.name === "AbortError" ? new Error("读取超时") : error;
        if (attempt < attempts) await wait(number(config.retryDelayMs, 700) * attempt);
      } finally {
        window.clearTimeout(timeout);
      }
    }
    throw lastError || new Error("GitHub API 读取失败");
  }

  function notOlderThanSaved(data) {
    const remoteTime = Date.parse(data.updatedAt || "");
    const localTime = lastGoodData ? Date.parse(lastGoodData.updatedAt || "") : 0;
    if (Number.isFinite(remoteTime) && Number.isFinite(localTime) && localTime && remoteTime < localTime) {
      throw new Error("镜像快照早于本机已保存数据，已丢弃");
    }
  }

  async function fetchDashboardData() {
    const failures = [];
    if (config.directProgressUrl) {
      try {
        const data = await fetchWithTimeout(config.directProgressUrl);
        requireStructure(data);
        notOlderThanSaved(data);
        return { data, source: "自托管 SQLite 实时读取" };
      } catch (error) {
        failures.push("自托管接口：" + error.message);
      }
    }
    try {
      const data = await fetchFromGitHubApi();
      requireStructure(data);
      notOlderThanSaved(data);
      return { data, source: "GitHub API 实时读取" };
    } catch (error) {
      failures.push("GitHub API：" + error.message);
    }

    const mirrors = Array.isArray(config.dataMirrorUrls) ? config.dataMirrorUrls.filter(Boolean) : [];
    for (const url of mirrors) {
      try {
        const data = await fetchWithTimeout(url);
        requireStructure(data);
        notOlderThanSaved(data);
        return { data, source: "备用公开镜像" };
      } catch (error) {
        failures.push("备用镜像：" + error.message);
      }
    }
    throw new Error(failures.join("；"));
  }

  async function refresh() {
    const sequence = ++requestSequence;
    const hasSource = Boolean(config.directProgressUrl) || Boolean(config.dataApi) ||
      (Array.isArray(config.dataMirrorUrls) && config.dataMirrorUrls.some(Boolean));
    if (!hasSource) {
      loading.hidden = true;
      content.hidden = true;
      errorBox.hidden = false;
      errorText.textContent = "尚未在 dashboard-config.js 中配置公开汇总 JSON 地址。";
      return;
    }
    setRefreshing(true);
    errorBox.hidden = true;
    if (!lastGoodData) loading.hidden = false;
    try {
      const result = await fetchDashboardData();
      const data = result.data;
      requireStructure(data);
      if (sequence !== requestSequence) return;
      lastGoodData = data;
      lastFetchAt = Date.now();
      cacheData(data);
      renderDashboard(data);
      updateMode(data);
      updatedText.textContent = "数据截至 " + formatTimestamp(data.updatedAt);
      sourceText.textContent = (data.sourceLabel || "公开脱敏汇总数据，由授权管理员定期发布") + " · " + result.source;
      loading.hidden = true;
      errorBox.hidden = true;
      content.hidden = false;
    } catch (error) {
      if (sequence !== requestSequence) return;
      loading.hidden = true;
      if (lastGoodData) {
        errorBox.hidden = false;
        errorText.textContent = "本次刷新失败，页面继续显示上次成功读取的数据，请留意上方更新时间。原因：" + error.message;
      } else {
        content.hidden = true;
        errorBox.hidden = false;
        errorText.textContent = "无法读取公开汇总文件。请确认 dashboard-config.js 地址、仓库分支、文件路径和跨域访问是否正常。技术信息：" + error.message;
        updatedText.textContent = "尚未取得有效汇总数据";
        sourceText.textContent = "页面不会用演示数字代替实际登记";
        modeBadge.textContent = "读取失败";
        modeBadge.className = "dashboard-badge error";
      }
    } finally {
      if (sequence === requestSequence) setRefreshing(false);
    }
  }

  lastGoodData = readCachedData();
  if (lastGoodData) {
    renderDashboard(lastGoodData);
    updateMode(lastGoodData);
    updatedText.textContent = "本机缓存 · 数据截至 " + formatTimestamp(lastGoodData.updatedAt);
    sourceText.textContent = (lastGoodData.sourceLabel || "公开脱敏汇总数据") + " · 正在后台核对最新版本";
    loading.hidden = true;
    content.hidden = false;
  }

  refreshButton.addEventListener("click", refresh);
  refresh();

  const refreshSeconds = Math.max(60, number(config.refreshSeconds, 1800));
  refreshTimer = window.setInterval(() => {
    if (!document.hidden) refresh();
  }, refreshSeconds * 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && lastGoodData && Date.now() - lastFetchAt >= refreshSeconds * 1000) refresh();
  });
  window.addEventListener("beforeunload", () => window.clearInterval(refreshTimer));
})();

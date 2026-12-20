(function () {
  "use strict";

  if (window.lucide) window.lucide.createIcons();

  const registrationData = window.OWNER_REGISTRATION_OPTIONS;
  const phaseSelect = document.getElementById("r_phase");
  const buildingSelect = document.getElementById("r_building");
  const floorSelect = document.getElementById("r_floor");
  const roomSuffixSelect = document.getElementById("r_room_suffix");
  const roomPreview = document.getElementById("roomPreview");
  const roomNumberInput = document.getElementById("r_room_number");
  const roomDisplayInput = document.getElementById("r_room_display");

  function populateSelect(select, options) {
    options.forEach((item) => {
      const option = document.createElement("option");
      option.value = item.value;
      option.textContent = item.label;
      select.appendChild(option);
    });
  }

  if (registrationData) {
    populateSelect(phaseSelect, registrationData.options.phases);
    populateSelect(buildingSelect, registrationData.options.buildings);
    populateSelect(floorSelect, registrationData.options.floors);
    populateSelect(roomSuffixSelect, registrationData.options.roomSuffixes);
  }

  function updateRoomPreview() {
    const building = buildingSelect.value;
    const floor = floorSelect.value;
    const suffix = roomSuffixSelect.value;
    const labelSmall = roomPreview.querySelector("small");
    const labelStrong = roomPreview.querySelector("strong");

    if (!building || !floor || !suffix || !registrationData) {
      roomNumberInput.value = "";
      roomDisplayInput.value = "";
      roomPreview.classList.remove("ready");
      labelSmall.textContent = "选择栋数、楼层和尾号后自动生成";
      labelStrong.textContent = "请先完成选择";
      return;
    }

    const roomNumber = floor + suffix;
    const roomDisplay = roomNumber + "室";
    const buildingLabel = buildingSelect.options[buildingSelect.selectedIndex].text;
    roomNumberInput.value = roomNumber;
    roomDisplayInput.value = roomDisplay;
    roomPreview.classList.add("ready");
    labelSmall.textContent = "已统一为“楼层数字 + 两位房号尾号”格式";
    labelStrong.textContent = buildingLabel + " · " + roomDisplay;
  }

  [buildingSelect, floorSelect, roomSuffixSelect].forEach((select) => {
    select.addEventListener("change", updateRoomPreview);
  });

  const intro = document.getElementById("surveyIntro");
  const modeSection = document.getElementById("modeSection");
  const shell = document.getElementById("formShell");
  const resultPanel = document.getElementById("resultPanel");
  const forms = {
    anonymous: document.getElementById("anonymousForm"),
    register: document.getElementById("registerForm"),
  };
  const nextButton = document.getElementById("nextButton");
  const prevButton = document.getElementById("prevButton");
  const stepLabel = document.getElementById("stepLabel");
  const stepTitle = document.getElementById("stepTitle");
  const stepCount = document.getElementById("stepCount");
  const formProgress = document.getElementById("formProgress");
  const restartTop = document.getElementById("restartTop");

  let mode = null;
  let stepIndex = 0;

  function activeSteps() {
    return mode ? Array.from(forms[mode].querySelectorAll(".survey-step")) : [];
  }

  function formDataObject(form) {
    const data = {};
    new FormData(form).forEach((value, key) => {
      if (Object.prototype.hasOwnProperty.call(data, key)) {
        if (!Array.isArray(data[key])) data[key] = [data[key]];
        data[key].push(value);
      } else {
        data[key] = value;
      }
    });
    return data;
  }

  function scrollToSurvey() {
    window.scrollTo({ top: Math.max(0, shell.offsetTop - 82), behavior: "smooth" });
  }

  function showStep(index) {
    const steps = activeSteps();
    if (!steps.length) return;
    stepIndex = Math.max(0, Math.min(index, steps.length - 1));
    steps.forEach((step, i) => {
      step.hidden = i !== stepIndex;
    });
    stepLabel.textContent = "第 " + (stepIndex + 1) + " 步";
    stepTitle.textContent = steps[stepIndex].dataset.title;
    stepCount.textContent = (stepIndex + 1) + " / " + steps.length;
    formProgress.style.width = (((stepIndex + 1) / steps.length) * 100) + "%";
    prevButton.disabled = stepIndex === 0;
    nextButton.hidden = stepIndex === steps.length - 1;
  }

  function startMode(selectedMode) {
    mode = selectedMode;
    intro.hidden = true;
    modeSection.hidden = true;
    resultPanel.hidden = true;
    shell.hidden = false;
    Object.entries(forms).forEach(([name, form]) => {
      form.hidden = name !== mode;
    });
    showStep(0);
    window.setTimeout(scrollToSurvey, 30);
  }

  document.querySelectorAll("[data-mode]").forEach((button) => {
    if (button.matches(".mode-card")) {
      button.addEventListener("click", () => startMode(button.dataset.mode));
    }
  });

  function resetAll() {
    forms.anonymous.reset();
    forms.register.reset();
    mode = null;
    stepIndex = 0;
    shell.hidden = true;
    resultPanel.hidden = true;
    resultPanel.innerHTML = "";
    intro.hidden = false;
    modeSection.hidden = false;
    Object.values(forms).forEach((form) => {
      form.hidden = true;
      form.querySelectorAll(".survey-step").forEach((step) => {
        step.hidden = true;
      });
      const error = form.querySelector(".form-error");
      if (error) error.hidden = true;
    });
    document.querySelectorAll(".conditional-proxy").forEach((element) => {
      element.hidden = true;
    });
    document.querySelectorAll("[data-error-for]").forEach((element) => {
      element.hidden = true;
    });
    updateRoomPreview();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  restartTop.addEventListener("click", resetAll);

  function validateCurrentStep() {
    const step = activeSteps()[stepIndex];
    const form = forms[mode];
    const formError = form.querySelector(".form-error");
    if (formError) formError.hidden = true;

    const controls = Array.from(step.querySelectorAll("input, select, textarea")).filter((control) => !control.disabled);
    const firstInvalid = controls.find((control) => !control.checkValidity());
    if (firstInvalid) {
      firstInvalid.reportValidity();
      return false;
    }

    if (mode === "register" && step.querySelector('input[name="r_agenda"]')) {
      if (!step.querySelector('input[name="r_agenda"]:checked')) {
        formError.textContent = "请至少选择一项本次会议表决议题。";
        formError.hidden = false;
        return false;
      }
    }

    if (mode === "register" && step.querySelector('input[name="r_proxy"]')) {
      const proxyBlock = step.querySelector(".conditional-proxy");
      if (!proxyBlock.hidden && !step.querySelector('input[name="r_proxy"]:checked')) {
        formError.textContent = "请选择书面委托目前进展到哪一步。";
        formError.hidden = false;
        return false;
      }
    }
    return true;
  }

  nextButton.addEventListener("click", () => {
    if (!validateCurrentStep()) return;
    showStep(stepIndex + 1);
    scrollToSurvey();
  });

  prevButton.addEventListener("click", () => {
    showStep(stepIndex - 1);
    scrollToSurvey();
  });

  document.querySelectorAll("[data-max]").forEach((group) => {
    const max = Number(group.dataset.max);
    const error = group.parentElement.querySelector("[data-error-for]");
    group.addEventListener("change", (event) => {
      const checked = group.querySelectorAll('input[type="checkbox"]:checked');
      if (checked.length > max) {
        event.target.checked = false;
        if (error) error.hidden = false;
      } else if (error) {
        error.hidden = true;
      }
    });
  });

  forms.register.querySelectorAll('input[name="r_plan"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      const proxyBlock = forms.register.querySelector(".conditional-proxy");
      const needProxy = ["准备委托", "已有书面委托"].includes(radio.value);
      proxyBlock.hidden = !needProxy;
      if (!needProxy) {
        proxyBlock.querySelectorAll('input[name="r_proxy"]').forEach((input) => {
          input.checked = false;
        });
      }
    });
  });

  function downloadJson(filename, payload) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function localReceipt() {
    const now = new Date();
    const stamp = now.toISOString().replace(/\D/g, "").slice(0, 14);
    const random = Math.random().toString(36).slice(2, 6).toUpperCase();
    return "LOCAL-" + stamp + "-" + random;
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function listValue(value) {
    if (Array.isArray(value)) return value.length ? value.join("、") : "未选择";
    return value || "未填写";
  }

  function anonymousResult(data) {
    const cards = Array.from(forms.anonymous.querySelectorAll(".quiz-card"));
    const feedback = cards.map((card) => {
      const selected = card.querySelector('input[type="radio"]:checked');
      const value = selected ? selected.value : "";
      const text = selected ? selected.closest("label").textContent.trim() : "";
      const isUnsure = text.includes("不确定");
      let status = "wrong";
      if (value === card.dataset.correct) status = "correct";
      else if (isUnsure) status = "unsure";
      return {
        topic: card.dataset.topic,
        selected: value,
        correct: card.dataset.correct,
        status,
        explanation: card.querySelector(".answer-note").textContent.trim(),
      };
    });

    const correct = feedback.filter((item) => item.status === "correct").length;
    const unsure = feedback.filter((item) => item.status === "unsure").length;
    const wrong = feedback.length - correct - unsure;

    const feedbackHtml = feedback.map((item) => {
      const icon = item.status === "correct" ? "✓" : item.status === "unsure" ? "?" : "×";
      const label = item.status === "correct" ? "回答正确" : item.status === "unsure" ? "暂不确定，正适合进一步了解" : "与现行规则不一致，建议重点阅读";
      return `<div class="feedback-row ${item.status}"><span>${icon}</span><div><strong>${escapeHtml(item.topic)}：${label}</strong><p>${escapeHtml(item.explanation)}</p></div></div>`;
    }).join("");

    return `
      <div class="result-banner">
        <span>匿名问卷 · 本地预览反馈</span>
        <h2>您的回答已整理，尚未上传</h2>
        <p>以下结果帮助您了解哪些事项已经清楚、哪些值得再核对。没有“及格”或者“不及格”的评价。</p>
      </div>
      <div class="result-body">
        <div class="score-grid">
          <div class="score-item"><strong>${correct} / ${feedback.length}</strong><span>回答与现行规则一致</span></div>
          <div class="score-item"><strong>${unsure}</strong><span>坦诚选择不确定</span></div>
          <div class="score-item"><strong>${wrong}</strong><span>存在需要校正的理解</span></div>
        </div>
        <h3>情景判断反馈</h3>
        <div class="feedback-list">${feedbackHtml}</div>
        <div class="result-summary">
          <div><span>当前最想弄明白</span><strong>${escapeHtml(listValue(data.a_confusions))}</strong></div>
          <div><span>认为的可能参与困难</span><strong>${escapeHtml(listValue(data.a_barriers))}</strong></div>
          <div><span>最希望规则写清的事项</span><strong>${escapeHtml(listValue(data.a_priorities))}</strong></div>
          <div><span>更喜欢的解释方式</span><strong>${escapeHtml(listValue(data.a_format))}</strong></div>
          <div><span>候选人正式名单及公示知晓</span><strong>${escapeHtml(data.a_candidate_list)}</strong></div>
          <div><span>候选人审核、背景核查及公示知晓</span><strong>${escapeHtml(data.a_candidate_review)}</strong></div>
        </div>
        <p class="result-note">本页是交互预览。正式腾讯文档问卷应设置提交后说明，或引导填写者阅读网页版指南。群体统计可重点观察“不确定比例”“错误比例”和开放提问中的高频主题。</p>
        <div class="result-actions">
          <button class="primary-button" type="button" data-action="download-anonymous"><i data-lucide="download"></i>下载我的预览回答</button>
          <a class="outline-button" href="../index.html#voting"><i data-lucide="calculator"></i>复看计票门槛</a>
          <a class="outline-button" href="../index.html#election"><i data-lucide="users-round"></i>复看候选人规则</a>
          <button class="outline-button" type="button" data-action="restart"><i data-lucide="rotate-ccw"></i>重新选择入口</button>
        </div>
      </div>`;
  }

  function registerResult(data) {
    const receipt = localReceipt();
    const threeAgenda = ["管理规约", "议事规则", "业委会成员"];
    const selectedAgenda = Array.isArray(data.r_agenda) ? data.r_agenda : data.r_agenda ? [data.r_agenda] : [];
    const agendaCorrect = threeAgenda.every((item) => selectedAgenda.includes(item)) &&
      selectedAgenda.every((item) => threeAgenda.includes(item));
    const timeCorrect = data.r_timefact === "正确";
    const accessClear = data.r_access === "都知道";
    const effectiveAwareness = timeCorrect && agendaCorrect && accessClear;
    const proxyText = data.r_proxy || (data.r_plan ? "当前未选择需要委托" : "未填写");
    const selectedBuilding = registrationData &&
      registrationData.options.buildings.find((item) => item.value === data.r_building);
    const buildingLabel = selectedBuilding ? selectedBuilding.label : data.r_building + "栋";
    const reportedArea = Number(data.r_property_area);
    const areaText = Number.isFinite(reportedArea) && reportedArea > 0
      ? reportedArea.toLocaleString("zh-CN", { maximumFractionDigits: 2 }) + "㎡"
      : "未填写";
    const sawCandidateList = ["看到完整正式名单及公示说明", "只看到部分名单或简要信息"].includes(data.r_candidate_list);
    const sawCandidateReview = data.r_candidate_review === "了解审核核查并看到正式公示说明";
    let candidateAwareness = "尚未了解，需补充告知";
    if (sawCandidateList && sawCandidateReview) {
      candidateAwareness = "名单及审核核查公示已了解";
    } else if (sawCandidateList || !["不知道是否开展或公示", "不确定"].includes(data.r_candidate_review)) {
      candidateAwareness = "部分了解，仍需补充告知";
    }

    return `
      <div class="result-banner">
        <span>实名服务登记 · 本地预览回执</span>
        <h2>已生成回执，未上传或保存</h2>
        <p>回执编号 ${escapeHtml(receipt)}。正式腾讯表单中，提交只代表提出登记，仍需与正式业主清册、签到或者委托书核验。</p>
      </div>
      <div class="result-body">
        <div class="result-summary">
          <div><span>期数 / 楼栋 / 标准化房号</span><strong>${escapeHtml(data.r_phase)} · ${escapeHtml(buildingLabel)} · ${escapeHtml(data.r_room_display)}</strong></div>
          <div><span>房产证载明建筑面积（业主自报）</span><strong>${escapeHtml(areaText)}</strong></div>
          <div><span>登记人身份</span><strong>${escapeHtml(data.r_role)}</strong></div>
          <div><span>是否本户登记代表</span><strong>${escapeHtml(data.r_rep)}</strong></div>
          <div><span>此前知晓情况</span><strong>${escapeHtml(data.r_seen)}</strong></div>
          <div><span>会议时间判断</span><strong>${timeCorrect ? "回答正确" : "尚未确认"}</strong></div>
          <div><span>三项议题判断</span><strong>${agendaCorrect ? "识别完整" : "尚不完整"}</strong></div>
          <div><span>材料与投票渠道</span><strong>${escapeHtml(data.r_access)}</strong></div>
          <div><span>预览有效知晓判定</span><strong>${effectiveAwareness ? "达到三项确认" : "仍需补充告知"}</strong></div>
          <div><span>参会打算</span><strong>${escapeHtml(data.r_plan)}</strong></div>
          <div><span>候选人正式名单及公示知晓</span><strong>${escapeHtml(data.r_candidate_list)}</strong></div>
          <div><span>候选人审核、背景核查及公示知晓</span><strong>${escapeHtml(data.r_candidate_review)}</strong></div>
          <div><span>候选人名单及审核公示综合判定</span><strong>${escapeHtml(candidateAwareness)}</strong></div>
          <div><span>书面委托进展</span><strong>${escapeHtml(proxyText)}</strong></div>
          <div><span>需要协助</span><strong>${escapeHtml(listValue(data.r_help))}</strong></div>
          <div><span>志愿或参选意向</span><strong>${escapeHtml(listValue(data.r_volunteer))}</strong></div>
        </div>
        <p class="result-note">有效知晓率的分母应来自经核实的业主投票权人数或者业主代表户数。这里的“三项确认”只演示统计口径：能确认会议时间、全部三项议题、公示与投票渠道。未回复不能直接判定为不知晓。</p>
        <div class="result-actions">
          <button class="primary-button" type="button" data-action="download-register" data-receipt="${escapeHtml(receipt)}"><i data-lucide="download"></i>下载我的预览回执</button>
          <button class="outline-button" type="button" data-action="edit-register"><i data-lucide="pencil"></i>返回检查答案</button>
          <a class="outline-button" href="../index.html#process"><i data-lucide="route"></i>复看完整流程</a>
          <button class="outline-button" type="button" data-action="restart"><i data-lucide="rotate-ccw"></i>重新选择入口</button>
        </div>
      </div>`;
  }

  function showResult(html) {
    shell.hidden = true;
    resultPanel.innerHTML = html;
    resultPanel.hidden = false;
    if (window.lucide) window.lucide.createIcons();
    window.scrollTo({ top: Math.max(0, resultPanel.offsetTop - 78), behavior: "smooth" });
  }

  let latestAnonymousPayload = null;
  let latestRegisterPayload = null;

  forms.anonymous.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!validateCurrentStep()) return;
    const data = formDataObject(forms.anonymous);
    latestAnonymousPayload = {
      questionnaire: "匿名意见与认知问卷（本地交互预览）",
      previewOnly: true,
      generatedAt: new Date().toISOString(),
      answers: data,
    };
    showResult(anonymousResult(data));
  });

  forms.register.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!validateCurrentStep()) return;
    const data = formDataObject(forms.register);
    latestRegisterPayload = {
      questionnaire: "知晓与参会服务登记（本地交互预览）",
      previewOnly: true,
      generatedAt: new Date().toISOString(),
      answers: data,
    };
    showResult(registerResult(data));
  });

  resultPanel.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const action = button.dataset.action;
    if (action === "download-anonymous" && latestAnonymousPayload) {
      downloadJson("匿名问卷回答_本地预览.json", latestAnonymousPayload);
    }
    if (action === "download-register" && latestRegisterPayload) {
      latestRegisterPayload.localReceipt = button.dataset.receipt;
      downloadJson("参会服务登记_本地预览回执.json", latestRegisterPayload);
    }
    if (action === "restart") resetAll();
    if (action === "edit-register") {
      resultPanel.hidden = true;
      shell.hidden = false;
      showStep(stepIndex);
      window.setTimeout(scrollToSurvey, 30);
    }
  });
})();

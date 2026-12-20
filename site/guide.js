(function () {
  "use strict";

  if (window.lucide) {
    window.lucide.createIcons();
  }

  const toc = document.getElementById("toc");
  const menuButton = document.getElementById("menuButton");
  const tocClose = document.getElementById("tocClose");
  const mobileOverlay = document.getElementById("mobileOverlay");

  function setMenu(open) {
    toc.classList.toggle("open", open);
    mobileOverlay.classList.toggle("open", open);
    menuButton.setAttribute("aria-expanded", String(open));
    document.body.style.overflow = open ? "hidden" : "";
  }

  menuButton.addEventListener("click", () => setMenu(true));
  tocClose.addEventListener("click", () => setMenu(false));
  mobileOverlay.addEventListener("click", () => setMenu(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setMenu(false);
  });

  document.querySelectorAll(".toc-link").forEach((link) => {
    link.addEventListener("click", () => {
      if (window.innerWidth <= 860) setMenu(false);
    });
  });

  const progressBar = document.getElementById("progressBar");
  const backTop = document.getElementById("backTop");
  function updateReadingProgress() {
    const doc = document.documentElement;
    const scrollable = doc.scrollHeight - window.innerHeight;
    const progress = scrollable > 0 ? Math.min(100, Math.max(0, (window.scrollY / scrollable) * 100)) : 0;
    progressBar.style.width = progress + "%";
    if (backTop) backTop.hidden = window.scrollY < 320;
  }
  window.addEventListener("scroll", updateReadingProgress, { passive: true });
  window.addEventListener("resize", updateReadingProgress);
  updateReadingProgress();
  if (backTop) {
    backTop.addEventListener("click", () => {
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    });
  }

  const tocLinks = Array.from(document.querySelectorAll(".toc-link"));
  const observed = tocLinks
    .map((link) => document.querySelector(link.getAttribute("href")))
    .filter(Boolean);

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (!visible.length) return;
        const id = "#" + visible[0].target.id;
        tocLinks.forEach((link) => link.classList.toggle("active", link.getAttribute("href") === id));
      },
      { rootMargin: "-18% 0px -70% 0px", threshold: 0 }
    );
    observed.forEach((section) => observer.observe(section));
  }

  document.getElementById("printButton").addEventListener("click", () => window.print());

  const fields = {
    totalPeople: document.getElementById("totalPeople"),
    totalArea: document.getElementById("totalArea"),
    joinPeople: document.getElementById("joinPeople"),
    joinArea: document.getElementById("joinArea"),
    yesPeople: document.getElementById("yesPeople"),
    yesArea: document.getElementById("yesArea"),
  };
  const results = document.getElementById("calcResults");

  function value(key) {
    const number = Number(fields[key].value);
    return Number.isFinite(number) && number >= 0 ? number : 0;
  }

  function ratio(numerator, denominator) {
    return denominator > 0 ? numerator / denominator : 0;
  }

  function percent(number) {
    return (number * 100).toFixed(2).replace(/\.?0+$/, "") + "%";
  }

  function metric(label, rate, passed, passText, failText) {
    return `
      <div class="calc-result ${passed ? "pass" : "fail"}">
        <span>${label}</span>
        <strong>${percent(rate)}</strong>
        <small>${passed ? passText : failText}</small>
      </div>`;
  }

  function calculate() {
    const totalPeople = value("totalPeople");
    const totalArea = value("totalArea");
    const joinPeople = value("joinPeople");
    const joinArea = value("joinArea");
    const yesPeople = value("yesPeople");
    const yesArea = value("yesArea");

    const invalid =
      joinPeople > totalPeople ||
      joinArea > totalArea ||
      yesPeople > joinPeople ||
      yesArea > joinArea;

    const joinPeopleRate = ratio(joinPeople, totalPeople);
    const joinAreaRate = ratio(joinArea, totalArea);
    const yesPeopleRate = ratio(yesPeople, joinPeople);
    const yesAreaRate = ratio(yesArea, joinArea);

    const joinPeoplePass = totalPeople > 0 && joinPeopleRate >= 2 / 3;
    const joinAreaPass = totalArea > 0 && joinAreaRate >= 2 / 3;
    const yesPeoplePass = joinPeople > 0 && yesPeopleRate > 0.5;
    const yesAreaPass = joinArea > 0 && yesAreaRate > 0.5;
    const passed = !invalid && joinPeoplePass && joinAreaPass && yesPeoplePass && yesAreaPass;

    results.innerHTML =
      metric("人数参与率", joinPeopleRate, joinPeoplePass, "达到 ≥2/3", "不足 2/3") +
      metric("面积参与率", joinAreaRate, joinAreaPass, "达到 ≥2/3", "不足 2/3") +
      metric("同意 / 参与人数", yesPeopleRate, yesPeoplePass, "超过 1/2", "未超过 1/2") +
      metric("同意 / 参与面积", yesAreaRate, yesAreaPass, "超过 1/2", "未超过 1/2") +
      metric("综合结果", passed ? 1 : 0, passed, "两项门槛均达到", "至少一项未达到");

    const summary = document.createElement("div");
    summary.className = "calc-summary" + (passed ? "" : " fail");
    if (invalid) {
      summary.textContent = "输入关系有误：参与数不能大于总数，同意数不能大于参与数。";
    } else if (passed) {
      summary.textContent = "按当前输入，该议题达到一般业主共同决定的参与门槛和通过门槛。";
    } else {
      summary.textContent = "按当前输入，该议题尚未同时达到法定门槛。请分别核对参与和同意的人数、面积。";
    }
    results.appendChild(summary);
  }

  Object.values(fields).forEach((input) => {
    input.addEventListener("input", calculate);
  });
  calculate();

  const storageKey = "hn-owner-guide-checks-v1";
  const checks = Array.from(document.querySelectorAll("[data-check]"));
  const checkCount = document.getElementById("checkCount");

  function readSaved() {
    try {
      return JSON.parse(localStorage.getItem(storageKey) || "{}");
    } catch (_) {
      return {};
    }
  }

  function saveChecks() {
    const state = {};
    checks.forEach((checkbox) => {
      state[checkbox.dataset.check] = checkbox.checked;
    });
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch (_) {
      // Private browsing may deny localStorage; the checklist still works for this page view.
    }
    checkCount.textContent = checks.filter((checkbox) => checkbox.checked).length + " / " + checks.length;
  }

  const saved = readSaved();
  checks.forEach((checkbox) => {
    checkbox.checked = Boolean(saved[checkbox.dataset.check]);
    checkbox.addEventListener("change", saveChecks);
  });
  saveChecks();

  document.getElementById("resetChecks").addEventListener("click", () => {
    checks.forEach((checkbox) => {
      checkbox.checked = false;
    });
    saveChecks();
  });
})();

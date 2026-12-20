(function () {
  "use strict";
  const dialog = document.getElementById("registrationDialog");
  if (!dialog) return;
  const $ = (id) => document.getElementById(id);
  const form = $("householdRegistrationForm");
  const result = $("registrationResult");
  const errorBox = $("registrationError");
  const phase = $("regPhase");
  const building = $("regBuilding");
  const floor = $("regFloor");
  const suffix = $("regSuffix");
  const roomPreview = $("regRoomPreview");
  const roomNumber = $("regRoomNumber");
  const roomDisplay = $("regRoomDisplay");
  const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

  function chineseNumber(value) {
    if (value <= 9) return digits[value];
    if (value === 10) return "十";
    if (value < 20) return "十" + digits[value - 10];
    const tens = Math.floor(value / 10);
    const ones = value % 10;
    return (tens === 1 ? "" : digits[tens]) + "十" + (ones ? digits[ones] : "");
  }

  function addOptions(select, items, label) {
    items.forEach((item) => {
      const option = document.createElement("option");
      option.value = String(item.value);
      option.textContent = label(item);
      select.appendChild(option);
    });
  }

  addOptions(phase, [{ value: "一期", label: "一期" }, { value: "二期", label: "二期" }], (item) => item.label);
  addOptions(building, Array.from({ length: 50 }, (_, i) => ({ value: i + 1 })), (item) => chineseNumber(item.value) + "栋");
  addOptions(floor, Array.from({ length: 20 }, (_, i) => ({ value: i + 1 })), (item) => item.value + "层");
  addOptions(suffix, Array.from({ length: 8 }, (_, i) => ({ value: String(i + 1).padStart(2, "0") })), (item) => item.value + "室");

  function updateRoom() {
    if (!building.value || !floor.value || !suffix.value) {
      roomNumber.value = "";
      roomDisplay.value = "";
      roomPreview.textContent = "请先选择栋数、楼层和房号";
      return;
    }
    roomNumber.value = floor.value + suffix.value;
    roomDisplay.value = roomNumber.value + "室";
    roomPreview.textContent = building.options[building.selectedIndex].textContent + " · " + roomDisplay.value;
  }
  [building, floor, suffix].forEach((select) => select.addEventListener("change", updateRoom));

  function openDialog() {
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    document.body.style.overflow = "hidden";
  }
  function closeDialog() {
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
    document.body.style.overflow = "";
  }
  $("openRegistrationTop").addEventListener("click", openDialog);
  $("openRegistrationBottom").addEventListener("click", openDialog);
  $("closeRegistration").addEventListener("click", closeDialog);
  dialog.addEventListener("cancel", () => { document.body.style.overflow = ""; });
  dialog.addEventListener("click", (event) => { if (event.target === dialog) closeDialog(); });

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = !message;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showError("");
    const controls = Array.from(form.querySelectorAll("input, select"));
    const invalid = controls.find((control) => !control.checkValidity());
    if (invalid) {
      invalid.reportValidity();
      return;
    }
    const button = $("generateRegistrationCode");
    button.disabled = true;
    try {
      const payload = {
        phase: phase.value,
        building: Number(building.value),
        floor: Number(floor.value),
        roomSuffix: suffix.value,
        certificateArea: Number($("regArea").value),
        participantName: $("regParticipantName").value.trim(),
        participantCapacity: $("regCapacity").value,
      };
      const apiBaseUrl = window.OWNER_DASHBOARD_CONFIG && window.OWNER_DASHBOARD_CONFIG.apiBaseUrl || "";
      const response = await fetch(apiBaseUrl + "/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        credentials: "omit",
        cache: "no-store",
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 409) throw new Error("该户已经登记，不能重复提交。如需更正，请联系管理员。");
        throw new Error(data.message || "登记暂时无法提交，请稍后重试");
      }
      $("registrationCodeOutput").value = data.receipt || "";
      form.hidden = true;
      result.hidden = false;
    } catch (error) {
      showError("提交失败：" + error.message);
    } finally {
      button.disabled = false;
    }
  });

  $("copyRegistrationCode").addEventListener("click", async () => {
    const output = $("registrationCodeOutput");
    try {
      await navigator.clipboard.writeText(output.value);
    } catch (_) {
      output.focus();
      output.select();
      document.execCommand("copy");
    }
  });

  $("generateAnotherRegistration").addEventListener("click", () => {
    form.reset();
    updateRoom();
    showError("");
    result.hidden = true;
    form.hidden = false;
  });
})();

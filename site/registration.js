(function () {
  "use strict";

  const publicKeyJwk = window.OWNER_REGISTRATION_PUBLIC_KEY;
  const dialog = document.getElementById("registrationDialog");
  if (!dialog) return;

  const form = document.getElementById("householdRegistrationForm");
  const result = document.getElementById("registrationResult");
  const errorBox = document.getElementById("registrationError");
  const output = document.getElementById("registrationCodeOutput");
  const phase = document.getElementById("regPhase");
  const building = document.getElementById("regBuilding");
  const floor = document.getElementById("regFloor");
  const suffix = document.getElementById("regSuffix");
  const roomPreview = document.getElementById("regRoomPreview");
  const roomNumber = document.getElementById("regRoomNumber");
  const roomDisplay = document.getElementById("regRoomDisplay");
  const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

  function chineseNumber(value) {
    if (value <= 9) return digits[value];
    if (value === 10) return "十";
    if (value < 20) return "十" + digits[value - 10];
    const tens = Math.floor(value / 10);
    const ones = value % 10;
    return (tens === 1 ? "" : digits[tens]) + "十" + (ones ? digits[ones] : "");
  }

  function addOptions(select, values, label) {
    values.forEach((item) => {
      const option = document.createElement("option");
      option.value = String(item.value);
      option.textContent = typeof label === "function" ? label(item) : item.label;
      select.appendChild(option);
    });
  }

  addOptions(phase, [
    { value: "一期", label: "一期" },
    { value: "二期", label: "二期" },
  ]);
  addOptions(building, Array.from({ length: 50 }, (_, index) => ({ value: index + 1 })), (item) => chineseNumber(item.value) + "栋");
  addOptions(floor, Array.from({ length: 20 }, (_, index) => ({ value: index + 1 })), (item) => item.value + "层");
  addOptions(suffix, Array.from({ length: 8 }, (_, index) => ({ value: String(index + 1).padStart(2, "0") })), (item) => item.value + "室");

  function updateRoom() {
    if (!building.value || !floor.value || !suffix.value) {
      roomNumber.value = "";
      roomDisplay.value = "";
      roomPreview.textContent = "请先选择栋数、楼层和房号";
      return;
    }
    const number = floor.value + suffix.value;
    roomNumber.value = number;
    roomDisplay.value = number + "室";
    roomPreview.textContent = building.options[building.selectedIndex].textContent + " · " + roomDisplay.value;
  }

  [building, floor, suffix].forEach((select) => select.addEventListener("change", updateRoom));

  function openDialog() {
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    document.body.style.overflow = "hidden";
    document.getElementById("closeRegistration").focus();
  }

  function closeDialog() {
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
    document.body.style.overflow = "";
  }

  document.getElementById("openRegistrationTop").addEventListener("click", openDialog);
  document.getElementById("openRegistrationBottom").addEventListener("click", openDialog);
  document.getElementById("closeRegistration").addEventListener("click", closeDialog);
  dialog.addEventListener("cancel", () => {
    document.body.style.overflow = "";
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closeDialog();
  });

  function bytesToBase64Url(bytes) {
    let binary = "";
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
  }

  async function encryptRegistration(payload) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error("当前页面不是安全 HTTPS 环境，浏览器没有提供加密能力");
    }
    if (!publicKeyJwk) throw new Error("登记加密公钥尚未配置");
    const rsaKey = await crypto.subtle.importKey(
      "jwk",
      publicKeyJwk,
      { name: "RSA-OAEP", hash: "SHA-256" },
      false,
      ["encrypt"]
    );
    const aesKey = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      true,
      ["encrypt"]
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plaintext = new TextEncoder().encode(JSON.stringify(payload));
    const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aesKey, plaintext);
    const rawAesKey = await crypto.subtle.exportKey("raw", aesKey);
    const encryptedKey = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, rsaKey, rawAesKey);
    const envelope = {
      v: 1,
      alg: "RSA-OAEP-256+A256GCM",
      iv: bytesToBase64Url(iv),
      key: bytesToBase64Url(new Uint8Array(encryptedKey)),
      data: bytesToBase64Url(new Uint8Array(encrypted)),
    };
    return "HJYT1." + bytesToBase64Url(new TextEncoder().encode(JSON.stringify(envelope)));
  }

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
    const button = document.getElementById("generateRegistrationCode");
    button.disabled = true;
    try {
      const payload = {
        schema: "owner-household-registration",
        version: 1,
        submittedAt: new Date().toISOString(),
        household: {
          phase: phase.value,
          building: Number(building.value),
          floor: Number(floor.value),
          roomSuffix: suffix.value,
          roomNumber: roomNumber.value,
          roomDisplay: roomDisplay.value,
          buildingDisplay: building.options[building.selectedIndex].textContent,
          certificateArea: Number(document.getElementById("regArea").value),
        },
        participant: {
          name: document.getElementById("regParticipantName").value.trim(),
          capacity: document.getElementById("regCapacity").value,
        },
      };
      output.value = await encryptRegistration(payload);
      form.hidden = true;
      result.hidden = false;
      output.focus();
      output.select();
    } catch (error) {
      showError("生成登记码失败：" + error.message);
    } finally {
      button.disabled = false;
    }
  });

  document.getElementById("copyRegistrationCode").addEventListener("click", async () => {
    const note = document.querySelector(".registration-code-note");
    try {
      await navigator.clipboard.writeText(output.value);
      note.lastChild.textContent = " 已复制。请通过私聊发送给管理员，不要发到公开群。";
    } catch (_) {
      output.focus();
      output.select();
      document.execCommand("copy");
      note.lastChild.textContent = " 已选中并尝试复制。请通过私聊发送给管理员。";
    }
  });

  document.getElementById("editRegistration").addEventListener("click", () => {
    result.hidden = true;
    form.hidden = false;
  });

  document.getElementById("generateAnotherRegistration").addEventListener("click", () => {
    form.reset();
    updateRoom();
    showError("");
    result.hidden = true;
    form.hidden = false;
  });
})();

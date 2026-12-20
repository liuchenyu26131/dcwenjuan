(function () {
  "use strict";

  const supported = Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance);
  const root = document.querySelector("main");
  const $ = (selector) => document.querySelector(selector);
  const toggleBtn = $("#speakToggle");
  const label = $("#speakLabel");
  const hint = $("#speakHint");
  const stopBtn = $("#speakStop");
  const voiceSel = $("#voiceSelect");
  const rateSel = $("#rateSelect");
  const speakProgress = $("#speakProgress");
  const speakFill = $("#speakFill");
  const speakTrack = $("#speakTrack");
  const speakProgressText = $("#speakProgressText");

  if (!root || !toggleBtn || !label || !hint || !stopBtn || !voiceSel || !rateSel) return;

  const VOICE_KEY = "hn-owner-guide-speech-voice";
  const RATE_KEY = "hn-owner-guide-speech-rate";
  const EXCLUDED = [
    ".topbar",
    ".toc",
    ".listen-panel",
    "dialog",
    ".footer",
    ".mobile-overlay",
    "[data-no-speech]",
    "[hidden]",
    ".eyebrow",
    ".section-kicker",
    ".toc-note",
  ].join(",");
  const READABLE = [
    "h1", "h2", "h3", "h4", "h5", "p", "li", "dt", "dd", "summary",
    ".big-stat > strong", ".big-stat > span",
    ".doc-chips span",
    ".principle-row strong", ".principle-row span",
    ".check-strip > div > span",
    ".remedy-path article > span", ".remedy-path article > strong",
    ".source-list article > span",
    ".contact-body > strong", ".contact-body > span", ".phone-link",
    ".doc-kit-main > strong", ".doc-kit-source > span", ".doc-kit-check > span",
    ".stage-head > span",
    ".candidate-request > div > strong",
  ].join(",");
  const REPLACEMENTS = [
    [/李黠轲/g, "李侠科"],
    [/1\.2期/g, "一二期"],
    [/第11号/g, "第十一号"],
    [/5—15/g, "五到十五"],
    [/2\/3/g, "三分之二"],
    [/1\/2/g, "二分之一"],
    [/3\/4/g, "四分之三"],
    [/㎡/g, "平方米"],
    [/≥/g, "大于等于"],
    [/≤/g, "小于等于"],
    [/→/g, "到"],
    [/[—–]/g, "，"],
  ];

  let state = null;

  function storageGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (_) {
      // The reader still works when storage is blocked.
    }
  }

  let voiceKey = String(storageGet(VOICE_KEY) || "");
  let rate = Number(storageGet(RATE_KEY));
  if (![0.8, 1, 1.2].includes(rate)) rate = 1;

  function readable(text) {
    let output = String(text || "");
    REPLACEMENTS.forEach(([pattern, replacement]) => {
      output = output.replace(pattern, replacement);
    });
    return output.replace(/\s+/g, " ").trim();
  }

  function allVoices() {
    if (!supported) return [];
    try {
      return window.speechSynthesis.getVoices() || [];
    } catch (_) {
      return [];
    }
  }

  function chineseVoices() {
    return allVoices().filter((voice) =>
      /^(zh|cmn)/i.test(voice.lang || "") ||
      /中文|普通话|國語|Chinese/i.test(voice.name || "")
    );
  }

  function voiceValue(voice) {
    return `${voice.name || ""}||${voice.lang || ""}`;
  }

  function pickVoice(key) {
    const voices = chineseVoices();
    voices.sort((a, b) => {
      if (Boolean(a.localService) !== Boolean(b.localService)) return a.localService ? -1 : 1;
      if (Boolean(a.default) !== Boolean(b.default)) return a.default ? -1 : 1;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
    if (key) {
      const saved = voices.find((voice) => voiceValue(voice) === key);
      if (saved) return saved;
    }
    return voices[0] || null;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function voiceLabel(voice) {
    if (!voice) return "系统默认语音";
    return String(voice.name || "系统语音")
      .replace(/^Microsoft\s+/i, "")
      .replace(/\s+-\s+.*$/, "")
      .trim();
  }

  function refreshVoices() {
    const voices = chineseVoices()
      .slice()
      .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    if (!voices.length) {
      voiceSel.innerHTML = '<option value="">系统默认语音</option>';
      voiceSel.disabled = true;
      voiceSel.title = "当前设备未列出中文音色，将使用系统默认语音";
      voiceKey = "";
      return;
    }

    const seen = new Set();
    const options = [];
    voices.forEach((voice) => {
      const key = voiceValue(voice);
      if (seen.has(key)) return;
      seen.add(key);
      options.push(`<option value="${escapeHtml(key)}">${escapeHtml(voiceLabel(voice))}</option>`);
    });
    voiceSel.innerHTML = options.join("");
    if (!seen.has(voiceKey)) {
      const first = pickVoice("");
      voiceKey = first ? voiceValue(first) : "";
      if (voiceKey) storageSet(VOICE_KEY, voiceKey);
    }
    voiceSel.value = voiceKey;
    voiceSel.disabled = options.length <= 1;
    voiceSel.title = options.length <= 1
      ? "当前设备仅提供 1 个中文音色"
      : "选择系统提供的中文音色";
  }

  function defaultHint() {
    return `准备就绪 · ${voiceLabel(pickVoice(voiceKey))} · ${rate.toFixed(1)}×`;
  }

  function clearHighlight() {
    document.querySelectorAll(".reading").forEach((element) => {
      element.classList.remove("reading");
    });
  }

  function updateSpeakProgress(index, total) {
    if (!speakProgress) return;
    total = total || (state && state.chunks.length) || 0;
    const done = Math.max(0, Math.min(index + 1, total));
    const percent = total ? (done / total) * 100 : 0;
    speakProgress.hidden = false;
    speakFill.style.width = `${percent.toFixed(1)}%`;
    speakProgressText.textContent = `${done} / ${total} 段 · ${Math.round(percent)}%`;
    speakTrack.setAttribute("aria-valuemax", String(total));
    speakTrack.setAttribute("aria-valuenow", String(done));
  }

  function resetSpeakProgress() {
    if (!speakProgress) return;
    speakProgress.hidden = true;
    speakFill.style.width = "0%";
    speakProgressText.textContent = "0 / 0 段 · 0%";
    speakTrack.setAttribute("aria-valuenow", "0");
  }

  function resetUI(message, keepProgress) {
    clearHighlight();
    label.textContent = "听全文";
    toggleBtn.setAttribute("aria-label", "朗读全文");
    stopBtn.disabled = true;
    if (!keepProgress) resetSpeakProgress();
    hint.textContent = message || defaultHint();
  }

  function stop(message) {
    state = null;
    if (supported) {
      try {
        window.speechSynthesis.cancel();
      } catch (_) {
        // Ignore browser speech-engine shutdown errors.
      }
    }
    resetUI(message);
  }

  function splitLongSentence(sentence, maxLength) {
    const parts = [];
    let remaining = sentence;
    while (remaining.length > maxLength) {
      const windowText = remaining.slice(0, maxLength + 1);
      const punctuation = Math.max(
        windowText.lastIndexOf("，"),
        windowText.lastIndexOf("、"),
        windowText.lastIndexOf("："),
        windowText.lastIndexOf(",")
      );
      const cut = punctuation >= Math.floor(maxLength * 0.55) ? punctuation + 1 : maxLength;
      parts.push(remaining.slice(0, cut).trim());
      remaining = remaining.slice(cut).trim();
    }
    if (remaining) parts.push(remaining);
    return parts;
  }

  function collect() {
    const candidates = Array.from(root.querySelectorAll(READABLE));
    const chunks = [];
    candidates.forEach((element) => {
      if (element.closest(EXCLUDED)) return;
      if (element.matches("p, li, dd, summary") && element.querySelector("h1, h2, h3, h4, h5, p, li")) return;
      const text = readable(element.innerText || element.textContent || "");
      if (!text) return;
      const sentences = text.match(/[^。！？!?；;]+[。！？!?；;]?/g) || [text];
      let buffer = "";
      sentences.forEach((sentence) => {
        splitLongSentence(sentence, 140).forEach((part) => {
          if (buffer && (buffer + part).length > 140) {
            chunks.push({ element, text: buffer.trim() });
            buffer = "";
          }
          buffer += part;
          if (buffer.length >= 140) {
            chunks.push({ element, text: buffer.trim() });
            buffer = "";
          }
        });
      });
      if (buffer.trim()) chunks.push({ element, text: buffer.trim() });
    });
    return chunks;
  }

  function openAncestors(element) {
    let details = element.closest("details");
    while (details) {
      details.open = true;
      details = details.parentElement ? details.parentElement.closest("details") : null;
    }
  }

  function mark(index) {
    const chunk = state && state.chunks[index];
    if (!chunk) return;
    openAncestors(chunk.element);
    clearHighlight();
    chunk.element.classList.add("reading");
    const rect = chunk.element.getBoundingClientRect();
    if (rect.top < 105 || rect.bottom > window.innerHeight - 28) {
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      chunk.element.scrollIntoView({
        block: "center",
        behavior: reduceMotion ? "auto" : "smooth",
      });
    }
    const preview = chunk.text.slice(0, 26) + (chunk.text.length > 26 ? "…" : "");
    hint.textContent = `正在朗读：${preview}`;
    updateSpeakProgress(index);
  }

  function speak(index) {
    if (!state) return;
    if (index >= state.chunks.length) {
      const total = state.chunks.length;
      state = null;
      if (speakProgress) {
        updateSpeakProgress(total - 1, total);
        speakProgressText.textContent = `${total} / ${total} 段 · 100% · 朗读完成`;
      }
      hint.textContent = "朗读完成";
      clearHighlight();
      label.textContent = "听全文";
      toggleBtn.setAttribute("aria-label", "朗读全文");
      stopBtn.disabled = true;
      return;
    }

    state.index = index;
    state.paused = false;
    const chunk = state.chunks[index];
    const utterance = new SpeechSynthesisUtterance(chunk.text);
    const voice = pickVoice(state.voiceKey);
    if (voice) utterance.voice = voice;
    utterance.lang = (voice && voice.lang) || "zh-CN";
    utterance.rate = state.rate;
    state.utterance = utterance;
    mark(index);
    label.textContent = "暂停";
    toggleBtn.setAttribute("aria-label", "暂停朗读");
    stopBtn.disabled = false;

    utterance.onend = () => {
      if (!state || state.utterance !== utterance || state.paused) return;
      speak(index + 1);
    };
    utterance.onerror = (event) => {
      if (!state || state.utterance !== utterance) return;
      if (event && (event.error === "interrupted" || event.error === "canceled")) return;
      stop("朗读中断，请重试");
    };
    window.speechSynthesis.speak(utterance);
  }

  function restartAt(index, wasPaused) {
    if (!state) return;
    const previous = state;
    state = null;
    try {
      window.speechSynthesis.cancel();
    } catch (_) {
      // The replacement utterance below will report any real engine failure.
    }
    clearHighlight();
    state = {
      chunks: previous.chunks,
      index,
      utterance: null,
      paused: wasPaused,
      pendingRestart: wasPaused,
      voiceKey,
      rate,
    };
    stopBtn.disabled = false;
    mark(index);
    if (wasPaused) {
      label.textContent = "继续";
      toggleBtn.setAttribute("aria-label", "继续朗读");
      hint.textContent = `已跳转到第 ${index + 1} 段 · 点击继续`;
      return;
    }
    label.textContent = "暂停";
    toggleBtn.setAttribute("aria-label", "暂停朗读");
    window.setTimeout(() => {
      if (state) speak(index);
    }, 60);
  }

  function seekTo(ratio) {
    if (!state || !state.chunks.length) return;
    const index = Math.max(
      0,
      Math.min(state.chunks.length - 1, Math.floor(ratio * state.chunks.length))
    );
    restartAt(index, state.paused);
  }

  function restart() {
    if (!state) return;
    restartAt(state.index, state.paused);
    if (state && state.paused) {
      hint.textContent = "已切换音色或语速 · 将从当前段继续";
    }
  }

  function toggle() {
    if (!supported) {
      hint.textContent = "当前浏览器不支持系统语音朗读";
      return;
    }
    refreshVoices();
    if (state && !state.paused) {
      try {
        window.speechSynthesis.pause();
      } catch (_) {
        // Some mobile engines ignore pause; the UI still allows an explicit stop.
      }
      state.paused = true;
      label.textContent = "继续";
      toggleBtn.setAttribute("aria-label", "继续朗读");
      hint.textContent = "已暂停 · 点击继续";
      return;
    }
    if (state && state.paused) {
      if (state.pendingRestart) {
        state.pendingRestart = false;
        state.paused = false;
        label.textContent = "暂停";
        toggleBtn.setAttribute("aria-label", "暂停朗读");
        speak(state.index);
        return;
      }
      try {
        window.speechSynthesis.resume();
      } catch (_) {
        // If resume is unavailable, restarting remains available through the voice controls.
      }
      state.paused = false;
      label.textContent = "暂停";
      toggleBtn.setAttribute("aria-label", "暂停朗读");
      const current = state.chunks[state.index].text;
      hint.textContent = `继续朗读：${current.slice(0, 26)}${current.length > 26 ? "…" : ""}`;
      return;
    }

    const chunks = collect();
    if (!chunks.length) {
      hint.textContent = "没有可朗读的正文";
      return;
    }
    stop();
    state = {
      chunks,
      index: 0,
      utterance: null,
      paused: false,
      pendingRestart: false,
      voiceKey,
      rate,
    };
    speak(0);
  }

  function init() {
    rateSel.value = String(rate);
    if (!supported) {
      toggleBtn.disabled = true;
      voiceSel.disabled = true;
      rateSel.disabled = true;
      hint.textContent = "当前浏览器不支持系统语音朗读，可继续阅读文字";
      return;
    }
    refreshVoices();
    hint.textContent = defaultHint();
    const onVoicesChanged = () => {
      refreshVoices();
      if (!state) hint.textContent = defaultHint();
    };
    if (window.speechSynthesis.addEventListener) {
      window.speechSynthesis.addEventListener("voiceschanged", onVoicesChanged);
    } else {
      window.speechSynthesis.onvoiceschanged = onVoicesChanged;
    }
  }

  function trackRatio(clientX) {
    const rect = speakTrack.getBoundingClientRect();
    if (!rect.width) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }

  if (speakTrack) {
    speakTrack.addEventListener("click", (event) => seekTo(trackRatio(event.clientX)));
    speakTrack.addEventListener("keydown", (event) => {
      if (!state) return;
      const step = 1 / state.chunks.length;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        seekTo((state.index + 1) * step);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        seekTo(Math.max(0, state.index * step - 0.0001));
      } else if (event.key === "Home") {
        event.preventDefault();
        seekTo(0);
      } else if (event.key === "End") {
        event.preventDefault();
        seekTo(1);
      }
    });
  }

  toggleBtn.addEventListener("click", toggle);
  stopBtn.addEventListener("click", () => stop("朗读已停止"));
  voiceSel.addEventListener("change", () => {
    voiceKey = voiceSel.value;
    storageSet(VOICE_KEY, voiceKey);
    if (state) restart();
    else hint.textContent = defaultHint();
  });
  rateSel.addEventListener("change", () => {
    rate = Number(rateSel.value) || 1;
    storageSet(RATE_KEY, String(rate));
    if (state) restart();
    else hint.textContent = defaultHint();
  });
  window.addEventListener("beforeunload", () => {
    if (supported) {
      try {
        window.speechSynthesis.cancel();
      } catch (_) {
        // Nothing to clean up.
      }
    }
  });
  init();
})();

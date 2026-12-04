(function () {
  "use strict";

  // Active tab is held in a JS variable, not localStorage.
  let activeTab = "para";

  // Active language: "bi" (default), "ko", or "en". Held in a JS variable.
  let activeLang = "bi";

  // Localized strings for content the JS generates dynamically.
  // Bilingual (bi) format mirrors the form labels: Korean / English.
  const STRINGS = {
    requiredField: {
      ko: "필수 입력",
      en: "Required",
      bi: "Required / 필수 입력",
    },
    // Placeholder in the greyed-out Unit select, so it's clear why it's locked.
    unitPickSectionFirst: {
      ko: "공정을 먼저 선택하세요",
      en: "Select Section (2-1) first",
      bi: "Select Section (2-1) first / 공정을 먼저 선택하세요",
    },
    quantityInvalid: {
      ko: "1 이상의 정수를 입력하세요",
      en: "Enter a whole number, 1 or more",
      bi: "Enter a whole number, 1 or more / 1 이상의 정수",
    },
    // Damaged Parts tab: the blank 탈거 호기 option means "not taken from
    // another machine".
    donorNone: {
      ko: "없음",
      en: "None",
      bi: "없음 / None",
    },
    donorSameAsAffected: {
      ko: "발생 호기와 같습니다",
      en: "Same as Affected Equipment (7)",
      bi: "Same as Affected Equipment (7) / 발생 호기와 같습니다",
    },
    durationLabel: {
      ko: "지속시간",
      en: "Duration",
      bi: "지속시간 / Duration",
    },
    durationUnit: {
      ko: "분",
      en: "min",
      bi: "min",
    },
    durationPlaceholder: {
      ko: "—",
      en: "—",
      bi: "—",
    },
    recoveryBeforeShort: {
      ko: "복구가 발생보다 빠름",
      en: "recovery is before occurrence",
      bi: "recovery is before occurrence",
    },
    recoveryBeforeError: {
      ko: "복구 시간은 발생 시간 이후여야 합니다.",
      en: "Recovery time must be at or after occurrence time.",
      bi: "Recovery time must be at or after occurrence time.",
    },
    statusSubmitting: {
      ko: "제출 중…",
      en: "Submitting…",
      bi: "Submitting…",
    },
    statusSuccess: {
      ko: "데이터베이스에 저장되었습니다",
      en: "Saved to database",
      bi: "Saved to database",
    },
    statusFailPrefix: {
      ko: "저장 실패 — 수동으로 복사하여 Adam에게 알리세요",
      en: "Save failed — copy text manually and notify Adam",
      bi: "Save failed — copy text manually and notify Adam",
    },
    statusInfoNoBackend: {
      ko: "백엔드 미설정 — 아래 텍스트를 복사해 수동으로 공유하세요.",
      en: "Backend not configured — copy text below to share manually.",
      bi: "Backend not configured — copy text below to share manually.",
    },
  };

  function t(key) {
    const entry = STRINGS[key];
    if (!entry) return "";
    return entry[activeLang] != null ? entry[activeLang] : entry.bi;
  }

  // ----- Helpers -----

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  // Returns "YYYY-MM-DDTHH:MM" in local time, suitable for datetime-local inputs.
  function nowLocalDateTimeString() {
    const d = new Date();
    return (
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
      `T${pad(d.getHours())}:${pad(d.getMinutes())}`
    );
  }

  // Returns "YYYY-MM-DD" in local time, for date inputs.
  function todayLocalDateString() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // Converts a datetime-local value ("YYYY-MM-DDTHH:MM") to "YYYY-MM-DD HH:MM".
  function formatDateTime(value) {
    if (!value) return "";
    return value.replace("T", " ").slice(0, 16);
  }

  // Returns minutes between two datetime-local strings, or null if either missing.
  function diffMinutes(startStr, endStr) {
    if (!startStr || !endStr) return null;
    const start = new Date(startStr);
    const end = new Date(endStr);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return null;
    return Math.round((end - start) / 60000);
  }

  // ----- Dropdown population -----

  // `pickableBlank`: the blank first option can be chosen (an optional field
  // where blank means "none"), instead of being a disabled placeholder.
  function populateSelect(selectEl, options, placeholder, pickableBlank) {
    selectEl.innerHTML = "";
    const blank = document.createElement("option");
    blank.value = "";
    blank.textContent = placeholder || "— Select —";
    blank.disabled = !pickableBlank;
    blank.selected = true;
    selectEl.appendChild(blank);

    options.forEach(function (opt) {
      const o = document.createElement("option");
      o.value = opt;
      o.textContent = opt;
      selectEl.appendChild(o);
    });
  }

  function populateAllDropdowns() {
    const d = CONFIG.dropdowns;

    // Para Change tab
    populateSelect(document.getElementById("para-line"), d.line);
    populateSelect(document.getElementById("para-section"), d.section);
    populateSelect(document.getElementById("para-ac"), d.anodeCathode);
    populateSelect(document.getElementById("para-assy"), d.assy);
    populateUnitFor("para");
    updateAcVisibility("para");

    // Downtime tab
    populateSelect(document.getElementById("dt-type"), d.type);
    populateSelect(document.getElementById("dt-line"), d.line);
    populateSelect(document.getElementById("dt-section"), d.section);
    populateSelect(document.getElementById("dt-ac"), d.anodeCathode);
    populateSelect(document.getElementById("dt-assy"), d.assy);
    populateUnitFor("dt");
    updateAcVisibility("dt");

    // Damaged Parts tab (PKG page only). 발생 호기 / 탈거 호기 use the line list.
    if (document.getElementById("form-parts")) {
      populateSelect(document.getElementById("dp-section"), d.section);
      populateSelect(document.getElementById("dp-ac"), d.anodeCathode);
      populateSelect(document.getElementById("dp-assy"), d.assy);
      populateSelect(document.getElementById("dp-affected"), d.line);
      populateSelect(document.getElementById("dp-donor"), d.line, t("donorNone"), true);
      populateUnitFor("dp");
      updateAcVisibility("dp");
    }
  }

  // Cascading: read the chosen section from the {prefix}-section select and
  // repopulate {prefix}-unit from CONFIG.dropdowns.sectionUnits[section].
  // Until a section is picked the unit select is rendered disabled, and its
  // placeholder says so — a bare greyed-out "— Select —" read as broken.
  function populateUnitFor(prefix) {
    const sectionEl = document.getElementById(`${prefix}-section`);
    const unitEl = document.getElementById(`${prefix}-unit`);
    const section = sectionEl ? sectionEl.value : "";
    const map = (CONFIG.dropdowns && CONFIG.dropdowns.sectionUnits) || {};
    const units = map[section] || [];
    populateSelect(unitEl, units, section ? null : t("unitPickSectionFirst"));
    unitEl.disabled = !section;
  }

  // Show the Anode/Cathode field only when Section === "Tab Welder".
  // The field's `required` attribute is also toggled so hidden fields
  // don't block submission.
  function updateAcVisibility(prefix) {
    const sectionEl = document.getElementById(`${prefix}-section`);
    const acField = document.getElementById(`${prefix}-ac-field`);
    const acSelect = document.getElementById(`${prefix}-ac`);
    if (!sectionEl || !acField || !acSelect) return;
    const show = sectionEl.value === "Tab Welder";
    acField.hidden = !show;
    // Disabled fields aren't included in FormData submissions, so when A/C
    // is hidden the worker receives no anode_cathode key (stored as NULL).
    acSelect.disabled = !show;
    if (show) {
      acSelect.setAttribute("required", "");
    } else {
      acSelect.removeAttribute("required");
      acSelect.value = "";
      clearFieldError(acSelect.form, "anode_cathode");
    }
  }

  // ----- Header / title from config -----

  function applyHeader() {
    document.getElementById("app-title").textContent = CONFIG.appTitle;
    document.getElementById("app-subtitle").textContent = CONFIG.appSubtitle;
    document.getElementById("site-label").textContent = CONFIG.site;
    document.title = CONFIG.appTitle;
  }

  // ----- Datetime defaults -----

  function setDefaultDateTimes(scope) {
    const now = nowLocalDateTimeString();
    if (!scope || scope === "para") {
      document.getElementById("para-change-time").value = now;
    }
    if (!scope || scope === "downtime") {
      document.getElementById("dt-occurrence").value = now;
      document.getElementById("dt-recovery").value = now;
      updateDuration();
    }
    const dpDate = document.getElementById("dp-date");
    if (dpDate && (!scope || scope === "parts")) {
      dpDate.value = todayLocalDateString();
    }
  }

  // ----- Tab switching -----

  function setActiveTab(tabName) {
    activeTab = tabName;

    document.querySelectorAll(".tab-button").forEach(function (btn) {
      const isActive = btn.dataset.tab === tabName;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-selected", isActive ? "true" : "false");
    });

    ["para", "downtime", "parts"].forEach(function (name) {
      const panel = document.getElementById(`tab-${name}`);
      if (!panel) return; // the LnS page has no Damaged Parts tab
      panel.hidden = tabName !== name;
      panel.classList.toggle("active", tabName === name);
    });

    // Hide any prior result panel when switching tabs.
    hideResultPanel();
  }

  // ----- Validation -----

  function clearFieldError(form, name) {
    const field = form.querySelector(`[name="${name}"]`);
    const errorEl = form.querySelector(`[data-error-for="${name}"]`);
    if (field) field.classList.remove("invalid");
    if (errorEl) {
      errorEl.classList.remove("visible");
      errorEl.textContent = "";
      delete errorEl.dataset.msg;
    }
  }

  // `msgKey` (a STRINGS key) lets a language switch re-render the message.
  function showFieldError(form, name, message, msgKey) {
    const field = form.querySelector(`[name="${name}"]`);
    const errorEl = form.querySelector(`[data-error-for="${name}"]`);
    if (field) field.classList.add("invalid");
    if (errorEl) {
      errorEl.textContent = message;
      if (msgKey) errorEl.dataset.msg = msgKey;
      errorEl.classList.add("visible");
    }
  }

  function clearAllErrors(form) {
    form.querySelectorAll("[name]").forEach(function (el) {
      clearFieldError(form, el.name);
    });
  }

  function validateRequired(form) {
    let firstInvalid = null;
    let allValid = true;
    form.querySelectorAll("[required]").forEach(function (el) {
      const value = (el.value || "").trim();
      if (!value) {
        showFieldError(form, el.name, t("requiredField"));
        if (!firstInvalid) firstInvalid = el;
        allValid = false;
      }
    });
    if (firstInvalid) firstInvalid.focus();
    return allValid;
  }

  // Damaged Parts checks beyond "required": a whole-number quantity, and a
  // 탈거 호기 that isn't the 발생 호기 itself.
  function validateDamagedPart(form, focusFirst) {
    let firstInvalid = null;
    const qtyEl = form.querySelector('[name="quantity"]');
    const qty = (qtyEl.value || "").trim();
    if (qty && !/^[1-9]\d{0,3}$/.test(qty)) {
      showFieldError(form, "quantity", t("quantityInvalid"), "quantityInvalid");
      firstInvalid = firstInvalid || qtyEl;
    }
    const donorEl = form.querySelector('[name="donor_line"]');
    const affectedEl = form.querySelector('[name="affected_line"]');
    if (donorEl.value && donorEl.value === affectedEl.value) {
      showFieldError(form, "donor_line", t("donorSameAsAffected"), "donorSameAsAffected");
      firstInvalid = firstInvalid || donorEl;
    }
    if (firstInvalid && focusFirst) firstInvalid.focus();
    return !firstInvalid;
  }

  // ----- Duration calculation (Downtime tab) -----

  function updateDuration() {
    const occurrenceEl = document.getElementById("dt-occurrence");
    const recoveryEl = document.getElementById("dt-recovery");
    const durationEl = document.getElementById("dt-duration");
    const form = document.getElementById("form-downtime");

    const minutes = diffMinutes(occurrenceEl.value, recoveryEl.value);
    const label = t("durationLabel");
    const unit = t("durationUnit");

    if (minutes === null) {
      durationEl.textContent = `${label}: ${t("durationPlaceholder")} ${unit}`;
      durationEl.classList.remove("error");
      clearFieldError(form, "recovery_time");
      return null;
    }

    if (minutes < 0) {
      durationEl.textContent = `${label}: ${minutes} ${unit} — ${t("recoveryBeforeShort")}`;
      durationEl.classList.add("error");
      showFieldError(form, "recovery_time", t("recoveryBeforeError"));
      return minutes;
    }

    durationEl.textContent = `${label}: ${minutes} ${unit}`;
    durationEl.classList.remove("error");
    clearFieldError(form, "recovery_time");
    return minutes;
  }

  // ----- Kakao text builders -----

  // Strip Hangul (Korean) characters and tidy leftover " / " separators so a
  // dropdown value like "잼 / Jam" or "Lead 2매 분리 / Separator" comes
  // through as English. The form UI stays bilingual; only the generated
  // KakaoTalk message is forced to English.
  function toEnglish(s) {
    if (s == null) return s;
    return String(s)
      .replace(/[ᄀ-ᇿ㄰-㆏가-힯]+/g, "")
      .replace(/^\s*\/\s*|\s*\/\s*$/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function buildParaChangeText(data) {
    const proc = CONFIG.processLabel || "PKG";
    const lines = [
      `[UC ${proc} Parameter Change]`,
      "━━━━━━━━━━━━━━━━━━━",
      `Site: ${data.site} | Line: ${data.line}`,
      `Section: ${data.section} > ${toEnglish(data.unit)} > ${data.assy}`,
    ];
    if (data.anode_cathode) lines.push(`A/C: ${data.anode_cathode}`);
    lines.push(
      "",
      `Parameter: ${data.param}`,
      `Previous Value: ${data.previous_value}`,
      `New Value: ${data.new_value}`,
      "",
      `Reason: ${data.reason}`,
      "",
      `By: ${data.changed_by} @ ${formatDateTime(data.change_time)}`
    );
    return lines.join("\n");
  }

  function buildDowntimeText(data) {
    const proc = CONFIG.processLabel || "PKG";
    const lines = [
      `[UC ${proc} Downtime — ${toEnglish(data.type)}]`,
      "━━━━━━━━━━━━━━━━━━━",
      `Site: ${data.site} | Line: ${data.line}`,
      `Section: ${data.section} > ${toEnglish(data.unit)} > ${data.assy}`,
    ];
    if (data.anode_cathode) lines.push(`A/C: ${data.anode_cathode}`);
    lines.push(
      "",
      `Occurrence: ${formatDateTime(data.occurrence_time)}`,
      `Recovery: ${formatDateTime(data.recovery_time)}`,
      `Duration: ${data.duration_minutes} min`,
      "",
      `Symptom: ${data.symptom}`,
      `Cause: ${data.cause}`,
      `Countermeasure: ${data.countermeasure}`,
      "",
      `By: ${data.technician}`
    );
    return lines.join("\n");
  }

  function buildDamagedPartText(data) {
    const proc = CONFIG.processLabel || "PKG";
    const lines = [
      `[UC ${proc} Damaged Part]`,
      "━━━━━━━━━━━━━━━━━━━",
      `Date: ${data.occurred_date} | Line: ${data.affected_line}`,
      `Section: ${data.section} > ${toEnglish(data.unit)} > ${data.assy}`,
    ];
    if (data.anode_cathode) lines.push(`A/C: ${data.anode_cathode}`);
    if (data.axis) lines.push(`Axis: ${data.axis}`);
    lines.push("", `Part: ${data.part_name}`, `P/N: ${data.part_number}`);
    if (data.maker) lines.push(`Maker: ${data.maker}`);
    lines.push(`Qty: ${data.quantity}`);
    if (data.donor_line) lines.push(`Taken from: ${data.donor_line}`);
    if (data.remarks) lines.push("", `Remarks: ${data.remarks}`);
    return lines.join("\n");
  }

  // ----- Payload assembly -----

  function readForm(form) {
    const data = {};
    new FormData(form).forEach(function (value, key) {
      data[key] = typeof value === "string" ? value.trim() : value;
    });
    return data;
  }

  // ----- Result panel -----

  function showStatus(kind, message) {
    const banner = document.getElementById("status-banner");
    banner.classList.remove("success", "error", "info");
    banner.classList.add("visible", kind);
    banner.textContent = message;
  }

  function hideResultPanel() {
    document.getElementById("result-panel").hidden = true;
    const banner = document.getElementById("status-banner");
    banner.classList.remove("visible", "success", "error", "info");
    banner.textContent = "";
    document.getElementById("kakao-text").textContent = "";
    resetCopyButton();
  }

  function showResultPanel(kakaoText) {
    document.getElementById("kakao-text").textContent = kakaoText;
    document.getElementById("result-panel").hidden = false;
    resetCopyButton();
    // Scroll into view so the user sees the formatted message.
    document
      .getElementById("result-panel")
      .scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Original copy-button HTML (icon + bilingual labels) so we can restore it
  // after a transient "Copied" / "Copy failed" state.
  let copyButtonOriginalHtml = null;

  function resetCopyButton() {
    const btn = document.getElementById("copy-button");
    btn.classList.remove("copied");
    if (copyButtonOriginalHtml != null) {
      btn.innerHTML = copyButtonOriginalHtml;
    }
  }

  // ----- Backend POST -----

  async function postToBackend(payload) {
    const res = await fetch(CONFIG.apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Apps Script web apps redirect; default fetch follows redirects.
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = await res.json();
    if (!json.ok) {
      throw new Error(json.error || "Backend reported failure");
    }
    return json;
  }

  // ----- Submit handlers -----

  async function handleSubmit(formType, form, event) {
    event.preventDefault();
    clearAllErrors(form);

    const baseValid = validateRequired(form);

    let durationMinutes = null;
    if (formType === "downtime") {
      durationMinutes = updateDuration();
      if (durationMinutes !== null && durationMinutes < 0) {
        // updateDuration already showed inline error.
        return;
      }
    }

    if (formType === "damaged_part" && !validateDamagedPart(form, baseValid)) return;

    if (!baseValid) return;

    const data = readForm(form);
    const payload = Object.assign(
      {
        formType: formType,
        process: CONFIG.processLabel || "PKG",
        site: CONFIG.site,
        client_timestamp: new Date().toISOString(),
      },
      data
    );

    let kakaoText;
    if (formType === "para_change") {
      payload.site = CONFIG.site;
      kakaoText = buildParaChangeText(payload);
    } else if (formType === "damaged_part") {
      payload.quantity = Number(payload.quantity);
      kakaoText = buildDamagedPartText(payload);
    } else {
      payload.duration_minutes = durationMinutes;
      kakaoText = buildDowntimeText(payload);
    }

    showResultPanel(kakaoText);

    if (!CONFIG.apiUrl) {
      showStatus("info", t("statusInfoNoBackend"));
      return;
    }

    showStatus("info", t("statusSubmitting"));

    try {
      const result = await postToBackend(payload);
      const idSuffix = result && result.id ? ` (entry #${result.id})` : "";
      showStatus("success", t("statusSuccess") + idSuffix);
    } catch (err) {
      showStatus("error", `${t("statusFailPrefix")} (${err.message})`);
    }
  }

  // ----- Reset / new entry -----

  function resetActiveTab() {
    const formId = { para: "form-para", downtime: "form-downtime", parts: "form-parts" }[activeTab];
    const form = document.getElementById(formId);
    form.reset();
    clearAllErrors(form);
    populateAllDropdowns();
    setDefaultDateTimes(activeTab);
    hideResultPanel();
  }

  // ----- Clipboard -----

  async function copyKakaoText() {
    const text = document.getElementById("kakao-text").textContent;
    const btn = document.getElementById("copy-button");
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        // Fallback for older browsers / file:// without permission.
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      btn.classList.add("copied");
      btn.textContent = "Copied";
      setTimeout(resetCopyButton, 1800);
    } catch (err) {
      btn.textContent = "Copy failed — select & copy manually";
    }
  }

  // ----- Language switcher -----

  function setActiveLang(lang) {
    if (lang !== "ko" && lang !== "en" && lang !== "bi") return;
    activeLang = lang;

    // Body class drives the CSS show/hide rules for .ko / .en / .sep spans.
    document.body.classList.remove("lang-ko", "lang-en", "lang-bi");
    document.body.classList.add(`lang-${lang}`);

    // Update html[lang] for assistive tech / browser hints.
    document.documentElement.lang =
      lang === "en" ? "en" : lang === "ko" ? "ko" : "ko";

    // Highlight the active language button.
    document.querySelectorAll(".lang-btn").forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.lang === lang);
    });

    // Re-render any JS-generated text so it picks up the new language.
    updateDuration();
    refreshVisibleErrorMessages();
    // Only re-render a still-locked Unit select; a populated one would lose
    // the user's pick.
    ["para", "dt", "dp"].forEach(function (prefix) {
      const sectionEl = document.getElementById(`${prefix}-section`);
      if (sectionEl && !sectionEl.value) populateUnitFor(prefix);
    });
    const donorNone = document.querySelector('#dp-donor option[value=""]');
    if (donorNone) donorNone.textContent = t("donorNone");
  }

  // If validation errors are currently visible, re-render their text in the
  // newly selected language.
  function refreshVisibleErrorMessages() {
    document.querySelectorAll(".error-text.visible").forEach(function (el) {
      // A message that knows its STRINGS key re-renders from it.
      if (el.dataset.msg) {
        el.textContent = t(el.dataset.msg);
        return;
      }
      // Otherwise refresh the generic "Required" helper; leave duration's
      // specific recovery-before-occurrence message to updateDuration().
      if (el.dataset.errorFor && el.dataset.errorFor !== "recovery_time") {
        el.textContent = t("requiredField");
      }
    });
  }

  // ----- Wire it all up -----

  // Wire the Data Export footer's download links from CONFIG.apiUrl. The
  // &process= filter narrows the export to just this page's logbook (PKG
  // or LnS) so the two never get mixed in a single download. If the backend
  // is not configured, render the buttons as visually disabled.
  function wireExportLinks() {
    const base = (CONFIG.apiUrl || "").trim().replace(/\/+$/, "");
    const proc = encodeURIComponent(CONFIG.processLabel || "PKG");
    const paraLink = document.getElementById("export-para");
    const dtLink = document.getElementById("export-downtime");
    if (!paraLink || !dtLink) return;

    if (!base) {
      [paraLink, dtLink].forEach(function (a) {
        a.href = "#";
        a.classList.add("disabled");
        a.setAttribute("aria-disabled", "true");
        a.addEventListener("click", function (e) {
          e.preventDefault();
        });
      });
      return;
    }

    paraLink.href = `${base}/export?type=para_changes&process=${proc}`;
    dtLink.href = `${base}/export?type=downtimes&process=${proc}`;
  }

  function init() {
    applyHeader();
    populateAllDropdowns();
    setDefaultDateTimes();
    wireExportLinks();

    document.querySelectorAll(".tab-button").forEach(function (btn) {
      btn.addEventListener("click", function () {
        setActiveTab(btn.dataset.tab);
      });
    });

    // Cascading Section → Unit (per tab) + show/hide Anode/Cathode field.
    document
      .getElementById("para-section")
      .addEventListener("change", function () {
        populateUnitFor("para");
        updateAcVisibility("para");
      });
    document
      .getElementById("dt-section")
      .addEventListener("change", function () {
        populateUnitFor("dt");
        updateAcVisibility("dt");
      });
    const dpSection = document.getElementById("dp-section");
    if (dpSection) {
      dpSection.addEventListener("change", function () {
        populateUnitFor("dp");
        updateAcVisibility("dp");
      });
    }

    document.querySelectorAll(".lang-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        setActiveLang(btn.dataset.lang);
      });
    });

    document
      .getElementById("form-para")
      .addEventListener("submit", function (e) {
        handleSubmit("para_change", this, e);
      });

    document
      .getElementById("form-downtime")
      .addEventListener("submit", function (e) {
        handleSubmit("downtime", this, e);
      });

    const partsForm = document.getElementById("form-parts");
    if (partsForm) {
      partsForm.addEventListener("submit", function (e) {
        handleSubmit("damaged_part", this, e);
      });
    }

    // Live-clear errors as the user types/changes a field.
    document.querySelectorAll(".entry-form [name]").forEach(function (el) {
      el.addEventListener("input", function () {
        clearFieldError(el.form, el.name);
      });
      el.addEventListener("change", function () {
        clearFieldError(el.form, el.name);
      });
    });

    document
      .getElementById("dt-occurrence")
      .addEventListener("input", updateDuration);
    document
      .getElementById("dt-recovery")
      .addEventListener("input", updateDuration);

    document.querySelectorAll('[data-action="new-entry"]').forEach(function (btn) {
      btn.addEventListener("click", resetActiveTab);
    });

    const copyBtn = document.getElementById("copy-button");
    copyButtonOriginalHtml = copyBtn.innerHTML;
    copyBtn.addEventListener("click", copyKakaoText);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

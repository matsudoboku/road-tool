function safeParseJSON(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    console.error("Failed to parse JSON", e, raw);
    return fallback;
  }
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("service-worker.js");
  });
}
let projects = safeParseJSON(localStorage.getItem("projects3"), []);
let activeProject = localStorage.getItem("activeProject3") || (projects[0] ? projects[0].id : null);
let projectSearchQuery = "";
function projectKey(p) { return p.name; }
function keyOfActive() {
  const p = projects.find(x => x.id === activeProject);
  return p ? projectKey(p) : "";
}
function save() {
  localStorage.setItem("projects3", JSON.stringify(projects));
}
function getActiveProject() {
  return projects.find(x => x.id === activeProject) || null;
}
function ensureProjectPoints(project) {
  if (project && !Array.isArray(project.points)) {
    project.points = [];
  }
}
function migratePointSettings() {
  const legacy = safeParseJSON(localStorage.getItem("pointSettings3"), {});
  const drafts = safeParseJSON(localStorage.getItem("draftInputs3"), {});
  let changed = false;
  projects = projects.map((project) => {
    if (project.pointAutosave && Array.isArray(project.points)) return project;
    const saved = project.points || legacy[projectKey(project)] || [];
    const rows = drafts[projectKey(project)]?.project?.rows;
    // Keep points registered from cross-survey even if absent from the old draft.
    const points = Array.isArray(rows) ? rows.slice() : [];
    const names = new Set(points.map(row => row.point?.trim()).filter(Boolean));
    if (points.length) {
      points.push(...saved.filter(row => row.point?.trim() && !names.has(row.point.trim())));
    } else {
      points.push(...saved);
    }
    changed = true;
    return { ...project, points, pointAutosave: true };
  });
  if (changed) save();
}
migratePointSettings();
let draftReady = false;
const DRAFT_STORAGE_KEY = "draftInputs3";
function draftKey() {
  return keyOfActive() || "__global__";
}
function getDraftStore() {
  return safeParseJSON(localStorage.getItem(DRAFT_STORAGE_KEY), {});
}
function setDraftStore(store) {
  localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(store));
}
let draftSaveTimer = null;
let activeCrossSelection = null;
let crossIsDouble = false;

let mobileKeypadTarget = null;
let mobileKeypadRoot = null;
let mobileKeypadMode = "numeric";

function markForMobileNumericKeypad(input) {
  if (!input) return;
  // The custom keypad uses setSelectionRange, unsupported on number inputs.
  if (input.type === "number") input.type = "text";
  input.classList.add("mobile-num-keypad-target");
  input.setAttribute("inputmode", "none");
  input.setAttribute("autocomplete", "off");
}

function markForMobileAlphabetKeypad(input) {
  if (!input) return;
  input.classList.add("mobile-alpha-keypad-target");
  input.setAttribute("inputmode", "none");
  input.setAttribute("autocomplete", "off");
}

function isMobileNumericTarget(element) {
  return !!(element && element.matches && element.matches("input.mobile-num-keypad-target") && !element.readOnly && !element.disabled);
}

function isMobileAlphabetTarget(element) {
  return !!(element && element.matches && element.matches("input.mobile-alpha-keypad-target") && !element.readOnly && !element.disabled);
}

function isMobileKeypadTarget(element) {
  return isMobileNumericTarget(element) || isMobileAlphabetTarget(element);
}

function setMobileKeypadMode(mode, force = false) {
  if (!mobileKeypadRoot) return;
  if (!force && mode === "alphabet" && !isMobileAlphabetTarget(mobileKeypadTarget)) {
    mode = "numeric";
  }
  mobileKeypadMode = mode === "alphabet" ? "alphabet" : "numeric";
  mobileKeypadRoot.setAttribute("data-keypad-mode", mobileKeypadMode);
  mobileKeypadRoot.querySelectorAll("[data-keypad-mode]").forEach((button) => {
    const active = button.dataset.keypadMode === mobileKeypadMode;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  });
}

function insertAtCursor(input, value) {
  if (!input || typeof value !== "string") return;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.value = `${input.value.slice(0, start)}${value}${input.value.slice(end)}`;
  const nextPos = start + value.length;
  input.setSelectionRange(nextPos, nextPos);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function backspaceAtCursor(input) {
  if (!input) return;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  if (start !== end) {
    input.value = `${input.value.slice(0, start)}${input.value.slice(end)}`;
    input.setSelectionRange(start, start);
  } else if (start > 0) {
    input.value = `${input.value.slice(0, start - 1)}${input.value.slice(start)}`;
    input.setSelectionRange(start - 1, start - 1);
  }
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function hideMobileNumericKeypad() {
  fieldPad.hide();
  if (mobileKeypadRoot) {
    mobileKeypadRoot.classList.remove("is-visible");
    mobileKeypadRoot.setAttribute("aria-hidden", "true");
  }
  document.body.classList.remove("mobile-keypad-visible");
  mobileKeypadTarget = null;
}

function showMobileNumericKeypad(input) {
  if (!mobileKeypadRoot || !isMobileKeypadTarget(input)) return;
  if (document.body.classList.contains("split-open")) splitCalc.fold();
  mobileKeypadTarget = input;
  mobileKeypadRoot.classList.toggle("station-pad", isMobileAlphabetTarget(input));
  mobileKeypadRoot.scrollTop = 0;
  const defaultMode = isMobileAlphabetTarget(input) ? mobileKeypadMode : "numeric";
  setMobileKeypadMode(defaultMode, true);
  if (!tabletMemo.matches) toggleQuickMemo(false);
  mobileKeypadRoot.classList.add("is-visible");
  mobileKeypadRoot.setAttribute("aria-hidden", "false");
  document.body.classList.add("mobile-keypad-visible");
  fieldPad.show(input);
  requestAnimationFrame(revealKeypadTarget);
}

function revealKeypadTarget() {
  if (!mobileKeypadTarget) return;
  if (fieldPad.active()) return fieldPad.reveal();
  if (!compactTables.matches) {
    mobileKeypadTarget.scrollIntoView({block:"nearest",inline:"nearest"});
    return;
  }
  const main = document.querySelector(".main-content");
  main.style.setProperty("--pad-height", mobileKeypadRoot.offsetHeight + "px");
  const field = mobileKeypadTarget.getBoundingClientRect();
  const bounds = main.getBoundingClientRect();
  const top = bounds.top + 52;
  const bottom = bounds.bottom - mobileKeypadRoot.offsetHeight - 12;
  if (field.bottom > bottom || field.top < top) {
    main.scrollTop += (field.top + field.bottom - top - bottom) / 2;
  }
}

function initializeMobileNumericKeypad() {
  mobileKeypadRoot = document.getElementById("mobileNumericKeypad");
  if (!mobileKeypadRoot) return;
  new ResizeObserver(revealKeypadTarget).observe(mobileKeypadRoot);
  setMobileKeypadMode("numeric", true);

  mobileKeypadRoot.addEventListener("click", (event) => {
    const modeButton = event.target.closest("button[data-keypad-mode]");
    if (modeButton) {
      setMobileKeypadMode(modeButton.dataset.keypadMode);
      return;
    }

    const key = event.target.closest("button[data-key]");
    if (!key || !mobileKeypadTarget) return;
    const action = key.dataset.key;
    if (action === "close") {
      const input = mobileKeypadTarget;
      hideMobileNumericKeypad();
      input.blur();
      return;
    }
    if (action === "sign") {
      const input = mobileKeypadTarget;
      input.value = input.value.startsWith("-") ? input.value.slice(1) : "-" + input.value.replace(/^\+/,"");
      input.setSelectionRange(input.value.length,input.value.length);
      input.dispatchEvent(new Event("input",{bubbles:true}));
      return;
    }
    if (action === "backspace") {
      backspaceAtCursor(mobileKeypadTarget);
      return;
    }
    if (action === "clear") {
      mobileKeypadTarget.value = "";
      mobileKeypadTarget.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    insertAtCursor(mobileKeypadTarget, action);
  });

  mobileKeypadRoot.addEventListener("pointerdown", (event) => {
    const key = event.target.closest("button[data-key], button[data-keypad-mode]");
    if (!key) return;
    event.preventDefault();
    if (mobileKeypadTarget && document.activeElement !== mobileKeypadTarget) {
      mobileKeypadTarget.focus({ preventScroll: true });
    }
    key.classList.add("is-pressed");
  });

  mobileKeypadRoot.addEventListener("dblclick", (event) => {
    if (event.target.closest("button[data-key], button[data-keypad-mode]")) {
      event.preventDefault();
    }
  });

  const releasePressedState = () => {
    mobileKeypadRoot.querySelectorAll("button.is-pressed").forEach((button) => {
      button.classList.remove("is-pressed");
    });
  };
  mobileKeypadRoot.addEventListener("pointerup", releasePressedState);
  mobileKeypadRoot.addEventListener("pointercancel", releasePressedState);
  mobileKeypadRoot.addEventListener("pointerleave", releasePressedState);

  // Pointer activation opens on click so resizing the table cannot move the hit target.
  let pointerField;
  document.addEventListener("pointerdown", e => { pointerField = e.target; }, true);
  document.addEventListener("keydown", () => { pointerField = null; }, true);
  document.addEventListener("focusin", (event) => {
    if (isMobileKeypadTarget(event.target)) {
      if (event.target === pointerField) return;
      showMobileNumericKeypad(event.target);
    } else if (!event.target.closest("#mobileNumericKeypad, #point-manual-actions button, .point-remove")) {
      hideMobileNumericKeypad();
    }
  });

  document.addEventListener("click", (event) => {
    const isTarget = isMobileKeypadTarget(event.target);
    if (isTarget) {
      showMobileNumericKeypad(event.target);
      return;
    }
    if (!event.target.closest("#mobileNumericKeypad")) hideMobileNumericKeypad();
  });
}

function scheduleDraftSave() {
  if (!draftReady) return;
  if (draftSaveTimer) clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(saveDraftInputs, 250);
}
function saveDraftInputs() {
  const store = getDraftStore();
  const key = draftKey();
  const currentSelection = activeCrossSelection || getCrossSelection();
  const existingCrossDraft = store[key]?.cross || {};
  const rowsBySelection = { ...(existingCrossDraft.rowsBySelection || {}) };
  const crossRows = Array.from(document.querySelectorAll("#crossTable tbody tr.cross-data-row")).map(row => {
    const inputs = row.querySelectorAll("input");
    return {
      h: inputs[0]?.value || "",
      v: inputs[1]?.value || "",
      note: inputs[2]?.value || ""
    };
  });
  const longRows = Array.from(document.querySelectorAll("#longTable tbody tr")).map(row => {
    const inputs = row.querySelectorAll("input");
    return {
      chainage: row.dataset.chainage,
      point: inputs[0]?.value || "",
      bs: inputs[1]?.value || "",
      fs: inputs[2]?.value || "",
      tankyo: inputs[3]?.value || "",
      tsuikyo: inputs[4]?.value || "",
      delta: inputs[5]?.value || "",
      gh: inputs[6]?.value || ""
    };
  });
  const pavementRows = Array.from(document.querySelectorAll("#pavementTable tbody tr")).map(row => {
    const select = row.querySelector("select");
    const inputs = row.querySelectorAll("input");
    return {
      type: select ? select.value : "",
      point: inputs[0]?.value || "",
      tankyo: inputs[1]?.value || "",
      tsuikyo: inputs[2]?.value || "",
      hani: inputs[3]?.value || "",
      avgHani: inputs[4]?.value || "",
      area: inputs[5]?.value || ""
    };
  });
  const memoText = document.getElementById("memoText")?.value || "";
  const todoDraft = document.getElementById("todoInput")?.value || "";
  const curveDraft = {
    basis: curveBasisInput.value,
    ipno: document.getElementById("ipno")?.value || "",
    ia: document.getElementById("ia")?.value || "",
    r: document.getElementById("r")?.value || ""
  };
  const vcurveDraft = {
    ip: document.getElementById("vcIP")?.value || "",
    g1: document.getElementById("vcG1")?.value || "",
    g2: document.getElementById("vcG2")?.value || "",
    vcl: document.getElementById("vcVCL")?.value || "",
    gh0: document.getElementById("vcGH0")?.value || ""
  };
    const heronRows = Array.from(document.querySelectorAll("#heronTable tbody tr")).map(row => {
      const inputs = row.querySelectorAll("input");
      return {
        a: inputs[0]?.value || "",
        b: inputs[1]?.value || "",
        c: inputs[2]?.value || "",
        area: inputs[3]?.value || ""
      };
    });
  rowsBySelection[currentSelection.key] = crossRows;
  store[key] = {
    cross: {
      point: currentSelection.point,
      direction: currentSelection.dir,
      isDouble: currentSelection.isDouble,
      rowsBySelection
    },
    long: { rows: longRows },
    pavement: { rows: pavementRows },
    heron: { rows: heronRows },
    memo: memoText,
    todo: { input: todoDraft },
    curve: curveDraft,
    vcurve: vcurveDraft,
  };
  setDraftStore(store);
}
function loadDraftInputs() {
  const store = getDraftStore();
  const key = draftKey();
  const draft = store[key];
  restoreCrossDraft(draft?.cross);
  if (!draft) return;
  if (draft.long) {
    const rows = draft.long.rows || [];
    const longBody = document.querySelector("#longTable tbody");
    if (longBody) {
      longBody.innerHTML = "";
      const rowCount = Math.max(10, rows.length);
      for (let i = 0; i < rowCount; i++) addLongRow();
      rows.forEach((row, i) => {
        const inputs = longBody.rows[i]?.querySelectorAll("input");
        if (!inputs) return;
        if(row.chainage!=null)longBody.rows[i].dataset.chainage=row.chainage;
        inputs[0].value = row.point || "";
        inputs[1].value = row.bs || "";
        inputs[2].value = row.fs || "";
        inputs[3].value = row.tankyo || "";
        inputs[4].value = row.tsuikyo || "";
        inputs[5].value = row.delta || "";
        inputs[6].value = row.gh || "";
      });
      calculateLong(true);
    }
  }
  if (draft.pavement) {
    const rows = draft.pavement.rows || [];
    const pavBody = document.querySelector("#pavementTable tbody");
    if (pavBody) {
      pavBody.innerHTML = "";
      const rowCount = Math.max(10, rows.length);
      for (let i = 0; i < rowCount; i++) addPavementRow();
      rows.forEach((row, i) => {
        const tr = pavBody.rows[i];
        if (!tr) return;
        const select = tr.querySelector("select");
        const inputs = tr.querySelectorAll("input");
        if (select && row.type) select.value = row.type;
        inputs[0].value = row.point || "";
        inputs[1].value = row.tankyo || "";
        inputs[2].value = row.tsuikyo || "";
        inputs[3].value = row.hani || "";
        inputs[4].value = row.avgHani || "";
        inputs[5].value = row.area || "";
      });
      updatePavementTable();
    }
  }
  if (draft.heron) {
    const rows = draft.heron.rows || [];
    const heronBody = document.querySelector("#heronTable tbody");
    if (heronBody) {
      heronBody.innerHTML = "";
      const rowCount = Math.max(5, rows.length);
      for (let i = 0; i < rowCount; i++) addHeronRow();
      rows.forEach((row, i) => {
        const tr = heronBody.rows[i];
        if (!tr) return;
        const inputs = tr.querySelectorAll("input");
        inputs[0].value = row.a || "";
        inputs[1].value = row.b || "";
        inputs[2].value = row.c || "";
        inputs[3].value = row.area || "";
      });
      updateHeronTable();
    }
  }
  if (typeof draft.memo === "string") {
    setMemoFieldValue(draft.memo);
  }
  if (draft.todo) {
    const todoInput = document.getElementById("todoInput");
    if (todoInput) todoInput.value = draft.todo.input || "";
  }
  if (draft.curve) {
    const ipno = document.getElementById("ipno");
    const ia = document.getElementById("ia");
    const r = document.getElementById("r");
    if (ipno) ipno.value = draft.curve.ipno || "";
    if (ia) ia.value = draft.curve.ia || "";
    curveBasisInput.value = draft.curve.basis || "r";
    resetCurveResult();
    if (r) r.value = draft.curve.r || "";
    if (draft.curve.ia && draft.curve.r) calculateCurve();
  }
  if (draft.vcurve) {
    const ip = document.getElementById("vcIP");
    const g1 = document.getElementById("vcG1");
    const g2 = document.getElementById("vcG2");
    const vcl = document.getElementById("vcVCL");
    const gh0 = document.getElementById("vcGH0");
    if (ip) ip.value = draft.vcurve.ip || "";
    if (g1) g1.value = draft.vcurve.g1 || "";
    if (g2) g2.value = draft.vcurve.g2 || "";
    if (vcl) vcl.value = draft.vcurve.vcl || "";
    if (gh0) gh0.value = draft.vcurve.gh0 || "";
    if (draft.vcurve.ip && draft.vcurve.g1 && draft.vcurve.g2 && draft.vcurve.vcl && draft.vcurve.gh0) {
      calculateVCurve();
    }
  }
}
function clearDraftForProject(projectName) {
  const store = getDraftStore();
  if (store[projectName]) {
    delete store[projectName];
    setDraftStore(store);
  }
}
function sidebarSwitchProject() {
  vm_stopRecording();
  saveDraftInputs();
  draftReady = false;
  activeProject = document.getElementById("sidebarProjectSel").value;
  localStorage.setItem("activeProject3", activeProject);
  renderProjectSelects();
  loadPointSettings();
  updatePointSelect();
  updateLogTab();
  loadDraftInputs();
  loadTodoList();
  draftReady = true;
}
function initTabPreferences() {
  const key = "hiddenTabs";
  const saved = safeParseJSON(localStorage.getItem(key), []);
  const hidden = new Set(Array.isArray(saved) ? saved : []);
  const choices = document.getElementById("tabChoices");
  const notice = document.getElementById("tabNotice");
  const tabs = document.querySelectorAll('.tab[data-tab]:not([data-tab="project"])');
  const inputs = new Map();
  for (const tab of tabs) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = !hidden.has(tab.dataset.tab);
    inputs.set(tab, input);
    label.append(input, tab.textContent);
    choices.append(label);
  }
  function apply(saveChanges) {
    const disabled = [];
    for (const [tab, input] of inputs) {
      tab.hidden = !input.checked;
      if (tab.hidden) disabled.push(tab.dataset.tab);
    }
    document.getElementById("stationShortcut").hidden = disabled.includes("stations");
    roadNav.refresh();
    panes.preferences();
    if (!saveChanges) return;
    try {
      localStorage.setItem(key, JSON.stringify(disabled));
      notice.textContent = "保存しました";
    } catch {
      notice.textContent = "設定を保存できませんでした。端末の空き容量を確認してください。";
    }
  }
  choices.addEventListener("change", () => apply(true));
  document.getElementById("showAllTabs").onclick = () => {
    for (const input of inputs.values()) input.checked = true;
    apply(true);
  };
  apply(false);
}

function switchTab(tabId) {
  if (mobileKeypadTarget) hideMobileNumericKeypad();
  if (panes.enabled) return panes.change(tabId);
  roadNav.leave(tabId);
  if (tabId !== "cross") vm_stopRecording();
  // タブとコンテナ両方のactiveを一度クリア
  document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
  document.querySelectorAll(".container").forEach(c => c.classList.remove("active"));
  // data-tab属性がtabIdと一致するものをactive
  const tabBtn = document.querySelector(`.tab[data-tab="${tabId}"]`);
  const tabCont = document.getElementById(tabId);
  if (tabBtn) {
    tabBtn.classList.add("active");
    const strip = tabBtn.parentElement;
    strip.scrollLeft = tabBtn.offsetLeft - (strip.clientWidth - tabBtn.offsetWidth) / 2;
  }
  if (tabCont) tabCont.classList.add("active");
  preparePage(tabId);
  roadNav.refresh(true);
  splitCalc.refresh();
  document.getElementById("vm_recordFab").classList.toggle("is-hidden",tabId !== "cross");
}

function preparePage(tabId) {
  if (tabId === "cross") remarks.refresh();
  if (tabId === "stations") refreshStationForm();
  if (tabId === "plan") renderPlan();
  if (tabId === "log") updateLogTab();
  if (tabId === "memo") loadMemo();
  if (tabId === "todo-tab") loadTodoList();
  if (tabId === "drawing") {
    setDrawMode("line");
    setupDrawingCanvas();
    redraw();
    showDrawingLog();
  }
}

function addCrossRow() {
  const tbody = document.querySelector("#crossTable tbody");
  const row = tbody.insertRow();
  row.classList.add("cross-data-row");
  row.insertCell().innerHTML = `<input type="text" class="mid-input">`;
  row.insertCell().innerHTML = `<input type="text" class="mid-input">`;
  row.insertCell().innerHTML = `<div class="cross-remark-cell"><input type="text" class="remark-input" readonly inputmode="none" aria-label="備考" placeholder="候補"></div>`;
  row.querySelectorAll("input.mid-input").forEach(markForMobileNumericKeypad);
  scheduleDraftSave();
}
function initializeCrossTable() {
  fillCrossTableFromRowData([]);
}
function getCrossRowDataFromTable() {
  return Array.from(document.querySelectorAll("#crossTable tbody tr.cross-data-row")).map(row => {
    const inputs = row.querySelectorAll("input");
    return Array.from(inputs).map(input => input.value.trim());
  }).filter(values => values.some(v => v));
}
function getCrossLogProjectStore(allLogs, projectKeyName) {
  const raw = allLogs[projectKeyName];
  if (!raw) {
    allLogs[projectKeyName] = {};
    return allLogs[projectKeyName];
  }
  if (Array.isArray(raw)) {
    const migrated = {};
    raw.forEach((log) => {
      if (!log || !log.point) return;
      const dir = log.dir || "左";
      migrated[`${log.point}__${dir}`] = {
        point: log.point,
        dir,
        rowData: Array.isArray(log.rowData) ? log.rowData : [],
        time: log.time || ""
      };
    });
    allLogs[projectKeyName] = migrated;
    return migrated;
  }
  return raw;
}
function makeCrossSelectionKey(point, dir, isDouble) {
  if (!point || !dir) return "";
  return isDouble ? JSON.stringify([point, dir, "double"]) : `${point}__${dir}`;
}
function fillCrossTableFromRowData(rowData) {
  const tbody = document.querySelector("#crossTable tbody");
  if (!tbody) return;
  const safeRows = Array.isArray(rowData) ? rowData : [];
  remarks.reset();
  tbody.innerHTML = "";
  const rowCount = Math.max(10, safeRows.length);
  for (let i = 0; i < rowCount; i++) addCrossRow();
  const rows = tbody.querySelectorAll("tr.cross-data-row");
  safeRows.forEach((row, i) => {
    const inputs = rows[i]?.querySelectorAll("input");
    if (!inputs) return;
    inputs[0].value = row[0] || "";
    inputs[1].value = row[1] || "";
    inputs[2].value = row[2] || "";
  });
}
function getCrossSelection() {
  const point = document.getElementById("pointSelManual")?.value.trim() || "";
  const dir = document.getElementById("direction")?.value || "";
  return { point, dir, isDouble: crossIsDouble, key: makeCrossSelectionKey(point, dir, crossIsDouble) };
}
function restoreCrossDraft(draft) {
  document.getElementById("pointSelManual").value = draft?.point || "";
  syncCrossPointPicker();
  const hasRememberedDirection = draft && ("isDouble" in draft || draft.point);
  setCrossDirection(hasRememberedDirection ? draft.direction || "" : "");
  setCrossDouble(Boolean(draft?.isDouble));
  showCrossEntryError("");
  const selection = getCrossSelection();
  const draftRows = draft?.rowsBySelection?.[selection.key];
  if (Array.isArray(draftRows)) {
    fillCrossTableFromRowData(draftRows.map(row => [row.h, row.v, row.note]));
  } else {
    loadCrossRecordBySelection(selection);
  }
  activeCrossSelection = selection;
}
function saveCurrentCrossRecord(selection = getCrossSelection()) {
  if (!activeProject) return;
  const { point, dir, isDouble, key: selectionKey } = selection;
  if (!selectionKey) return;
  const rowData = getCrossRowDataFromTable();
  const allLogs = safeParseJSON(localStorage.getItem("crossLogs3"), {});
  const k = keyOfActive();
  const projectLogs = getCrossLogProjectStore(allLogs, k);
  if (!rowData.length) {
    if (projectLogs[selectionKey]) {
      delete projectLogs[selectionKey];
      localStorage.setItem("crossLogs3", JSON.stringify(allLogs));
      updateLogTab();
    }
    return;
  }
  const payload = { point, dir, isDouble, rowData, time: new Date().toLocaleString() };
  projectLogs[selectionKey] = payload;
  localStorage.setItem("crossLogs3", JSON.stringify(allLogs));
  updateLogTab();
}
function loadCrossRecordBySelection(selection, extraRows = []) {
  const allLogs = safeParseJSON(localStorage.getItem("crossLogs3"), {});
  const logs = getCrossLogProjectStore(allLogs, keyOfActive());
  const savedRows = selection.key && activeProject ? logs[selection.key]?.rowData : null;
  fillCrossTableFromRowData([...(savedRows || []), ...extraRows]);
}
function handleCrossSelectionChange() {
  const previous = activeCrossSelection;
  let next = getCrossSelection();
  if (previous && previous.point !== next.point) {
    setCrossDouble(false);
    next = getCrossSelection();
  }
  if (previous?.key !== next.key) {
    const extraRows = previous?.key ? [] : getCrossRowDataFromTable();
    if (previous?.key) saveCurrentCrossRecord(previous);
    loadCrossRecordBySelection(next, extraRows);
  }
  activeCrossSelection = next;
  vm_switchSegment(next);
  syncCrossPointPicker();
  showCrossEntryError("");
  if (draftReady) saveDraftInputs();
}
function setCrossDirection(direction) {
  document.getElementById("direction").value = direction;
  document.querySelectorAll("#cross [data-direction]").forEach(button => {
    const selected = button.dataset.direction === direction;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", selected);
  });
}
function setCrossDouble(isDouble) {
  crossIsDouble = isDouble;
  document.querySelectorAll("#cross [data-cross-double]").forEach(button => {
    const selected = (button.dataset.crossDouble === "true") === isDouble;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", selected);
  });
}
function syncCrossPointPicker() {
  const selection = getCrossSelection();
  const picker = document.getElementById("pointSel");
  picker.value = selection.point;
  if (picker.selectedIndex === -1) picker.value = "";
}
function showCrossEntryError(message, target) {
  const error = document.getElementById("crossEntryError");
  error.textContent = message;
  error.classList.toggle("is-hidden", !message);
  if (target) target.focus();
}
function initCrossDirectionControls() {
  const container = document.getElementById("cross");
  if (!container) return;
  container.querySelectorAll("[data-direction]").forEach(button => {
    button.addEventListener("click", () => {
      setCrossDirection(button.dataset.direction);
      handleCrossSelectionChange();
    });
  });
  container.querySelectorAll("[data-cross-double]").forEach(button => {
    button.addEventListener("click", () => {
      setCrossDouble(button.dataset.crossDouble === "true");
      handleCrossSelectionChange();
    });
  });
  const pointSel = document.getElementById("pointSel");
  const pointManual = document.getElementById("pointSelManual");
  pointSel.addEventListener("change", () => {
    if (pointSel.value) pointManual.value = pointSel.value;
    handleCrossSelectionChange();
  });
  pointManual.addEventListener("change", handleCrossSelectionChange);
  pointManual.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      pointManual.blur();
    }
  });
}
function clearCrossPointInput() {
  const manual = document.getElementById("pointSelManual");
  manual.value = "";
  handleCrossSelectionChange();
  manual.focus();
}

function registerCross() {
  if (!activeProject) { alert("工事を選択してください"); return; }
  handleCrossSelectionChange();
  const selection = getCrossSelection();
  if (!selection.point) {
    showCrossEntryError("測点を入力してください", document.getElementById("pointSelManual"));
    return;
  }
  if (!selection.dir) {
    showCrossEntryError("方向（左・右）を選んでください", document.querySelector("#cross [data-direction]"));
    return;
  }
  if (!getCrossRowDataFromTable().length) {
    showCrossEntryError("測量値または備考を入力してください");
    return;
  }
  ensurePointRegistered(selection.point);
  updatePointSelect();
  saveCurrentCrossRecord(selection);
  alert("入力内容を保存しました");
  saveDraftInputs();
}
function clearCross() {
  if (confirm("現在選択中の測点・方向・断面の入力内容を削除します。よろしいですか？")) {
    fillCrossTableFromRowData([]);
    saveCurrentCrossRecord();
    saveDraftInputs();
  }
}

// --- 測点設定 ---
function addPointRow(data = {}, index = -1) {
  const tbody = document.querySelector('#pointTable tbody');
  const row = tbody.insertRow(index);
  row.insertCell().innerHTML = `<input type="text" autocomplete="off">`;
  const c1 = row.insertCell();
  c1.innerHTML = `<input type="text" class="mid-input">`;
  const c2 = row.insertCell();
  c2.innerHTML = `<input type="text" class="mid-input">`;
  row.insertCell().innerHTML = `<input type="text">`;

  const pointInput = row.cells[0].querySelector('input');
  const tankyoInput = c1.querySelector('input');
  const tsuikyoInput = c2.querySelector('input');
  markForMobileAlphabetKeypad(pointInput);
  markForMobileNumericKeypad(tankyoInput);
  markForMobileNumericKeypad(tsuikyoInput);
  const inputs = row.querySelectorAll("input");
  pointFields.forEach((field, i) => {
    inputs[i].value = field === "tankyo" || field === "tsuikyo"
      ? cleanDistance(data[field]) : data[field] ?? "";
  });
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "point-remove";
  remove.setAttribute("aria-label", "測点行を削除");
  remove.textContent = "×";
  remove.onclick = () => deletePointRows(row.sectionRowIndex, 1);
  row.insertCell().append(remove);
  row.addEventListener("input", ({ target }) => {
    if (target === tankyoInput || target === tsuikyoInput) updatePointTable(target);
  });
}
function rowHasUserInput(row) {
  if (!row) return false;
  return Array.from(row.querySelectorAll("input, textarea")).some((field) => {
    if (field.readOnly || field.disabled) return false;
    return String(field.value || "").trim() !== "";
  });
}
function setupAutoAppendRow(tableSelector, addRowFn) {
  const tbody = document.querySelector(`${tableSelector} tbody`);
  if (!tbody || typeof addRowFn !== "function") return;
  const handler = (event) => {
    const row = event.target.closest("tr");
    if (!row || row !== tbody.lastElementChild) return;
    if (!rowHasUserInput(row)) return;
    addRowFn();
  };
  tbody.addEventListener("input", handler);
  tbody.addEventListener("change", handler);
}
// 距離(m)の加減算で生じた浮動小数点の端数だけを除く。
// 差が元の値の丸め誤差を超える場合は、入力の精度を維持する。
function addDistance(a, b) {
  const value = a + b;
  const rounded = Number(value.toFixed(9));
  const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b), Math.abs(value));
  return Math.abs(value - rounded) <= tolerance ? rounded : value;
}

function updatePointTable(changed) {
  const rows = document.querySelectorAll('#pointTable tbody tr');
  let prevTsui = 0;
  rows.forEach((row, i) => {
    const inputs = row.querySelectorAll('input');
    const tankyoInput = inputs[1];
    const tsuikyoInput = inputs[2];
    let tankyo = parseFloat(tankyoInput.value);
    let tsuikyo = parseFloat(tsuikyoInput.value);

    // When user clears one field, don't restore previous value
    if (changed === tankyoInput && tankyoInput.value === '') {
      if (tsuikyoInput.value !== '') tsuikyoInput.value = '';
      tankyo = NaN; tsuikyo = NaN;
    } else if (changed === tsuikyoInput && tsuikyoInput.value === '') {
      if (tankyoInput.value !== '') tankyoInput.value = '';
      tankyo = NaN; tsuikyo = NaN;
    } else if (changed === tankyoInput && !isNaN(tankyo)) {
      const newTsui = addDistance(prevTsui, tankyo);
      const cur = parseFloat(tsuikyoInput.value);
      if (isNaN(cur) || cur !== newTsui) tsuikyoInput.value = newTsui;
      tsuikyo = newTsui;
    } else if (changed === tsuikyoInput && !isNaN(tsuikyo)) {
      const newTankyo = addDistance(tsuikyo, -prevTsui);
      const cur = parseFloat(tankyoInput.value);
      if (isNaN(cur) || cur !== newTankyo) tankyoInput.value = newTankyo;
      tankyo = newTankyo;
    } else {
      if (!isNaN(tankyo)) {
        const newTsui = addDistance(prevTsui, tankyo);
        const cur = parseFloat(tsuikyoInput.value);
        if (isNaN(cur) || cur !== newTsui) tsuikyoInput.value = newTsui;
        tsuikyo = newTsui;
      } else if (!isNaN(tsuikyo)) {
        const newTankyo = addDistance(tsuikyo, -prevTsui);
        const cur = parseFloat(tankyoInput.value);
        if (isNaN(cur) || cur !== newTankyo) tankyoInput.value = newTankyo;
        tankyo = newTankyo;
      } else {
        if (tankyoInput.value !== '') tankyoInput.value = '';
        if (tsuikyoInput.value !== '') tsuikyoInput.value = '';
      }
    }

    prevTsui = !isNaN(tsuikyo) ? tsuikyo : prevTsui;
  });
}
const pointFields = ["point", "tankyo", "tsuikyo", "note"];
const pointHistory = new WeakMap();

function readPointRows() {
  return Array.from(document.querySelectorAll("#pointTable tbody tr"), row => {
    const inputs = row.querySelectorAll("input");
    return Object.fromEntries(pointFields.map((field, i) => [field, inputs[i].value]));
  });
}

function savePointSettings() {
  const project = getActiveProject();
  if (!project) return;
  project.points = readPointRows();
  updatePointSelect();
  panes.pointsChanged();
  const status = document.getElementById("pointStatus");
  try {
    save();
    status.textContent = "✓ 自動保存済み";
  } catch (error) {
    status.textContent = "保存できません。端末の空き容量を確認してください";
    console.error(error);
  }
}

function deletePointRows(index, count) {
  const project = getActiveProject();
  if (!project || !count) return;
  const body = document.querySelector("#pointTable tbody");
  const history = pointHistory.get(project) || [];
  history.push({ index, cleared: count === body.rows.length, rows: readPointRows().slice(index, index + count) });
  pointHistory.set(project, history);
  for (let i = 0; i < count; i++) body.deleteRow(index);
  if (!body.rows.length) addPointRow();
  document.getElementById("pointUndo").disabled = false;
  updatePointTable();
  savePointSettings();
}

function undoPointDeletion() {
  const history = pointHistory.get(getActiveProject());
  if (!history?.length) return;
  const { index, rows, cleared } = history.pop();
  const body = document.querySelector("#pointTable tbody");
  if (cleared && body.rows.length === 1 && !rowHasUserInput(body.rows[0])) body.deleteRow(0);
  rows.forEach((row, i) => addPointRow(row, index + i));
  document.getElementById("pointUndo").disabled = !history.length;
  updatePointTable();
  savePointSettings();
}

function clearPointSettings() {
  if (getActiveProject() && confirm("この工事の測点をすべて削除しますか？")) {
    deletePointRows(0, document.querySelector("#pointTable tbody").rows.length);
  }
}

function loadPointSettings() {
  splitCalc.refresh();
  if (document.querySelector("#plan.active")) renderPlan();
  refreshStationForm();
  const tbody = document.querySelector("#pointTable tbody");
  tbody.replaceChildren();
  const curveInfo = document.getElementById("pointCurveInfo");
  curveInfo.textContent = "";
  curveInfo.classList.add("is-hidden");
  const project = getActiveProject();
  document.getElementById("pointAdd").disabled = !project;
  document.getElementById("pointUndo").disabled = !pointHistory.get(project)?.length;
  document.getElementById("pointStatus").textContent = project ? "自動保存" : "工事を選択してください";
  if (!project) return;
  project.points.forEach(row => addPointRow(row));
  if (!project.points.length) for (let i = 0; i < 4; i++) addPointRow();
  updatePointTable();
}
function updatePointSelect() {
  const sel = document.getElementById("pointSel");
  if (!sel) return;
  const project = getActiveProject();
  sel.replaceChildren(new Option("一覧から", ""));
  if (!project) return;
  ensureProjectPoints(project);
  const options = new Set(project.points.map(row => String(row.point || "").trim()));
  for (const point of options) {
    if (point) sel.add(new Option(point, point));
  }
  syncCrossPointPicker();
}
function ensurePointRegistered(pointName) {
  const name = String(pointName || "").trim();
  if (!name) return;
  const project = getActiveProject();
  if (!project) return;
  ensureProjectPoints(project);
  const points = project.points || [];
  const exists = points.some((row) => String(row.point || "").trim() === name);
  if (exists) return;
  const body = document.querySelector("#pointTable tbody");
  let index = body.rows.length;
  while (index && !rowHasUserInput(body.rows[index - 1])) index--;
  addPointRow({ point: name }, index);
  savePointSettings();
}
function findRegisteredPoint(pointName) {
  const name = String(pointName || "").trim();
  if (!name) return null;
  const project = getActiveProject();
  if (!project) return null;
  ensureProjectPoints(project);
  return (project.points || []).find((row) => String(row.point || "").trim() === name) || null;
}
function showRegisteredCurvesFromPointTab() {
  if (!activeProject) { alert("工事を選択してください"); return; }
  const area = document.getElementById("pointCurveInfo");
  if (!area) return;
  renderCurveCards(area, registeredCurves());
  area.classList.remove("is-hidden");
  area.scrollIntoView({block:"start"});
}

function applyRegisteredPointToRow(pointInput, tankyoInput, tsuikyoInput, afterUpdate) {
  if (!pointInput || !tankyoInput || !tsuikyoInput) return;
  const registered = findRegisteredPoint(pointInput.value);
  if (!registered) return;
  if (registered.tankyo !== undefined) tankyoInput.value = cleanDistance(registered.tankyo);
  if (!tsuikyoInput.readOnly && registered.tsuikyo !== undefined) {
    tsuikyoInput.value = cleanDistance(registered.tsuikyo);
  }
  if (typeof afterUpdate === "function") afterUpdate();
}
function transferLongPoints() {
  const points=(getActiveProject()?.points||[]).filter(p=>String(p.point??'').trim());
  if(!points.length)return alert('測点設定に測点を入力してください。');
  const body=document.querySelector('#longTable tbody');
  const rows=Array.from(body.rows);
  const used=rows.filter(row=>Array.from(row.querySelectorAll('input')).some((el,i)=>[0,1,2,3,6].includes(i)&&el.value!==''));
  const existing=new Map();
  for(const row of used){
    const name=row.querySelector('input').value.trim();
    existing.set(name,(existing.get(name)||0)+1);
  }
  let chain=0;
  const pending=[];
  for(const p of points){
    const name=String(p.point).trim();
    const distance=cleanDistance(p.tankyo), total=cleanDistance(p.tsuikyo);
    if(total!=='')chain=Number(total);
    else if(distance!=='')chain=addDistance(chain,Number(distance));
    if(!Number.isFinite(chain))return alert(name+' の距離を確認してください。');
    if(existing.get(name)){
      existing.set(name,existing.get(name)-1);
      continue;
    }
    pending.push({name,distance,total:total!==''||distance!==''?String(chain):''});
  }
  if(!pending.length)return alert('すべての測点が縦断表にあります。');
  if(used.length && !confirm('入力済みの行を残し、未転記の測点 '+pending.length+' 件を末尾に追加します。よろしいですか？'))return;
  let index=used.length?used.at(-1).sectionRowIndex+1:0;
  for(const p of pending){
    const row=body.rows[index++]||addLongRow();
    const inputs=row.querySelectorAll('input');
    inputs[0].value=p.name;
    inputs[3].value=p.distance;
    if(p.total!=='')row.dataset.chainage=p.total;
  }
  if(index===body.rows.length)addLongRow();
  calculateLong(true);
  saveDraftInputs();
}
function chooseLongInsert(row){
  const dialog=document.getElementById('longInsert');
  const label=row.querySelector('input').value||((row.sectionRowIndex+1)+'行目');
  dialog.querySelector('strong').textContent=label+' の下に挿入';
  dialog.returnValue='';
  dialog.onclose=()=>{
    if(!row.isConnected || !dialog.returnValue)return;
    const inserted=addLongRow(row.sectionRowIndex+1);
    const name=inserted.querySelector('input');
    name.value=dialog.returnValue==='blank'?'':dialog.returnValue;
    calculateLong(true);
    saveDraftInputs();
    inserted.scrollIntoView({block:'nearest'});
    if(!name.value)name.focus();
  };
  dialog.showModal();
}
function addLongRow(index=-1) {
  const tbody = document.querySelector("#longTable tbody");
  const row = tbody.insertRow(index);
  row.insertCell().innerHTML = `<input type="text" class="mid-input" list="pointList" autocomplete="off">`;
  row.insertCell().innerHTML = `<input type="text" class="narrow-input">`;
  row.insertCell().innerHTML = `<input type="text" class="narrow-input">`;
  row.insertCell().innerHTML = `<input type="text" class="mid-input">`;
  let c4 = row.insertCell();
  c4.classList.add('readonly-cell');
  c4.innerHTML = `<input type="text" class="mid-input" readonly tabindex="-1">`;
  let c5 = row.insertCell();
  c5.classList.add('readonly-cell');
  c5.innerHTML = `<input type="text" class="narrow-input" readonly tabindex="-1">`;
  let c6 = row.insertCell();
  c6.innerHTML = `<input type="text" class="wide-input">`;
  const insert=document.createElement('button');
  insert.type='button';
  insert.className='long-insert';
  insert.textContent='＋下へ';
  insert.onclick=()=>chooseLongInsert(row);
  row.insertCell().append(insert);
  const inputs = row.querySelectorAll("input");
  [inputs[1], inputs[2], inputs[3], inputs[6]].forEach(markForMobileNumericKeypad);
  ["input", "change"].forEach((eventName) => {
    inputs[0].addEventListener(eventName, () => {
      delete row.dataset.chainage;
      applyRegisteredPointToRow(inputs[0], inputs[3], inputs[4], () => calculateLong(true));
    });
  });
  inputs[3].addEventListener("input", () => {delete row.dataset.chainage;calculateLong();});
  inputs[1].addEventListener("input", () => {
    if (inputs[1].value !== "" && (inputs[2].value !== "" || !inputs[1].readOnly)) {
      inputs[2].value = "";
      inputs[2].setAttribute("readonly", true);
      inputs[2].parentElement.classList.add('readonly-cell');
    } else if (inputs[1].value === "") {
      inputs[2].removeAttribute("readonly");
      inputs[2].parentElement.classList.remove('readonly-cell');
    }
    calculateLong();
  });
  inputs[2].addEventListener("input", () => {
    if (inputs[2].value !== "" && (inputs[1].value !== "" || !inputs[2].readOnly)) {
      inputs[1].value = "";
      inputs[1].setAttribute("readonly", true);
      inputs[1].parentElement.classList.add('readonly-cell');
    } else if (inputs[2].value === "") {
      inputs[1].removeAttribute("readonly");
      inputs[1].parentElement.classList.remove('readonly-cell');
    }
    calculateLong();
  });
  inputs[6].addEventListener("input", () => calculateLong(true));
  scheduleDraftSave();
  return row;
}
function calculateLong(skipPrompt = false) {
  const rows = document.querySelectorAll("#longTable tbody tr");
  let prevGH = null, prevDelta = null, prevTsui = 0;

  function safeSet(input, value, readonly = null) {
    if (input.value !== value) input.value = value;
    if (readonly !== null) {
      if (readonly) {
        if (!input.hasAttribute("readonly")) {
          input.setAttribute("readonly", true);
          input.parentElement.classList.add('readonly-cell');
        }
      } else {
        if (input.hasAttribute("readonly")) {
          input.removeAttribute("readonly");
          input.parentElement.classList.remove('readonly-cell');
        }
      }
    }
  }

  rows.forEach((row, i) => {
    const cells = row.querySelectorAll("input");
    // Keep transferred stations fixed when adding intermediate observations.
    const fixed = row.dataset.chainage;
    const tsui = fixed===undefined ? addDistance(prevTsui,parseFloat(cells[3].value)||0) : Number(fixed);
    if(fixed!==undefined && i>0)safeSet(cells[3],String(addDistance(tsui,-prevTsui)));
    const reversed=fixed!==undefined && i>0 && tsui<prevTsui;
    cells[3].classList.toggle('distance-warning',reversed);
    cells[3].title=reversed?'次の測点を越えています。単距と行の順序を確認してください。':'';
    safeSet(cells[4], fixed===undefined && cells[3].value.trim()==="" ? "" : String(tsui));
    prevTsui = tsui;

    const bsVal = cells[1].value;
    const fsVal = cells[2].value;

    if (bsVal !== "") {
      safeSet(cells[2], "", true);
    } else if (fsVal !== "") {
      safeSet(cells[1], "", true);
    } else {
      safeSet(cells[1], bsVal, false);
      safeSet(cells[2], fsVal, false);
    }

    const bs = parseFloat(bsVal);
    const fs = parseFloat(fsVal);

    if (i === 0) {
      const missingGH = !cells[6].value && (bsVal !== "" || fsVal !== "");
      document.getElementById("ghReminder").hidden = !(missingGH && fieldPad.tablet.matches);
      if (missingGH && !skipPrompt && !fieldPad.tablet.matches) {
        let gh = prompt("初期GHを入力してください", "");
        if (gh !== null && gh.trim() !== "" && !isNaN(parseFloat(gh))) {
          safeSet(cells[6], parseFloat(gh).toFixed(2));
        }
      }
      prevGH = parseFloat(cells[6].value);
      let delta = null;
      if (!isNaN(prevGH)) {
        delta = prevGH;
        if (!isNaN(bs)) { delta = prevGH + bs; }
        safeSet(cells[5], delta.toFixed(2));
      } else {
        safeSet(cells[5], "");
      }
      prevDelta = delta;
    } else {
      let prevRow = rows[i - 1];
      let prevGHfromRow = parseFloat(prevRow.querySelectorAll("input")[6].value);
      let delta = prevDelta;
      if (!isNaN(bs) && !isNaN(prevGHfromRow)) {
        delta = prevGHfromRow + bs;
      }
      safeSet(cells[5], (!isNaN(delta) && delta !== null) ? delta.toFixed(2) : "");
      
      if (!isNaN(fs) && delta !== null) {
        let gh = delta - fs;
        safeSet(cells[6], gh.toFixed(2));
        prevGH = gh; prevDelta = delta;
      } else {
        cells[6].value = "";
        prevGH = delta; prevDelta = delta;
      }
    }
  });
  document.getElementById('longWarning').hidden=!document.querySelector('#longTable .distance-warning');
}
function registerLong() {
  if (!activeProject) { alert("工事を選択してください"); return; }
  const rows = document.querySelectorAll("#longTable tbody tr");
  let allLogs = safeParseJSON(localStorage.getItem("longLogs3"), {});
  let tableRows = [];
  rows.forEach(row => {
    const inputs = row.querySelectorAll("input");
    const point = inputs[0].value;
    const bs = inputs[1].value;
    const fs = inputs[2].value;
    const tankyo = inputs[3].value;
    const tsuikyo = inputs[4].value;
    const delta = inputs[5].value;
    const gh = inputs[6].value;
    if (point || tankyo || tsuikyo || bs || fs || delta || gh) {
      tableRows.push({ point, bs, fs, tankyo, tsuikyo, delta, gh });
    }
  });
  if (tableRows.length > 0) {
    const k = keyOfActive();
    if (!allLogs[k]) allLogs[k] = [];
    // check for duplicate based on identical row contents
    const exists = allLogs[k].some(log => JSON.stringify(log.tableRows) === JSON.stringify(tableRows));
    if (exists) {
      alert("既に同じ内容が登録されています");
      return;
    }
    allLogs[k].push({ tableRows, time: new Date().toLocaleString() });
    localStorage.setItem("longLogs3", JSON.stringify(allLogs));
  }
  updateLogTab();
  clearLongTable();
  saveDraftInputs();
}
function clearLongTable() {
  document.getElementById("longWarning").hidden=true;
  document.getElementById("ghReminder").hidden=true;
  document.querySelector("#longTable tbody").innerHTML = "";
  for (let i = 0; i < 10; i++) addLongRow();
}
function clearLong() {
  if (confirm("縦断測量のすべてのデータを削除します。よろしいですか？")) {
    clearLongTable();
    saveDraftInputs();
  }
}
function addPavementRow() {
  const tbody = document.querySelector('#pavementTable tbody');
  const row = tbody.insertRow();
  // 順番を「測点｜舗装種類｜単距｜追距｜幅員｜平均幅員｜面積」にする
  row.insertCell().innerHTML = `<input type="text" list="pointList">`;    // 測点
  row.insertCell().innerHTML = `
    <select onchange="propagatePavementType(this)">
      <option value="As">As</option>
      <option value="Con">Con</option>
      <option value="OL">OL</option>
      <option value="As+Con">As+Con</option>
    </select>
  `;
  row.insertCell().innerHTML = `<input type="number">`; // 単距
  let c2 = row.insertCell();
  c2.classList.add('readonly-cell');
  c2.innerHTML = `<input type="number" readonly tabindex="-1">`;         // 追距
  row.insertCell().innerHTML = `<input type="number">`; // 幅員
  let c4 = row.insertCell();
  c4.classList.add('readonly-cell');
  c4.innerHTML = `<input type="number" readonly tabindex="-1">`;         // 平均幅員
  let c5 = row.insertCell();
  c5.classList.add('readonly-cell');
  c5.innerHTML = `<input type="number" readonly tabindex="-1">`;         // 面積
  const inputs = row.querySelectorAll('input');
  markForMobileAlphabetKeypad(inputs[0]); // 測点
  markForMobileNumericKeypad(inputs[1]);  // 単距
  markForMobileNumericKeypad(inputs[3]);  // 幅員
  ['input', 'change'].forEach((eventName) => {
    inputs[0].addEventListener(eventName, () => {
      applyRegisteredPointToRow(inputs[0], inputs[1], inputs[2], updatePavementTable);
    });
  });
  inputs[1].addEventListener('input', updatePavementTable);
  inputs[3].addEventListener('input', updatePavementTable);
  updatePavementTable();
  scheduleDraftSave();
}
function propagatePavementType(sel) {
  const rows = document.querySelectorAll("#pavementTable tbody tr");
  const currentRow = sel.closest("tr");
  const index = Array.from(rows).indexOf(currentRow);
  for (let i = index + 1; i < rows.length; i++) {
    const s = rows[i].querySelector("select");
    if (s) s.value = sel.value;
  }
  updatePavementTable();
}

function updatePavementTable() {
  const rows = document.querySelectorAll('#pavementTable tbody tr');
  let prevTsuikyo = 0, prevHani = 0, areaTotal = 0;
  let areaMap = { 'As': 0, 'Con': 0, 'OL': 0, 'As+Con': 0 };
  rows.forEach((row, i) => {
    const select = row.querySelector('select');
    const inputs = row.querySelectorAll('input');
    // 順番：[測点, 単距, 追距, 幅員, 平均幅員, 面積]
    const tankyo = parseFloat(inputs[1].value) || 0;  // 単距
    let tsuikyo = addDistance(prevTsuikyo, tankyo);
    inputs[2].value = tankyo ? tsuikyo : '';          // 追距
    prevTsuikyo = tsuikyo;

    const hani = parseFloat(inputs[3].value) || 0;    // 幅員
    let avgHani = (i === 0) ? hani : ((hani + prevHani) / 2);
    inputs[4].value = hani ? avgHani.toFixed(2) : ''; // 平均幅員
    prevHani = hani;

    let area = (tankyo && avgHani) ? (tankyo * avgHani) : '';
    inputs[5].value = area ? area.toFixed(2) : '';    // 面積
    areaTotal += parseFloat(inputs[5].value) || 0;
    if (area) {
      areaMap[select.value] += parseFloat(area);
    }
  });
  document.getElementById('areaTotalCell').textContent = areaTotal.toFixed(2);
  document.getElementById('asphaltAreaCell').textContent = areaMap['As'].toFixed(2);
  document.getElementById('concreteAreaCell').textContent = areaMap['Con'].toFixed(2);
  document.getElementById('overlayAreaCell').textContent = areaMap['OL'].toFixed(2);
  document.getElementById('asConAreaCell').textContent = areaMap['As+Con'].toFixed(2);
}
function clearPavementTable() {
  document.querySelector('#pavementTable tbody').innerHTML = '';
  for (let i = 0; i < 10; i++) addPavementRow();
  updatePavementTable();

}
function clearPavement() {
  if (confirm("舗装計算のすべてのデータを削除します。よろしいですか？")) {
    clearPavementTable();
    saveDraftInputs();
  }
}
function registerPavement() {
  if (!activeProject) { alert("工事を選択してください"); return; }
  const rows = document.querySelectorAll("#pavementTable tbody tr");
  let pavementLogs = safeParseJSON(localStorage.getItem("pavementLogs3"), {});
  let tableRows = [];
  let areaMap = { 'アスファルト': 0, 'コンクリート': 0, 'オーバーレイ': 0 };
  rows.forEach(row => {
    const select = row.querySelector('select');
    const inputs = row.querySelectorAll('input');
    const type = select.value;
    const point = inputs[0].value;
    const tankyo = inputs[1].value;
    const tsuikyo = inputs[2].value;
    const hani = inputs[3].value;
    const avgHani = inputs[4].value;
    const area = inputs[5].value;
    if (type || point || tankyo || tsuikyo || hani || avgHani || area) {
      tableRows.push({ type, point, tankyo, tsuikyo, hani, avgHani, area });
      areaMap[type] += parseFloat(area) || 0;
    }
  });
  let areaTotal = document.getElementById('areaTotalCell').textContent;
  if (tableRows.length > 0) {
    const k = keyOfActive();
    if (!pavementLogs[k]) pavementLogs[k] = [];
    pavementLogs[k].push({ tableRows, areaTotal, areaMap, time: new Date().toLocaleString() });
    localStorage.setItem("pavementLogs3", JSON.stringify(pavementLogs));
  }
  updateLogTab();
  clearPavementTable();
  saveDraftInputs();
}
function exportPavementExcel() {
  updatePavementTable();
  const rows = document.querySelectorAll('#pavementTable tbody tr');
  let csv = '舗装種類,測点,単距,追距,幅員,平均幅員,面積\n';
  rows.forEach(row => {
    const sel = row.querySelector('select').value;
    const inputs = row.querySelectorAll('input');
    const vals = [inputs[0].value, inputs[1].value, inputs[2].value, inputs[3].value, inputs[4].value, inputs[5].value];
    if (sel || vals.some(v => v)) {
      csv += [sel, ...vals].join(',') + '\n';
    }
  });
  const asphalt = document.getElementById('asphaltAreaCell').textContent;
  const concrete = document.getElementById('concreteAreaCell').textContent;
  const overlay = document.getElementById('overlayAreaCell').textContent;
  const asCon = document.getElementById('asConAreaCell').textContent;
  const total = document.getElementById('areaTotalCell').textContent;
  csv += `As計,,,,,,${asphalt}\n`;
  csv += `Con計,,,,,,${concrete}\n`;
  csv += `OL計,,,,,,${overlay}\n`;
  csv += `As+Con計,,,,,,${asCon}\n`;
  csv += `合計,,,,,,${total}\n`;
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'pavement.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function calculateVCurve() {
  const ip = parseFloat(document.getElementById('vcIP').value);
  const g1p = parseFloat(document.getElementById('vcG1').value);
  const g2p = parseFloat(document.getElementById('vcG2').value);
  const vcl = parseFloat(document.getElementById('vcVCL').value);
  const gh0 = parseFloat(document.getElementById('vcGH0').value);
  const out = document.getElementById('vcurveResult');
  if ([ip, g1p, g2p, vcl, gh0].some(x => isNaN(x)) || vcl === 0 || g1p === g2p) {
    out.textContent = '数値を確認してください';
    return;
  }
  const g1 = g1p / 100; const g2 = g2p / 100;
  const start = ip - vcl / 2;
  const a = (g1 - g2) / (2 * vcl);
  let html = '';
  const xm = (g1 * vcl) / (g1 - g2);
  const minSt = start + xm;
  const ghm = gh0 + g1 * xm - a * xm * xm;
  const vcr = vcl / (g1 - g2);
  const label = (g1 - g2) > 0 ? '最高地点' : '最低地点';
  html += `${label}：${minSt.toFixed(2)}m GH：${ghm.toFixed(2)}<br>`;
  html += `VCR：${vcr.toFixed(2)}<br>`; html += '<table class="survey-table"><tr><th>測点</th><th>GH</th><th>y</th><th>⊿</th></tr>';
  const xs = [];
  for (let i = 0; i <= Math.floor(vcl); i++) xs.push(i);
  const ipOffset = vcl / 2;
  if (!xs.some(x => Math.abs(x - ipOffset) < 1e-9)) xs.push(ipOffset);
  if (!xs.some(x => Math.abs(x - vcl) < 1e-9)) xs.push(vcl);
  xs.sort((a, b) => a - b);
  let prev = null;
  xs.forEach(x => {
    const st = start + x;
    const y = Math.abs(a) * x * x;
    const gh = gh0 + g1 * x + (a < 0 ? y : -y);
    let d = '—';
    if (prev !== null) {
      const diff = gh - prev;
      d = (diff >= 0 ? '+' : '') + diff.toFixed(2);
    }
    let label = '';
    if (Math.abs(x) < 1e-9) {
      label = '(始点)';
    } else if (Math.abs(x - ipOffset) < 0.01) {
      label = '(IP点)';
    } else if (Math.abs(x - vcl) < 0.01) {
      label = '(終点)';
    }
    html += `<tr><td>${st.toFixed(2)}${label}</td><td>${gh.toFixed(2)}</td><td>${y.toFixed(2)}</td><td>${d}</td></tr>`;
    prev = gh;
  });
  html += '</table>';
  out.innerHTML = html;
}

function addHeronRow() {
  const tbody = document.querySelector('#heronTable tbody');
  const row = tbody.insertRow();
  let c0 = row.insertCell();
  c0.classList.add('readonly-cell', 'text-center');
  c0.innerHTML = `<span class="row-no"></span>`; 
  row.insertCell().innerHTML = `<input type="text" class="narrow-input">`;
  row.insertCell().innerHTML = `<input type="text" class="narrow-input">`;
  row.insertCell().innerHTML = `<input type="text" class="narrow-input">`;
  let c4 = row.insertCell();
  c4.classList.add('readonly-cell', 'result-cell');
  c4.innerHTML = `<input type="text" readonly tabindex="-1">`;

  const inputs = row.querySelectorAll('input:not([readonly])');
  inputs.forEach(input => {
    markForMobileNumericKeypad(input);
    input.addEventListener('input', updateHeronTable);
  });
  updateHeronTable();
  scheduleDraftSave();
}

function updateHeronTable() {
  const tbody = document.querySelector('#heronTable tbody');
  if (!tbody) return;
  const rows = tbody.querySelectorAll('tr');
  let totalArea = 0;
  rows.forEach((row, idx) => {
    const noSpan = row.querySelector('.row-no');
    if (noSpan) noSpan.textContent = idx + 1;
    const inputs = row.querySelectorAll('input');
    const a = parseFloat(inputs[0].value);
    const b = parseFloat(inputs[1].value);
    const c = parseFloat(inputs[2].value);
    let areaStr = "";
    if (!isNaN(a) && !isNaN(b) && !isNaN(c) && a > 0 && b > 0 && c > 0) {
      if (a + b > c && b + c > a && c + a > b) {
        const s = (a + b + c) / 2;
        const area = Math.sqrt(s * (s - a) * (s - b) * (s - c));
        areaStr = area.toFixed(3);
        totalArea += area;
      } else {
        areaStr = "Error";
      }
    }
    if (inputs[3]) inputs[3].value = areaStr;
  });
  const totalCell = document.getElementById('heronTotalCell');
  if (totalCell) totalCell.textContent = totalArea > 0 ? totalArea.toFixed(3) : "";
}

function clearHeronTable() {
  const tbody = document.querySelector('#heronTable tbody');
  if(tbody) tbody.innerHTML = '';
  for (let i = 0; i < 5; i++) addHeronRow();
  updateHeronTable();
}

function clearHeron() {
  if (confirm("ヘロン計算のすべてのデータを削除します。よろしいですか？")) {
    clearHeronTable();
    saveDraftInputs();
  }
}

function registerHeron() {
  if (!activeProject) { alert("工事を選択してください"); return; }
  const rows = document.querySelectorAll("#heronTable tbody tr");
  let allLogs = safeParseJSON(localStorage.getItem("heronLogs3"), {});
  let tableRows = [];
  rows.forEach(row => {
    const inputs = row.querySelectorAll('input');
    const a = inputs[0].value;
    const b = inputs[1].value;
    const c = inputs[2].value;
    const area = inputs[3].value;
    if (parseFloat(a) || parseFloat(b) || parseFloat(c) || area) {
      tableRows.push({ a, b, c, area });
    }
  });
  if (tableRows.length > 0) {
    const k = keyOfActive();
    if (!allLogs[k]) allLogs[k] = [];
    let areaTotal = document.getElementById('heronTotalCell').textContent;
    allLogs[k].push({ tableRows, areaTotal, time: new Date().toLocaleString() });
    localStorage.setItem("heronLogs3", JSON.stringify(allLogs));
  }
  updateLogTab();
  clearHeronTable();
  saveDraftInputs();
}

function crossRowText(rows) {
  return rows.map(r => {
    const h = r[0];
    const v = r[1];
    const note = r[2];
    let txt = "";
    if (h && v) {
      txt = `${h}/${v}`;
    } else if (h) {
      txt = `${h}/L`;
    } else if (v) {
      txt = `${v}`;
    } else if (note) {
      // 横・縦が空でも備考がある場合は備考のみ返す
      return note;
    } else {
      return "";
    }
    if (note) txt += `(${note})`;
    return txt;
  }).filter(Boolean).join(" ");
}

function updateLogTab() {
  const prjId = document.getElementById("logProjectSel").value;
  const p = projects.find(x => x.id === prjId);
  const k = p ? projectKey(p) : "";

  const crossLogs = safeParseJSON(localStorage.getItem("crossLogs3"), {});
  const crossEntry = crossLogs[k] || {};
  let logsArr = Array.isArray(crossEntry) ? crossEntry : Object.values(crossEntry);
  const logCrossCard = document.getElementById("logCross").closest(".card");
  if (logsArr.length === 0) {
    logCrossCard.style.display = "none";
    document.getElementById("logCross").innerHTML = "";
  } else {
    logCrossCard.style.display = "";
    const logCross = document.getElementById("logCross");
    logCross.replaceChildren();
    logsArr.forEach(log => {
      const section = document.createElement("div");
      section.className = "section";
      const heading = document.createElement("b");
      heading.textContent = `測点 ${log.point} ${log.dir}${log.isDouble ? " ダブル" : ""}`;
      section.append(heading, " " + crossRowText(log.rowData || []));
      logCross.append(section);
    });
  }

  const longLogs = safeParseJSON(localStorage.getItem("longLogs3"), {});
  let lArr = longLogs[k] || [];
  const logLongCard = document.getElementById("logLong").closest(".card");
  if (lArr.length === 0) {
    logLongCard.style.display = "none";
    document.getElementById("logLong").innerHTML = "";
  } else {
    logLongCard.style.display = "";
    let htmlLong = ``;
    lArr.forEach(log => {
      htmlLong += `<div class="section"><div class="table-wrapper"><table class="survey-table"><tr>
        <th>測点</th><th>BS</th><th>FS</th><th>単距</th><th>追距</th><th>⊿</th><th>GH</th>
        </tr>`;
      log.tableRows.forEach(row => {
        htmlLong += `<tr>
          <td>${row.point || ''}</td>
          <td>${row.bs || ''}</td>
          <td>${row.fs || ''}</td>
          <td>${row.tankyo || ''}</td>
          <td>${row.tsuikyo || ''}</td>
          <td>${row.delta || ''}</td>
          <td>${row.gh || ''}</td>
        </tr>`;
      });
      htmlLong += `</table></div></div>`;
    });
    document.getElementById("logLong").innerHTML = htmlLong;
  }

  const pavementLogs = safeParseJSON(localStorage.getItem("pavementLogs3"), {});
  let pArr = pavementLogs[k] || [];
  const logPavementCard = document.getElementById("logPavement").closest(".card");
  if (pArr.length === 0) {
    logPavementCard.style.display = "none";
    document.getElementById("logPavement").innerHTML = "";
  } else {
    logPavementCard.style.display = "";
    let htmlPave = ``;
    pArr.forEach(log => {
      htmlPave += `<div class="section"><div class="table-wrapper"><table class="survey-table"><tr>
        <th>舗装種類</th><th>測点</th><th>幅員</th><th>単距</th><th>追距</th><th>平均幅員</th><th>面積</th>
        </tr>`;
      log.tableRows.forEach(row => {
        htmlPave += `<tr>
          <td>${row.type}</td>
          <td>${row.point}</td>
          <td>${row.hani}</td>
          <td>${row.tankyo}</td>
          <td>${row.tsuikyo}</td>
          <td>${row.avgHani}</td>
          <td>${row.area}</td>
        </tr>`;
      });
      htmlPave += `<tr>
              <td colspan="6" style="text-align:right;">As計</td>
          <td>${(log.areaMap && log.areaMap['As'] ? parseFloat(log.areaMap['As']).toFixed(2) : '0.00')}</td>
        </tr>`;
      htmlPave += `<tr>
          <td colspan="6" style="text-align:right;">Con計</td>
          <td>${(log.areaMap && log.areaMap['Con'] ? parseFloat(log.areaMap['Con']).toFixed(2) : '0.00')}</td>
        </tr>`;
      htmlPave += `<tr>
          <td colspan="6" style="text-align:right;">OL計</td>
          <td>${(log.areaMap && log.areaMap['OL'] ? parseFloat(log.areaMap['OL']).toFixed(2) : '0.00')}</td>
        </tr>`;
      htmlPave += `<tr>
          <td colspan="6" style="text-align:right;">As+Con計</td>
          <td>${(log.areaMap && log.areaMap['As+Con'] ? parseFloat(log.areaMap['As+Con']).toFixed(2) : '0.00')}</td>
        </tr>`;
      htmlPave += `<tr>
          <td colspan="6" style="text-align:right;">合計</td>
          <td>${log.areaTotal}</td>
        </tr>`;
      htmlPave += `</table></div>日時:${log.time}</div>`;
    });
    document.getElementById("logPavement").innerHTML = htmlPave;
  }

  const curveLogs = safeParseJSON(localStorage.getItem("curveLogs3"), {});
  let cArr = curveLogs[k] || [];
  const logCurveCard = document.getElementById("logCurve").closest(".card");
  if (cArr.length === 0) {
    logCurveCard.style.display = "none";
    document.getElementById("logCurve").innerHTML = "";
  } else {
    logCurveCard.style.display = "";
    renderCurveCards(document.getElementById("logCurve"), cArr, k);
  }

  const heronLogs = safeParseJSON(localStorage.getItem("heronLogs3"), {});
  let hArr = heronLogs[k] || [];
  const logHeronCard = document.getElementById("logHeron")?.closest(".card");
  if (logHeronCard) {
    if (hArr.length === 0) {
      logHeronCard.style.display = "none";
      document.getElementById("logHeron").innerHTML = "";
    } else {
      logHeronCard.style.display = "";
      let htmlHeron = ``;
      hArr.forEach(log => {
        htmlHeron += `<div class="section"><div class="table-wrapper"><table class="survey-table"><tr>
          <th>No</th><th>辺 a</th><th>辺 b</th><th>辺 c</th><th>面積</th>
          </tr>`;
        log.tableRows.forEach((row, i) => {
          htmlHeron += `<tr>
            <td class="text-center">${i + 1}</td>
            <td>${row.a}</td>
            <td>${row.b}</td>
            <td>${row.c}</td>
            <td>${row.area}</td>
          </tr>`;
        });
        htmlHeron += `<tr>
            <td colspan="4" style="text-align:right;">合計</td>
            <td>${log.areaTotal}</td>
          </tr>`;
        htmlHeron += `</table></div>日時:${log.time}</div>`;
      });
      document.getElementById("logHeron").innerHTML = htmlHeron;
    }
  }

  const allMemos = safeParseJSON(localStorage.getItem("memoLogs3"), {});
  let memo = allMemos[k] || "";
  const logMemoCard = document.getElementById("logMemo").closest(".card");
  if (!memo.trim()) {
    logMemoCard.style.display = "none";
    document.getElementById("logMemo").innerHTML = "";
  } else {
    logMemoCard.style.display = "";
    document.getElementById("logMemo").innerHTML = `<div class="section">${memo.replace(/\n/g, "<br>")}</div>`;
  }
}
function clearCategory(cat) {
  const prjId = document.getElementById("logProjectSel").value;
  const p = projects.find(x => x.id === prjId);
  if (!p) return;
  const k = projectKey(p);
  let keyMap = { cross: "crossLogs3", long: "longLogs3", pavement: "pavementLogs3", curve: "curveLogs3", memo: "memoLogs3", heron: "heronLogs3" };
  if (!keyMap[cat]) return;
  if (!confirm("本当にこの工事の「" + { cross: "横断測量", long: "縦断測量", pavement: "舗装計算", curve: "道路曲線計算", memo: "メモ", heron: "ヘロン計算" }[cat] + "」記録を削除しますか？")) return;
  let all = safeParseJSON(localStorage.getItem(keyMap[cat]), {});
  if (all[k]) delete all[k];
  localStorage.setItem(keyMap[cat], JSON.stringify(all));
  updateLogTab();
}
function addProject() {
  const name = document.getElementById('projectName').value.trim();
  if (!name) return alert("工事名を入力してください");
  if (projects.some(x => x.name === name)) return alert("同じ工事名は登録できません");
  const id = Date.now().toString();
  projects.push({ id, name, points: [], pointAutosave: true });
  save();
  activeProject = id;
  localStorage.setItem("activeProject3", activeProject);
  renderProjectSelects();
  loadPointSettings();
  updatePointSelect();
  alert("工事を追加・切替しました");
}
function toggleProjectSearch() {
  const bar = document.getElementById("projectSearchBar");
  const btn = document.querySelector(".btn-search-toggle");
  const input = document.getElementById("projectSearchInput");
  if (bar.classList.contains("is-hidden")) {
    bar.classList.remove("is-hidden");
    if (btn) btn.classList.add("is-active");
    input.value = "";
    input.focus();
  } else {
    bar.classList.add("is-hidden");
    if (btn) btn.classList.remove("is-active");
    input.value = "";
    projectSearchQuery = "";
    renderProjectSelects();
  }
}
function filterProjectSelects(query = "") {
  projectSearchQuery = query;
  const keyword = query.trim().toLowerCase();
  const sbs = document.getElementById("sidebarProjectSel");
  const lgs = document.getElementById("logProjectSel");

  sbs.innerHTML = "";
  lgs.innerHTML = "";

  const filtered = keyword
    ? projects.filter(p => p.name.toLowerCase().includes(keyword))
    : projects;

  if (filtered.length === 0) {
    sbs.add(new Option("該当する工事がありません", ""));
    lgs.add(new Option("該当する工事がありません", ""));
    sbs.disabled = true;
    lgs.disabled = true;
    return;
  }

  sbs.disabled = false;
  lgs.disabled = false;

  filtered.forEach(p => {
    const o1 = new Option(p.name, p.id);
    const o2 = new Option(p.name, p.id);
    if (p.id === activeProject) { o1.selected = true; o2.selected = true; }
    sbs.add(o1);
    lgs.add(o2);
  });

  if (!filtered.some(p => p.id === activeProject)) {
    sbs.value = filtered[0].id;
    lgs.value = filtered[0].id;
    sidebarSwitchProject();
  }
}

function renderProjectSelects() {
  const sbs = document.getElementById("sidebarProjectSel");
  const lgs = document.getElementById("logProjectSel");

  sbs.innerHTML = "";
  lgs.innerHTML = "";
  sbs.disabled = false;
  lgs.disabled = false;

  projects.forEach(p => {
    const o1 = new Option(p.name, p.id);
    const o2 = new Option(p.name, p.id);
    if (p.id === activeProject) { o1.selected = true; o2.selected = true; }
    sbs.add(o1);
    lgs.add(o2);
  });

  let txt = "";
  projects.forEach((p, i) => {
    txt += `・${i + 1}（${p.name}）<br>`;
  });
  const projectList = document.getElementById("prjList");
  if (projectList) projectList.innerHTML = txt;
  loadPointSettings();
  updatePointSelect();
}

function deleteProject() {
  if (!activeProject) return;
  const p = projects.find(x => x.id === activeProject);
  if (!p) return;
  if (!confirm("この工事（" + p.name + "）と記録を完全削除します。よろしいですか？")) return;
  projects = projects.filter(x => x.id !== activeProject);
  save();
  const k = projectKey(p);
  ["crossLogs3", "longLogs3", "pavementLogs3", "curveLogs3", "memoLogs3", "heronLogs3"].forEach(key => {
    let all = safeParseJSON(localStorage.getItem(key), {});
    if (all[k]) delete all[k];
    localStorage.setItem(key, JSON.stringify(all));
  });
  clearDraftForProject(k);
  activeProject = projects[0] ? projects[0].id : null;
  localStorage.setItem("activeProject3", activeProject);
  renderProjectSelects();
  loadPointSettings();
  updatePointSelect();
  updateLogTab();
}
function clearAllProjects() {
  if (!confirm("すべての工事設定および記録を完全削除します。よろしいですか？")) return;
  localStorage.removeItem("projects3");
  localStorage.removeItem("activeProject3");
  ["crossLogs3", "longLogs3", "pavementLogs3", "curveLogs3", "memoLogs3", "todoLogs3", "pointSettings3", "heronLogs3"].forEach(k => localStorage.removeItem(k));
  localStorage.removeItem(DRAFT_STORAGE_KEY);
  projects = [];
  activeProject = null;
  renderProjectSelects();
  loadPointSettings();
  updatePointSelect();
  updateLogTab();
}
function normalizeBackupPayload(payload) {
  if (!payload || typeof payload !== "object") return null;
  if (payload.storage && typeof payload.storage === "object") {
    return payload.storage;
  }
  return payload;
}
function setStorageValue(key, value) {
  if (value === undefined || value === null) return;
  if (typeof value === "string") {
    localStorage.setItem(key, value);
    return;
  }
  localStorage.setItem(key, JSON.stringify(value));
}
function exportBackup() {
  const status = document.getElementById("backupExportStatus");
  try {
    const storageKeys = [
      "projects3",
      "activeProject3",
      "pointSettings3",
      "crossLogs3",
      "longLogs3",
      "pavementLogs3",
      "curveLogs3",
      "memoLogs3",
      "todoLogs3",
      "drawingLogs3",
      "heronLogs3",
      DRAFT_STORAGE_KEY
    ];
    const storage = {};
    storageKeys.forEach((key) => {
      const raw = localStorage.getItem(key);
      if (raw === null) return;
      storage[key] = safeParseJSON(raw, raw);
    });
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      storage
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const a = document.createElement("a");
    a.href = url;
    a.download = `roadtool-backup-${timestamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    if (status) status.textContent = "バックアップを保存しました";
  } catch (error) {
    console.error("Export failed", error);
    if (status) status.textContent = "バックアップの保存に失敗しました";
  }
}
function importBackup() {
  const input = document.getElementById("backupFileInput");
  const status = document.getElementById("backupImportStatus");
  if (!input || !input.files || input.files.length === 0) {
    alert("バックアップファイルを選択してください");
    return;
  }
  const file = input.files[0];
  if (!confirm("バックアップをインポートすると現在のデータを上書きします。よろしいですか？")) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const raw = String(reader.result || "");
      const payload = normalizeBackupPayload(JSON.parse(raw));
      if (!payload) throw new Error("invalid backup");
      const storageKeys = [
        "projects3",
        "activeProject3",
        "pointSettings3",
        "crossLogs3",
        "longLogs3",
        "pavementLogs3",
        "curveLogs3",
        "memoLogs3",
        "todoLogs3",
        "drawingLogs3",
        "heronLogs3",
        DRAFT_STORAGE_KEY
      ];
      storageKeys.forEach((key) => localStorage.removeItem(key));
      storageKeys.forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(payload, key)) {
          setStorageValue(key, payload[key]);
        }
      });
      projects = safeParseJSON(localStorage.getItem("projects3"), []);
      activeProject = localStorage.getItem("activeProject3") || (projects[0] ? projects[0].id : null);
      migratePointSettings();
      renderProjectSelects();
      loadPointSettings();
      updatePointSelect();
      updateLogTab();
      loadDraftInputs();
      loadTodoList();
      draftReady = true;
      if (status) status.textContent = "インポートが完了しました";
      input.value = "";
    } catch (error) {
      console.error("Import failed", error);
      if (status) status.textContent = "インポートに失敗しました。ファイル内容を確認してください。";
    }
  };
  reader.onerror = () => {
    if (status) status.textContent = "ファイルの読み込みに失敗しました。";
  };
  reader.readAsText(file);
}
function getTodoStore() {
  return safeParseJSON(localStorage.getItem("todoLogs3"), {});
}
function saveTodoStore(store) {
  localStorage.setItem("todoLogs3", JSON.stringify(store));
}
function getActiveTodoItems() {
  const k = keyOfActive();
  const allTodos = getTodoStore();
  if (!Array.isArray(allTodos[k])) allTodos[k] = [];
  return { allTodos, key: k, items: allTodos[k] };
}
function renderTodoList(items) {
  const list = document.getElementById("todoList");
  const empty = document.getElementById("todoEmpty");
  if (!list || !empty) return;
  list.innerHTML = "";
  if (!Array.isArray(items) || items.length === 0) {
    empty.classList.remove("is-hidden");
    return;
  }
  empty.classList.add("is-hidden");
  items.forEach((item, index) => {
    const li = document.createElement("li");
    li.className = `todo-item${item.done ? " is-done" : ""}`;
    li.innerHTML = `
      <input type="checkbox" ${item.done ? "checked" : ""} onchange="toggleTodoItem(${index})">
      <span class="todo-item-label"></span>
      <button class="todo-delete-btn" onclick="deleteTodoItem(${index})">削除</button>
    `;
    li.querySelector(".todo-item-label").textContent = item.text || "";
    list.appendChild(li);
  });
}
function loadTodoList() {
  if (!activeProject) {
    renderTodoList([]);
    return;
  }
  const { items } = getActiveTodoItems();
  renderTodoList(items);
}
function addTodoItem() {
  if (!activeProject) { alert("工事を選択してください"); return; }
  const input = document.getElementById("todoInput");
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  const { allTodos, key, items } = getActiveTodoItems();
  items.unshift({ text, done: false, createdAt: Date.now() });
  allTodos[key] = items;
  saveTodoStore(allTodos);
  input.value = "";
  renderTodoList(items);
  scheduleDraftSave();
}
function toggleTodoItem(index) {
  if (!activeProject) return;
  const { allTodos, key, items } = getActiveTodoItems();
  if (!items[index]) return;
  items[index].done = !items[index].done;
  allTodos[key] = items;
  saveTodoStore(allTodos);
  renderTodoList(items);
}
function deleteTodoItem(index) {
  if (!activeProject) return;
  const { allTodos, key, items } = getActiveTodoItems();
  if (!items[index]) return;
  items.splice(index, 1);
  allTodos[key] = items;
  saveTodoStore(allTodos);
  renderTodoList(items);
}
function clearCompletedTodos() {
  if (!activeProject) { alert("工事を選択してください"); return; }
  const { allTodos, key, items } = getActiveTodoItems();
  const filtered = items.filter((item) => !item.done);
  allTodos[key] = filtered;
  saveTodoStore(allTodos);
  renderTodoList(filtered);
}

function setMemoFieldValue(value) {
  const memo = document.getElementById("memoText");
  const quickMemo = document.getElementById("quickMemoText");
  if (memo && memo.value !== value) memo.value = value;
  if (quickMemo && quickMemo.value !== value) quickMemo.value = value;
}
const tabletMemo = matchMedia("(min-width:744px) and (min-height:600px)");
function toggleQuickMemo(forceOpen) {
  const panel = document.getElementById("quickMemoPanel");
  const fab = document.getElementById("quickMemoFab");
  if (!panel || !fab) return;
  const shouldOpen = typeof forceOpen === "boolean" ? forceOpen : !panel.classList.contains("is-open");
  panel.classList.toggle("is-open", shouldOpen);
  fab.classList.toggle("is-active", shouldOpen);
  panel.setAttribute("aria-hidden", shouldOpen ? "false" : "true");
  fab.setAttribute("aria-expanded", shouldOpen ? "true" : "false");
  document.body.classList.toggle("memo-open",shouldOpen);
  if (fieldPad.active()) requestAnimationFrame(fieldPad.reveal);
  if (shouldOpen && !tabletMemo.matches) {
    document.getElementById("quickMemoText")?.focus();
  }
}
function initializeQuickMemo() {
  const quickMemo = document.getElementById("quickMemoText");
  if (!quickMemo) return;
  quickMemo.addEventListener("input", () => {
    setMemoFieldValue(quickMemo.value);
    scheduleDraftSave();
  });
  setMemoFieldValue(document.getElementById("memoText")?.value || "");
}
function saveQuickMemo() {
  saveMemo();
  setMemoFieldValue(document.getElementById("memoText")?.value || "");
}
function clearQuickMemo() {
  setMemoFieldValue("");
  const saved = document.getElementById("memoSaved");
  if (saved) saved.textContent = "";
  scheduleDraftSave();
}
function saveMemo() {
  if (!activeProject) { alert("工事を選択してください"); return; }
  const memo = document.getElementById("memoText").value.trim();
  if (!memo) return;

  let allMemos = safeParseJSON(localStorage.getItem("memoLogs3"), {});
  const k = keyOfActive();
  if (allMemos[k]) allMemos[k] += "\n" + memo; else allMemos[k] = memo;
  localStorage.setItem("memoLogs3", JSON.stringify(allMemos));
  document.getElementById("memoText").value = "";
  document.getElementById("memoSaved").textContent = "保存しました";
  updateLogTab();
  saveDraftInputs();
}
function loadMemo() {
  document.getElementById("memoSaved").textContent = "";
  const draft = getDraftStore()[draftKey()];
  if (draft && typeof draft.memo === "string") {
    setMemoFieldValue(draft.memo);
  }
}
document.addEventListener("input", (event) => {
  if (event.target.closest("#project, #point-tab, #cross, #long, #pavement, #curve, #vcurve, #todo-tab, #memo")) {
    scheduleDraftSave();
  }
});

document.addEventListener("change", (event) => {
  if (event.target && event.target.name === "pointMode") {
    setPointMode(event.target.value);
  }
});
document.addEventListener("click", (event) => {
  const panel = document.getElementById("quickMemoPanel");
  const fab = document.getElementById("quickMemoFab");
  if (!panel || !fab || !panel.classList.contains("is-open")) return;
  if (panel.contains(event.target) || fab.contains(event.target)) return;
  if (!tabletMemo.matches) toggleQuickMemo(false);
});
const compactTables = matchMedia("(max-width: 768px)");
function sizePavementTotals() {
  document.querySelectorAll("#pavementTable tfoot tr").forEach(row => {
    row.cells[0].colSpan = compactTables.matches ? 2 : 6;
    row.cells[1].colSpan = compactTables.matches ? 2 : 1;
  });
}
compactTables.addEventListener("change", sizePavementTotals);
sizePavementTotals();

document.querySelectorAll(".column-tabs").forEach(group => {
  const buttons = group.querySelectorAll("button");
  buttons.forEach((button, index) => button.addEventListener("click", () => {
    const table = document.getElementById(button.getAttribute("aria-controls"));
    table.classList.toggle("show-results", index === 1);
    buttons.forEach(b => b.setAttribute("aria-pressed", String(b === button)));
  }));
});

window.onload = () => {
  initTabPreferences();
  renderProjectSelects();
  initializeCrossTable();
  clearLongTable();
  clearPavementTable();
  clearHeronTable();
  setupAutoAppendRow("#pointTable", addPointRow);
  document.querySelector("#pointTable tbody").addEventListener("input", savePointSettings);
  setupAutoAppendRow("#crossTable", addCrossRow);
  setupAutoAppendRow("#longTable", addLongRow);
  setupAutoAppendRow("#pavementTable", addPavementRow);
  setupAutoAppendRow("#heronTable", addHeronRow);
  updateLogTab();
  initCrossDirectionControls();
  roadNav.start();
  loadDraftInputs();
  loadTodoList();
  initializeQuickMemo();
  initializeMobileNumericKeypad();
  vm_initDB().then(() => {
    vm_checkAndRenderIfPointChanged();
    setInterval(vm_checkAndRenderIfPointChanged, 1000); // 測点切り替え検知用
  }).catch(e => console.error("VoiceMemo DB init error:", e));
  draftReady = true;
};
// --- 図形タブ（簡易お絵描き＋数字/テキスト） --- //
let drawMode = "line";
let drawing = false;
let startX, startY;
let canvas, ctx;
let drawObjects = [];
let freehandPoints = [];
let scale = 100; // pixels per meter
let currentX = null, currentY = null;
let savedDrawings = safeParseJSON(localStorage.getItem("drawingLogs3"), {});
let inputsInitialized = false;
let redoStack = [];

function setDrawMode(mode) {
  drawMode = mode;
  drawing = false;
  document.querySelectorAll('.draw-mode-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  }); const labels = { line: '線', text: 'テキスト', number: '数字', freehand: 'フリーハンド' };
  document.getElementById("drawModeLabel").textContent = `モード: ${labels[mode] || mode}`;
  const controls = document.querySelector('.draw-controls');
  if (controls) controls.style.display = (mode === 'line') ? 'flex' : 'none';
  console.log('drawMode set to', drawMode);
}
function getCanvasCtx() {
  if (!canvas) {
    canvas = document.getElementById("drawingCanvas");
    ctx = canvas.getContext("2d");
  }
}
function clearCanvas() {
  getCanvasCtx();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}
function clearDrawing() {
  drawObjects = [];
  clearCanvas();
  currentX = null;
  currentY = null;
  redoStack = [];
}
function undoDrawing() {
  if (drawObjects.length === 0) return;
  const obj = drawObjects.pop();
  redoStack.push(obj);
  redraw();
}
function redoDrawing() {
  if (redoStack.length === 0) return;
  const obj = redoStack.pop();
  drawObjects.push(obj);
  redraw();
}
function drawMarker(x, y) {
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#ff4444';
  ctx.fill();
}
function redraw() {
  clearCanvas();
  drawObjects.forEach(obj => {
    if (obj.type === 'line') {
      ctx.beginPath();
      ctx.moveTo(obj.x1, obj.y1);
      ctx.lineTo(obj.x2, obj.y2);
      ctx.strokeStyle = "#1c1c1c"; ctx.lineWidth = 2;
      ctx.stroke();
      drawMarker(obj.x1, obj.y1);
      drawMarker(obj.x2, obj.y2);
      drawMarker((obj.x1 + obj.x2) / 2, (obj.y1 + obj.y2) / 2);
    } else if (obj.type === 'text') {
      ctx.font = "20px sans-serif";
      ctx.fillStyle = "#ca6b00";
      ctx.fillText(obj.text, obj.x, obj.y);
    } else if (obj.type === 'freehand') {
      if (obj.points.length > 1) {
        ctx.beginPath();
        ctx.moveTo(obj.points[0].x, obj.points[0].y);
        for (let i = 1; i < obj.points.length; i++) {
          ctx.lineTo(obj.points[i].x, obj.points[i].y);
        }
        ctx.strokeStyle = "#1c1c1c";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  });
}
function ensureCurrentPoint() {
  getCanvasCtx();
  if (currentX === null || currentY === null) {
    currentX = canvas.width / 2;
    currentY = canvas.height / 2;
  }
}
function addRelativeLine() {
  ensureCurrentPoint();
  const dxRaw = document.getElementById('inputDX').value;
  const dyRaw = document.getElementById('inputDY').value;
  const dx = parseFloat(dxRaw);
  const dy = parseFloat(dyRaw);
  if (isNaN(dx) && isNaN(dy)) {
    alert('xまたはyを入力してください');
    return;
  }
  const x1 = currentX;
  const y1 = currentY;
  const x2 = x1 + (isNaN(dx) ? 0 : dx) * scale;
  const y2 = y1 - (isNaN(dy) ? 0 : dy) * scale;
  drawObjects.push({ type: 'line', x1, y1, x2, y2 });
  redoStack = [];
  currentX = x2;
  currentY = y2;
  document.getElementById('inputDX').value = '';
  document.getElementById('inputDY').value = '';
  redraw();
}

function addAxisLine(axis, val) {
  if (isNaN(val)) return;
  ensureCurrentPoint();
  const x1 = currentX;
  const y1 = currentY;
  const dx = axis === 'x' ? val * scale : 0;
  const dy = axis === 'y' ? val * scale : 0;
  const x2 = x1 + dx;
  const y2 = y1 - dy;
  drawObjects.push({ type: 'line', x1, y1, x2, y2 });
  redoStack = [];
  currentX = x2;
  currentY = y2;
  redraw();
}
function distToSegment(px, py, x1, y1, x2, y2) {
  const A = px - x1, B = py - y1, C = x2 - x1, D = y2 - y1;
  const dot = A * C + B * D;
  const lenSq = C * C + D * D;
  let param = lenSq ? dot / lenSq : -1;
  let xx, yy;
  if (param < 0) { xx = x1; yy = y1; }
  else if (param > 1) { xx = x2; yy = y2; }
  else { xx = x1 + param * C; yy = y1 + param * D; }
  const dx = px - xx, dy = py - yy;
  return Math.sqrt(dx * dx + dy * dy);
}
function findObjectAt(x, y) {
  getCanvasCtx();
  for (let i = drawObjects.length - 1; i >= 0; i--) {
    const obj = drawObjects[i];
    if (obj.type === 'line') {
      const handles = [
        { x: obj.x1, y: obj.y1 },
        { x: obj.x2, y: obj.y2 },
        { x: (obj.x1 + obj.x2) / 2, y: (obj.y1 + obj.y2) / 2 }
      ];
      for (const h of handles) {
        if (Math.hypot(x - h.x, y - h.y) <= 8) return obj;
      }
      if (distToSegment(x, y, obj.x1, obj.y1, obj.x2, obj.y2) <= 6) return obj;
    } else if (obj.type === 'text') {
      ctx.font = "20px sans-serif";
      const w = ctx.measureText(obj.text).width;
      const h = 20;
      if (x >= obj.x && x <= obj.x + w && y <= obj.y && y >= obj.y - h) return obj;
    } else if (obj.type === 'freehand') {
      for (let j = 0; j < obj.points.length - 1; j++) {
        const p1 = obj.points[j], p2 = obj.points[j + 1];
        if (distToSegment(x, y, p1.x, p1.y, p2.x, p2.y) <= 6) return obj;
      }
    }
  }
  return null;
}
function saveDrawing() {
  getCanvasCtx();
  if (!activeProject) { alert("工事を選択してください"); return; }
  const k = keyOfActive();
  // PNG形式で保存
  let img = canvas.toDataURL("image/png");
  if (!savedDrawings[k]) savedDrawings[k] = [];
  savedDrawings[k].push({ img, time: new Date().toLocaleString() });
  localStorage.setItem("drawingLogs3", JSON.stringify(savedDrawings));
  showDrawingLog();
  clearDrawing();
  alert("記録しました");
}
function showDrawingLog() {
  if (!activeProject) return;
  const k = keyOfActive();
  let arr = savedDrawings[k] || [];
  let html = `<h3>図形記録</h3>`;
  arr.forEach(obj => {
    html += `<div style="margin-bottom:8px;"><img src="${obj.img}" style="width:120px;border:1px solid #999;"><br><small>${obj.time}</small></div>`;
  });
  document.getElementById("drawingLog").innerHTML = html;
}

// --- キャンバス描画イベント処理 ---
function setupDrawingCanvas() {
  getCanvasCtx();
  if (!inputsInitialized) {
    const dxEl = document.getElementById('inputDX');
    const dyEl = document.getElementById('inputDY');
    const handleX = e => { if (e.type === 'keydown' && e.key !== 'Enter') return; addAxisLine('x', parseFloat(dxEl.value)); dxEl.value = ''; };
    const handleY = e => { if (e.type === 'keydown' && e.key !== 'Enter') return; addAxisLine('y', parseFloat(dyEl.value)); dyEl.value = ''; };
    dxEl.addEventListener('keydown', handleX);
    dyEl.addEventListener('keydown', handleY);
    inputsInitialized = true;
  }
  const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  function xy(e) {
    const rect = canvas.getBoundingClientRect();

    const point=e.touches ? (e.touches[0] || e.changedTouches[0]) : e;
    return {
      x:(point.clientX-rect.left)*canvas.width/rect.width,
      y:(point.clientY-rect.top)*canvas.height/rect.height
    };
  }
  canvas.onmousedown = function (e) {
    let pos = xy(e);
    if (drawMode === 'freehand') {
      drawing = true;
      freehandPoints = [{ x: pos.x, y: pos.y }];
      console.log('freehand start', freehandPoints[0]);
    }
  };
  canvas.onmousemove = function (e) {
    let pos = xy(e);
    if (drawMode === 'freehand' && drawing) {
      freehandPoints.push({ x: pos.x, y: pos.y });
      console.log('freehand move', freehandPoints.length);
      redraw();
      ctx.beginPath();
      ctx.moveTo(freehandPoints[0].x, freehandPoints[0].y);
      for (let i = 1; i < freehandPoints.length; i++) {
        ctx.lineTo(freehandPoints[i].x, freehandPoints[i].y);
      }
      ctx.strokeStyle = "#1c1c1c"; ctx.lineWidth = 2;
      ctx.stroke();
    }
  };
  canvas.onmouseup = function (e) {
    let pos = xy(e);
    if (drawMode === 'freehand' && drawing) {
      freehandPoints.push({ x: pos.x, y: pos.y });
      console.log('freehand end', freehandPoints.length);
      drawObjects.push({ type: 'freehand', points: freehandPoints.slice() });
      redoStack = [];
      currentX = pos.x;
      currentY = pos.y;
      drawing = false;
      freehandPoints = [];
      redraw();
    }
  };
  canvas.onmouseleave = function () {
    if (drawing) {
      if (drawMode === 'freehand' && freehandPoints.length > 1) {
        drawObjects.push({ type: 'freehand', points: freehandPoints.slice() });
        redoStack = [];
        currentX = freehandPoints[freehandPoints.length - 1].x;
        currentY = freehandPoints[freehandPoints.length - 1].y;
        console.log('freehand cancel', freehandPoints.length);
      }
      drawing = false;
      freehandPoints = [];
      redraw();
    }
  };
  canvas.ontouchstart = function (e) {
    let pos = xy(e);
    if (drawMode === 'freehand') {
      drawing = true;
      freehandPoints = [{ x: pos.x, y: pos.y }];
      console.log('freehand start', freehandPoints[0]);
    }
    e.preventDefault();
  };
  canvas.ontouchmove = function (e) {
    let pos = xy(e);
    if (drawMode === 'freehand' && drawing) {
      freehandPoints.push({ x: pos.x, y: pos.y });
      console.log('freehand move', freehandPoints.length);
      redraw();
      ctx.beginPath();
      ctx.moveTo(freehandPoints[0].x, freehandPoints[0].y);
      for (let i = 1; i < freehandPoints.length; i++) {
        ctx.lineTo(freehandPoints[i].x, freehandPoints[i].y);
      }
      ctx.strokeStyle = "#1c1c1c"; ctx.lineWidth = 2;
      ctx.stroke();
    }
    e.preventDefault();
  };
  canvas.ontouchend = function (e) {
    let pos = xy(e);
    if (drawMode === 'freehand' && drawing) {
      freehandPoints.push({ x: pos.x, y: pos.y });
      console.log('freehand end', freehandPoints.length);
      drawObjects.push({ type: 'freehand', points: freehandPoints.slice() });
      redoStack = [];
      currentX = pos.x;
      currentY = pos.y;
      drawing = false;
      freehandPoints = [];
      redraw();
    } else if (drawMode === 'text' || drawMode === 'number') {
      let txt = prompt('入力してください（最大8文字）');
      if (txt) {
        txt = txt.substring(0, 8);
        drawObjects.push({ type: 'text', x: pos.x, y: pos.y, text: txt });
        redoStack = [];
        redraw();
      }
    } else if (drawMode === 'line') {
      let snapped = false;
      const obj = findObjectAt(pos.x, pos.y);
      if (obj && obj.type === 'line') {
        const handles = [
          { x: obj.x1, y: obj.y1 },
          { x: obj.x2, y: obj.y2 },
          { x: (obj.x1 + obj.x2) / 2, y: (obj.y1 + obj.y2) / 2 }
        ];
        let nearest = null;
        let minDist = Infinity;
        for (const h of handles) {
          const d = Math.hypot(pos.x - h.x, pos.y - h.y);
          if (d < minDist) {
            minDist = d;
            nearest = h;
          }
        }
        if (minDist <= 8) {
          currentX = nearest.x;
          currentY = nearest.y;
          snapped = true;
        }
      }
      if (!snapped) {
        currentX = pos.x;
        currentY = pos.y;
      }
      redraw();
    }
    e.preventDefault();
  };
  if (!isTouchDevice) {
    canvas.onclick = function (e) {
      if (drawing) return;
      let pos = xy(e);
      if (drawMode === 'line') {
        let snapped = false;
        const obj = findObjectAt(pos.x, pos.y);
        if (obj && obj.type === 'line') {
          const handles = [
            { x: obj.x1, y: obj.y1 },
            { x: obj.x2, y: obj.y2 },
            { x: (obj.x1 + obj.x2) / 2, y: (obj.y1 + obj.y2) / 2 }
          ];
          let nearest = null;
          let minDist = Infinity;
          for (const h of handles) {
            const d = Math.hypot(pos.x - h.x, pos.y - h.y);
            if (d < minDist) {
              minDist = d;
              nearest = h;
            }
          }
          if (minDist <= 8) {
            currentX = nearest.x;
            currentY = nearest.y;
            snapped = true;
          }
        }
        if (!snapped) {
          currentX = pos.x;
          currentY = pos.y;
        }
        redraw();
      } else if (drawMode === 'text' || drawMode === 'number') {
        let txt = prompt("入力してください（最大8文字）");
        if (!txt) return;
        txt = txt.substring(0, 8);
        drawObjects.push({ type: 'text', x: pos.x, y: pos.y, text: txt });
        redoStack = [];
        redraw();
      }
    };
  } else {
    canvas.onclick = null;
  }
}
let curveResultObj = null; // グローバル変数

function dmsToDecimal(dms) {
  const deg = Math.floor(dms / 10000);
  const min = Math.floor((dms % 10000) / 100);
  const sec = dms % 100;
  return deg + min / 60 + sec / 3600;
}
function decimalToDMS(deg) {
  const d = Math.floor(deg);
  const mFloat = (deg - d) * 60;
  const m = Math.floor(mFloat);
  let s = Math.round((mFloat - m) * 60);
  let mm = m, dd = d;
  if (s === 60) { s = 0; mm += 1; }
  if (mm === 60) { mm = 0; dd += 1; }
  return `${dd}°${mm}′${s}″`;
}

const curveBasisInput = document.getElementById("curveBasis");
function resetCurveResult() {
  curveResultObj = null;
  document.getElementById("curveResult").replaceChildren();
  const isTL = curveBasisInput.value === "tl";
  document.getElementById("curveLengthLabel").textContent = isTL ? "TL（接線長）m" : "R（半径）m";
  document.getElementById("r").placeholder = isTL ? "接線長 m" : "半径 m";
}
curveBasisInput.onchange = () => {
  document.getElementById("r").value = "";
  resetCurveResult();
  scheduleDraftSave();
};
document.querySelector("#curve .form-stack").addEventListener("input", resetCurveResult);

function curveGeometry(iaInput, length, fromTL) {
  const dms = Number(iaInput);
  if (!/^\d+$/.test(iaInput) || dms <= 0 || dms >= 1800000 ||
      dms % 100 >= 60 || Math.floor(dms / 100) % 100 >= 60 || !(length > 0) || !Number.isFinite(length)) {
    return null;
  }
  const iaDecimal = dmsToDecimal(dms);
  const iaRadHalf = (iaDecimal * Math.PI / 180) / 2;
  const r = fromTL ? length / Math.tan(iaRadHalf) : length;

  const mc1Decimal = (180 - iaDecimal) / 2;
  const mc2Decimal = 360 - mc1Decimal;
  const mc1DMS = decimalToDMS(mc1Decimal);                       // MC1
  const mc2DMS = decimalToDMS(mc2Decimal);                       // MC2

  const buildCurveRow = (radius, label) => {
    if (!radius || radius <= 0 || isNaN(radius)) {
      return {
        label,
        r: radius,
        tl: "—",
        sl: "—",
        cl: "—",
        cl2: "—",
        mc1: mc1DMS,
        mc2: mc2DMS
      };
    }
    const tl = radius * Math.tan(iaRadHalf);                                      // 接線長 TL
    const sl = radius * (1 / Math.cos(iaRadHalf) - 1);                            // SL（GAS式。弦長ではない）
    const cl = radius * (iaDecimal * Math.PI / 180);                              // 曲線長 CL
    const clHalf = cl / 2;
    return {
      label,
      r: fromTL ? radius.toFixed(3) : radius,
      tl: tl.toFixed(3),
      sl: sl.toFixed(3),
      cl: cl.toFixed(3),
      cl2: clHalf.toFixed(3),
      mc1: mc1DMS,
      mc2: mc2DMS
    };
  };

  if (!Number.isFinite(r) || !Number.isFinite(r * Math.tan(iaRadHalf))) return null;
  return {r, buildCurveRow, iaDecimal, fromTL};
}

function calculateCurve() {
  const ipNo = document.getElementById("ipno").value.trim();
  const iaInput = document.getElementById("ia").value;
  resetCurveResult();
  const length = Number(document.getElementById("r").value);
  const result = curveGeometry(iaInput, length, curveBasisInput.value === "tl");
  if (!result) {
    document.getElementById("curveResult").textContent = "IAは0°超180°未満、分・秒は0～59、長さは正の値を入力してください。";
    return;
  }
  const {r, buildCurveRow, iaDecimal, fromTL} = result;
  const baseRow = buildCurveRow(r, "R");
  const minusRow = buildCurveRow(r - 5, "R-5");
  const plusRow = buildCurveRow(r + 5, "R+5");
  const rowCandidates = [minusRow, baseRow, plusRow].filter((row) => row.tl !== "—");

  const iaStr = decimalToDMS(iaDecimal);

  curveResultObj = {
    projectId: activeProject,
    ipNo: ipNo ? ipNo : "",
    iaStr,
    candidates: rowCandidates
  };
  // 結果表示
  document.getElementById("curveResult").innerHTML = `
    <div class="curve-result-summary table-wrapper">
      <table class="survey-table curve-result-table curve-result-table-summary">
        <tr><th>IP No</th><td id="resultIpNo"></td></tr>
        <tr><th>IA</th><td>${curveResultObj.iaStr}</td></tr>
      </table>
    </div>
    <div class="table-wrapper curve-result-table-wrapper">
      <table class="survey-table curve-result-table log-curve-table">
        <tr><th>登録</th><th>R</th><th>TL</th><th>SL</th><th>CL</th><th>CL/2</th><th>MC1</th><th>MC2</th></tr>
        <tr>
            <td><input type="radio" name="curveRow" value="${minusRow.label}" ${minusRow.tl === "—" ? "disabled" : ""}></td>
          <td>${minusRow.label} (${minusRow.r})</td>
          <td>${minusRow.tl}</td>
          <td>${minusRow.sl}</td>
          <td>${minusRow.cl}</td>
          <td>${minusRow.cl2}</td>
          <td>${minusRow.mc1}</td>
          <td>${minusRow.mc2}</td>
        </tr>
        <tr>
          <td><input type="radio" name="curveRow" value="${baseRow.label}" checked></td>
          <td>${baseRow.label} (${baseRow.r})</td>
          <td>${baseRow.tl}</td>
          <td>${baseRow.sl}</td>
          <td>${baseRow.cl}</td>
          <td>${baseRow.cl2}</td>
          <td>${baseRow.mc1}</td>
          <td>${baseRow.mc2}</td>
        </tr>
        <tr>
          <td><input type="radio" name="curveRow" value="${plusRow.label}" ${plusRow.tl === "—" ? "disabled" : ""}></td>
          <td>${plusRow.label} (${plusRow.r})</td>
          <td>${plusRow.tl}</td>
          <td>${plusRow.sl}</td>
          <td>${plusRow.cl}</td>
          <td>${plusRow.cl2}</td>
          <td>${plusRow.mc1}</td>
          <td>${plusRow.mc2}</td>
        </tr>
      </table>
    </div>`;
  document.getElementById("resultIpNo").textContent = ipNo;
  if (fromTL) {
    const table = document.querySelector("#curveResult .log-curve-table");
    table.rows[3].remove();
    table.rows[1].remove();
    table.classList.add("tl-only");
  }
  addCurveCopies();
}
function registerCurve() {
  if (!curveResultObj) { alert("まず「計算する」を押してください"); return; }
  if (!activeProject) { alert("工事を選択してください"); return; }
  if (curveResultObj.projectId !== activeProject) return alert("工事が変わりました。再計算してください。");
  const selectedLabel = document.querySelector('input[name="curveRow"]:checked')?.value;
  const selectedResult = curveResultObj.candidates.find((row) => row.label === selectedLabel);
  if (!selectedResult) { alert("登録するRを選択してください"); return; }
  let allLogs = safeParseJSON(localStorage.getItem("curveLogs3"), {});
  const k = keyOfActive();
  if (!allLogs[k]) allLogs[k] = [];
  allLogs[k].push({
    basis: curveBasisInput.value,
    ipNo: curveResultObj.ipNo,
    iaStr: curveResultObj.iaStr,
    r: selectedResult.r,
    tl: selectedResult.tl,
    sl: selectedResult.sl,
    cl: selectedResult.cl,
    cl2: selectedResult.cl2,
    mc1: selectedResult.mc1 || selectedResult.mc,
    mc2: selectedResult.mc2,
    time: new Date().toLocaleString()
  });
  localStorage.setItem("curveLogs3", JSON.stringify(allLogs));
  const info=document.getElementById("pointCurveInfo");
  if (!info.classList.contains("is-hidden")) renderCurveCards(info,registeredCurves());
  splitCalc.refresh();
  panes.curvesChanged();
  curveResultObj = null;
  document.getElementById('curveResult').textContent =
    "登録しました。 MC1 "+selectedResult.mc1+"　MC2 "+selectedResult.mc2;
  document.getElementById('ipno').value = "";
  document.getElementById('ia').value = "";
  document.getElementById('r').value = "";
  updateLogTab();
  saveDraftInputs();
}

// --- 電卓機能 --- //
const formula = document.getElementById('calcDisplay');
const answer = document.getElementById('calcResult');
const calcNotice = document.getElementById('calcMsg');
let lastAnswer = null;
function resetResult() {
  answer.textContent = '';
  calcNotice.textContent = '';
}
formula.addEventListener('input', resetResult);
formula.addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === '=') {
    event.preventDefault();
    evaluateCalc();
  }
});
function moveCalc(step) {
  const pos = Math.max(0, formula.selectionStart + step);
  formula.focus({preventScroll:true});
  formula.setSelectionRange(pos,pos);
  resetResult();
}
function appendCalc(v) {
  if (answer.textContent && formula.selectionStart === formula.value.length) {
    formula.value = ['+','-','*','/'].includes(v) ? lastAnswer : '';
  }
  resetResult();
  formula.focus({preventScroll:true});
  formula.setRangeText(({'*':'×','/':'÷','-':'−'})[v] || v,formula.selectionStart,formula.selectionEnd,'end');
  if (formula.selectionEnd === formula.value.length) formula.scrollTop = formula.scrollHeight;
}
function clearCalc() {
  formula.value = '';
  resetResult();
}
function backspaceCalc() {
  const end = formula.selectionEnd;
  const start = formula.selectionStart;
  const token = formula.value.slice(0,start).match(/(?:sin\(|cos\(|tan\(|√\(|Ans|.)$/u);
  formula.focus({preventScroll:true});
  formula.setRangeText('',start === end && token ? start-token[0].length : start,end,'end');
  resetResult();
}
function evaluateCalc() {
  resetResult();
  try {
    const expr = formula.value.replaceAll('×','*').replaceAll('÷','/').replaceAll('−','-');
    const result = new CalcParser(expr).parse();
    if (!Number.isFinite(result)) throw Error('range');
    const resolved = expr.replaceAll('Ans', '('+lastAnswer+')');
    lastAnswer = String(Number(result.toPrecision(15)));
    splitCalc.remember(resolved,lastAnswer);
    answer.textContent = '= ' + lastAnswer;
    answer.classList.toggle('long-answer',lastAnswer.length>10);
    formula.setSelectionRange(formula.value.length,formula.value.length);
    return result;
  } catch (error) {
    calcNotice.textContent = error.message==='range' ? '計算範囲または定義域を確認してください' : '算式を確認してください';
    return null;
  }
}

function copyCalc() {
  const text = answer.textContent ? lastAnswer : formula.value;
  const msg = document.getElementById('calcMsg');
  if (!text) { msg.textContent = 'コピー対象がありません'; return; }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => { msg.textContent = "コピーしました"; }).catch(() => {
      msg.textContent = 'コピーできませんでした';
    });
  } else {
    const input = document.createElement('input');
    input.value = text;
    document.body.appendChild(input);
    input.select();
    try {
      document.execCommand('copy');
    } catch (e) {
      msg.textContent = 'コピーできませんでした';
    }
    document.body.removeChild(input);
  }
}

class CalcParser {
  constructor(str) {
    this.str = str;
    this.pos = 0;
  }
  peek() {
    return this.str[this.pos];
  }
  skip() {
    while (this.pos < this.str.length && /\s/.test(this.str[this.pos])) this.pos++;
  }
  parse() {
    const val = this.parseExpression();
    this.skip();
    if (this.pos !== this.str.length) throw new Error('invalid');
    return val;
  }
  parseExpression() {
    let val = this.parseTerm();
    while (true) {
      this.skip();
      const ch = this.peek();
      if (ch === '+' || ch === '-') {
        this.pos++;
        const right = this.parseTerm();
        val = ch === '+' ? val + right : val - right;
      } else break;
    }
    return val;
  }
  parseTerm() {
    let val = this.parseFactor();
    while (true) {
      this.skip();
      const ch = this.peek();
      if (ch === '*' || ch === '/' || ch === '%') {
        this.pos++;
        const right = this.parseFactor();
        if (ch === '*') val = val * right;
        else if (ch === '/') val = val / right;
        else val = val % right;
      } else break;
    }
    return val;
  }
  parseFactor() {
    this.skip();
    let ch = this.peek();
    if (ch === '+' || ch === '-') {
      this.pos++;
      const val = this.parseFactor();
      return ch === '-' ? -val : val;
    }
    if (ch === 'π') { this.pos++; return Math.PI; }
    if (this.str.startsWith('Ans',this.pos)) {
      if (lastAnswer === null) throw Error('answer');
      this.pos += 3;
      return Number(lastAnswer);
    }
    const fn = /^(sin|cos|tan|√)\(/.exec(this.str.slice(this.pos));
    if (fn) {
      this.pos += fn[1].length;
      const x = this.parseFactor();
      if (fn[1] === '√') {
        if (x < 0) throw Error('range');
        return Math.sqrt(x);
      }
      const degrees = x % 360;
      if (fn[1] === 'tan' && Math.abs(degrees % 180) === 90) throw Error('range');
      if (fn[1] === 'cos' ? Math.abs(degrees % 180) === 90 : degrees % 180 === 0) return 0;
      return Math[fn[1]](degrees * Math.PI / 180);
    }
    if (ch === '(') {
      this.pos++;
      const val = this.parseExpression();
      this.skip();
      if (this.peek() !== ')') throw new Error('missing )');
      this.pos++;
      return val;
    }
    return this.parseNumber();
  }
  parseNumber() {
    this.skip();
    const token = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(this.str.slice(this.pos));
    if (!token) throw Error('number');
    this.pos += token[0].length;
    return Number(token[0]);
  }
}

// --- ボイスメモ機能 (IndexedDB & MediaRecorder) --- //
let vm_db = null;
let vm_session = null;
let vm_saveQueue = Promise.resolve();
let vm_lastUpdatePointKey = null;

async function vm_initDB() {
  return new Promise((resolve, reject) => {
    // 既存のDB仕様と構造が異なるためバージョンを2にアップ
    const request = indexedDB.open("VoiceMemoDB", 2);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (db.objectStoreNames.contains("audios")) {
        db.deleteObjectStore("audios");
      }
      const store = db.createObjectStore("audios", { keyPath: "id", autoIncrement: true });
      store.createIndex("pointId", "pointId", { unique: false });
      store.createIndex("date", "date", { unique: false });
    };
    request.onsuccess = (e) => {
      vm_db = e.target.result;
      vm_updateCapacityDisplay();
      resolve(vm_db);
    };
    request.onerror = (e) => reject(e);
  });
}

async function vm_getAllAudios() {
  if (!vm_db) await vm_initDB();
  return new Promise((resolve, reject) => {
    const transaction = vm_db.transaction(["audios"], "readonly");
    const store = transaction.objectStore("audios");
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = (e) => reject(e);
  });
}

async function vm_enforceLimits() {
  const audios = await vm_getAllAudios();
  let totalBytes = 0;
  audios.forEach(a => totalBytes += (a.size || 0));
  
  const MAX_ITEMS = 100;
  const MAX_BYTES = 100 * 1024 * 1024; // 100MB
  
  if (audios.length <= MAX_ITEMS && totalBytes <= MAX_BYTES) {
    return; // 制限内
  }

  // 古い順にソート (dateが古いものが最初)
  audios.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  let itemsToDelete = [];
  let currentCount = audios.length;
  let currentBytes = totalBytes;

  for (const audio of audios) {
    if (currentCount <= MAX_ITEMS && currentBytes <= MAX_BYTES) {
      break;
    }
    itemsToDelete.push(audio);
    currentCount--;
    currentBytes -= (audio.size || 0);
  }

  if (itemsToDelete.length > 0) {
    for (const item of itemsToDelete) {
      await vm_deleteAudio(item.id, false); // 表示更新は後でまとめて
    }
    alert(`保存件数または容量の上限に達したため、古いボイスメモ ${itemsToDelete.length} 件を自動削除しました。`);
  }
}

async function vm_updateCapacityDisplay() {
  const statusEl = document.getElementById("vm_capacityStatus");
  if (!statusEl) return;
  try {
    const audios = await vm_getAllAudios();
    let totalBytes = 0;
    audios.forEach(a => totalBytes += (a.size || 0));
    const mb = (totalBytes / (1024 * 1024)).toFixed(1);
    
    statusEl.textContent = `総容量: ${mb}MB / 100MB`;
    if (totalBytes > 90 * 1024 * 1024) { // 90MB超過で警告色
      statusEl.classList.remove("text-muted");
      statusEl.classList.add("text-danger");
    } else {
      statusEl.classList.remove("text-danger");
      statusEl.classList.add("text-muted");
    }
  } catch(e) {
    statusEl.textContent = "容量計算エラー";
  }
}

function vm_checkAndRenderIfPointChanged() {
  const selection = getCrossSelection();
  if (selection.key !== vm_lastUpdatePointKey) {
    vm_lastUpdatePointKey = selection.key;
    vm_renderCurrentPointAudios();
  }
}

function vm_showError(message) {
  const error = document.getElementById("vm_errorMessage");
  error.textContent = message;
  error.classList.toggle("is-hidden", !message);
}

function vm_updateRecordingUI() {
  const button = document.getElementById("vm_recordFab");
  const segment = vm_session?.segment;
  const label = !vm_session ? "" : !vm_session.stream ? "マイク確認中" :
    segment ? "録音中 " + segment.label : "測点選択待ち";
  button.classList.toggle("vm-recording", !!vm_session);
  button.setAttribute("aria-label", vm_session ? "録音停止" : "連続録音開始");
  document.getElementById("vm_status").textContent = label;
  const stop = document.getElementById("vm_keypadStop");
  stop.hidden = !vm_session;
  stop.textContent = label + "　■ 停止";
}

async function vm_toggleRecording() {
  if (vm_session) return vm_stopRecording();
  if (!activeProject) return vm_showError("工事を選択してください");
  if (!getCrossSelection().key) return vm_showError("測点と左右を選択してください");
  vm_showError("");
  const session = { stream: null, segment: null };
  vm_session = session;
  vm_updateRecordingUI();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (vm_session !== session) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    session.stream = stream;
    stream.getAudioTracks()[0].onended = () => {
      if (vm_session === session) {
        vm_stopRecording();
        vm_showError("マイクが切断されました");
      }
    };
    vm_switchSegment(getCrossSelection());
  } catch (error) {
    if (vm_session !== session) return;
    vm_stopRecording();
    vm_showError("マイクを利用できません。録音権限を確認してください");
    console.error(error);
  }
}

function vm_finishSegment(session) {
  const segment = session.segment;
  if (!segment) return;
  session.segment = null;
  segment.end = performance.now();
  if (segment.recorder.state !== "inactive") segment.recorder.stop();
}

// One recorder per file. Its final data event can arrive after the next file starts.
function vm_switchSegment({ key, point, dir, isDouble }) {
  const session = vm_session;
  if (!session?.stream || session.segment?.key === key) return;
  vm_finishSegment(session);
  if (!key) {
    vm_updateRecordingUI();
    return;
  }
  try {
    const mimeType = ["audio/mp4", "audio/webm"].find(type => MediaRecorder.isTypeSupported?.(type));
    const recorder = new MediaRecorder(session.stream, mimeType ? { mimeType } : {});
    const chunks = [];
    const segment = { key, recorder, start: performance.now(),
      label: point + " " + dir + (isDouble ? " ダブル" : "") };
    session.segment = segment;
    recorder.ondataavailable = event => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onstop = () => {
      if (session.segment === segment) {
        vm_stopRecording();
        vm_showError("録音が中断されました");
      }
      const duration = Math.round((segment.end - segment.start) / 1000);
      const blob = new Blob(chunks, { type: chunks[0]?.type || recorder.mimeType });
      vm_saveQueue = vm_saveQueue.then(async () => {
        if (!blob.size) throw new Error("音声データがありません");
        await vm_saveAudio(blob, key, duration);
        vm_checkAndRenderIfPointChanged();
        if (getCrossSelection().key === key) vm_renderCurrentPointAudios();
        vm_updateCapacityDisplay();
      }).catch(error => {
        console.error(error);
        alert(segment.label + " の音声を保存できませんでした。");
      });
    };
    recorder.start();
    vm_updateRecordingUI();
  } catch (error) {
    vm_stopRecording();
    vm_showError("録音を開始できませんでした");
    console.error(error);
  }
}

function vm_stopRecording() {
  const session = vm_session;
  if (!session) return;
  vm_session = null;
  vm_finishSegment(session);
  session.stream?.getTracks().forEach(track => track.stop());
  vm_updateRecordingUI();
}
window.addEventListener("pagehide", vm_stopRecording);

function vm_toggleListCollapse() {
  const container = document.getElementById("vm_listContainer");
  const icon = document.getElementById("vm_collapseIcon");
  if (!container || !icon) return;
  
  const isHidden = container.classList.toggle("is-collapsed");
  icon.textContent = isHidden ? "▲" : "▼";
}

async function vm_saveAudio(blob, pointId, durationSec) {
  if (!vm_db) await vm_initDB();
  
  // 保存前に容量・件数制限をチェック＆古いものを削除
  await vm_enforceLimits();

  return new Promise((resolve, reject) => {
    const transaction = vm_db.transaction(["audios"], "readwrite");
    const store = transaction.objectStore("audios");
    
    const record = {
      pointId: pointId,
      audio: blob,
      size: blob.size,
      date: new Date().toISOString(),
      duration: durationSec || 0
    };
    
    const req = store.add(record);
    transaction.oncomplete = () => resolve(req.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

async function vm_getAudiosByPoint(pointId) {
  if (!vm_db) await vm_initDB();
  return new Promise((resolve, reject) => {
    const transaction = vm_db.transaction(["audios"], "readonly");
    const store = transaction.objectStore("audios");
    const index = store.index("pointId");
    const req = index.getAll(pointId);
    req.onsuccess = () => resolve(req.result);
    req.onerror = (e) => reject(e);
  });
}

async function vm_deleteAudio(id, updateUI = true) {
  if (!vm_db) await vm_initDB();
  return new Promise((resolve, reject) => {
    const transaction = vm_db.transaction(["audios"], "readwrite");
    const store = transaction.objectStore("audios");
    const req = store.delete(id);
    req.onsuccess = () => {
      if (updateUI) vm_updateCapacityDisplay();
      resolve();
    };
    req.onerror = (e) => reject(e);
  });
}

async function vm_renderCurrentPointAudios() {
  const listDiv = document.getElementById("vm_audioList");
  if (!listDiv) return;
  const selection = getCrossSelection();
  if (!selection.key) {
    listDiv.innerHTML = "<div class='text-muted text-sm'>測点を選択するとボイスメモが表示されます</div>";
    return;
  }
  
  try {
    const audios = await vm_getAudiosByPoint(selection.key);
    if (selection.key !== getCrossSelection().key) return;
    if (audios.length === 0) {
      listDiv.innerHTML = "<div class='text-muted text-sm' style='padding: 10px 0; text-align: center;'>録音データはありません</div>";
      return;
    }
    
    // Sort descending by date
    audios.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    
    listDiv.innerHTML = "";
    audios.forEach((audioData) => {
      const url = URL.createObjectURL(audioData.audio);
      const dt = new Date(audioData.date);
      const dateStr = dt.toLocaleString();
      const mb = ((audioData.size || 0) / (1024 * 1024)).toFixed(2);
      const sec = audioData.duration || 0;
      
      const itemDiv = document.createElement("div");
      itemDiv.className = "vm-audio-item";
      
      const infoDiv = document.createElement("div");
      infoDiv.className = "vm-audio-info";
      infoDiv.innerHTML = `🎤 ${dateStr} <span class="text-muted text-sm ml-2">(${mb}MB / ${sec}秒)</span>`;
      
      const audioWrap = document.createElement("div");
      audioWrap.className = "vm-audio-controls";
      
      const audioEl = document.createElement("audio");
      audioEl.controls = true;
      audioEl.src = url;
      audioEl.className = "vm-audio-player";
      
      const delBtn = document.createElement("button");
      delBtn.className = "btn btn-danger-text btn-sm vm-audio-del";
      delBtn.textContent = "削除";
      delBtn.onclick = async () => {
        if(confirm("この音声を削除しますか？")) {
          await vm_deleteAudio(audioData.id);
          vm_renderCurrentPointAudios();
        }
      };
      
      audioWrap.appendChild(audioEl);
      audioWrap.appendChild(delBtn);
      
      itemDiv.appendChild(infoDiv);
      itemDiv.appendChild(audioWrap);
      listDiv.appendChild(itemDiv);
    });
  } catch (err) {
    console.error("Failed to load audios", err);
  }
}

// === 一括バックアップ・インポート機能 === //
function vm_blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function vm_base64ToBlob(dataURL) {
  return fetch(dataURL).then(res => res.blob());
}

async function vm_exportBackup() {
  try {
    const audios = await vm_getAllAudios();
    if (audios.length === 0) {
      alert("バックアップするデータがありません。");
      return;
    }
    
    // BlobをBase64に変換してJSON化
    const exportData = [];
    for (const a of audios) {
      const b64 = await vm_blobToBase64(a.audio);
      exportData.push({
        id: a.id,
        audioBase64: b64,
        mimeType: a.audio.type,
        size: a.size,
        date: a.date,
        duration: a.duration,
        pointId: a.pointId
      });
    }
    
    const payload = JSON.stringify({ version: 1, audios: exportData });
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement("a");
    a.href = url;
    a.download = `voicememo-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (e) {
    console.error(e);
    alert("バックアップの作成に失敗しました。");
  }
}

async function vm_importBackup(event) {
  const file = event.target.files[0];
  if (!file) return;
  
  if (!confirm("既存の音声データにインポート内容を追加しますか？ (既存のデータは上書きされませんが、容量制限に達する可能性があります)")) {
    event.target.value = "";
    return;
  }
  
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const data = JSON.parse(e.target.result);
      if (!data.audios) throw new Error("不正なフォーマットです");
      
      let importedCount = 0;
      for (const item of data.audios) {
        let blob;
        if (item.audioBase64) {
          blob = await vm_base64ToBlob(item.audioBase64);
        } else {
          continue; // 不正データスキップ
        }
        
        await vm_saveAudio(blob, item.pointId, item.duration || 0);
        importedCount++;
      }
      
      alert(`${importedCount} 件の音声データを復元しました。`);
      vm_renderCurrentPointAudios();
      vm_updateCapacityDisplay();
      
    } catch (err) {
      console.error(err);
      alert("インポートに失敗しました。ファイル形式が正しいか確認してください。");
    } finally {
      event.target.value = ""; // フォームリセット
    }
  };
  reader.readAsText(file);
}

document.getElementById("calc").addEventListener("dblclick", event => {
  if (event.target.closest("button")) event.preventDefault();
});

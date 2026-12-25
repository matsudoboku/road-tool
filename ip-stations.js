// 旧版の保存値に残った浮動小数点誤差だけを除き、実際の小数第4位は残す。
function cleanDistance(raw) {
  const text = String(raw ?? "").trim();
  if (!/^-?\d+\.\d{4,}$/.test(text)) return text;
  const value = Number(text);
  const rounded = Number(value.toFixed(3));
  const tolerance = Math.min(1e-9, 8 * Number.EPSILON * Math.max(1, Math.abs(value)));
  return Math.abs(value - rounded) <= tolerance ? String(rounded) : text;
}

// 登録値を mm にそろえ、追距を確定してから隣接する行の差を取る。
function distanceMm(raw, name) {
  const text = cleanDistance(raw).replace(/(\.\d{3})0+$/, "$1");
  const mm = Math.round(Number(text) * 1000);
  if (!/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(text) || !Number.isSafeInteger(mm)) {
    throw new Error(name + "は0以上の数値で小数第3位まで入力してください。");
  }
  return mm;
}
const metres = mm => (mm / 1000).toFixed(3);
const ipName = curve => String(curve.ipNo ?? "").normalize("NFKC").trim().replace(/^IP[.\s]*/i, "").replace(/^[-—]$/, "");

function straightSection(first, second, distance) {
  const from = ipName(first), to = ipName(second);
  if (from && from.toUpperCase() === to.toUpperCase()) {
    throw new Error("前後が同じIP." + from + "です。別の曲線を選ぶか、異なるIP番号に直してください。");
  }
  const tl1 = distanceMm(first.tl, "前のTL"), tl2 = distanceMm(second.tl, "次のTL");
  if (!tl1 || !tl2) throw new Error("前後のTLは0より大きくしてください。");
  const length = distanceMm(distance, "IP間水平距離");
  const gap = length - tl1 - tl2;
  if (gap < 0) throw new Error("直線区間が " + metres(gap) + " m です。曲線の重なりや入力値を確認してください。");
  return {gap, length, tl1, tl2, from: from ? "." + from : "", to: to ? "." + to : ""};
}

function calculateStations(first, second, distance, start, interval, includeRegular) {
  const {gap, length, tl1, tl2, from, to} = straightSection(first, second, distance);
  const cl = distanceMm(second.cl, "次のCL");
  if (cl < 2) throw new Error("次のCLを確認してください。");
  const ec = distanceMm(start, "前のEC追距");
  const step = distanceMm(interval, "測点間隔");
  if (!step) throw new Error("測点間隔は0より大きくしてください。");
  // 登録CL/2は丸め前の曲線長から計算される。CLが奇数mmの場合の二重丸めを防ぐ。
  const half = second.cl2 == null || second.cl2 === "" ? Math.round(cl / 2) : distanceMm(second.cl2, "次のCL/2");
  if (Math.abs(2 * half - cl) > 1) throw new Error("登録されたCLとCL/2が一致しません。道路曲線を確認してください。");
  const bc = ec + gap, mc = bc + half, end = bc + cl;
  if (!Number.isSafeInteger(end)) throw new Error("距離が大きすぎます。");
  const points = new Map([[ec, "EC" + from], [mc, "MC" + to], [end, "EC" + to]]);
  points.set(bc, (gap ? "" : points.get(ec) + " / ") + "BC" + to);
  if (includeRegular) {
    if ((end - ec) / step > 1000) throw new Error("通常測点が多すぎます。測点間隔を確認してください。");
    for (let at = ec - ec % step + step; at < end; at += step) {
      if (!points.has(at)) points.set(at, "");
    }
  }
  let previous = ec;
  const rows = [...points.keys()].sort((a,b) => a-b).map(at => {
    const point = "No." + Math.floor(at / step) + (at % step ? "+" + metres(at % step) : "");
    const row = {point, tankyo: at === ec ? "" : metres(at - previous), tsuikyo: metres(at), note: points.get(at)};
    previous = at;
    return row;
  });
  return { gap, length, tl1, tl2, cl, ec, bc, mc, end, rows };
}

function registeredCurves() {
  const logs = safeParseJSON(localStorage.getItem("curveLogs3"), {})[keyOfActive()];
  return Array.isArray(logs) ? logs : [];
}

function renderCurveCards(area, logs, projectKey = keyOfActive()) {
  area.replaceChildren();
  if (!logs.length) area.textContent = "登録済みの道路曲線情報はありません。";
  logs.forEach((log, index) => {
    const card = document.createElement("div");
    card.className = "ip-card";
    const title = document.createElement("strong");
    title.textContent = "IP." + (ipName(log) || "未設定") + "　登録 " + (index + 1);
    card.append(title);
    const values = completeCurve(log);
    const half = values.cl2 ?? (Number(values.cl) > 0 ? metres(Math.round(Math.round(Number(values.cl)*1000)/2)) : null);
    for (const [key, value] of Object.entries({TL:values.tl, CL:values.cl, SL:log.sl, "CL/2":half, R:log.r, IA:log.iaStr, MC1:values.mc1, MC2:values.mc2})) {
      const cell = document.createElement("span");
      cell.textContent = key + "　" + (value ?? "—");
      if (Number.isFinite(parseFloat(value)) && !["IA","MC1","MC2"].includes(key)) cell.dataset.take = value;
      addValueCopy(cell,key,value);
      card.append(cell);
    }
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "btn btn-outline";
    edit.textContent = "この曲線を編集";
    edit.onclick = () => editCurve(log,index,projectKey);
    card.append(edit);
    area.append(card);
  });
}

let stationForm, stationOutput, fields;
function initStationForm() {
  stationForm = document.getElementById("stationForm");
  stationOutput = document.getElementById("stationOutput");
  fields = stationForm.elements;
  stationForm.addEventListener("input", ({target}) => {
    target.classList.remove("station-auto");
    if (target === fields.fromIP || target === fields.toIP) {
      fillCurve(target === fields.fromIP ? "from" : "to");
    }
    if (target === fields.fromIP || target === fields.fromNo) matchPreviousEC();
    if (target === fields.ecPoint || target === fields.ecStart) {
      document.getElementById("ecHint").textContent = "";
      if (target === fields.ecPoint) {
        const point = getActiveProject()?.points[target.value];
        setStationValue(fields.ecStart, cleanDistance(point?.tsuikyo));
        if (!fields.fromNo.value && point) setStationValue(fields.fromNo, ecNumber(point));
        ecMode = point ? "selected" : "manual";
      } else {
        fields.ecPoint.value = "";
        ecMode = "manual";
      }
    }
    previewStations();
  });
  stationForm.onsubmit = event => event.preventDefault();
}

let stationSource = "";
let stationCurves = [];
let stationProject;
let ecMode = "auto";
function fillCurve(side) {
  const curve = completeCurve(stationCurves[fields[side + "IP"].value]);
  setStationValue(fields[side + "No"], ipName(curve));
  setStationValue(fields[side + "TL"], curve.tl);
  if (side === "to") setStationValue(fields.toCL,curve.cl);
}
function ecNumber(row) {
  return (row.point + " " + row.note).normalize("NFKC").match(/(?:^|[ /])EC[. ]*(\d+)(?=$|[ /])/i)?.[1] || "";
}
function refreshECChoices() {
  const points = getActiveProject()?.points || [];
  const select = fields.ecPoint;
  const old = select.selectedOptions[0]?.text;
  select.replaceChildren(new Option("手入力", ""));
  points.forEach((row,i) => {
    const distance = cleanDistance(row.tsuikyo);
    if (!distance) return;
    const option = new Option([row.point, row.note, distance + " m"].filter(Boolean).join("　"), i);
    select.add(option);
    if (option.text === old && fields.ecStart.value === distance) option.selected = true;
  });
}
function refreshStationForm(editedIndex = -1) {
  const logs = registeredCurves();
  const source = JSON.stringify([activeProject, logs]);
  if (stationProject !== activeProject) {
    stationProject = activeProject;
    ecMode = "auto";
    stationForm.querySelectorAll(".station-auto").forEach(input => input.classList.remove("station-auto"));
    stationForm.reset();
    stationSource = "";
    stationCurves = [];
  }
  refreshECChoices();
  if (source === stationSource) {
    if (ecMode === "auto" || (ecMode === "selected" && !fields.ecPoint.value)) matchPreviousEC();
    previewStations();
    return;
  }
  const initial = !stationSource || (!stationCurves.length && !fields.fromTL.value &&
    !fields.toTL.value && !fields.toCL.value && !fields.fromNo.value && !fields.toNo.value);
  stationSource = source;
  for (const [index, side] of ["from", "to"].entries()) {
    const select = fields[side + "IP"];
    const prior = stationCurves[select.value];
    const editing = select.value === String(editedIndex);
    select.replaceChildren(new Option("直接入力", ""));
    logs.forEach((log,i) => select.add(new Option("#" + (i+1) + " " + (ipName(log) ? "IP." + ipName(log) : "未設定") + " R" + log.r, i)));
    if (editing) select.value = String(editedIndex);
    else if (initial && logs[index]) select.value = String(index);
    else if (prior) {
      const match = logs.findIndex(log => JSON.stringify(log) === JSON.stringify(prior));
      if (match >= 0) select.value = String(match);
    }
  }
  stationCurves = logs;
  if (initial || fields.fromIP.value === String(editedIndex)) {
    const oldNumber = fields.fromNo.value;
    fillCurve("from");
    if (initial || ecMode === "auto" || oldNumber !== fields.fromNo.value) matchPreviousEC();
  } else if (ecMode === "auto") matchPreviousEC();
  if (initial || fields.toIP.value === String(editedIndex)) fillCurve("to");
  previewStations();
}

function drawStationDiagram(joined) {
  const diagram = document.getElementById("stationDiagram");
  const [tangents, curve, straight] = diagram.querySelectorAll("path");
  const [, , middle, ec, bc] = diagram.querySelectorAll("text");
  const [y1, y2] = [...fields.shape.value].map(turn => turn === "l" ? 8 : 96);
  const left = joined ? 160 : 106, right = 320 - left;
  tangents.setAttribute("d", "M10 58H310 M10 " + y1 + "L39 58 M281 58L310 " + y2);
  curve.setAttribute("d", "M10 " + y1 + "Q39 58 " + left + " 58H" + right + "Q281 58 310 " + y2);
  straight.setAttribute("d", "M" + left + " 58H" + right);
  middle.textContent = joined ? "接続点" : "直線区間";
  ec.setAttribute("x", left);
  ec.textContent = joined ? "EC = BC" : "EC";
  bc.textContent = joined ? "" : "BC";
}

function previewStations() {
  for (const [button, select] of [[fields.editFromCurve, fields.fromIP], [fields.editToCurve, fields.toIP]]) {
    const index = select.value;
    button.disabled = !stationCurves[index];
    button.onclick = () => editCurve(stationCurves[index], Number(index), keyOfActive());
  }
  drawStationDiagram(false);
  stationOutput.replaceChildren();
  const saved = completeCurve(stationCurves[fields.toIP.value]);
  const half = String(saved.cl) === fields.toCL.value && saved.cl2 != null ? saved.cl2 :
    Number(fields.toCL.value) > 0 ? metres(Math.round(Math.round(Number(fields.toCL.value)*1000)/2)) : "";
  setStationValue(fields.toHalf,half);
  const quick = document.getElementById("stationQuick");
  quick.textContent = "";
  if (fields.fromIP.value && fields.fromIP.value === fields.toIP.value) {
    quick.textContent = "同じ登録曲線が2つ選ばれています。次の曲線を別の登録か「直接入力」に変更してください。";
    return;
  }
  const a = {ipNo: fields.fromNo.value, tl: fields.fromTL.value};
  const b = {ipNo: fields.toNo.value, tl: fields.toTL.value, cl: fields.toCL.value, cl2:half};

  const ecRow = getActiveProject()?.points[fields.ecPoint.value];
  if (ecRow && ecNumber(ecRow) && ipName(a) && ecNumber(ecRow) !== ipName(a)) {
    quick.textContent = "選んだEC." + ecNumber(ecRow) + "と前のIP." + ipName(a) + "が一致しません。前のIP番号または測点を確認してください。";
    return;
  }
  if (!fields.ipLength.value) return;
  try {
    const {gap, length, tl1, tl2, from, to} = straightSection(a,b,fields.ipLength.value);
    drawStationDiagram(gap === 0);
    quick.textContent = "直線 " + metres(gap) + " m";
    if (fields.ecStart.value) {
      quick.textContent += "　BC" + to + "追距 " + metres(distanceMm(fields.ecStart.value, "前のEC追距") + gap) + " m";
    }
    const summary = document.createElement("div");
    summary.className = "ip-summary";
    summary.textContent = "EC" + from + " → BC" + to + "　" + metres(gap) + " m";
    const formula = document.createElement("small");
    formula.textContent = metres(length) + " − " + metres(tl1) + " − " + metres(tl2) + "（m）";
    stationOutput.append(summary, formula);
    if (!fields.ecStart.value) {
      stationOutput.append(document.createElement("p"));
      stationOutput.lastChild.textContent = "前のEC追距を選択または入力するとBC追距が出ます。";
      return;
    }
    if (!b.cl) {
      const position = distanceMm(fields.ecStart.value, "前のEC追距") + gap;
      stationOutput.append(document.createElement("p"));
      stationOutput.lastChild.textContent = "BC追距 " + metres(position) + " m。次のCLを入力するとMC・ECも計算します。";
      return;
    }
    const result = calculateStations(a, b, fields.ipLength.value, fields.ecStart.value, fields.spacing.value, fields.regular.checked);
    const {bc, mc, end, rows} = result;
    const chain = document.createElement("p");
    chain.textContent = "追距（m） BC " + metres(bc) + " → MC " + metres(mc) + " → EC " + metres(end);
    const table = document.createElement("table");
    table.innerHTML = "<thead><tr><th>測点</th><th>単距</th><th>追距</th><th>備考</th></tr></thead>";
    const body = table.createTBody();
    for (const row of rows) {
      const tr = body.insertRow();
      if (row.note) tr.className = "ip-special";
      for (const value of [row.point, row.tankyo || "—", row.tsuikyo, row.note]) tr.insertCell().textContent = value;
    }
    const apply = document.createElement("button");
    apply.type = "button";
    apply.className = "btn btn-primary";
    apply.textContent = "測点設定に追加";
    apply.onclick = () => appendStations(result);
    const next = document.createElement("button");
    next.className = "btn btn-outline";
    next.textContent = "次のIPへ";
    next.onclick = () => {
      fields.shape.value = fields.shape.value[1] + fields.shape.value[0];
      fields.fromIP.value = fields.toIP.value;
      setStationValue(fields.fromTL,b.tl);
      setStationValue(fields.fromNo,b.ipNo);
      const nextIndex = Number(fields.fromIP.value) + 1;
      fields.toIP.value = fields.fromIP.value && stationCurves[nextIndex] ? String(nextIndex) : "";
      fillCurve("to");
      fields.ecPoint.value = "";
      ecMode = "carry";
      document.getElementById("ecHint").textContent = "前区間のEC追距を引き継ぎました。";
      setStationValue(fields.ecStart,metres(end));
      fields.ipLength.value = "";
      previewStations();
      fields.ipLength.focus();
    };
    stationOutput.append(chain,table,apply,next);
  } catch (error) {
    quick.textContent = error.message;
  }
}

function appendStations({rows, ec}) {
  const project = getActiveProject();
  if (!project) return alert("工事を選択してください。");
  if (stationSource !== JSON.stringify([activeProject, registeredCurves()])) {
    refreshStationForm();
    return;
  }
  const current = readPointRows();
  while (current.length && !Object.values(current.at(-1)).some(Boolean)) current.pop();
  const last = current.at(-1);
  let previous = 0;
  try {
    if (last) previous = distanceMm(last.tsuikyo, "測点設定の末尾の追距");
  } catch (error) { return alert(error.message); }
  if (previous > ec) return alert("既存の測点と区間が重なります。追加を中止しました。");
  const additions = rows.slice(last && previous === ec ? 1 : 0);
  if (additions.some(row => current.some(old => old.point.trim() === row.point))) {
    return alert("同名の測点が登録済みです。追加を中止しました。");
  }
  if (!confirm(project.name + " の末尾に " + additions.length + " 行追加しますか？")) return;
  if (last && previous === ec) {
    const labels = new Set([...last.note.split(" / "), ...rows[0].note.split(" / ")]);
    last.note = [...labels].filter(Boolean).join(" / ");
  }
  const before = project.points;
  if (additions[0] === rows[0]) additions[0] = {...rows[0], tankyo: metres(ec - previous)};
  project.points = current.concat(additions);
  try { save(); } catch (error) {
    project.points = before;
    return alert("保存できませんでした。端末の空き容量を確認してください。");
  }
  loadPointSettings();
  updatePointSelect();
  const button = stationOutput.querySelector(".btn-primary");
  button.textContent = "✓ 追加済み";
  button.disabled = true;
}

if (typeof document !== "undefined") initStationForm();
if (typeof module !== "undefined") module.exports = { calculateStations, cleanDistance };

function curveAngle(log) {
  const raw = String(log.iaStr ?? log.ia ?? "").normalize("NFKC").trim();
  const match = raw.match(/^(\d+)°\s*(\d{1,2})[′']\s*(\d{1,2})(?:′′|″|")$/);
  return match ? match[1] + match[2].padStart(2,"0") + match[3].padStart(2,"0") : raw;
}

function completeCurve(log) {
  if (!log) return {};
  const calculated = curveGeometry(curveAngle(log), Number(log.r), false);
  const values = calculated?.buildCurveRow(calculated.r, "R");
  const cl = Number(log.cl) > 0 ? log.cl : values?.cl;
  const cl2 = Number(log.cl2) > 0 ? log.cl2 :
    Number(cl) === Number(values?.cl) ? values.cl2 : undefined;
  return {...log, mc1:log.mc1 || log.mc || values?.mc1, mc2:log.mc2 || values?.mc2, tl: Number(log.tl) > 0 ? log.tl : values?.tl, cl, cl2};
}

function editCurve(log, index, projectKey) {
  const dialog = document.getElementById("curveEditor");
  const form = document.getElementById("editCurveForm");
  const f = form.elements;
  const preview = document.getElementById("editPreview");
  const submit = form.querySelector('[type="submit"]');
  document.getElementById("curveEditTitle").textContent = projectKey + "　曲線 #" + (index+1);
  f.ipNo.value = log.ipNo ?? "";
  f.angle.value = curveAngle(log);
  f.basis.value = log.basis || (Number(log.r) > 0 ? "r" : "tl");
  f.lengthM.value = log[f.basis.value] ?? "";
  const original = [f.angle.value, f.basis.value, f.lengthM.value].join(":");
  function recalculate() {
    const geometry = curveGeometry(f.angle.value.trim(), Number(f.lengthM.value), f.basis.value === "tl");
    submit.disabled = !geometry;
    if (!geometry) {
      preview.textContent = "交角の度分秒と長さを確認してください。";
      return null;
    }
    const calculated = geometry.buildCurveRow(geometry.r,"R");
    const {label, ...values} = calculated;
    // Editing only the IP number must not change rounded survey measurements.
    const unchanged = original === [f.angle.value, f.basis.value, f.lengthM.value].join(":");
    const updated = unchanged ? {...log} : {...log, ...values, basis:f.basis.value, iaStr:decimalToDMS(geometry.iaDecimal)};
    const display = completeCurve(updated);
    preview.textContent = ["r","tl","cl","cl2","sl"].map(key =>
      (key === "cl2" ? "CL/2" : key.toUpperCase()) + " " + (display[key] ?? "—")).join("　");
    return {...updated, ipNo:f.ipNo.value.trim()};
  }
  form.oninput = event => {
    if (event.target === f.basis) f.lengthM.value = log[f.basis.value] ?? "";
    recalculate();
  };
  form.onsubmit = event => {
    event.preventDefault();
    const updated = recalculate();
    if (!updated) return;
    const store = safeParseJSON(localStorage.getItem("curveLogs3"), {});
    if (JSON.stringify(store[projectKey]?.[index]) !== JSON.stringify(log)) {
      return alert("登録内容が変わりました。一覧を再表示してください。");
    }
    store[projectKey][index] = {...updated, time:new Date().toLocaleString()};
    try { localStorage.setItem("curveLogs3",JSON.stringify(store)); }
    catch { return alert("更新できませんでした。端末の空き容量を確認してください。"); }
    dialog.close();
    if (keyOfActive() === projectKey) {
      renderCurveCards(document.getElementById("pointCurveInfo"), store[projectKey], projectKey);
      splitCalc.refresh();
      panes.curvesChanged();
      refreshStationForm(index);
    }
    updateLogTab();
  };
  recalculate();
  dialog.showModal();
}

function setStationValue(input, value) {
  input.value = value ?? "";
  input.classList.toggle("station-auto", !!input.value);
}

function matchPreviousEC() {
  const number = ipName({ipNo: fields.fromNo.value});
  const hint = document.getElementById("ecHint");
  const points = getActiveProject()?.points || [];
  const matches = number ? points.map((row,i) => ({row,i})).filter(({row}) =>
    ecNumber(row) === number && String(row.tsuikyo ?? "").trim()) : [];
  fields.ecPoint.value = "";
  setStationValue(fields.ecStart, "");
  ecMode = "auto";
  if (matches.length === 1) {
    fields.ecPoint.value = String(matches[0].i);
    setStationValue(fields.ecStart, cleanDistance(matches[0].row.tsuikyo));
    hint.textContent = "";
  } else {
    hint.textContent = matches.length > 1 ? "EC." + number + " が複数あります。測点表から選んでください。" :
      number ? "EC." + number + " が見つかりません。測点表から選ぶか追距を入力してください。" :
      "前のIP番号を入力するとEC追距を検索します。";
  }
}

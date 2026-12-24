// 登録値を mm にそろえ、追距を確定してから隣接する行の差を取る。
function distanceMm(raw, name) {
  const text = String(raw ?? "").trim();
  const mm = Math.round(Number(text) * 1000);
  if (!/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(text) || !Number.isSafeInteger(mm)) {
    throw new Error(name + "は0以上の数値で小数第3位まで入力してください。");
  }
  return mm;
}
const metres = mm => (mm / 1000).toFixed(3);
const ipName = curve => String(curve.ipNo ?? "").trim().replace(/^IP[.．\s]*/i, "");

function calculateStations(first, second, distance, start, interval, includeRegular) {
  const from = ipName(first), to = ipName(second);
  if (!from || !to || from === to) throw new Error("番号の異なる前後のIPを選択してください。");
  const tl1 = distanceMm(first.tl, "前のTL"), tl2 = distanceMm(second.tl, "次のTL");
  const cl = distanceMm(second.cl, "次のCL");
  if (!tl1 || !tl2 || cl < 2) throw new Error("登録した曲線のTLとCLを確認してください。");
  const length = distanceMm(distance, "IP間水平距離");
  const gap = length - tl1 - tl2;
  if (gap < 0) throw new Error("直線区間が " + metres(gap) + " m です。曲線の重なりや入力値を確認してください。");
  const ec = distanceMm(start, "前のEC追距");
  const step = distanceMm(interval, "測点間隔");
  if (!step) throw new Error("測点間隔は0より大きくしてください。");
  // 登録CL/2は丸め前の曲線長から計算される。CLが奇数mmの場合の二重丸めを防ぐ。
  const half = second.cl2 == null || second.cl2 === "" ? Math.round(cl / 2) : distanceMm(second.cl2, "次のCL/2");
  if (Math.abs(2 * half - cl) > 1) throw new Error("登録されたCLとCL/2が一致しません。道路曲線を確認してください。");
  const bc = ec + gap, mc = bc + half, end = bc + cl;
  if (!Number.isSafeInteger(end)) throw new Error("距離が大きすぎます。");
  const points = new Map([[ec, "EC." + from], [mc, "MC." + to], [end, "EC." + to]]);
  points.set(bc, (gap ? "" : points.get(ec) + " / ") + "BC." + to);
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

function renderCurveCards(area, logs) {
  area.replaceChildren();
  if (!logs.length) area.textContent = "登録済みの道路曲線情報はありません。";
  logs.forEach((log, index) => {
    const card = document.createElement("div");
    card.className = "ip-card";
    const title = document.createElement("strong");
    title.textContent = "IP." + (ipName(log) || "未設定") + "　登録 " + (index + 1);
    card.append(title);
    const half = log.cl2 ?? (Number(log.cl) > 0 ? (Number(log.cl)/2).toFixed(3) : null);
    for (const [key, value] of Object.entries({TL:log.tl, CL:log.cl, SL:log.sl, "CL/2":half, R:log.r, IA:log.iaStr, MC1:log.mc1 || log.mc, MC2:log.mc2})) {
      const cell = document.createElement("span");
      cell.textContent = key + "　" + (value ?? "—");
      card.append(cell);
    }
    area.append(card);
  });
}

let stationForm, stationOutput, fields;
function initStationForm() {
  stationForm = document.getElementById("stationForm");
  stationOutput = document.getElementById("stationOutput");
  fields = stationForm.elements;
  stationForm.addEventListener("input", previewStations);
  stationForm.onsubmit = event => event.preventDefault();
}

let stationSource = "";
let stationCurves = [];
function refreshStationForm() {
  const logs = registeredCurves();
  const source = JSON.stringify([activeProject, logs]);
  if (source === stationSource) return;
  stationSource = source;
  stationCurves = logs;
  stationForm.reset();
  for (const [index, select] of [fields.fromIP, fields.toIP].entries()) {
    select.replaceChildren(new Option("選択", ""));
    logs.forEach((log,i) => select.add(new Option("IP." + (ipName(log) || "未設定") + "　R " + log.r + " #" + (i+1), i)));
    if (logs.length > index) select.selectedIndex = index + 1;
  }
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
  drawStationDiagram(false);
  stationOutput.replaceChildren();
  const a = stationCurves[fields.fromIP.value], b = stationCurves[fields.toIP.value];
  const hint = document.getElementById("stationHint");
  hint.textContent = !a || !b ? "道路曲線で前後のIPを登録し、2つ選択してください。" :
    "前のTL " + a.tl + "　次のTL " + b.tl + "　次のCL " + b.cl + " m";
  if (!a || !b || !fields.ipLength.value) return;
  try {
    const result = calculateStations(a, b, fields.ipLength.value, fields.ecStart.value || "0", fields.spacing.value, fields.regular.checked);
    const {gap, length, tl1, tl2, bc, mc, end, rows} = result;
    drawStationDiagram(gap === 0);
    const summary = document.createElement("div");
    summary.className = "ip-summary";
    summary.textContent = "EC." + ipName(a) + " → BC." + ipName(b) + "　" + metres(gap) + " m";
    const formula = document.createElement("small");
    formula.textContent = metres(length) + " − " + metres(tl1) + " − " + metres(tl2) + "（m）";
    stationOutput.append(summary, formula);
    if (!fields.ecStart.value) {
      stationOutput.append(document.createElement("p"));
      stationOutput.lastChild.textContent = "前のEC追距を入力すると測点一覧が表示されます。";
      return;
    }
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
      fields.toIP.value = stationCurves[Number(fields.fromIP.value)+1] ? String(Number(fields.fromIP.value)+1) : "";
      fields.ecStart.value = metres(end);
      fields.ipLength.value = "";
      previewStations();
      fields.ipLength.focus();
    };
    stationOutput.append(chain,table,apply,next);
  } catch (error) {
    stationOutput.textContent = error.message;
  }
}

function appendStations({rows, ec}) {
  const project = getActiveProject();
  if (!project || stationSource !== JSON.stringify([activeProject, registeredCurves()])) {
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
  switchTab("point-tab");
  document.querySelector("#pointTable tbody tr:last-child").scrollIntoView({block:"center"});
}

if (typeof document !== "undefined") initStationForm();
if (typeof module !== "undefined") module.exports = { calculateStations };

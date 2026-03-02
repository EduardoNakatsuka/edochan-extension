// =====================
// Timesheet Autofill - Full Script (idempotent + manhour robust + next-day loop)
// =====================
// ---------- utils ----------
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitDomStable({ ms = 300 } = {}) {
  let last = Date.now();
  const obs = new MutationObserver(() => (last = Date.now()));
  obs.observe(document.body, { subtree: true, childList: true, attributes: true });

  try {
    await waitFor(() => Date.now() - last >= ms, { timeout: 8000, name: `DOM stable ${ms}ms` });
  } finally {
    obs.disconnect();
  }
}

async function waitNoGlobalLoading() {
  await waitSpinnerGone(document);
  await waitDomStable({ ms: 250 }).catch(() => {});
}

async function waitManhourButtonReady() {
  await waitNoGlobalLoading();

  await waitFor(() => {
    const btn = findManhourOpenButtonOnDayPage();
    if (!btn) return false;
    return !btn.disabled;
  }, { timeout: 2000, name: "工数 入力 button enabled" });

  // one more global settle
  await waitNoGlobalLoading();
}

async function waitApplyButtonReady() {
  await waitNoGlobalLoading();

  await waitFor(() => {
    const bottomNavbar = document.querySelector(".sticky.bottom-0");
    if (!bottomNavbar) return false;
    const btn = bottomNavbar.querySelector(".btn-primary");
    if (!btn) return false;
    return !btn.disabled;
  }, { timeout: 2000, name: "bottom 申請/保存 button enabled" });

  await waitNoGlobalLoading();
}

function blurCommit(el = document.activeElement) {
  if (!el) return;
  try {
    el.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    el.blur?.();
  } catch {}
}

// commits everything by blurring current focus + tiny settle
async function commitBeforeApply() {
  blurCommit();
  await sleep(50);
}

async function waitFor(fn, { timeout = 12000, interval = 50, name = "condition" } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const v = fn();
    if (v) return v;
    await sleep(interval);
  }
  throw new Error(`Timeout waiting for ${name}`);
}

function isVisible(el) {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

async function waitSpinnerGone(root = document, { timeout = 20000 } = {}) {
  await waitFor(
    () => {
      const spinners = [...root.querySelectorAll(".spinner-border")];
      const anyVisible = spinners.some(isVisible);
      return !anyVisible;
    },
    { timeout, name: ".spinner-border gone" }
  );
}

function click(el) {
  if (!el) throw new Error("click(): element is null");
  el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  el.click();
}

// ---------- global control ----------
let __tsAbort = false;
let __tsLastFailedIndex = null;

// ---------- UI overlay ----------
function insertCustomUI() {
  if (document.getElementById("customUI")) return;

  const div = document.createElement("div");
  div.id = "customUI";
  div.style.cssText = `
    position: fixed;
    top: 50px;
    left: 50%;
    transform: translateX(-50%);
    width: 800px;
    background: white;
    padding: 10px;
    border: 1px solid #111;
    border-radius: 10px;
    z-index: 10000;
    box-shadow: 0 12px 35px rgba(0,0,0,.25);
    font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  `;

  div.innerHTML = `
    <div style="display:flex; align-items:center; gap:8px;">
      <div style="font-weight:700;">Timesheet Autofill</div>
      <div id="tsStatus" style="margin-left:auto; font-size:12px; color:#555;">Idle</div>
    </div>

    <div id="tsProgress" style="margin-top:6px; font-size:13px;">—</div>

    <pre id="tsLog" style="margin-top:8px; white-space:pre-wrap; font-size:12px; background:#fafafa; border:1px solid #eee; padding:8px; border-radius:8px; max-height:240px; overflow:auto;"></pre>

    <div style="display:flex; gap:8px; margin-top:10px;">
      <button id="tsStartOne" style="flex:1; height:38px; background:#007bff; color:white; border:none; border-radius:8px;">Start (1 day)</button>
      <button id="tsStartAll" style="flex:1; height:38px; background:#28a745; color:white; border:none; border-radius:8px;">Run next days</button>
      <button id="tsStop" style="width:90px; height:38px; background:#eee; border:1px solid #ccc; border-radius:8px;">Stop</button>
      <button id="tsRetry" style="width:90px; height:38px; background:#fff; border:1px solid #ccc; border-radius:8px;" disabled>Retry</button>
      <button id="tsClose" style="width:90px; height:38px; background:#fff; border:1px solid #ccc; border-radius:8px;">Close</button>
    </div>
  `;

  document.body.appendChild(div);

  div.querySelector("#tsClose").addEventListener("click", () => div.remove());

  div.querySelector("#tsStop").addEventListener("click", () => {
    __tsAbort = true;
    uiLog("Stop requested.");
    uiSetStatus("Stopping...");
  });

  div.querySelector("#tsStartOne").addEventListener("click", async () => {
    __tsAbort = false;
    __tsLastFailedIndex = null;
    uiClearLog();
    uiSetRetryEnabled(false);
    uiSetRunning(true);
    await runOneDayFlow().finally(() => uiSetRunning(false));
  });

  div.querySelector("#tsStartAll").addEventListener("click", async () => {
    __tsAbort = false;
    __tsLastFailedIndex = null;
    uiClearLog();
    uiSetRetryEnabled(false);
    uiSetRunning(true);
    await runAllDays({ maxDays: 31 }).finally(() => uiSetRunning(false));
  });

  div.querySelector("#tsRetry").addEventListener("click", async () => {
    if (__tsLastFailedIndex == null) return;
    __tsAbort = false;
    uiSetRetryEnabled(false);
    uiSetRunning(true);
    await runOneDayFlow({ startIndex: __tsLastFailedIndex }).finally(() => uiSetRunning(false));
  });
}

function uiSetStatus(text) {
  const el = document.getElementById("tsStatus");
  if (el) el.textContent = text;
}
function uiSetProgress(text) {
  const el = document.getElementById("tsProgress");
  if (el) el.textContent = text;
}
function uiLog(text) {
  const el = document.getElementById("tsLog");
  if (el) el.textContent += text + "\n";
}
function uiClearLog() {
  const el = document.getElementById("tsLog");
  if (el) el.textContent = "";
}
function uiSetRunning(isRunning) {
  const one = document.getElementById("tsStartOne");
  const all = document.getElementById("tsStartAll");
  if (one) {
    one.disabled = isRunning;
    one.style.opacity = isRunning ? "0.7" : "1";
    one.textContent = isRunning ? "Running..." : "Start (1 day)";
  }
  if (all) {
    all.disabled = isRunning;
    all.style.opacity = isRunning ? "0.7" : "1";
    all.textContent = isRunning ? "Running..." : "Run next days";
  }
}
function uiSetRetryEnabled(enabled) {
  const retry = document.getElementById("tsRetry");
  if (retry) retry.disabled = !enabled;
}

// ---------- combobox helpers ----------
function openComboFromInput(input) {
  if (!input) throw new Error("openComboFromInput: input not found");
  const combo = input.closest('[role="combobox"]') ?? input.parentElement;
  if (!combo) throw new Error("No combobox wrapper found");

  input.focus();
  combo.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  combo.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  combo.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  combo.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  input.focus();
}

async function selectOption() {
  await sleep(250);
  const menu = document.querySelector('[role="menu"]');
  if (!menu) throw new Error("selectOption: menu not found");

  const option = [...menu.querySelectorAll('li[role="option"]')].find((li) => {
    const t = li.textContent.trim();
    return t === "自己研鑽や学習目的" || t === "社内会議";
  });

  if (!option) throw new Error("selectOption: option not found");
  click(option);

  await sleep(250);
}

async function selectOptionByText(text) {
  await waitFor(() => document.querySelector('[role="menu"]'), { name: "menu open" });

  const menu = document.querySelector('[role="menu"]');
  const option = [...menu.querySelectorAll('li[role="option"]')].find(
    (li) => li.textContent.trim() === text
  );

  if (!option) {
    const available = [...menu.querySelectorAll('li[role="option"]')].map((li) =>
      li.textContent.trim()
    );
    throw new Error(`Option "${text}" not found. Available: ${available.join(" / ")}`);
  }

  click(option);
  await sleep(50);
}

// ---------- idempotent checks ----------
function isFilledTime(value) {
  if (!value) return false;
  const v = value.trim();
  if (!v) return false;
  if (v === "0:00" || v === "00:00") return false;
  return /^\d{1,2}:\d{2}$/.test(v);
}

function areWorkingHoursAlreadySet() {
  const in1 = document.querySelector('input[name="generalClockPunches.0.punchedAt"]');
  const out1 = document.querySelector('input[name="generalClockPunches.1.punchedAt"]');
  if (!in1 || !out1) return false;
  return isFilledTime(in1.value) && isFilledTime(out1.value);
}

function isAttendancePatternAlreadySetToRemote() {
  const input =
    document.querySelector('input[placeholder="出勤パターンを選択"]') ||
    document.querySelector("input#_r_i3_");
  if (!input) return false;
  return input.value?.trim() === "🏠リモート出勤";
}

function arePcLogReasonsAlreadySet() {
  const inputs = [...document.querySelectorAll('input[name*="pcLogDiscrepancy"]')];
  if (inputs.length === 0) return true;
  return inputs.every((i) => (i.value || "").trim().length > 0);
}

function isManhourAlreadyFilledOnDayPage() {
  const header = [...document.querySelectorAll("h4")].find((h) => h.textContent?.trim() === "工数");
  if (!header) return false;

  const block =
    header.closest("div.flex.flex-col") ||
    header.parentElement?.parentElement ||
    header.parentElement;

  if (!block) return false;

  if (block.textContent.includes("入力された工数はありません")) return false;
  return true;
}

// ---------- base actions ----------
function fillWorkingHours() {
  const input = document.querySelector('input[name="generalClockPunches.0.punchedAt"]');
  const input2 = document.querySelector('input[name="generalClockPunches.1.punchedAt"]');
  if (!input || !input2) throw new Error("勤務時間 input not found");

  input.value = "09:0" + Math.floor(Math.random() * 10);
  input.setAttribute("value", input.value);
  input.dispatchEvent(new PointerEvent("focusout", { bubbles: true }));

  input2.value = "18:0" + Math.floor(Math.random() * 10);
  input2.setAttribute("value", input2.value);
  input2.dispatchEvent(new PointerEvent("focusout", { bubbles: true }));
}

async function fillPcLogReasons() {
  const inputs = document.querySelectorAll('input[name*="pcLogDiscrepancy"]');
  for (const input of inputs) {
    openComboFromInput(input);
    await selectOption();
    await sleep(80);
  }
}

async function fillAttendancePattern() {
  const input =
    document.querySelector('input[placeholder="出勤パターンを選択"]') ||
    document.querySelector("input#_r_i3_");

  if (!input) throw new Error("出勤パターン input not found");

  openComboFromInput(input);
  await selectOptionByText("🏠リモート出勤");
}

// ---------- modal helpers ----------
function getTopmostModal() {
  const modals = [...document.querySelectorAll(".modal-content")];
  if (modals.length === 0) return null;
  return modals[modals.length - 1];
}

function modalLooksLikeManhour(modal) {
  if (!modal) return false;
  const title = modal.querySelector(".modal-title")?.textContent?.trim() || "";
  const hasSlider = !!modal.querySelector('input[type="range"][aria-label="percentage-slider"]');
  const hasRemaining = modal.textContent.includes("残り100%");
  const hasKousuu = title.includes("工数") || modal.textContent.includes("工数登録");
  return (hasKousuu && (hasSlider || hasRemaining)) || title.includes("工数登録");
}

function findOkButton(modal) {
  return [...modal.querySelectorAll("button")].find((b) => b.textContent?.trim() === "OK") || null;
}
function findRemaining100Button(modal) {
  return (
    [...modal.querySelectorAll("button")].find((b) => b.textContent?.trim().includes("残り100%")) ||
    null
  );
}

function findManhourOpenButtonOnDayPage() {
  const header = [...document.querySelectorAll("h4")].find((h) => h.textContent?.trim() === "工数");
  if (!header) return null;

  const container =
    header.closest("div.flex.flex-col") ||
    header.parentElement?.parentElement ||
    header.parentElement;

  if (!container) return null;

  return (
    [...container.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith("入力")) ||
    null
  );
}

function hasManhourRows(modal) {
  return !!modal.querySelector(
    ".flex.justify-between.items-center.px-4.py-3.border-b.border-primary"
  );
}

async function openManhourModal() {
  const btn = findManhourOpenButtonOnDayPage();
  if (!btn) throw new Error("工数の「入力」ボタンが見つからない（工数ブロック内）");

  click(btn);

  await waitFor(() => getTopmostModal(), { name: "any modal-content" });

  const modal = await waitFor(() => {
    const m = getTopmostModal();
    return modalLooksLikeManhour(m) ? m : null;
  }, { timeout: 15000, name: "manhour modal-content" });

  // spinner may be global
  await waitSpinnerGone(document);
  await waitSpinnerGone(modal);

  // modal ready gate: OK exists + (slider or remaining or text)
  await waitFor(() => {
    const ok = findOkButton(modal);
    const slider = modal.querySelector('input[type="range"][aria-label="percentage-slider"]');
    const remaining = findRemaining100Button(modal);
    return ok && (slider || remaining || modal.textContent.includes("残り"));
  }, { timeout: 20000, name: "manhour modal ready" });

  await waitSpinnerGone(document);
  await waitSpinnerGone(modal);

  return modal;
}

async function ensureManhourIs100AndSubmit(modal) {
  const okBtn = await waitFor(() => findOkButton(modal), { name: "OK button" });

  let remainingBtn = null;
  try {
    remainingBtn = await waitFor(() => findRemaining100Button(modal), {
      timeout: 4000,
      name: "残り100% button (optional)",
    });
  } catch (_) {
    remainingBtn = null;
  }

  if (remainingBtn && !remainingBtn.disabled) {
    uiLog("工数: clicking 残り100%");
    click(remainingBtn);
    await waitSpinnerGone(document);
    await waitSpinnerGone(modal);
  } else {
    uiLog("工数: 残り100% missing/disabled → assuming already 100%");
  }

  await waitFor(() => !okBtn.disabled, { name: "OK enabled" });

  uiLog("工数: clicking OK");
  click(okBtn);

  await sleep(150);
  await waitSpinnerGone(document);

  await waitFor(() => {
    const top = getTopmostModal();
    return !top || !modalLooksLikeManhour(top);
  }, { timeout: 20000, name: "manhour modal close" });

  await sleep(300);
}

async function fillManhour100() {
  await waitManhourButtonReady();

  const modal = await openManhourModal();

  await waitFor(() => hasManhourRows(modal) || modal.textContent.includes("プロジェクト名"), {
    timeout: 800,
    name: "manhour rows/header",
  });

  if (!hasManhourRows(modal)) {
    throw new Error("工数の行が無い（未設定）→ セットアップ必要");
  }

  await ensureManhourIs100AndSubmit(modal);

  await waitNoGlobalLoading();
}

// ---------- optional confirm modal ----------
function checkAndCloseModal() {
  const modal = getTopmostModal();
  if (modal && modal.textContent.includes("工数を入力してください")) {
    const submitButton = modal.querySelector(".modal-footer button:last-child");
    if (submitButton) click(submitButton);
  }
}

// ---------- navigation / day open ----------
async function openNextErrorDay() {
  const table = document.querySelector(".table-fixed");
  if (!table) throw new Error("table-fixed not found");

  const svg = table.querySelector(".fa-triangle-exclamation");
  if (!svg) throw new Error("no triangle-exclamation found");

  const tr = svg.closest("tr");
  if (!tr) throw new Error("row not found");

  const btn = tr.querySelector(".btn-primary");
  if (!btn) throw new Error("row btn-primary not found");

  click(btn);

  await sleep(250);
  await waitSpinnerGone(document);

  await waitFor(
    () => document.querySelector('div[role="tabpanel"][aria-hidden="false"]'),
    { timeout: 15000, name: "day detail tabpanel visible" }
  );
}

function hasNextErrorDay() {
  const table = document.querySelector(".table-fixed");
  if (!table) return false;
  return !!table.querySelector(".fa-triangle-exclamation");
}

async function clickApplyBottomBar() {
  await waitApplyButtonReady();
  await commitBeforeApply();

  const bottomNavbar = document.querySelector(".sticky.bottom-0");
  if (!bottomNavbar) throw new Error("bottom navbar not found");

  // If there is a reason input down there, commit it too (even if unchanged)
  const reasonInput =
    bottomNavbar.querySelector('input') ||
    null;

  if (reasonInput) {
    blurCommit(reasonInput);
    await sleep(30);
  }

  const applyBtn = bottomNavbar.querySelector(".btn-primary");
  if (!applyBtn) throw new Error("bottom .btn-primary not found");

  click(applyBtn);

  await sleep(150);
  await waitNoGlobalLoading();
}

// ---------- idempotent step wrappers ----------
async function stepFillWorkingHours() {
  if (areWorkingHoursAlreadySet()) {
    uiLog("↪ skip: 勤務時間 already set");
    return;
  }
  fillWorkingHours();
}

async function stepFillPcLogReasons() {
  if (arePcLogReasonsAlreadySet()) {
    uiLog("↪ skip: PCログ reasons already set");
    return;
  }
  await fillPcLogReasons();
}

async function stepFillAttendancePattern() {
  if (isAttendancePatternAlreadySetToRemote()) {
    uiLog("↪ skip: 出勤パターン already 🏠リモート出勤");
    return;
  }
  await fillAttendancePattern();
}

async function stepFillManhour() {
  if (isManhourAlreadyFilledOnDayPage()) {
    uiLog("↪ skip: 工数 already filled");
    return;
  }
  await fillManhour100();
}

// ---------- step runner (single day) ----------
async function runSteps(steps, startIndex = 0) {
  for (let i = startIndex; i < steps.length; i++) {
    if (__tsAbort) throw new Error("Aborted by user");

    const step = steps[i];
    uiSetStatus("Running");
    uiSetProgress(`Step ${i + 1}/${steps.length}: ${step.title}`);
    uiLog(`→ ${step.id}: ${step.title}`);

    try {
      debugger;
      await step.run();
      uiLog(`✓ done: ${step.id}`);
    } catch (e) {
      __tsLastFailedIndex = i;
      uiSetStatus("Failed");
      uiLog(`✗ failed: ${step.id}\n  ${String(e?.message || e)}`);
      uiSetRetryEnabled(true);
      throw e;
    }
  }

  uiSetStatus("Done");
  uiSetProgress("All steps completed 🎉");
}

async function runOneDayFlow({ startIndex = 0 } = {}) {
  insertCustomUI();
  uiSetRetryEnabled(false);
  uiSetStatus("Running");
  uiLog("=== 1 day run start ===");

  const steps = [
    { id: "openDay", title: "エラー日の詳細を開く", run: openNextErrorDay },
    { id: "workHours", title: "勤務時間を入力", run: stepFillWorkingHours },
    { id: "pattern", title: "出勤パターンを🏠リモート出勤に設定", run: stepFillAttendancePattern },
    { id: "pcLog", title: "PCログ理由を選択", run: stepFillPcLogReasons },
    { id: "manhour", title: "工数を残り100%で登録", run: stepFillManhour },
    { id: "apply", title: "申請/保存（下のボタン）", run: clickApplyBottomBar },
  ];

  try {
    await runSteps(steps, startIndex);
    uiLog("=== 1 day run done ===");
  } catch (e) {
    uiLog("=== 1 day run stopped ===");
  }
}

// ---------- multi-day loop ----------
async function runNextDayOnce() {
  await openNextErrorDay();
  await waitSpinnerGone(document);

  await stepFillWorkingHours();
  await stepFillPcLogReasons();
  await stepFillAttendancePattern();
  await stepFillManhour();

  await clickApplyBottomBar();

  await sleep(250);
  checkAndCloseModal();

  await sleep(400);
  // await waitSpinnerGone(document);
}

async function runAllDays({ maxDays = 31 } = {}) {
  insertCustomUI();
  uiSetRetryEnabled(false);
  uiSetStatus("Running");
  uiLog(`=== runAllDays start (maxDays=${maxDays}) ===`);

  for (let i = 0; i < maxDays; i++) {
    if (__tsAbort) {
      uiLog("Aborted by user");
      uiSetStatus("Stopped");
      return;
    }

    if (!hasNextErrorDay()) {
      uiLog("No more warning days found. Done 🎉");
      uiSetStatus("Done");
      uiSetProgress("All days completed 🎉");
      return;
    }

    uiLog(`\n===== Day ${i + 1} =====`);
    try {
      await runNextDayOnce();
      await sleep(300);
    } catch (e) {
      uiLog(`Loop failed on Day ${i + 1}: ${String(e?.message || e)}`);
      uiSetStatus("Failed");
      uiSetRetryEnabled(true);
      throw e;
    }
  }

  uiLog(`Reached maxDays=${maxDays}. Stopping.`);
  uiSetStatus("Done");
}

// ---------- boot ----------
insertCustomUI();

// Use the UI buttons, OR call manually:
// runOneDayFlow();
// runAllDays({ maxDays: 31 });
// =====================
// utils
// =====================
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

// =====================
// your existing helpers (kept, minimal tweaks)
// =====================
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
  await sleep(300);

  const menu = document.querySelector('[role="menu"]');
  if (!menu) throw new Error("selectOption: menu not found");

  const option = [...menu.querySelectorAll('li[role="option"]')].find((li) => {
    const t = li.textContent.trim();
    return t === "自己研鑽や学習目的" || t === "社内会議";
  });

  if (!option) throw new Error("selectOption: option not found");
  click(option);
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

async function fillAttendancePattern() {
  const input =
    document.querySelector('input[placeholder="出勤パターンを選択"]') ||
    document.querySelector("input#_r_i3_");

  if (!input) throw new Error("出勤パターン input not found");

  openComboFromInput(input);
  await selectOptionByText("🏠リモート出勤");
}

function findManhourOpenButtonOnDayPage() {
  const header = [...document.querySelectorAll("h4")].find((h) => h.textContent?.trim() === "工数");
  if (!header) return null;

  // Grab a reasonable container around it
  const container =
    header.closest("div.flex.flex-col") ||
    header.parentElement?.parentElement ||
    header.parentElement;

  if (!container) return null;

  // Button text is "入力"
  const btn = [...container.querySelectorAll("button")].find((b) =>
    b.textContent?.trim().startsWith("入力")
  );

  return btn || null;
}

// =====================
// 工数 (modal) logic
// =====================
async function openManhourModal() {
  const btn = findManhourOpenButtonOnDayPage();
  if (!btn) throw new Error("工数の「入力」ボタンが見つからない（工数ブロック内）");

  click(btn);

  // 1) wait any modal to exist
  await waitFor(() => getTopmostModal(), { name: "any modal-content" });

  // 2) wait until the *topmost* modal looks like manhour
  const modal = await waitFor(() => {
    const m = getTopmostModal();
    return modalLooksLikeManhour(m) ? m : null;
  }, { timeout: 1500, name: "manhour modal-content" });

  // 3) wait loading fully finished (global + modal)
  // spinner can be global, so check document too
  await waitSpinnerGone(document);
  await waitSpinnerGone(modal);

  // 4) wait until modal content is "ready"
  // ready signals: OK exists, or slider exists, or 残り100% button exists
  await waitFor(() => {
    const ok = findOkButton(modal);
    const slider = modal.querySelector('input[type="range"][aria-label="percentage-slider"]');
    const remaining = findRemaining100Button(modal);
    return ok && (slider || remaining || modal.textContent.includes("残り"));
  }, { timeout: 2000, name: "manhour modal ready (OK + slider/remaining)" });

  // one more spinner check after UI mounts
  await waitSpinnerGone(document);
  await waitSpinnerGone(modal);

  return modal;
}

function hasManhourRows(modal) {
  return !!modal.querySelector(
    ".flex.justify-between.items-center.px-4.py-3.border-b.border-primary"
  );
}



function getTopmostModal() {
  // If multiple modals exist, pick the last one in DOM (often topmost)
  const modals = [...document.querySelectorAll(".modal-content")];
  if (modals.length === 0) return null;
  return modals[modals.length - 1];
}

function modalLooksLikeManhour(modal) {
  if (!modal) return false;

  // strongest signals in your pasted DOM:
  // - title contains 工数登録
  // - or body contains 残り100%
  // - or has percentage slider aria-label
  const title = modal.querySelector(".modal-title")?.textContent?.trim() || "";
  const hasSlider = !!modal.querySelector('input[type="range"][aria-label="percentage-slider"]');
  const hasRemaining = modal.textContent.includes("残り100%");
  const hasKousuuWord = title.includes("工数") || modal.textContent.includes("工数登録");

  return (hasKousuuWord && (hasSlider || hasRemaining)) || title.includes("工数登録");
}

async function openManhourModal() {
  const btn = findManhourOpenButtonOnDayPage();
  if (!btn) throw new Error("工数の「入力」ボタンが見つからない（工数ブロック内）");

  click(btn);

  // wait some modal to appear
  await waitFor(() => getTopmostModal(), { name: "any modal-content" });

  let modal = getTopmostModal();
  await waitSpinnerGone(modal);

  // Sometimes another modal appears first (validation, etc).
  // So: wait a bit for the manhour modal to become topmost.
  modal = await waitFor(
    () => {
      const m = getTopmostModal();
      if (!m) return null;
      return modalLooksLikeManhour(m) ? m : null;
    },
    { timeout: 12000, name: "manhour modal-content" }
  );

  await waitSpinnerGone(modal);
  return modal;
}

function findOkButton(modal) {
  return [...modal.querySelectorAll("button")].find((b) => b.textContent?.trim() === "OK") || null;
}

function findRemaining100Button(modal) {
  // there can be more than one; pick the one that literally contains 残り100%
  return (
    [...modal.querySelectorAll("button")].find((b) => b.textContent?.trim().includes("残り100%")) ||
    null
  );
}






async function ensureManhourIs100AndSubmit(modal) {
  // Wait for OK to exist first (modal is mounted)
  const okBtn = await waitFor(() => findOkButton(modal), { name: "OK button" });

  // Wait a bit for remaining button to appear (it may be delayed)
  // But don't fail if it never appears (already 100% state / different UI)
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

  // OK should become enabled when allocation is complete
  await waitFor(() => !okBtn.disabled, { name: "OK enabled" });

  uiLog("工数: clicking OK");
  click(okBtn);

  await sleep(150);
  await waitSpinnerGone(document);

  // wait modal to close (optional, but helps prevent next-step racing)
  await waitFor(() => {
    const top = getTopmostModal();
    return !top || !modalLooksLikeManhour(top);
  }, { timeout: 20000, name: "manhour modal close" });
}

async function fillManhour100() {
  const modal = await openManhourModal();

  // rows might appear slightly after ready, so allow a small wait
  await waitFor(() => hasManhourRows(modal) || modal.textContent.includes("プロジェクト名"), {
    timeout: 8000,
    name: "manhour rows/header",
  });

  if (!hasManhourRows(modal)) {
    throw new Error("工数の行が無い（未設定）→ セットアップ必要");
  }

  await ensureManhourIs100AndSubmit(modal);
}

// optional: if your system shows an extra confirmation modal about missing manhour, etc.
function checkAndCloseModal() {
  const modal = document.querySelector(".modal-content");
  if (modal && modal.textContent.includes("工数を入力してください")) {
    const submitButton = modal.querySelector(".modal-footer button:last-child");
    if (submitButton) click(submitButton);
  }
}

// =====================
// UI overlay + runner
// =====================
let __tsAbort = false;
let __tsLastFailedIndex = null;

function insertCustomUI() {
  if (document.getElementById("customUI")) return;

  const div = document.createElement("div");
  div.setAttribute(
    "style",
    [
      "position: fixed",
      "top: 50px",
      "left: 50%",
      "transform: translateX(-50%)",
      "width: 460px",
      "background: white",
      "padding: 10px",
      "border: 1px solid black",
      "border-radius: 10px",
      "z-index: 10000",
      "box-shadow: 0 12px 35px rgba(0,0,0,.25)",
      "font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
    ].join(";")
  );
  div.setAttribute("id", "customUI");

  div.innerHTML = `
    <div style="display:flex; align-items:center; gap:8px;">
      <div style="font-weight:700;">Timesheet Autofill</div>
      <div id="tsStatus" style="margin-left:auto; font-size:12px; color:#555;">Idle</div>
    </div>

    <div id="tsProgress" style="margin-top:6px; font-size:13px;">—</div>

    <pre id="tsLog" style="margin-top:8px; white-space:pre-wrap; font-size:12px; background:#fafafa; border:1px solid #eee; padding:8px; border-radius:8px; max-height:220px; overflow:auto;"></pre>

    <div style="display:flex; gap:8px; margin-top:10px;">
      <button id="tsStart" style="flex:1; height:38px; background:#007bff; color:white; border:none; border-radius:8px;">Start</button>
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
  div.querySelector("#tsStart").addEventListener("click", async () => {
    __tsAbort = false;
    __tsLastFailedIndex = null;
    div.querySelector("#tsRetry").disabled = true;
    await runAll();
  });
  div.querySelector("#tsRetry").addEventListener("click", async () => {
    if (__tsLastFailedIndex == null) return;
    __tsAbort = false;
    div.querySelector("#tsRetry").disabled = true;
    await runAll({ startIndex: __tsLastFailedIndex });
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

async function runSteps(steps, startIndex = 0) {
  for (let i = startIndex; i < steps.length; i++) {
    if (__tsAbort) throw new Error("Aborted by user");

    const step = steps[i];
    uiSetStatus("Running");
    uiSetProgress(`Step ${i + 1}/${steps.length}: ${step.title}`);
    uiLog(`→ ${step.id}: ${step.title}`);

    try {
      await step.run();
      uiLog(`✓ done: ${step.id}`);
    } catch (e) {
      __tsLastFailedIndex = i;
      uiSetStatus("Failed");
      uiLog(`✗ failed: ${step.id}\n  ${String(e?.message || e)}`);

      const retryBtn = document.getElementById("tsRetry");
      if (retryBtn) retryBtn.disabled = false;

      throw e;
    }
  }

  uiSetStatus("Done");
  uiSetProgress("All steps completed 🎉");
}

// =====================
// main flow (your fillDay but step-based)
// =====================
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

  // wait page/content to switch
  await sleep(300);
  await waitSpinnerGone(document);
  await waitFor(
    () => document.querySelector('div[role="tabpanel"][aria-hidden="false"]'),
    { name: "tabpanel visible" }
  );
}

async function fillPcLogReasons() {
  const inputs = document.querySelectorAll('input[name*="pcLogDiscrepancy"]');
  for (const input of inputs) {
    openComboFromInput(input);
    await selectOption();
    await sleep(100);
  }
}

async function clickApplyBottomBar() {
  const bottomNavbar = document.querySelector(".sticky.bottom-0");
  if (!bottomNavbar) throw new Error("bottom navbar not found");

  const applyBtn = bottomNavbar.querySelector(".btn-primary");
  if (!applyBtn) throw new Error("bottom .btn-primary not found");

  click(applyBtn);
  await sleep(200);
  await waitSpinnerGone(document);
}

// orchestrator
async function runAll({ startIndex = 0 } = {}) {
  insertCustomUI();
  uiLog("=== run start ===");

  const steps = [
    { id: "openDay", title: "エラー日の詳細を開く", run: openNextErrorDay },
    { id: "workHours", title: "勤務時間を入力", run: async () => fillWorkingHours() },
    { id: "pcLog", title: "PCログ理由を選択", run: fillPcLogReasons },
    { id: "pattern", title: "出勤パターンを🏠リモート出勤に設定", run: fillAttendancePattern },
    { id: "manhour", title: "工数を残り100%で登録", run: fillManhour100 },
    { id: "apply", title: "申請/保存（下のボタン）", run: clickApplyBottomBar },
  ];

  try {
    await runSteps(steps, startIndex);
    uiLog("=== run done ===");
  } catch (e) {
    uiLog("=== run stopped ===");
  }
}

// ===== if you want it to show immediately =====
// insertCustomUI();
// (then click Start in the overlay)
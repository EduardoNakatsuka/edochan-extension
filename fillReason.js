function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
};

function openComboFromInput(input) {
  const combo = input.closest('[role="combobox"]') ?? input.parentElement;
  if (!combo) throw new Error("No combobox wrapper found");
  input.focus();
  // Some libs open on mousedown/pointerdown, not click
  combo.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  combo.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  combo.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  combo.dispatchEvent(new MouseEvent("click", { bubbles: true }));

  input.focus();
};




function insertCustomUI() {
  const div = document.createElement('div');
  div.innerHTML = `
    <p>Fill next clear day with reason why you サボり instead of working or overworked</p>
    <button id="fillNextDay" style="width: 100%; height: 40px; background-color: #007bff; color: white; border: none; border-radius: 4px;">Fill next day</button>
  `;
  div.setAttribute('style', 'position: fixed; top: 50px; left: 50%; width: 400px; height: 200px; background: white; padding: 5px; border: 1px solid black; z-index: 10000;');
  div.setAttribute('id', 'customUI');

  // document.getElementById('fillNextDay').addEventListener('click', () => { fillDay(); });
  document.body.appendChild(div);
};


function fillWorkingHours() {
  // start work
  const input = document.querySelector('input[name="generalClockPunches.0.punchedAt"]');
  // rand from 09:00 to 09:10
  input.value = '09:0' + Math.floor(Math.random() * 10);
  input.setAttribute('value', input.value);
  input.dispatchEvent(new PointerEvent("focusout", { bubbles: true }));

  // end work
  const input2 = document.querySelector('input[name="generalClockPunches.1.punchedAt"]');
  // rand from 18:00 to 18:10
  input2.value = '18:0' + Math.floor(Math.random() * 10);
  input2.setAttribute('value', input2.value);
  input2.dispatchEvent(new PointerEvent("focusout", { bubbles: true }));
};


function checkIfLoading () {
 const loading = document.querySelector('.spinner-border');
};

function checkAndCloseModal() {
{/* <div class="modal-content"><div class="modal-body"><div class="mb-4">次のエラーがあります。申請してよろしいですか？</div><ul class="list-disc"><li class="text-primary">工数を入力してください</li></ul></div><div class="modal-footer"><button class="relative inline-flex cursor-pointer select-none items-center justify-center whitespace-nowrap rounded-[4px] text-center align-middle no-underline transition-all duration-150 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-blue-300 focus-visible:ring-offset-transparent disabled:cursor-default aria-disabled:cursor-default py-2xs bg-action-secondary border-primary border text-primary hover:bg-gray-200 active:bg-action-secondary disabled:text-disabled disabled:bg-disabled aria-disabled:text-disabled aria-disabled:bg-disabled h-[34px] px-sm text-md gap-x-1.5 leading-[21px]" type="button">キャンセル</button><button class="relative inline-flex cursor-pointer select-none items-center justify-center whitespace-nowrap rounded-[4px] text-center align-middle no-underline transition-all duration-150 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-blue-300 focus-visible:ring-offset-transparent disabled:cursor-default aria-disabled:cursor-default py-2xs bg-warning-yellow border border-yellow-700 text-black hover:border-yellow-300 hover:bg-yellow-300 active:bg-warning-yellow active:border-yellow-700 disabled:text-disabled disabled:bg-disabled disabled:border-primary disabled:border aria-disabled:text-disabled aria-disabled:bg-disabled aria-disabled:border-primary aria-disabled:border h-[34px] px-sm text-md gap-x-1.5 leading-[21px]" type="button">申請</button></div></div> */}
  const modal = document.querySelector('.modal-content');
  // check if textContent contains "工数を入力してください"
  if (modal && modal.textContent.includes("工数を入力してください")) {
    // click 申請 button
    const submitButton = modal.querySelector('.modal-footer button:last-child');
    submitButton.click();
    // const cancelButton = modal.querySelector('.modal-footer button:first-child');
    // cancelButton.click();
    // return true;
  }
  // return false;
};


async function selectOption() {
  await sleep(500);

  const menu = document.querySelector('[role="menu"]');

  const option = [...menu.querySelectorAll('li[role="option"]')]
    .find(li => li.textContent.trim() === '自己研鑽や学習目的' || li.textContent.trim() === '社内会議');

  option.click();
};

async function selectOptionByText(text) {
  // wait for menu to appear
  for (let i = 0; i < 20; i++) {
    const menu = document.querySelector('[role="menu"]');
    if (menu) break;
    await sleep(50);
  }

  const menu = document.querySelector('[role="menu"]');
  if (!menu) throw new Error("Menu not found");

  const option = [...menu.querySelectorAll('li[role="option"]')]
    .find((li) => li.textContent.trim() === text);

  if (!option) {
    const available = [...menu.querySelectorAll('li[role="option"]')].map((li) =>
      li.textContent.trim()
    );
    throw new Error(`Option "${text}" not found. Available: ${available.join(" / ")}`);
  }

  option.click();

  // some libs only commit on blur/focusout
  option.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  option.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await sleep(50);
}

async function fillAttendancePattern() {
  // 出勤パターン input
  const input =
    document.querySelector('input[placeholder="出勤パターンを選択"]') ||
    document.querySelector('input#_r_i3_');

  openComboFromInput(input);
  await selectOptionByText("🏠リモート出勤");
};


async function fillDay() {
  const table = document.querySelector('.table-fixed')

  const svg = table.querySelector('.fa-triangle-exclamation')
  const tr = svg.closest('tr')
  tr.querySelector('.btn-primary').click();

  // sleep
  await sleep(2000);

  // this is the main grid everything will live on:
  // <div role="tabpanel" aria-hidden="false" class="flex min-h-0 flex-1 flex-col">
  const mainGrid = document.querySelector('div[role="tabpanel"][aria-hidden="false"].flex.min-h-0.flex-1.flex-col');
  // if not there, sth went wrong
  
  // gap-s sm:gap-m px-l py-m flex min-h-0 flex-1 flex-col overflow-y-auto bg-white
  // const mainGrid = document.querySelector('.gap-s.sm\\:gap-m.px-l.py-m.flex.min-h-0.flex-1.flex-col.overflow-y-auto.bg-white');

  // make it a promise later
  fillWorkingHours();



  // a bunch of inputs are possible so:
  // if inputs . name . contains "pcLogDiscrepancy" it's supposed to be selected an option
  const inputs = document.querySelectorAll('input[name*="pcLogDiscrepancy"]');
  for (const input of inputs) {
    openComboFromInput(input);
    await selectOption();
  }


  fillAttendancePattern();
  
  // after filling this fill where you worked
  
  
  // const input = document.querySelector(
  //   'input[name="pcLogDiscrepancy.noUsedPcWholeWorkDayReason"]'
  // );

  // openComboFromInput(input);

  // also possible to exist this modal: usedPcOutOfWorkAfterClockOutReason
  // pcLogDiscrepancy.usedPcOutOfWorkBeforeClockInReason



  // sleep
  // await sleep(500);

  // const menu = document.querySelector('[role="menu"]');

  // const option = [...menu.querySelectorAll('li[role="option"]')]
  //   .find(li => li.textContent.trim() === '社内会議');

  // option.click();

  // sleep
  await sleep(500);

  

  // we need now to fill 工数


  const bottonNavbar = document.querySelector('.sticky.bottom-0');
  bottonNavbar.querySelector('.btn-primary').click();

  // sleep
  await sleep(2000);

  // for going for every days we can wait and check for the 申請しました toast to appear...
  // inject a UI for (go to next day...) open it on command, after filling that day, reopen it?

  // destroy the customUI
  const customUI = document.querySelector('#customUI');
  if (customUI) customUI.remove();
};

fillDay();
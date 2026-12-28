/**
 * Personal Finance — Phase 8: "My plan" — where my next pound goes, goals (the car first), target mix,
 * funds & gold, "Can I afford it?", subscriptions, inflation and a net-worth projection.
 *
 * Add this as a new file "Phase8" in the same Apps Script project (it reuses Setup.gs and Phases 2–7).
 * Then run setupPhase8 once.
 *
 * What it adds:
 *   - A "Funds & gold" account: log money you move into a fund or gold as a Transfer (e.g. Bank → Funds & gold).
 *   - "My plan" tab with yellow cells you fill (settings, goals, funds & gold you hold, subscriptions, "Can I afford it?")
 *     and a report that updates itself (on every edit of the yellow cells and every night).
 *   - Net worth now includes funds and gold at today's price.
 *   - Subscription renewals appear in your Google Calendar (3 days before).
 *   - A Dashboard block and new tips on the Coach tab.
 *
 * Rules:
 *   - Never uses money needed for the credit card, Valu, planned items or the rest of this month's budget:
 *     "free money" is the same as "💡 Money you could invest now" on the Portfolio tab.
 *   - Money needed within about a year (the car, the emergency fund) goes to a Shariah money-market fund, not stocks.
 *   - Outside stocks, only Shariah-compliant options are suggested.
 *   - All sums are kept in piasters (whole numbers). Projections are estimates, not promises.
 *
 * Everything runs on Google's servers; your computer does not need to be on.
 */

const P8_TAB = { PLAN: 'My plan' };
const FUNDS_ACCOUNT = 'Funds & gold';

// "My plan" tab layout (rows).
const PL = {
  status: 2,
  setHead: 4, efMonths: 5, efShare: 6, inflation: 7, mmYield: 8, mixStocks: 9, mixMM: 10, mixGold: 11, band: 12,
  murabahaRate: 13, murabahaTerm: 14, fundsGain: 15,
  affHead: 17, affPrice: 18, affHow: 19, affMonths: 20, affKind: 21, affFirst: 22, affLast: 27,
  goalHead: 29, goalHeader: 30, goalFirst: 31, goalLast: 36,
  holdHead: 38, holdHeader: 39, holdFirst: 40, holdLast: 59,
  subHead: 61, subHeader: 62, subFirst: 63, subLast: 82,
  sumHead: 84, sumFirst: 85, sumLast: 94,
  reportFirst: 96,
};
const PLAN_COLS = 11;
const PLAN_DEFAULTS = { efMonths: 3, efShare: 0.5, mixStocks: 0.5, mixMM: 0.4, mixGold: 0.1, band: 0.1, term: 36 };

const EMERGENCY = 'Emergency fund';
const LONG_TERM = 'Long-term';
const HOLD_TYPE = {
  MM: 'Money-market fund (Shariah)', GOLD_FUND: 'Gold fund', GOLD: 'Physical gold (grams)',
  SUKUK: 'Islamic savings / sukuk', OTHER: 'Other',
};
const GOLD_TYPES = [HOLD_TYPE.GOLD_FUND, HOLD_TYPE.GOLD];
const PAY_HOW = { NOW: 'Cash or bank now', CARD: 'Credit card (pay in full)', INST: 'Installments' };
const EVERY_MONTHS = { Month: 1, '3 months': 3, Year: 12 };
const KEEP = { KEEP: 'Keep', REVIEW: 'Review', CANCEL: 'Cancel' };

const RENEWAL_SOON_DAYS = 7;
// Budget limits that are really recurring bills; setupPhase8 moves them once to "Subscriptions & recurring bills".
const RECURRING_SEED = ['Internet bills'];
const CARD_SAFE_USAGE = 0.3; // Keep credit card usage under 30% of the limit.
const SUB_REMINDERS = [3780]; // 3 days before the renewal day, at 09:00.
const STOCK_DROP_CASE = 0.15; // Your own limit: a 10–15% drop. Used for the "sell the stocks for the car" option.
const PROJECTION_MONTHS = [3, 6, 9, 12, 24];
const MAX_WAIT_MONTHS = 120;

// Your own numbers (from our chat): a car for 400,000–500,000 EGP in about 9 months, paid in cash if possible.
const GOAL_SEED = { name: 'Car', from: 400000, upTo: 500000, months: 9, priority: 1 };

const P8_DASH_HEADING = 'MY PLAN — next pound, goals, mix (details on the My plan tab)';
const P8_DASH_ROWS = 12;

const PLAN_DISCLAIMER = {
  en: 'This is a plan from your own numbers to help your decisions — not licensed or guaranteed financial advice. ' +
    'Projections assume you keep saving like your recent months; real results will differ.',
  ar: 'هذه خطة مبنية على أرقامك لمساعدتك في القرار — وليست نصيحة مالية مرخّصة أو مضمونة. ' +
    'التوقعات تفترض أنك ستدخر مثل الشهور الأخيرة، والنتائج الفعلية ستختلف.',
};

// ---------- Setup ----------

function setupPhase8() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(P4_TAB.PORTFOLIO) || typeof summarizeMonth_ !== 'function' || !ss.getSheetByName(P6_TAB.COACH)) {
    notify_('Install Phases 4–6 first', 'Phase 8 needs the Portfolio tab (Phase 4) and the Coach tab (Phase 6). ' +
      'Run setupPhase6, then run this again.');
    return;
  }
  const step = (name, fn) => {
    console.log('Phase 8 step: ' + name);
    ss.toast(name + '…', 'Phase 8 setup', 10);
    return fn();
  };
  step('"Funds & gold" account', () => ensureFundsAccount_(ss));
  step('My plan tab', () => buildPlanTab_(ss));
  step('Recurring bills (Internet) move from Budgets to My plan', () => moveRecurringBudgets_(ss));
  step('Net worth and cash include funds & gold correctly', () => applyPlanFormulas_(ss));
  step('Dashboard', () => addPlanToDashboard_(ss));
  step('Edit trigger', () => installPhase8Triggers_(ss));
  step('First plan', () => refreshPlan_(ss));
  try {
    step('Coach tips', () => refreshCoach_(ss));
  } catch (e) {
    console.log('Coach refresh skipped: ' + e.message);
  }
  console.log('Phase 8 setup finished');
  notify_('Phase 8 ready', 'Open the "My plan" tab. Fill the yellow cells: your goals, any funds or gold you hold, your ' +
    'subscriptions, and (optional) the inflation rate and your fund\'s yearly return. The report updates by itself. ' +
    'Reload the sheet to see the new menu items.');
}

function installPhase8Triggers_(ss) {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'onPlanEdit')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('onPlanEdit').forSpreadsheet(ss).onEdit().create();
}

function refreshPlanNow() {
  refreshPlan_(openFinance_());
  notify_('Updated', 'The "My plan" tab is up to date.');
}

/** Edit trigger: any yellow cell on "My plan" refreshes the report. */
function onPlanEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (sheet.getName() !== P8_TAB.PLAN || e.range.getRow() >= PL.sumHead) return;
  withLock_(() => {
    refreshPlan_(sheet.getParent());
    sheet.getParent().toast('Plan updated ✓', 'My plan', 5);
  });
}

/** Adds the "Funds & gold" account (money I have) and refreshes the form lists. */
function ensureFundsAccount_(ss) {
  if (readAccounts_(ss).some(a => a.name === FUNDS_ACCOUNT)) return;
  const sheet = ss.getSheetByName(TAB.ACCOUNTS);
  const accounts = readAccounts_(ss);
  const row = accounts.length ? accounts[accounts.length - 1].row + 1 : ACCOUNTS_FIRST_ROW;
  sheet.getRange(row, 1, 1, 7).setValues([[FUNDS_ACCOUNT, KIND.HAVE, '', '', '', '',
    'In = money moved into funds or gold; Out = money taken back out (value at today\'s price is on "My plan")']]);
  try {
    updateFormLists();
  } catch (e) {
    console.log('Form lists not updated: ' + e.message);
    const entries = ss.getSheetByName(TAB.ENTRIES);
    if (entries) writeAccountFormulas_(ss, entries);
  }
}

/** The extra part of the net-worth formula on the Portfolio tab (used by Phase 4). */
function planNetWorthExtra_() {
  return `IFERROR('${P8_TAB.PLAN}'!$B$${PL.fundsGain},0)`;
}

/** Re-applies the formulas that know about "Funds & gold" (they live on Phase 3 and 4 tabs). */
function applyPlanFormulas_(ss) {
  ss.getSheetByName(P3_TAB.BUDGETS).getRange(DUES.cash, 2).setFormula(cashBankFormula_());
  ss.getSheetByName(P4_TAB.PORTFOLIO).getRange(PF.netWorth, 2).setFormula(portfolioNetWorthFormula_());
  writeRecurringCalcColumn_(ss);
}

/** Calc column K = "Yes" when an expense is one of your recurring bills (My plan, not set to Cancel). */
function writeRecurringCalcColumn_(ss) {
  const calc = ss.getSheetByName(P2_TAB.CALC);
  const keys = `'${P8_TAB.PLAN}'!$L$${PL.subFirst}:$L$${PL.subLast}`;
  const keep = `'${P8_TAB.PLAN}'!$F$${PL.subFirst}:$F$${PL.subLast}`;
  calc.getRange('K1').setValue('Recurring bill');
  calc.getRange('K2').setFormula(`=ARRAYFORMULA(IF(B2:B="",,IF(COUNTIFS(${keys},D2:D,${keep},"<>${KEEP.CANCEL}")+` +
    `COUNTIFS(${keys},J2:J,${keep},"<>${KEEP.CANCEL}")>0,"${RECURRING_YES}","No")))`);
}

/**
 * One-time move: recurring bills that were set as budget limits (Internet) become rows in
 * "Subscriptions & recurring bills". The limit becomes the bill amount; you type the next renewal date.
 */
function moveRecurringBudgets_(ss) {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('RECURRING_MOVED') === 'yes') return;
  const budgets = ss.getSheetByName(P3_TAB.BUDGETS);
  const plan = ss.getSheetByName(P8_TAB.PLAN);
  const count = BUDGET_LAST_ROW - BUDGET_FIRST_ROW + 1;
  const rows = budgets.getRange(BUDGET_FIRST_ROW, 1, count, 3).getValues();
  const subs = plan.getRange(PL.subFirst, 1, PL.subLast - PL.subFirst + 1, 10).getValues();
  const has = name => subs.some(s => [s[0], s[9]].some(v => String(v).trim().toLowerCase() === name.toLowerCase()));
  rows.forEach(([name, , limit], i) => {
    const bill = String(name).trim();
    if (RECURRING_SEED.indexOf(bill) === -1) return;
    if (!has(bill)) {
      const free = subs.findIndex(s => !String(s[0]).trim() && !String(s[1]).trim());
      if (free === -1) return;
      subs[free] = [bill, Number(limit) || '', 'Month', '', '', KEEP.KEEP, '', '', '', bill];
      plan.getRange(PL.subFirst + free, 1, 1, 6).setValues([subs[free].slice(0, 6)]);
      plan.getRange(PL.subFirst + free, 10).setValue(bill);
    }
    budgets.getRange(BUDGET_FIRST_ROW + i, 1, 1, 3).clearContent();
  });
  props.setProperty('RECURRING_MOVED', 'yes');
}

function buildPlanTab_(ss) {
  let sheet = ss.getSheetByName(P8_TAB.PLAN);
  const isNew = !sheet;
  if (isNew) sheet = ss.insertSheet(P8_TAB.PLAN);
  const list = (values, allowOther) => SpreadsheetApp.newDataValidation().requireValueInList(values, true)
    .setAllowInvalid(!!allowOther).build();
  const heading = (row, text) => sheet.getRange(row, 1, 1, PLAN_COLS).setBackground(HEADING_COLOR).setFontWeight('bold')
    .getCell(1, 1).setValue(text);
  const header = (row, titles) => sheet.getRange(row, 1, 1, titles.length).setValues([titles]).setFontWeight('bold')
    .setBackground('#f1f3f4').setWrap(true);
  const muted = '#5f6368';

  sheet.getRange('A1').setValue('My plan — where my money should go · خطتي المالية').setFontWeight('bold').setFontSize(14);

  // Settings.
  heading(PL.setHead, 'MY SETTINGS (yellow = you can change) · الإعدادات');
  sheet.getRange(PL.setHead, 2, 1, 2).setValues([['Value', 'Meaning']]);
  const settings = [
    [PL.efMonths, 'Emergency fund = this many months of my needs', PLAN_DEFAULTS.efMonths, '0',
      'Needs = must-have spending + installments, from your last 3 months. 3–6 months is the usual advice.'],
    [PL.efShare, 'While the emergency fund is building, it gets this share of free money', PLAN_DEFAULTS.efShare, '0%',
      'The rest goes to your goals, so the car keeps moving too.'],
    [PL.inflation, 'Yearly inflation (optional)', '', '0.0%',
      'Type Egypt\'s latest yearly inflation (CBE or CAPMAS website). Used for "real return" and the cash loss.'],
    [PL.mmYield, 'Yearly return of my money-market fund (optional)', '', '0.0%',
      'See your fund in Thndr. Empty = projections assume 0% growth (the safe way).'],
    [PL.mixStocks, 'Target mix — EGX stocks', PLAN_DEFAULTS.mixStocks, '0%',
      'Long-term money only (not the emergency fund or goal money). Suggested start; change freely.'],
    [PL.mixMM, 'Target mix — money-market fund / Islamic savings', PLAN_DEFAULTS.mixMM, '0%', 'Steady, low risk.'],
    [PL.mixGold, 'Target mix — gold', PLAN_DEFAULTS.mixGold, '0%', 'Protection against a falling pound. 5–15% is common.'],
    [PL.band, 'Tell me to rebalance when a part is off by more than', PLAN_DEFAULTS.band, '0%',
      'Rebalance = bring the mix back to the targets.'],
    [PL.murabahaRate, 'Car murabaha: bank\'s yearly profit rate (optional)', '', '0.0%',
      'Ask an Islamic bank (ADIB, Faisal, Al Baraka) for their "flat" rate. Empty = this option is skipped.'],
    [PL.murabahaTerm, 'Car murabaha: number of months', PLAN_DEFAULTS.term, '0', 'Usually 12–60 months.'],
  ];
  settings.forEach(([row, label, value, format, meaning]) => {
    sheet.getRange(row, 1).setValue(label);
    if (isNew) sheet.getRange(row, 2).setValue(value);
    sheet.getRange(row, 2).setBackground(INPUT_COLOR).setNumberFormat(format);
    sheet.getRange(row, 3).setValue(meaning).setFontColor(muted);
  });
  const holdValue = `$I$${PL.holdFirst}:$I$${PL.holdLast}`;
  sheet.getRange(PL.fundsGain, 1).setValue('Funds & gold: today\'s value minus what the account shows (auto, added to net worth)');
  sheet.getRange(PL.fundsGain, 2).setFormula(`=IF(SUM(${holdValue})>0,SUM(${holdValue})-` +
    `SUMIF(Accounts!$A$5:$A$54,"${FUNDS_ACCOUNT}",Accounts!$F$5:$F$54),0)`).setNumberFormat(EGP_FORMAT);
  sheet.getRange(PL.fundsGain, 3).setValue('So your net worth counts funds and gold at today\'s price, not at what you paid.')
    .setFontColor(muted);

  // Can I afford it?
  heading(PL.affHead, 'CAN I AFFORD IT? Type a price below · هل أقدر أشتريه؟');
  const afford = [
    [PL.affPrice, 'Price (EGP)', EGP_FORMAT, null],
    [PL.affHow, 'How I would pay', '@', list([PAY_HOW.NOW, PAY_HOW.CARD, PAY_HOW.INST])],
    [PL.affMonths, 'Number of installments (only for installments)', '0', null],
    [PL.affKind, 'Need or Want?', '@', list([NEED, WANT])],
  ];
  afford.forEach(([row, label, format, rule]) => {
    sheet.getRange(row, 1).setValue(label);
    const cell = sheet.getRange(row, 2).setBackground(INPUT_COLOR).setNumberFormat(format);
    if (rule) cell.setDataValidation(rule);
  });
  if (isNew) {
    sheet.getRange(PL.affHow, 2).setValue(PAY_HOW.NOW);
    sheet.getRange(PL.affKind, 2).setValue(WANT);
  }

  // Goals.
  heading(PL.goalHead, 'MY GOALS (yellow) — the plan pays them in priority order · أهدافي');
  header(PL.goalHeader, ['Goal', 'Price from (EGP)', 'Price up to (optional)', 'By (date)', 'Already set aside elsewhere',
    'Priority (1 = first)', 'Saved for it (auto)', 'Months left (auto)', 'Needed per month (auto)', 'Status (auto)']);
  const goalRows = PL.goalLast - PL.goalFirst + 1;
  sheet.getRange(PL.goalFirst, 1, goalRows, 6).setBackground(INPUT_COLOR);
  sheet.getRange(PL.goalFirst, 2, goalRows, 2).setNumberFormat(EGP_FORMAT);
  sheet.getRange(PL.goalFirst, 4, goalRows, 1).setNumberFormat(DATE_FORMAT)
    .setDataValidation(SpreadsheetApp.newDataValidation().requireDate().build());
  sheet.getRange(PL.goalFirst, 5, goalRows, 1).setNumberFormat(EGP_FORMAT);
  sheet.getRange(PL.goalFirst, 6, goalRows, 1).setDataValidation(list(['1', '2', '3', '4', '5']));
  sheet.getRange(PL.goalFirst, 7, goalRows, 1).setNumberFormat(EGP_FORMAT);
  sheet.getRange(PL.goalFirst, 8, goalRows, 1).setNumberFormat('0');
  sheet.getRange(PL.goalFirst, 9, goalRows, 1).setNumberFormat(EGP_FORMAT);
  if (isNew) {
    const [y, m, d] = cairoNow_().split('-').map(Number);
    const by = dateParts_(y, m + GOAL_SEED.months, d);
    sheet.getRange(PL.goalFirst, 1, 1, 6).setValues([[GOAL_SEED.name, GOAL_SEED.from, GOAL_SEED.upTo, by.date, '',
      String(GOAL_SEED.priority)]]);
  }

  // Funds, gold and savings.
  heading(PL.holdHead, 'FUNDS, GOLD & ISLAMIC SAVINGS I HOLD (yellow) — update the price once a week · صناديق وذهب');
  header(PL.holdHeader, ['Name (e.g. fund name)', 'Type', 'Purpose', 'Units (or grams)', 'Price per unit (EGP)',
    'Price date', 'Total I paid (EGP)', 'Bought on', 'Value now (auto)', 'Profit/loss (auto)', 'Profit/loss % (auto)']);
  const holdRows = PL.holdLast - PL.holdFirst + 1;
  sheet.getRange(PL.holdFirst, 1, holdRows, 8).setBackground(INPUT_COLOR);
  sheet.getRange(PL.holdFirst, 2, holdRows, 1).setDataValidation(list(Object.keys(HOLD_TYPE).map(k => HOLD_TYPE[k])));
  sheet.getRange(PL.holdFirst, 4, holdRows, 1).setNumberFormat('#,##0.####');
  sheet.getRange(PL.holdFirst, 5, holdRows, 1).setNumberFormat('#,##0.00##');
  sheet.getRange(PL.holdFirst, 6, holdRows, 1).setNumberFormat(DATE_FORMAT);
  sheet.getRange(PL.holdFirst, 7, holdRows, 1).setNumberFormat(EGP_FORMAT);
  sheet.getRange(PL.holdFirst, 8, holdRows, 1).setNumberFormat(DATE_FORMAT);
  const holdFormulas = [];
  for (let r = PL.holdFirst; r <= PL.holdLast; r++) {
    holdFormulas.push([`=IF(AND(ISNUMBER(D${r}),ISNUMBER(E${r})),ROUND(D${r}*E${r},2),"")`,
      `=IF(AND(ISNUMBER(I${r}),ISNUMBER(G${r})),I${r}-G${r},"")`, `=IF(AND(ISNUMBER(J${r}),N(G${r})>0),J${r}/G${r},"")`]);
  }
  sheet.getRange(PL.holdFirst, 9, holdRows, 3).setFormulas(holdFormulas);
  sheet.getRange(PL.holdFirst, 9, holdRows, 2).setNumberFormat(EGP_FORMAT);
  sheet.getRange(PL.holdFirst, 11, holdRows, 1).setNumberFormat('0.0%');

  // Subscriptions & recurring bills.
  heading(PL.subHead, 'SUBSCRIPTIONS & RECURRING BILLS (yellow) — they count in monthly limits only, never weekly · ' +
    'الاشتراكات والفواتير المتكررة');
  header(PL.subHeader, ['Name', 'Amount (EGP)', 'Every', 'Next renewal', 'Paid with', 'Keep?', 'Per month (auto)',
    'Per year (auto)', 'Days left (auto)', 'Logged in the form as (category or item)', 'Paid this month (auto)']);
  const subRows = PL.subLast - PL.subFirst + 1;
  sheet.getRange(PL.subFirst, 1, subRows, 6).setBackground(INPUT_COLOR);
  sheet.getRange(PL.subFirst, 10, subRows, 1).setBackground(INPUT_COLOR).setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInRange(ss.getSheetByName(P3_TAB.BUDGETS).getRange(BUDGET_FIRST_ROW, BUDGET_OPTIONS_COL, 300, 1), true)
    .setAllowInvalid(true).build());
  sheet.getRange(PL.subFirst, 2, subRows, 1).setNumberFormat(EGP_FORMAT);
  sheet.getRange(PL.subFirst, 3, subRows, 1).setDataValidation(list(Object.keys(EVERY_MONTHS)));
  sheet.getRange(PL.subFirst, 4, subRows, 1).setNumberFormat(DATE_FORMAT)
    .setDataValidation(SpreadsheetApp.newDataValidation().requireDate().build());
  const payWith = readColumn_(ss.getSheetByName(TAB.LISTS), 3);
  if (payWith.length) sheet.getRange(PL.subFirst, 5, subRows, 1).setDataValidation(list(payWith, true));
  sheet.getRange(PL.subFirst, 6, subRows, 1).setDataValidation(list([KEEP.KEEP, KEEP.REVIEW, KEEP.CANCEL]));
  const monthSum = (col, r) => `SUMIFS(${CALC.amount},${CALC.type},"${TYPE.EXPENSE}",${CALC.date},">="&(EOMONTH(TODAY(),-1)+1),` +
    `${CALC.date},"<="&EOMONTH(TODAY(),0),Calc!$${col}$2:$${col},$L${r})`;
  const subFormulas = [];
  for (let r = PL.subFirst; r <= PL.subLast; r++) {
    subFormulas.push([`=IF(AND(ISNUMBER(B${r}),C${r}<>""),B${r}/IF(C${r}="Year",12,IF(C${r}="3 months",3,1)),"")`,
      `=IF(ISNUMBER(G${r}),G${r}*12,"")`, `=IF(ISNUMBER(D${r}),D${r}-TODAY(),"")`]);
  }
  sheet.getRange(PL.subFirst, 7, subRows, 3).setFormulas(subFormulas);
  const paidFormulas = [];
  for (let r = PL.subFirst; r <= PL.subLast; r++) {
    paidFormulas.push([`=IF($L${r}="","",IF(ISNUMBER(SEARCH("${ITEM_SEP}",$L${r})),${monthSum('D', r)},` +
      `${monthSum('J', r)}))`, `=IF($A${r}="","",IF($J${r}<>"",$J${r},$A${r}))`]);
  }
  sheet.getRange(PL.subFirst, 11, subRows, 2).setFormulas(paidFormulas);
  sheet.getRange(PL.subFirst, 7, subRows, 2).setNumberFormat(EGP_FORMAT);
  sheet.getRange(PL.subFirst, 9, subRows, 1).setNumberFormat('0');
  sheet.getRange(PL.subFirst, 11, subRows, 1).setNumberFormat(EGP_FORMAT);
  sheet.getRange(PL.subHeader, 12).setValue('Key (auto)');
  sheet.hideColumns(12);

  heading(PL.sumHead, 'SUMMARY (auto — also on the Dashboard) · الملخص');

  sheet.setColumnWidth(1, 430);
  sheet.setColumnWidths(2, PLAN_COLS - 1, 120);
  sheet.setColumnWidth(3, 150);
  sheet.getRange(PL.setHead + 1, 3, PL.fundsGain - PL.setHead, 1).setWrap(false);
  updatePurposeChoices_(ss);
}

/** The Purpose dropdown for funds & gold: Emergency fund, Long-term and every goal name. */
function updatePurposeChoices_(ss) {
  const sheet = ss.getSheetByName(P8_TAB.PLAN);
  const goals = sheet.getRange(PL.goalFirst, 1, PL.goalLast - PL.goalFirst + 1, 1).getValues()
    .map(r => String(r[0]).trim()).filter(Boolean);
  const values = [EMERGENCY, LONG_TERM].concat(goals.filter(g => g !== EMERGENCY && g !== LONG_TERM));
  sheet.getRange(PL.holdFirst, 3, PL.holdLast - PL.holdFirst + 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(values, true).setAllowInvalid(true).build());
}

// ---------- Reading the tab ----------

/** A yellow percentage cell: "30" and "30%" both mean 30%. Empty → fallback. */
function normPct_(value, fallback) {
  if (value === '' || value === null || value === undefined || isNaN(Number(value))) return fallback;
  const n = Number(value);
  return n > 1 ? n / 100 : n;
}

function readPlanSettings_(sheet) {
  const v = row => sheet.getRange(row, 2).getValue();
  const num = (row, fallback) => (v(row) === '' || isNaN(Number(v(row))) ? fallback : Number(v(row)));
  let mix = {
    stocks: normPct_(v(PL.mixStocks), PLAN_DEFAULTS.mixStocks),
    mm: normPct_(v(PL.mixMM), PLAN_DEFAULTS.mixMM),
    gold: normPct_(v(PL.mixGold), PLAN_DEFAULTS.mixGold),
  };
  const sum = mix.stocks + mix.mm + mix.gold;
  mix = sum > 0 ? { stocks: mix.stocks / sum, mm: mix.mm / sum, gold: mix.gold / sum } :
    { stocks: PLAN_DEFAULTS.mixStocks, mm: PLAN_DEFAULTS.mixMM, gold: PLAN_DEFAULTS.mixGold };
  return {
    efMonths: Math.max(0, num(PL.efMonths, PLAN_DEFAULTS.efMonths)),
    efShare: Math.min(1, Math.max(0, normPct_(v(PL.efShare), PLAN_DEFAULTS.efShare))),
    inflation: normPct_(v(PL.inflation), null),
    mmYield: normPct_(v(PL.mmYield), 0),
    mmYieldTyped: v(PL.mmYield) !== '',
    mix,
    mixTyped: Math.abs(sum - 1) < 0.005,
    band: normPct_(v(PL.band), PLAN_DEFAULTS.band),
    murabahaRate: normPct_(v(PL.murabahaRate), null),
    murabahaTerm: Math.max(1, Math.round(num(PL.murabahaTerm, PLAN_DEFAULTS.term))),
    afford: {
      price: Math.round((Number(v(PL.affPrice)) || 0) * 100),
      how: String(v(PL.affHow) || PAY_HOW.NOW),
      months: Math.max(0, Math.round(Number(v(PL.affMonths)) || 0)),
      kind: String(v(PL.affKind) || WANT),
    },
  };
}

function readHoldings_(sheet) {
  return sheet.getRange(PL.holdFirst, 1, PL.holdLast - PL.holdFirst + 1, 8).getValues()
    .map(([name, type, purpose, units, price, priceDate, paid, bought], i) => ({
      row: PL.holdFirst + i,
      name: String(name).trim(),
      type: String(type).trim() || HOLD_TYPE.OTHER,
      purpose: String(purpose).trim() || LONG_TERM,
      value: Number(units) > 0 && Number(price) > 0 ? Math.round(Number(units) * Number(price) * 100) : 0,
      paid: Math.round((Number(paid) || 0) * 100),
      priceKey: dayKey_(priceDate),
      boughtKey: dayKey_(bought),
      hasPrice: Number(units) > 0 && Number(price) > 0,
    }))
    .filter(h => h.name || h.value > 0 || h.paid > 0);
}

function readGoals_(sheet) {
  return sheet.getRange(PL.goalFirst, 1, PL.goalLast - PL.goalFirst + 1, 6).getValues()
    .map(([name, from, upTo, by, aside, priority], i) => ({
      row: PL.goalFirst + i,
      name: String(name).trim(),
      from: Math.round((Number(from) || 0) * 100),
      upTo: Math.round((Number(upTo) || 0) * 100),
      byKey: dayKey_(by),
      aside: Math.round((Number(aside) || 0) * 100),
      priority: Number(priority) || 5,
    }))
    .filter(g => g.name && g.from > 0);
}

function readSubscriptions_(sheet) {
  return sheet.getRange(PL.subFirst, 1, PL.subLast - PL.subFirst + 1, 11).getValues()
    .map(([name, amount, every, next, paidWith, keep, , , , loggedAs, paidMonth], i) => ({
      row: PL.subFirst + i,
      name: String(name).trim(),
      amount: Math.round((Number(amount) || 0) * 100),
      every: String(every).trim(),
      nextKey: dayKey_(next),
      paidWith: String(paidWith).trim(),
      keep: String(keep).trim() || KEEP.KEEP,
      key: String(loggedAs).trim() || String(name).trim(),
      paidMonth: Math.round((Number(paidMonth) || 0) * 100),
    }))
    .filter(s => s.name && s.amount > 0);
}

/** Lower-case form names (category or "Category › Item") of recurring bills you keep. Used by the daily email. */
function recurringKeys_(ss) {
  const sheet = ss.getSheetByName(P8_TAB.PLAN);
  if (!sheet) return [];
  return readSubscriptions_(sheet).filter(s => s.keep !== KEEP.CANCEL).map(s => s.key.toLowerCase());
}

/** Daily email: every recurring bill, what it costs, when it renews and whether it is paid this month. */
function recurringEmailSection_(ss) {
  const sheet = ss.getSheetByName(P8_TAB.PLAN);
  if (!sheet) return '';
  const subs = readSubscriptions_(sheet).filter(s => s.keep !== KEEP.CANCEL);
  if (!subs.length) {
    return '<p>No recurring bills yet. Add them on the "My plan" tab → Subscriptions & recurring bills.</p>';
  }
  const today = cairoNow_();
  const rows = subs.map(s => {
    const days = s.nextKey ? daysBetween_(today, s.nextKey) : null;
    const next = s.nextKey ? `${niceKey_(s.nextKey)} (${days === 0 ? 'today' : days + ' days'})` :
      '<span style="color:#d93025">type the date on My plan</span>';
    return [esc_(s.name), egp_(s.amount / 100), esc_(s.every || '—'), next,
      s.paidMonth > 0 ? `✓ ${egp_(s.paidMonth / 100)}` : 'not yet'];
  });
  const perMonth = subs.reduce((t, s) => t + Math.round(s.amount / (EVERY_MONTHS[s.every] || 1)), 0);
  return table_(['Bill', 'Amount', 'Every', 'Next', 'Paid this month'], rows, [1]) +
    `<p>About ${egp_(perMonth / 100)} EGP a month in total. These count in your <b>monthly</b> limits only, not the weekly ones.</p>`;
}

/** Moves passed renewal dates forward (e.g. a monthly one renewed on the 5th → the 5th of next month). */
function rollSubscriptionDates_(ss) {
  const sheet = ss.getSheetByName(P8_TAB.PLAN);
  const today = cairoNow_();
  readSubscriptions_(sheet).forEach(s => {
    const months = EVERY_MONTHS[s.every];
    if (!s.nextKey || !months || s.nextKey >= today) return;
    const next = rollDateKey_(s.nextKey, months, today);
    const [y, m, d] = next.split('-').map(Number);
    sheet.getRange(s.row, 4).setValue(new Date(y, m - 1, d));
  });
}

/** Your recent months: average saved, needs, spending and income (piasters), from the Coach's month summaries. */
function planHistory_(ss, today) {
  const rows = readCalcRows_(ss);
  const settings = readCoachSettings_(ss);
  const opts = { needs: readNeeds_(ss), smallCash: settings.smallCash, unusual: settings.unusual };
  const thisMonth = monthOf_(today);
  const months = [1, 2, 3].map(i => summarizeMonth_(rows, addMonths_(thisMonth, -i), opts)).filter(s => s.entries > 0 && s.income > 0);
  const avg = field => (months.length ? Math.round(months.reduce((t, s) => t + s[field], 0) / months.length) : 0);
  if (months.length) {
    return { months: months.length, estimated: false, saved: avg('saved'), installments: avg('installments'),
      needs: Math.round(months.reduce((t, s) => t + s.need + s.installments, 0) / months.length),
      spend: avg('spend'), income: avg('income') };
  }
  // No full month yet: use your saving goal and your monthly budget until real months exist.
  const budget = readBudgetList_(ss).filter(b => b.name.toLowerCase() === ALL_SPENDING.toLowerCase() && b.period === 'Monthly')[0];
  const valu = readValu_(ss);
  const installments = valu && valu.monthsLeft > 0 ? valu.amount : 0;
  return { months: 0, estimated: true, saved: settings.goal, installments,
    needs: (budget ? budget.limit : 0) + installments, spend: budget ? budget.limit : 0, income: 0 };
}

// ---------- Pure calculations (no Google services, so testPlanMath can check them) ----------

/** The same day n months later; the 31st becomes the last day of a shorter month. */
function addMonthsKey_(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const last = dateParts_(y, m + n + 1, 0).day;
  return dateParts_(y, m + n, Math.min(d, last)).key;
}

/** Whole months from one day to another (0 if the date has passed). */
function monthsBetween_(fromKey, toKey) {
  const [y1, m1, d1] = fromKey.split('-').map(Number);
  const [y2, m2, d2] = toKey.split('-').map(Number);
  let n = (y2 - y1) * 12 + (m2 - m1);
  if (d2 < d1) n--;
  return Math.max(0, n);
}

/** Next renewal on or after today, stepping `months` at a time from the original day. */
function rollDateKey_(key, months, todayKey) {
  let next = key;
  for (let i = 1; next < todayKey && i < 1200; i++) next = addMonthsKey_(key, months * i);
  return next;
}

function monthlyRate_(yearly) {
  return yearly > 0 ? Math.pow(1 + yearly, 1 / 12) - 1 : 0;
}

/** Money after n months: start grows, and `monthly` is added at the end of each month (piasters). */
function futureValue_(start, monthly, months, yearly) {
  const r = monthlyRate_(yearly);
  if (!r) return Math.round(start + monthly * months);
  const g = Math.pow(1 + r, months);
  return Math.round(start * g + monthly * (g - 1) / r);
}

/** Like futureValue_, plus `boost` a month once `boostAfter` months have passed (Valu finished → you save more). */
function savingsAt_(start, monthly, months, yearly, boostAfter, boost) {
  const extra = boost > 0 && months > boostAfter ? futureValue_(0, boost, months - boostAfter, yearly) : 0;
  return futureValue_(start, monthly, months, yearly) + extra;
}

/** Months until savings reach the target (null = not within 10 years). */
function monthsToReach_(start, monthly, target, yearly, boostAfter, boost) {
  for (let n = 0; n <= MAX_WAIT_MONTHS; n++) {
    if (savingsAt_(start, monthly, n, yearly, boostAfter || 0, boost || 0) >= target) return n;
  }
  return null;
}

/** Monthly saving needed to reach the target in n months. */
function monthlyNeeded_(start, target, months, yearly) {
  if (months <= 0) return Math.max(0, target - start);
  const r = monthlyRate_(yearly);
  const g = r ? Math.pow(1 + r, months) : 1;
  const factor = r ? (g - 1) / r : months;
  return Math.max(0, Math.ceil((target - start * g) / factor));
}

/** Murabaha with a "flat" yearly profit rate, as Egyptian banks usually quote it. */
function murabaha_(financed, flatRate, termMonths) {
  if (!(financed > 0) || !(flatRate > 0) || !(termMonths > 0)) return null;
  const profit = Math.round(financed * flatRate * termMonths / 12);
  return { financed, profit, total: financed + profit, monthly: Math.ceil((financed + profit) / termMonths), term: termMonths };
}

const MIX_KEYS = ['stocks', 'mm', 'gold'];

/** Splits new money so the parts furthest below their target get it first. */
function splitByMix_(amount, current, targets) {
  const out = { stocks: 0, mm: 0, gold: 0 };
  if (!(amount > 0)) return out;
  const totalAfter = MIX_KEYS.reduce((t, k) => t + (current[k] || 0), 0) + amount;
  const gaps = MIX_KEYS.map(k => Math.max(0, Math.round(targets[k] * totalAfter) - (current[k] || 0)));
  const gapSum = gaps.reduce((a, b) => a + b, 0);
  if (gapSum <= 0) {
    out.mm = amount;
    return out;
  }
  let given = 0;
  MIX_KEYS.forEach((k, i) => {
    out[k] = Math.floor(amount * gaps[i] / gapSum);
    given += out[k];
  });
  out[MIX_KEYS[gaps.indexOf(Math.max.apply(null, gaps))]] += amount - given; // Rounding leftovers.
  return out;
}

function mixDrift_(current, targets, band) {
  const total = MIX_KEYS.reduce((t, k) => t + (current[k] || 0), 0);
  return MIX_KEYS.map(k => {
    const share = total > 0 ? (current[k] || 0) / total : 0;
    const diff = share - targets[k];
    return { key: k, value: current[k] || 0, share, target: targets[k], diff, off: total > 0 && Math.abs(diff) > band };
  });
}

/**
 * Where free money should go, in order:
 *   1. the emergency fund (only `efShare` of the money while goals also need some),
 *   2. each goal's monthly need, in priority order,
 *   3. the emergency fund again with anything left,
 *   4. the rest into the target mix (the part furthest below its target first).
 * c: { free, efGap, efShare, goals: [{name, amount}], current: {stocks, mm, gold}, targets }
 */
function nextPoundPlan_(c) {
  const steps = [];
  let left = Math.max(0, c.free);
  let efGap = Math.max(0, c.efGap);
  const goals = (c.goals || []).filter(g => g.amount > 0);
  const add = (kind, name, amount) => {
    if (amount <= 0) return;
    const same = steps.filter(s => s.kind === kind && s.name === name)[0];
    if (same) same.amount += amount;
    else steps.push({ kind, name, amount });
    left -= amount;
  };
  if (efGap > 0) {
    const amount = Math.min(efGap, goals.length ? Math.floor(left * c.efShare) : left);
    add('ef', EMERGENCY, amount);
    efGap -= amount;
  }
  goals.forEach(g => add('goal', g.name, Math.min(left, g.amount)));
  if (efGap > 0) add('ef', EMERGENCY, Math.min(left, efGap));
  const split = splitByMix_(left, c.current, c.targets);
  MIX_KEYS.forEach(k => add(k, k, split[k]));
  return steps;
}

function monthsText_(n, arabic) {
  if (n === null || n === undefined) return arabic ? 'أكثر من 10 سنوات' : 'more than 10 years';
  if (arabic) return n === 0 ? 'الآن' : n === 1 ? 'شهر واحد' : n === 2 ? 'شهرين' : `${n} شهور`;
  return n === 0 ? 'now' : n === 1 ? '1 month' : `${n} months`;
}

/**
 * "Can I afford it?" Every number in piasters.
 * a: { price, how, months, kind }   c: { free, efHave, monthly, card{limit, owed}, top (goal or null) }
 */
function affordCheck_(a, c) {
  const en = [];
  const ar = [];
  let level = '🟢';
  const say = (l, e, r) => {
    if (TIP_LEVELS.indexOf(l) < TIP_LEVELS.indexOf(level)) level = l;
    en.push(`${l} ${e}`);
    ar.push(`${r} ${l}`);
  };
  const price = a.price;
  const want = a.kind !== NEED;
  if (a.how === PAY_HOW.INST) {
    if (!(a.months > 0)) {
      say('🟡', 'Type the number of installments in the yellow cell.', 'اكتب عدد الأقساط في الخانة الصفراء.');
      return { level, en, ar };
    }
    const inst = Math.ceil(price / a.months);
    const after = c.monthly - inst;
    if (after < 0) {
      say('🔴', `No: ${money_(inst)} a month is more than you save (${money_(c.monthly)} a month).`,
        `لا: ${moneyAr_(inst)} شهريًا أكثر مما تدخره (${moneyAr_(c.monthly)} شهريًا).`);
    } else {
      say(want ? '🟠' : '🟡', `Possible: ${money_(inst)} a month for ${a.months} months. Your saving drops from ` +
        `${money_(c.monthly)} to ${money_(after)} a month while you pay.`,
        `ممكن: ${moneyAr_(inst)} شهريًا لمدة ${a.months} شهر. ادخارك ينخفض من ${moneyAr_(c.monthly)} إلى ${moneyAr_(after)} شهريًا.`);
    }
    say('ℹ️', 'Check the plan has a fixed total, no interest and no late fees (riba). If the total is higher than the cash ' +
      'price, type the total as the price.',
      'تأكد أن التقسيط بسعر ثابت بدون فوائد أو غرامات تأخير (ربا). وإذا كان الإجمالي أعلى من سعر الكاش فاكتب الإجمالي كسعر.');
  } else if (a.how === PAY_HOW.CARD) {
    const available = c.card.limit - c.card.owed;
    if (price > available) {
      say('🔴', `No: the card has only ${money_(available)} available.`, `لا: المتاح في البطاقة ${moneyAr_(available)} فقط.`);
    } else {
      const usage = c.card.limit > 0 ? (c.card.owed + price) / c.card.limit : 0;
      if (usage > CARD_SAFE_USAGE) {
        say('🟡', `Card usage would be ${pct_(usage)} of the limit (try to stay under 30%).`,
          `استخدام البطاقة سيصبح ${pct_(usage)} من الحد (حاول أن تبقى أقل من 30%).`);
      }
    }
    if (price > c.free) {
      say('🔴', `You could not pay it in full when the bill comes: your free money is ${money_(c.free)}. ` +
        'The unpaid part would cost interest.',
        `لن تستطيع سداده كاملًا عند صدور الكشف: أموالك الحرة ${moneyAr_(c.free)}. والجزء غير المسدد عليه فوائد.`);
    } else {
      say('🟢', `You can pay it in full from free money (${money_(c.free)}) when the statement comes. Do that to avoid interest.`,
        `تستطيع سداده كاملًا من أموالك الحرة (${moneyAr_(c.free)}) عند صدور الكشف. افعل ذلك لتتجنب الفوائد.`);
    }
  } else if (price <= c.free) {
    say(want && price > c.free / 2 ? '🟡' : '🟢', `Yes: you have ${money_(c.free)} free (after dues, planned items and ` +
      `the rest of this month's budget). ${money_(c.free - price)} would be left.`,
      `نعم: لديك ${moneyAr_(c.free)} أموال حرة (بعد المستحقات والمشتريات المخططة وباقي ميزانية الشهر). سيتبقى ${moneyAr_(c.free - price)}.`);
  } else if (price <= c.free + c.efHave) {
    say(want ? '🔴' : '🟠', `Only by using ${money_(price - c.free)} of your emergency fund. ` +
      (want ? 'Not for a want — save for it first.' : 'OK only if it is a real emergency.'),
      `فقط باستخدام ${moneyAr_(price - c.free)} من صندوق الطوارئ. ` +
      (want ? 'لا تفعل ذلك من أجل رغبة — ادخر له أولًا.' : 'مقبول فقط إذا كانت حالة طارئة فعلًا.'));
  } else {
    say('🔴', `No: you are short by ${money_(price - c.free - c.efHave)}, even counting your emergency fund. Save for it first.`,
      `لا: ينقصك ${moneyAr_(price - c.free - c.efHave)} حتى مع صندوق الطوارئ. ادخر له أولًا.`);
  }
  if (c.top && c.monthly > 0 && level !== '🔴') {
    const n = Math.ceil(price / c.monthly);
    say('ℹ️', `It delays your "${c.top.name}" goal by about ${monthsText_(n)} (${money_(price)} ÷ your saving of ` +
      `${money_(c.monthly)} a month).`,
      `سيؤخر هدف "${c.top.name}" حوالي ${monthsText_(n, true)} (${moneyAr_(price)} ÷ ادخارك ${moneyAr_(c.monthly)} شهريًا).`);
  }
  if (want && c.monthly > 0 && price >= c.monthly / 2 && level !== '🔴') {
    say('ℹ️', 'For a big want: wait 48 hours. If you still want it then, buy it without guilt.',
      'للرغبات الكبيرة: انتظر 48 ساعة. إذا ظللت تريده بعدها فاشتره بلا ندم.');
  }
  return { level, en, ar };
}

/** Return after rising prices. nominal 0.20 with 25% inflation over a year → about −4%. */
function realReturn_(nominal, yearlyInflation, days) {
  const inflation = Math.pow(1 + yearlyInflation, Math.max(0, days) / 365) - 1;
  return (1 + nominal) / (1 + inflation) - 1;
}

/** Buying power that idle cash loses in a month (piasters). */
function cashInflationLoss_(cash, yearlyInflation) {
  if (!(cash > 0) || !(yearlyInflation > 0)) return 0;
  return Math.round(cash * (1 - 1 / Math.pow(1 + yearlyInflation, 1 / 12)));
}

/** Every option for one goal, for its "from" price and its "up to" price. */
function goalOptions_(g, o) {
  const prices = [g.from].concat(g.upTo > g.from ? [g.upTo] : []);
  const n = g.monthsLeft;
  const projected = n === null ? g.saved : savingsAt_(g.saved, o.monthly, n, o.rate, o.valuLeft, o.valuAmount);
  return {
    projected,
    cheaper: projected,
    rows: prices.map(price => {
      const wait = monthsToReach_(g.saved, o.monthly, price, o.rate, o.valuLeft, o.valuAmount);
      const withStocks = projected + o.stocks;
      const withStocksDrop = projected + Math.round(o.stocks * (1 - STOCK_DROP_CASE));
      return {
        price,
        short: Math.max(0, price - projected),
        wait,
        waitKey: wait === null ? '' : addMonthsKey_(o.today, wait),
        needed: n === null ? null : monthlyNeeded_(g.saved, price, n, o.rate),
        shortWithStocks: Math.max(0, price - withStocks),
        shortWithStocksDrop: Math.max(0, price - withStocksDrop),
        murabaha: o.murabahaRate ? murabaha_(Math.max(0, price - projected), o.murabahaRate, o.term) : null,
      };
    }),
  };
}

/**
 * Everything on "My plan", from plain numbers (piasters). c: {
 *   today, settings, holdings, goals, subs, free, stocks, netWorth, stockReturn, startKey, cashBank,
 *   card{limit, owed}, valu{monthsLeft, amount}, history{saved, installments, needs, months, estimated} }
 */
function computePlan_(c) {
  const s = c.settings;
  const monthly = Math.max(0, c.history.saved);
  const valuLeft = c.valu && c.valu.monthsLeft > 0 ? c.valu.monthsLeft : 0;
  const valuAmount = valuLeft ? c.valu.amount || 0 : 0;
  const sumBy = fn => c.holdings.filter(fn).reduce((t, h) => t + h.value, 0);

  const ef = { target: Math.round(c.history.needs * s.efMonths), have: sumBy(h => h.purpose === EMERGENCY) };
  ef.gap = Math.max(0, ef.target - ef.have);
  ef.months = c.history.needs > 0 ? ef.have / c.history.needs : 0;

  const goals = c.goals.map(g => {
    const saved = g.aside + sumBy(h => h.purpose === g.name);
    const monthsLeft = g.byKey ? monthsBetween_(c.today, g.byKey) : null;
    const needed = monthsLeft === null ? null : monthlyNeeded_(saved, g.from, monthsLeft, s.mmYield);
    const projected = monthsLeft === null ? null : savingsAt_(saved, monthly, monthsLeft, s.mmYield, valuLeft, valuAmount);
    return Object.assign({}, g, { saved, monthsLeft, needed, projected, remaining: Math.max(0, g.from - saved),
      done: saved >= g.from, onTrack: saved >= g.from || (projected !== null && projected >= g.from) });
  }).sort((a, b) => a.priority - b.priority || (a.byKey || '9999').localeCompare(b.byKey || '9999'));
  const top = goals.filter(g => !g.done)[0] || null;
  const options = top ? goalOptions_(top, { monthly, rate: s.mmYield, valuLeft, valuAmount, stocks: c.stocks,
    murabahaRate: s.murabahaRate, term: s.murabahaTerm, today: c.today }) : null;

  const longTerm = h => h.purpose === LONG_TERM;
  const isGold = h => GOLD_TYPES.indexOf(h.type) !== -1;
  const current = { stocks: c.stocks, mm: sumBy(h => longTerm(h) && !isGold(h)), gold: sumBy(h => longTerm(h) && isGold(h)) };
  const drift = mixDrift_(current, s.mix, s.band);

  const next = nextPoundPlan_({
    free: c.free, efGap: ef.gap, efShare: s.efShare, current, targets: s.mix,
    goals: goals.filter(g => !g.done).map(g => ({ name: g.name, amount: Math.min(g.remaining, g.needed === null ? g.remaining : g.needed) })),
  });

  const afford = s.afford.price > 0 ? affordCheck_(s.afford, { free: c.free, efHave: ef.have, monthly, card: c.card, top }) : null;

  const real = { inflation: s.inflation, holdings: [], cashLoss: 0, stocks: null };
  if (s.inflation !== null) {
    if (c.stockReturn !== null && c.startKey) {
      const days = daysBetween_(c.startKey, c.today);
      real.stocks = { nominal: c.stockReturn, real: realReturn_(c.stockReturn, s.inflation, days), days };
    }
    real.holdings = c.holdings.filter(h => h.hasPrice && h.paid > 0 && h.boughtKey).map(h => {
      const nominal = h.value / h.paid - 1;
      const days = daysBetween_(h.boughtKey, c.today);
      return { name: h.name, nominal, real: realReturn_(nominal, s.inflation, days), days };
    });
    real.cashLoss = cashInflationLoss_(c.cashBank, s.inflation);
  }

  // Paying Valu or a loan lowers a debt, so net worth grows by income − spending (= saved + installments).
  const flow = c.history.saved + c.history.installments;
  const projection = PROJECTION_MONTHS.map(n => ({
    n, key: addMonthsKey_(c.today, n),
    flat: c.netWorth + futureValue_(0, flow, n, 0),
    grown: s.mmYieldTyped && s.mmYield > 0 ? c.netWorth + futureValue_(0, flow, n, s.mmYield) : null,
  }));

  const active = c.subs.filter(x => x.keep !== KEEP.CANCEL);
  const daysTo = x => (x.nextKey ? daysBetween_(c.today, x.nextKey) : null);
  const subs = {
    list: c.subs,
    perMonth: active.reduce((t, x) => t + Math.round(x.amount / (EVERY_MONTHS[x.every] || 1)), 0),
    soon: active.filter(x => daysTo(x) !== null && daysTo(x) >= 0 && daysTo(x) <= RENEWAL_SOON_DAYS)
      .map(x => Object.assign({ days: daysTo(x) }, x)).sort((a, b) => a.days - b.days),
    review: c.subs.filter(x => x.keep === KEEP.REVIEW),
    cancel: c.subs.filter(x => x.keep === KEEP.CANCEL),
  };

  const d = Object.assign({}, c, { monthly, valuLeft, valuAmount, ef, goals, top, options, current, drift, next, afford,
    real, flow, projection, subs });
  d.tips = planTips_(d);
  return d;
}

// ---------- Text ----------

const BUCKET = {
  stocks: { en: 'EGX stocks', ar: 'أسهم البورصة المصرية',
    where: 'in Thndr — pick from your holdings and ideas on the Analysis tab', whereAr: 'في ثاندر — اختر من أسهمك والأفكار في تبويب التحليل' },
  mm: { en: 'Money-market fund (Shariah)', ar: 'صندوق نقدي متوافق مع الشريعة',
    where: 'a Shariah money-market fund (e.g. in Thndr), Purpose "Long-term"', whereAr: 'صندوق نقدي متوافق مع الشريعة (مثلًا في ثاندر)، الغرض "طويل الأجل"' },
  gold: { en: 'Gold', ar: 'الذهب', where: 'the AZG gold fund in Thndr, or physical gold', whereAr: 'صندوق الذهب AZG في ثاندر، أو ذهب فعلي' },
};

function stepTexts_(step, d) {
  if (step.kind === 'ef') {
    return {
      en: `${money_(step.amount)} → Emergency fund: a Shariah money-market fund (Purpose "${EMERGENCY}"). ` +
        `Why: it covers surprises so you never sell stocks at a bad moment. Still missing after this: ${money_(Math.max(0, d.ef.gap - step.amount))}.`,
      ar: `${moneyAr_(step.amount)} ← صندوق الطوارئ: صندوق نقدي متوافق مع الشريعة (الغرض "${EMERGENCY}"). ` +
        `السبب: يغطي المفاجآت حتى لا تضطر لبيع أسهمك في وقت سيئ. المتبقي بعد ذلك: ${moneyAr_(Math.max(0, d.ef.gap - step.amount))}.`,
    };
  }
  if (step.kind === 'goal') {
    const g = d.goals.filter(x => x.name === step.name)[0] || {};
    const soon = g.monthsLeft !== null && g.monthsLeft <= 12;
    return {
      en: `${money_(step.amount)} → "${step.name}": a Shariah money-market fund (Purpose "${step.name}"). ` +
        (soon ? `Why: you need it in ${monthsText_(g.monthsLeft)} — money needed within a year should not be in stocks, which can fall 10–15%.` :
          'Why: this month\'s share of the goal.'),
      ar: `${moneyAr_(step.amount)} ← "${step.name}": صندوق نقدي متوافق مع الشريعة (الغرض "${step.name}"). ` +
        (soon ? `السبب: تحتاجه خلال ${monthsText_(g.monthsLeft, true)} — والمال المطلوب خلال سنة لا يوضع في الأسهم لأنها قد تهبط 10–15%.` :
          'السبب: نصيب هذا الشهر من الهدف.'),
    };
  }
  const b = BUCKET[step.kind];
  return {
    en: `${money_(step.amount)} → ${b.en}: ${b.where}. Why: it is the part of your long-term mix furthest below its target.`,
    ar: `${moneyAr_(step.amount)} ← ${b.ar}: ${b.whereAr}. السبب: هذا الجزء هو الأبعد عن نسبته المستهدفة في استثمارك طويل الأجل.`,
  };
}

function summaryLines_(d) {
  const lines = {};
  if (d.free <= 0) {
    lines.nextEn = '💡 Next pound: no free money right now — dues, planned items and this month\'s budget need it all. That\'s fine.';
    lines.nextAr = '💡 الجنيه القادم: لا توجد أموال حرة الآن — المستحقات والمشتريات المخططة وميزانية الشهر تحتاجها كلها.';
  } else {
    const name = (s, ar) => (s.kind === 'ef' ? (ar ? 'الطوارئ' : 'emergency fund') : s.kind === 'goal' ? s.name :
      ar ? BUCKET[s.kind].ar : BUCKET[s.kind].en);
    lines.nextEn = `💡 Next pound — free now ${money_(d.free)}: ` + d.next.map(s => `${name(s)} ${egp_(s.amount / 100)}`).join(' · ');
    lines.nextAr = `💡 الجنيه القادم — المتاح ${moneyAr_(d.free)}: ` + d.next.map(s => `${name(s, true)} ${egp_(s.amount / 100)}`).join(' · ');
  }
  const t = d.top;
  if (!t) {
    lines.goalEn = d.goals.length ? '🎯 All goals reached ✓' : '🎯 No goals yet — add one on the My plan tab.';
    lines.goalAr = d.goals.length ? '🎯 حققت كل أهدافك ✓' : '🎯 لا توجد أهداف بعد — أضف هدفًا في تبويب خطتي.';
  } else if (t.monthsLeft === null) {
    lines.goalEn = `🎯 ${t.name}: saved ${money_(t.saved)} of ${money_(t.from)} — add a date to see the plan.`;
    lines.goalAr = `🎯 ${t.name}: ادخرت ${moneyAr_(t.saved)} من ${moneyAr_(t.from)} — أضف تاريخًا لترى الخطة.`;
  } else {
    const row = d.options.rows[0];
    const by = niceKey_(t.byKey);
    lines.goalEn = `🎯 ${t.name}: saved ${money_(t.saved)} · expected by ${by}: ${money_(d.options.projected)} · ` +
      (t.onTrack ? `on track for ${money_(t.from)} ✓` : `short ${money_(row.short)} for ${money_(t.from)} · cash-ready ` +
        (row.wait === null ? 'in 10+ years' : `in ${monthsText_(row.wait)}`));
    lines.goalAr = `🎯 ${t.name}: ادخرت ${moneyAr_(t.saved)} · المتوقع في ${by}: ${moneyAr_(d.options.projected)} · ` +
      (t.onTrack ? `في الطريق الصحيح لـ ${moneyAr_(t.from)} ✓` : `ينقصك ${moneyAr_(row.short)} لـ ${moneyAr_(t.from)} · ` +
        `جاهز كاش خلال ${monthsText_(row.wait, true)}`);
  }
  lines.ef = d.ef.target > 0 ? `🛟 Emergency fund: ${money_(d.ef.have)} of ${money_(d.ef.target)} ` +
    `(${(Math.round(d.ef.months * 10) / 10)} of ${d.settings.efMonths} months)` + (d.ef.gap === 0 ? ' ✓' : '') :
    '🛟 Emergency fund: log a full month of spending to size it.';
  const total = MIX_KEYS.reduce((sum, k) => sum + d.current[k], 0);
  lines.mix = total > 0 ? '⚖️ Long-term mix: ' + d.drift.map(x => `${BUCKET[x.key].en} ${pct_(x.share)} (target ${pct_(x.target)})` +
    (x.off ? (x.diff < 0 ? ' ⬆️' : ' ⬇️') : '')).join(' · ') : '⚖️ Long-term mix: nothing invested yet.';
  lines.subs = d.subs.list.length ? `🔁 Subscriptions: ${money_(d.subs.perMonth)} a month` +
    (d.subs.soon.length ? ` · next: ${d.subs.soon[0].name} in ${d.subs.soon[0].days} day(s)` : '') +
    (d.subs.review.length ? ` · ${d.subs.review.length} to review` : '') : '🔁 Subscriptions: none added yet.';
  if (d.real.inflation === null) {
    lines.infl = '📉 Inflation: type the yearly rate on My plan to see your real returns.';
  } else {
    lines.infl = `📉 Inflation ${pct_(d.real.inflation)}: ` +
      (d.real.stocks ? `stocks real return ${sgnPct_(d.real.stocks.real)} · ` : '') +
      `idle cash + bank loses about ${money_(d.real.cashLoss)} a month in buying power`;
  }
  const p12 = d.projection.filter(p => p.n === 12)[0];
  lines.proj = `📈 Net worth in 12 months: about ${money_(p12.flat)}` + (p12.grown !== null ? ` (${money_(p12.grown)} with growth)` : '') +
    ' — an estimate, not a promise';
  lines.afford = d.afford ? `🛒 Can I afford it? ${d.afford.en[0]}` : '🛒 Can I afford it? Type a price on My plan.';
  return lines;
}

// ---------- Writing the tab ----------

function refreshPlan_(ss) {
  const sheet = ss.getSheetByName(P8_TAB.PLAN);
  if (!sheet) return null;
  rollSubscriptionDates_(ss);
  updatePurposeChoices_(ss);
  SpreadsheetApp.flush();
  const d = planData_(ss);
  writePlanTab_(ss, d);
  return d;
}

function planData_(ss) {
  const sheet = ss.getSheetByName(P8_TAB.PLAN);
  const today = cairoNow_();
  const pf = ss.getSheetByName(P4_TAB.PORTFOLIO);
  const piasters = (s, a1) => Math.round((Number(s.getRange(a1).getValue()) || 0) * 100);
  const ret = pf.getRange(`B${PF.ret}`).getValue();
  const card = ss.getSheetByName(P2_TAB.CARD);
  return computePlan_({
    today,
    settings: readPlanSettings_(sheet),
    holdings: readHoldings_(sheet),
    goals: readGoals_(sheet),
    subs: readSubscriptions_(sheet),
    free: piasters(pf, `B${PF.invest}`),
    stocks: piasters(pf, `B${PF.value}`),
    netWorth: piasters(pf, `B${PF.netWorth}`),
    stockReturn: typeof ret === 'number' ? ret : null,
    startKey: dayKey_(pf.getRange(`B${PF.start}`).getValue()),
    cashBank: piasters(ss.getSheetByName(P3_TAB.BUDGETS), `B${DUES.cash}`),
    card: { limit: piasters(card, 'B4'), owed: piasters(card, 'B15') },
    valu: readValu_(ss) || { monthsLeft: 0, amount: 0 },
    history: planHistory_(ss, today),
  });
}

function writePlanTab_(ss, d) {
  const sheet = ss.getSheetByName(P8_TAB.PLAN);
  const muted = '#5f6368';
  sheet.getRange(PL.status, 1).setValue(`Updated ${cairoNow_('EEE d MMM yyyy HH:mm')}` +
    (d.history.estimated ? ' · no full month logged yet, so your saving goal and monthly budget are used as estimates' :
      ` · based on your last ${d.history.months} full month(s)`)).setFontColor(muted);

  // Goals: the auto columns.
  const goalRows = PL.goalLast - PL.goalFirst + 1;
  const auto = [];
  for (let i = 0; i < goalRows; i++) auto.push(['', '', '', '']);
  const name = sheet.getRange(PL.goalFirst, 1, goalRows, 2).getValues();
  name.forEach(([n, price], i) => {
    if (String(n).trim() && !(Number(price) > 0)) auto[i] = ['', '', '', 'Type a price'];
  });
  d.goals.forEach(g => {
    const status = g.done ? 'Reached ✓' : g.monthsLeft === null ? 'Add a date' :
      g.onTrack ? 'On track ✓' : `Short ${egp_((g.from - g.projected) / 100)} at this pace`;
    auto[g.row - PL.goalFirst] = [g.saved / 100, g.monthsLeft === null ? '' : g.monthsLeft,
      g.needed === null ? '' : g.needed / 100, status];
  });
  sheet.getRange(PL.goalFirst, 7, goalRows, 4).setValues(auto);

  // Can I afford it?
  const affRows = PL.affLast - PL.affFirst + 1;
  const aff = [];
  if (d.afford) d.afford.en.forEach((e, i) => aff.push([e], [d.afford.ar[i]]));
  else aff.push(['Type a price above to check it against your dues, emergency fund, card and goals.']);
  const affValues = aff.slice(0, affRows);
  while (affValues.length < affRows) affValues.push(['']);
  const affRange = sheet.getRange(PL.affFirst, 1, affRows, 1);
  affRange.setValues(affValues).setHorizontalAlignment('left').setFontColor(null);
  if (d.afford) {
    const arRows = [];
    for (let i = 1; i < Math.min(aff.length, affRows); i += 2) arRows.push(`A${PL.affFirst + i}`);
    if (arRows.length) sheet.getRangeList(arRows).setHorizontalAlignment('right').setFontColor('#3c4043');
  }

  // Summary (the Dashboard shows these rows).
  const L = summaryLines_(d);
  const summary = [L.nextEn, L.nextAr, L.goalEn, L.goalAr, L.ef, L.mix, L.subs, L.infl, L.proj, L.afford].map(x => [x]);
  sheet.getRange(PL.sumFirst, 1, summary.length, 1).setValues(summary).setHorizontalAlignment('left').setWrap(false);
  sheet.getRangeList([`A${PL.sumFirst + 1}`, `A${PL.sumFirst + 3}`]).setHorizontalAlignment('right');

  writePlanReport_(sheet, d);
}

function writePlanReport_(sheet, d) {
  const rows = [];
  const styles = { h1: [], th: [], ar: [], muted: [], good: [], bad: [] };
  const push = (style, cells) => {
    const row = cells.slice(0, PLAN_COLS);
    while (row.length < PLAN_COLS) row.push('');
    rows.push(row);
    if (style) styles[style].push(`A${PL.reportFirst + rows.length - 1}:${columnLetter_(PLAN_COLS)}${PL.reportFirst + rows.length - 1}`);
  };
  const pair = (en, ar, style) => {
    push(style || '', [en]);
    push('ar', [ar]);
  };
  const blank = () => push('', ['']);
  const E = p => egp_(p / 100);

  // 1. Next pound.
  push('h1', ['1. WHERE SHOULD MY NEXT POUND GO? · أين أضع الجنيه القادم؟']);
  push('muted', ['Free money = cash + bank + Thndr cash − card and Valu due in 30 days − the rest of this month\'s budget − ' +
    `planned items (same as "Money you could invest now" on the Portfolio tab). Now: ${money_(d.free)}.`]);
  if (d.free <= 0) {
    pair('No free money right now: everything is needed for dues and this month. Nothing to move this time — that is fine.',
      'لا توجد أموال حرة الآن: كل المال مطلوب للمستحقات وهذا الشهر. لا شيء لنقله هذه المرة — وهذا طبيعي.', 'good');
  } else {
    d.next.forEach((step, i) => {
      const t = stepTexts_(step, d);
      pair(`${i + 1}) ${t.en}`, `${i + 1}) ${t.ar}`);
    });
    push('muted', ['How: move the money (log a Transfer, e.g. Bank → Funds & gold, or Bank → Thndr cash), buy the fund, ' +
      'then add or update its row in the yellow "Funds, gold" table with the right Purpose.']);
  }
  blank();

  // 2. Emergency fund.
  push('h1', ['2. EMERGENCY FUND · صندوق الطوارئ']);
  if (d.ef.target <= 0) {
    push('muted', ['Log a full month of spending to size your emergency fund.']);
  } else {
    push('th', ['', 'EGP']);
    push('', [`Target: ${d.settings.efMonths} months × your monthly needs (${money_(d.history.needs)})`, E(d.ef.target)]);
    push('', ['In funds with Purpose "Emergency fund"', E(d.ef.have)]);
    push(d.ef.gap === 0 ? 'good' : 'bad', [d.ef.gap === 0 ? 'Complete ✓' : 'Still missing', E(d.ef.gap)]);
    pair('An emergency fund pays for surprises (job loss, health, repairs) so you never have to sell stocks at a loss or use the card. ' +
      'Keep it in a Shariah money-market fund: steady and you can withdraw within about a day.',
      'صندوق الطوارئ يغطي المفاجآت (فقدان العمل، الصحة، الإصلاحات) حتى لا تضطر لبيع أسهم بخسارة أو استخدام البطاقة. ' +
      'احتفظ به في صندوق نقدي متوافق مع الشريعة: مستقر ويمكن السحب منه خلال يوم تقريبًا.', 'muted');
  }
  blank();

  // 3. Top goal with every option.
  const t = d.top;
  push('h1', [t ? `3. GOAL: ${t.name.toUpperCase()} — ALL OPTIONS WITH NUMBERS · كل الخيارات بالأرقام` : '3. GOALS · الأهداف']);
  if (!t) {
    push('muted', [d.goals.length ? 'All your goals are reached ✓' : 'Add a goal in the yellow table above (name, price, date).']);
  } else if (t.monthsLeft === null) {
    push('muted', [`Add a date for "${t.name}" in the goals table to see the options.`]);
  } else {
    const o = d.options;
    const by = niceKey_(t.byKey);
    push('th', ['', ...o.rows.map(r => `Car at ${E(r.price)}`)]);
    const line = (label, fn, style) => push(style || '', [label, ...o.rows.map(fn)]);
    line('Saved for it now (funds with this Purpose + "already set aside")', () => E(t.saved));
    line('Your average saving a month (income − spending − installments)', () => E(d.monthly));
    line(`Expected by ${by} if all of it goes into a money-market fund` +
      (d.settings.mmYieldTyped ? ` at ${pct_(d.settings.mmYield)} a year` : ' (0% growth assumed)'), () => E(o.projected));
    line(`A. Pay cash on ${by} — short by`, r => (r.short ? E(r.short) : 'enough ✓'), o.rows[0].short ? 'bad' : 'good');
    line('B. Wait until you have it in cash — ready', r => (r.wait === null ? '10+ years' :
      r.wait === 0 ? 'now ✓' : `${niceKey_(r.waitKey)} (${monthsText_(r.wait)})`));
    line(`C. Cheaper car — what cash buys on ${by}`, () => E(o.cheaper));
    line(`D. Save more — needed a month to pay cash on ${by}`, r => E(r.needed));
    line(`E. Also sell ALL stocks (worth ${E(d.stocks)} today) — short by`, r => (r.shortWithStocks ? E(r.shortWithStocks) : 'enough ✓'));
    line(`   …if stocks first fall ${pct_(STOCK_DROP_CASE)} — short by`, r => (r.shortWithStocksDrop ? E(r.shortWithStocksDrop) : 'enough ✓'));
    if (d.settings.murabahaRate) {
      line(`F. Islamic car finance (murabaha), ${d.settings.murabahaTerm} months — down payment`, () => E(o.projected));
      line('   amount financed', r => (r.murabaha ? E(r.murabaha.financed) : '—'));
      line('   monthly payment', r => (r.murabaha ? E(r.murabaha.monthly) : '—'));
      line('   extra cost (bank profit)', r => (r.murabaha ? E(r.murabaha.profit) : '—'));
    } else {
      push('muted', ['F. Islamic car finance (murabaha): type the bank\'s yearly profit rate in the settings to see the numbers.']);
    }
    if (d.valuLeft > 0) {
      push('muted', [`Valu ends in about ${monthsText_(d.valuLeft)}; after that, your saving grows by ${money_(d.valuAmount)} a month ` +
        '(included in B).']);
    }
    const r0 = o.rows[0];
    if (t.onTrack) {
      pair(`My reading: at your pace you can pay cash for a ${money_(t.from)} car by ${by} ✓. Keep the car money in a Shariah ` +
        'money-market fund, not in stocks.',
        `قراءتي: بمعدل ادخارك تستطيع شراء سيارة بـ ${moneyAr_(t.from)} كاش بحلول ${by} ✓. احتفظ بمال السيارة في صندوق نقدي متوافق ` +
        'مع الشريعة، وليس في الأسهم.', 'good');
    } else {
      const sellStocks = r0.shortWithStocks === 0 ?
        `Selling stocks (E) would close the gap today, but stocks can fall 10–15%: if you choose it, sell in steps over the ` +
        'last 2–3 months, not in a panic, and only the part you need. ' : '';
      const sellStocksAr = r0.shortWithStocks === 0 ?
        'بيع الأسهم (هـ) يسد الفجوة اليوم، لكن الأسهم قد تهبط 10–15%: إن اخترته فبِع على مراحل في آخر 2–3 شهور، بدون ذعر، وبقدر ما تحتاج فقط. ' : '';
      const mur = d.settings.murabahaRate && r0.murabaha ? `Murabaha (F) gets the car on time but costs ${money_(r0.murabaha.profit)} extra; ` +
        'you said you prefer cash. ' : '';
      const murAr = d.settings.murabahaRate && r0.murabaha ? `المرابحة (و) تأتي بالسيارة في موعدها لكنها تكلف ${moneyAr_(r0.murabaha.profit)} ` +
        'زيادة، وأنت تفضّل الكاش. ' : '';
      pair(`My reading: a ${money_(t.from)} car in cash by ${by} needs about ${money_(r0.needed)} a month; you save about ` +
        `${money_(d.monthly)}. Cash-only choices: wait until ${r0.wait === null ? 'much later' : niceKey_(r0.waitKey)} (B), or choose a ` +
        `car up to ${money_(o.cheaper)} (C), or save more (D). ${sellStocks}${mur}Confidence: Medium — it depends on keeping your ` +
        'saving steady and on car prices.',
        `قراءتي: سيارة بـ ${moneyAr_(t.from)} كاش بحلول ${by} تحتاج حوالي ${moneyAr_(r0.needed)} شهريًا، وأنت تدخر حوالي ` +
        `${moneyAr_(d.monthly)}. خيارات الكاش: الانتظار حتى ${r0.wait === null ? 'وقت أبعد بكثير' : niceKey_(r0.waitKey)} (ب)، أو سيارة ` +
        `حتى ${moneyAr_(o.cheaper)} (ج)، أو زيادة الادخار (د). ${sellStocksAr}${murAr}درجة الثقة: متوسطة — تعتمد على ثبات ادخارك وأسعار السيارات.`);
    }
  }
  if (d.goals.length > 1) {
    push('th', ['Goal', 'Target', 'Saved', 'Months left', 'Needed a month', 'Status']);
    d.goals.forEach(g => push(g.onTrack ? 'good' : '', [g.name, E(g.from), E(g.saved), g.monthsLeft === null ? '—' : g.monthsLeft,
      g.needed === null ? '—' : E(g.needed), g.done ? 'Reached ✓' : g.onTrack ? 'On track ✓' : 'Behind']));
    push('muted', ['"Expected" assumes all your saving goes to that one goal; with several goals, the next-pound plan splits it by priority.']);
  }
  blank();

  // 4. Mix.
  push('h1', ['4. TARGET MIX — long-term money · توزيع الاستثمار طويل الأجل']);
  const total = MIX_KEYS.reduce((sum, k) => sum + d.current[k], 0);
  if (total <= 0) {
    push('muted', ['Nothing long-term yet. Long-term = your EGX stocks + funds or gold with Purpose "Long-term".']);
  } else {
    push('th', ['Part', 'Now (EGP)', '% now', 'Target', 'Difference', 'What to do']);
    d.drift.forEach(x => push(x.off ? 'bad' : '', [BUCKET[x.key].en, E(x.value), pct_(x.share), pct_(x.target),
      (x.diff > 0 ? '+' : '') + Math.round(x.diff * 100) + ' pts',
      x.off ? (x.diff < 0 ? 'Put new money here' : 'Pause new money here') : 'OK ✓']));
    pair('Rebalance with NEW money first (the next-pound plan already does this). Sell only if a part is far off, because selling ' +
      'costs fees and may lock in a loss. Emergency-fund and goal money are not part of this mix.',
      'أعد التوازن بالأموال الجديدة أولًا (خطة الجنيه القادم تفعل ذلك). لا تبع إلا إذا ابتعد جزء كثيرًا، لأن البيع له رسوم وقد يثبّت خسارة. ' +
      'أموال الطوارئ والأهداف ليست جزءًا من هذا التوزيع.', 'muted');
  }
  blank();

  // 5. Funds and gold.
  push('h1', ['5. FUNDS, GOLD & ISLAMIC SAVINGS · الصناديق والذهب']);
  const priced = d.holdings.filter(h => h.hasPrice);
  if (!d.holdings.length) {
    push('muted', ['Nothing yet. When you buy a fund or gold: log a Transfer (e.g. Bank → Funds & gold), then add a row in the ' +
      'yellow table above. Update the price once a week (gold: EGP per gram).']);
  } else {
    push('th', ['Name', 'Purpose', 'Value now', 'Paid', 'Profit/loss', 'Price date']);
    d.holdings.forEach(h => {
      const old = h.priceKey && daysBetween_(h.priceKey, d.today) > 14;
      push(old ? 'bad' : '', [h.name || h.type, h.purpose, h.hasPrice ? E(h.value) : 'no price', E(h.paid),
        h.hasPrice && h.paid ? E(h.value - h.paid) : '—', h.priceKey ? niceKey_(h.priceKey) + (old ? ' ⚠️ old' : '') : '—']);
    });
    const sumValue = priced.reduce((s, h) => s + h.value, 0);
    push('th', ['Total', '', E(sumValue), E(d.holdings.reduce((s, h) => s + h.paid, 0)), '', '']);
  }
  blank();

  // 6. Subscriptions.
  push('h1', ['6. SUBSCRIPTIONS & RENEWALS · الاشتراكات']);
  if (!d.subs.list.length) {
    push('muted', ['Add your subscriptions (internet, phone, apps, gym, insurance…) in the yellow table. You get a calendar ' +
      'reminder 3 days before each renewal.']);
  } else {
    push('', [`Total: ${money_(d.subs.perMonth)} a month = ${money_(d.subs.perMonth * 12)} a year (not counting "Cancel").`]);
    d.subs.soon.forEach(s => push('bad', [`Renews ${s.days === 0 ? 'today' : `in ${s.days} day(s)`}: ${s.name} — ${money_(s.amount)}` +
      (s.paidWith ? ` (${s.paidWith})` : '')]));
    if (d.subs.review.length) {
      pair(`Marked "Review": ${d.subs.review.map(s => s.name).join(', ')}. Ask: did I use it last month? Would I buy it again today?`,
        `للمراجعة: ${d.subs.review.map(s => s.name).join('، ')}. اسأل نفسك: هل استخدمته الشهر الماضي؟ هل كنت سأشتريه اليوم؟`);
    }
    if (d.subs.cancel.length) {
      pair(`Marked "Cancel": ${d.subs.cancel.map(s => s.name).join(', ')} — make sure you really cancelled them with ` +
        'the provider, then delete the rows.',
        `للإلغاء: ${d.subs.cancel.map(s => s.name).join('، ')} — تأكد أنك ألغيتها فعلًا لدى مقدّم الخدمة، ثم احذف الصفوف.`, 'muted');
    }
  }
  blank();

  // 7. Inflation.
  push('h1', ['7. INFLATION — REAL RETURN · التضخم والعائد الحقيقي']);
  if (d.real.inflation === null) {
    push('muted', ['Type the yearly inflation in the settings (from the CBE or CAPMAS website) to see this.']);
  } else {
    pair('Real return = what you earned after rising prices. If prices rose 25% and you earned 20%, you can buy less than before.',
      'العائد الحقيقي = ما كسبته بعد ارتفاع الأسعار. إذا ارتفعت الأسعار 25% وكسبت 20%، فأنت تستطيع شراء أقل من قبل.', 'muted');
    push('th', ['', 'Return', 'After inflation', 'Days']);
    if (d.real.stocks) {
      push(d.real.stocks.real < 0 ? 'bad' : 'good', ['My EGX stocks (since tracking started)', sgnPct_(d.real.stocks.nominal),
        sgnPct_(d.real.stocks.real), d.real.stocks.days]);
    }
    d.real.holdings.forEach(h => push(h.real < 0 ? 'bad' : 'good', [h.name, sgnPct_(h.nominal), sgnPct_(h.real), h.days]));
    if (d.real.cashLoss > 0) {
      pair(`Your cash + bank (${money_(d.cashBank)}) loses about ${money_(d.real.cashLoss)} of buying power a month. ` +
        'Keep about one month of spending in cash; move the rest to its job (emergency fund, car, investing).',
        `نقودك في الكاش والبنك (${moneyAr_(d.cashBank)}) تفقد حوالي ${moneyAr_(d.real.cashLoss)} من قوتها الشرائية شهريًا. ` +
        'احتفظ بمصروف شهر تقريبًا كاش، وانقل الباقي لمهمته (الطوارئ، السيارة، الاستثمار).');
    }
  }
  blank();

  // 8. Projection.
  push('h1', ['8. NET WORTH PROJECTION · توقع صافي الثروة']);
  push('th', ['In', 'Around', 'Same saving, 0% growth', d.settings.mmYieldTyped && d.settings.mmYield > 0 ?
    `With ${pct_(d.settings.mmYield)} a year` : '']);
  push('', ['Today', niceKey_(d.today), E(d.netWorth), '']);
  d.projection.forEach(p => push('', [monthsText_(p.n), niceKey_(p.key), E(p.flat), p.grown === null ? '' : E(p.grown)]));
  push('muted', [`Starts from today's net worth and adds your average (income − spending) of ${money_(d.flow)} a month. Paying ` +
    'Valu lowers a debt, so it does not lower net worth. Stock prices are kept flat. An estimate, not a promise.' +
    (d.history.estimated ? ' No full month logged yet: your saving goal is used instead.' : '')]);
  blank();
  pair(PLAN_DISCLAIMER.en, PLAN_DISCLAIMER.ar, 'muted');

  const last = Math.max(sheet.getLastRow(), PL.reportFirst);
  sheet.getRange(PL.reportFirst, 1, last - PL.reportFirst + 1, PLAN_COLS).clear();
  sheet.getRange(PL.reportFirst, 1, rows.length, PLAN_COLS).setValues(rows);
  sheet.getRange(PL.reportFirst, 1, rows.length, 1).setWrap(true).setVerticalAlignment('top');
  sheet.getRange(PL.reportFirst, 2, rows.length, PLAN_COLS - 1).setHorizontalAlignment('right');
  const apply = (list, fn) => {
    if (list.length) fn(sheet.getRangeList(list));
  };
  apply(styles.h1, r => r.setFontWeight('bold').setBackground(HEADING_COLOR));
  apply(styles.th, r => r.setFontWeight('bold').setBackground('#f1f3f4'));
  apply(styles.ar, r => r.setHorizontalAlignment('right'));
  apply(styles.muted, r => r.setFontColor('#5f6368'));
  apply(styles.good, r => r.setFontColor('#188038'));
  apply(styles.bad, r => r.setFontColor('#c5221f'));
}

// ---------- Dashboard, calendar and coach ----------

function addPlanToDashboard_(ss) {
  const sheet = ss.getSheetByName(P2_TAB.DASH);
  const top = DASH_INSERT_AT + DASH_INSERTED_ROWS + P4_DASH_ROWS + P5_DASH_ROWS + P6_DASH_ROWS;
  if (sheet.getRange(top, 1).getValue() !== P8_DASH_HEADING) sheet.insertRowsBefore(top, P8_DASH_ROWS);
  sheet.getRange(top, 1, P8_DASH_ROWS, 3).clear();
  const ref = row => [`=IF('${P8_TAB.PLAN}'!A${row}="","",'${P8_TAB.PLAN}'!A${row})`, '', ''];
  const rows = [[P8_DASH_HEADING, '', '']];
  for (let r = PL.sumFirst; r <= PL.sumLast; r++) rows.push(ref(r));
  rows.push(ref(PL.status));
  while (rows.length < P8_DASH_ROWS) rows.push(['', '', '']);
  sheet.getRange(top, 1, P8_DASH_ROWS, 3).setValues(rows.slice(0, P8_DASH_ROWS));
  sheet.getRange(top, 1, 1, 3).setBackground(HEADING_COLOR).setFontWeight('bold');
  sheet.getRange(top + 1, 1, P8_DASH_ROWS - 1, 1).setWrap(true);
  sheet.getRangeList([`A${top + 2}`, `A${top + 4}`]).setHorizontalAlignment('right');
  sheet.getRange(top + P8_DASH_ROWS - 1, 1).setFontColor('#5f6368').setFontSize(9);
}

/** Calendar reminders for subscription renewals (Phase 3 adds them to your Google Calendar). */
function subscriptionCalendarItems_(ss, today, horizon) {
  const sheet = ss.getSheetByName(P8_TAB.PLAN);
  if (!sheet) return [];
  return readSubscriptions_(sheet)
    .filter(s => s.keep !== KEEP.CANCEL && s.nextKey && s.nextKey >= today && s.nextKey <= horizon)
    .map(s => {
      const [y, m, d] = s.nextKey.split('-').map(Number);
      return {
        key: `sub_${s.name}_${s.nextKey}`,
        title: `🔁 ${s.name} renews — EGP ${egp_(s.amount / 100)}`,
        start: dateParts_(y, m, d).date,
        end: dateParts_(y, m, d + 1).date,
        reminders: SUB_REMINDERS,
        description: (s.keep === KEEP.REVIEW ? 'You marked this "Review": do you still need it? ' : '') +
          'Log it in the form when it is paid' + (s.paidWith ? ` (${s.paidWith}).` : '.'),
      };
    });
}

/** Coach tips from the plan (English + Arabic). */
function planTips_(d) {
  const tips = [];
  const add = (level, en, ar) => tips.push({ level, en, ar });
  if (d.ef.target > 0 && d.ef.gap > 0) {
    add('🟡', `Emergency fund: ${money_(d.ef.have)} of ${money_(d.ef.target)} (${d.settings.efMonths} months of needs). Build it in a ` +
      'Shariah money-market fund — it protects your stocks and car money from being sold at a bad moment.',
      `صندوق الطوارئ: ${moneyAr_(d.ef.have)} من ${moneyAr_(d.ef.target)} (${d.settings.efMonths} شهور من احتياجاتك). كوّنه في صندوق نقدي ` +
      'متوافق مع الشريعة — يحمي أسهمك ومال السيارة من البيع في وقت سيئ.');
  }
  const t = d.top;
  if (t && t.monthsLeft !== null) {
    const r0 = d.options.rows[0];
    if (t.onTrack) {
      add('🟢', `${t.name}: on track to have ${money_(t.from)} by ${niceKey_(t.byKey)}.`,
        `${t.name}: في الطريق الصحيح لتجميع ${moneyAr_(t.from)} بحلول ${niceKey_(t.byKey)}.`);
    } else {
      add('🟠', `${t.name}: at your pace you'll have ${money_(d.options.projected)} by ${niceKey_(t.byKey)} — short ` +
        `${money_(r0.short)} for ${money_(t.from)}. All options with numbers are on the My plan tab.`,
        `${t.name}: بمعدلك الحالي سيكون معك ${moneyAr_(d.options.projected)} بحلول ${niceKey_(t.byKey)} — ينقصك ${moneyAr_(r0.short)} ` +
        `لـ ${moneyAr_(t.from)}. كل الخيارات بالأرقام في تبويب خطتي.`);
    }
  }
  const under = d.drift.filter(x => x.off && x.diff < 0)[0];
  const over = d.drift.filter(x => x.off && x.diff > 0)[0];
  if (under || over) {
    const x = under || over;
    add('🟡', `Your long-term mix is off: ${BUCKET[x.key].en} is ${pct_(x.share)} vs your target ${pct_(x.target)}. ` +
      (under ? `Put new money into ${BUCKET[under.key].en} instead of selling.` : `Pause new money into ${BUCKET[over.key].en}.`),
      `توزيع استثمارك ابتعد عن الهدف: ${BUCKET[x.key].ar} ${pct_(x.share)} مقابل ${pct_(x.target)}. ` +
      (under ? `ضع الأموال الجديدة في ${BUCKET[under.key].ar} بدل البيع.` : `أوقف الأموال الجديدة في ${BUCKET[over.key].ar} مؤقتًا.`));
  }
  d.subs.soon.filter(s => s.days <= 5).forEach(s => add('🟠', `${s.name} renews in ${s.days} day(s): ${money_(s.amount)}.`,
    `${s.name} يتجدد خلال ${s.days} يوم: ${moneyAr_(s.amount)}.`));
  if (d.subs.review.length) {
    const cost = d.subs.review.reduce((sum, s) => sum + Math.round(s.amount / (EVERY_MONTHS[s.every] || 1)), 0);
    add('ℹ️', `${d.subs.review.length} subscription(s) marked "Review" cost ${money_(cost)} a month. Cancel what you don't use.`,
      `${d.subs.review.length} اشتراك للمراجعة تكلف ${moneyAr_(cost)} شهريًا. ألغِ ما لا تستخدمه.`);
  }
  if (d.real.cashLoss > 0 && d.history.needs > 0 && d.cashBank > 2 * d.history.needs) {
    add('ℹ️', `Cash + bank (${money_(d.cashBank)}) is more than 2 months of needs and loses about ${money_(d.real.cashLoss)} a month to ` +
      'inflation. Give the extra a job: emergency fund, car or investing.',
      `الكاش والبنك (${moneyAr_(d.cashBank)}) أكثر من احتياجات شهرين ويفقد حوالي ${moneyAr_(d.real.cashLoss)} شهريًا بسبب التضخم. ` +
      'أعطِ الزيادة مهمة: الطوارئ أو السيارة أو الاستثمار.');
  }
  return tips;
}

// ---------- Self-test ----------

function testPlanMath() {
  const results = [];
  const check = (name, ok, detail) => results.push(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ' — ' + detail}`);
  const P = egp => Math.round(egp * 100);

  check('"30" and 30% both mean 30%', normPct_(30, 0) === 0.3 && normPct_(0.3, 0) === 0.3 && normPct_('', 0.5) === 0.5, 'wrong');
  check('31 Jan + 1 month = 28 Feb', addMonthsKey_('2027-01-31', 1) === '2027-02-28', addMonthsKey_('2027-01-31', 1));
  check('months between', monthsBetween_('2026-12-24', '2027-09-24') === 9 && monthsBetween_('2026-12-24', '2027-09-23') === 8 &&
    monthsBetween_('2027-01-01', '2026-12-01') === 0, 'wrong');
  check('renewal date rolls forward', rollDateKey_('2026-10-05', 1, '2026-12-24') === '2027-01-05' &&
    rollDateKey_('2026-01-31', 1, '2026-02-15') === '2026-02-28' && rollDateKey_('2027-03-01', 12, '2026-12-24') === '2027-03-01', 'wrong');
  check('9 × 18,000 at 0% = 162,000', futureValue_(0, P(18000), 9, 0) === P(162000), futureValue_(0, P(18000), 9, 0));
  const fv = futureValue_(P(100000), 0, 12, 0.2);
  check('100,000 at 20% a year for 12 months = 120,000', Math.abs(fv - P(120000)) <= 1, fv);
  check('Valu boost starts after it ends', savingsAt_(0, P(10000), 12, 0, 10, P(7220)) === P(120000 + 2 * 7220),
    savingsAt_(0, P(10000), 12, 0, 10, P(7220)));
  check('months to reach 400,000 from 152,000 at 18,000/month = 14', monthsToReach_(P(152000), P(18000), P(400000), 0, 0, 0) === 14,
    monthsToReach_(P(152000), P(18000), P(400000), 0, 0, 0));
  check('needed a month: 400,000 in 9 months from 0 = 44,445', monthlyNeeded_(0, P(400000), 9, 0) === 4444445,
    monthlyNeeded_(0, P(400000), 9, 0));
  const m = murabaha_(P(100000), 0.1, 36);
  check('murabaha 100,000 at 10% flat, 36 months: profit 30,000, 3,612 a month', m && m.profit === P(30000) &&
    m.monthly === 361112, JSON.stringify(m));
  check('no murabaha without a rate', murabaha_(P(100000), null, 36) === null, 'not null');

  const targets = { stocks: 0.5, mm: 0.4, gold: 0.1 };
  const split = splitByMix_(P(10000), { stocks: P(150000), mm: 0, gold: 0 }, targets);
  check('new money goes to the parts below target (not stocks)', split.stocks === 0 && split.mm + split.gold === P(10000) &&
    split.mm > split.gold, JSON.stringify(split));
  const drift = mixDrift_({ stocks: P(90), mm: P(10), gold: 0 }, targets, 0.1);
  check('drift: stocks 90% vs 50% flagged', drift[0].off && drift[1].off && !drift[2].off, JSON.stringify(drift));

  const steps = nextPoundPlan_({ free: P(30000), efGap: P(50000), efShare: 0.5, goals: [{ name: 'Car', amount: P(44000) }],
    current: { stocks: P(150000), mm: 0, gold: 0 }, targets });
  check('next pound: half to the emergency fund, rest to the car', steps.length === 2 && steps[0].kind === 'ef' &&
    steps[0].amount === P(15000) && steps[1].name === 'Car' && steps[1].amount === P(15000), JSON.stringify(steps));
  const steps2 = nextPoundPlan_({ free: P(30000), efGap: P(5000), efShare: 0.5, goals: [{ name: 'Car', amount: P(10000) }],
    current: { stocks: 0, mm: 0, gold: 0 }, targets });
  const total2 = steps2.reduce((t, s) => t + s.amount, 0);
  check('next pound: emergency gap, then car, then the mix; nothing lost', total2 === P(30000) && steps2[0].amount === P(5000) &&
    steps2[1].amount === P(10000) && steps2.some(s => s.kind === 'stocks'), JSON.stringify(steps2));
  check('no free money → no steps', nextPoundPlan_({ free: -P(100), efGap: P(1), efShare: 0.5, goals: [], current: {}, targets }).length === 0,
    'steps');

  const ctx = { free: P(20000), efHave: P(10000), monthly: P(18000), card: { limit: P(97600), owed: P(20000) }, top: { name: 'Car' } };
  check('afford: 5,000 now → yes', affordCheck_({ price: P(5000), how: PAY_HOW.NOW, kind: WANT }, ctx).level === '🟢', 'not green');
  check('afford: 25,000 want → only with the emergency fund (red)',
    affordCheck_({ price: P(25000), how: PAY_HOW.NOW, kind: WANT }, ctx).level === '🔴', 'not red');
  check('afford: 25,000 need → orange', affordCheck_({ price: P(25000), how: PAY_HOW.NOW, kind: NEED }, ctx).level === '🟠', 'not orange');
  const cardCheck = affordCheck_({ price: P(15000), how: PAY_HOW.CARD, kind: NEED }, ctx);
  check('afford: card above 30% usage → yellow', cardCheck.level === '🟡' && cardCheck.en.join(' ').indexOf('36%') !== -1,
    JSON.stringify(cardCheck.en));
  check('afford: 24,000 in 12 installments → saving 16,000', affordCheck_({ price: P(24000), how: PAY_HOW.INST, months: 12, kind: NEED },
    ctx).en[0].indexOf('16,000') !== -1, 'wrong');
  check('afford: installments above saving → red', affordCheck_({ price: P(240000), how: PAY_HOW.INST, months: 10, kind: NEED },
    ctx).level === '🔴', 'not red');

  check('real return: 20% with 25% inflation over a year ≈ −4%', Math.abs(realReturn_(0.2, 0.25, 365) + 0.04) < 0.0001,
    realReturn_(0.2, 0.25, 365));
  const loss = cashInflationLoss_(P(100000), 0.25);
  check('100,000 cash at 25% inflation loses about 1,842 a month', Math.abs(loss - P(1842)) < P(5), loss);

  const settings = { efMonths: 3, efShare: 0.5, inflation: null, mmYield: 0, mmYieldTyped: false, mix: targets, band: 0.1,
    murabahaRate: 0.1, murabahaTerm: 36, afford: { price: 0 } };
  const plan = computePlan_({
    today: '2026-12-24', settings,
    holdings: [{ name: 'Fund A', type: HOLD_TYPE.MM, purpose: EMERGENCY, value: P(20000), paid: P(20000), hasPrice: true },
      { name: 'Fund B', type: HOLD_TYPE.MM, purpose: 'Car', value: P(30000), paid: P(30000), hasPrice: true }],
    goals: [{ row: PL.goalFirst, name: 'Car', from: P(400000), upTo: P(500000), byKey: '2027-09-24', aside: 0, priority: 1 }],
    subs: [{ name: 'Gym', amount: P(1200), every: '3 months', nextKey: '2026-12-27', keep: KEEP.REVIEW },
      { name: 'Old app', amount: P(100), every: 'Month', nextKey: '2026-12-25', keep: KEEP.CANCEL }],
    free: P(25000), stocks: P(152000), netWorth: P(300000), stockReturn: null, startKey: '', cashBank: P(40000),
    card: { limit: P(97600), owed: 0 }, valu: { monthsLeft: 21, amount: P(7220) },
    history: { saved: P(18000), installments: P(7220), needs: P(20000), months: 3, estimated: false },
  });
  const o = plan.options;
  check('car: saved 30,000, expected 192,000 by Sep 2027 (9 × 18,000)', plan.top.saved === P(30000) && o.projected === P(192000),
    `${plan.top.saved} ${o.projected}`);
  check('car: short 208,000 / 308,000; cheaper car up to 192,000', o.rows[0].short === P(208000) && o.rows[1].short === P(308000) &&
    o.cheaper === P(192000), JSON.stringify(o.rows.map(r => r.short)));
  check('car: cash-ready for 400,000 in 21 months', o.rows[0].wait === 21, o.rows[0].wait);
  check('car: with all stocks 344,000 → short 56,000', o.rows[0].shortWithStocks === P(56000), o.rows[0].shortWithStocks);
  check('car: murabaha finances the 208,000 gap', o.rows[0].murabaha && o.rows[0].murabaha.financed === P(208000), 'missing');
  check('emergency fund: target 60,000, gap 40,000', plan.ef.target === P(60000) && plan.ef.gap === P(40000), JSON.stringify(plan.ef));
  check('next pound: 12,500 emergency + 12,500 car', plan.next.length === 2 && plan.next[0].amount === P(12500) &&
    plan.next[1].amount === P(12500), JSON.stringify(plan.next));
  check('subscriptions: 400 a month (cancelled one left out), gym renews in 3 days',
    plan.subs.perMonth === P(400) && plan.subs.soon.length === 1 && plan.subs.soon[0].days === 3, JSON.stringify(plan.subs.soon));
  check('net worth in 12 months: 300,000 + 12 × 25,220', plan.projection.filter(p => p.n === 12)[0].flat === P(300000 + 12 * 25220),
    plan.projection[3].flat);
  check('tips: emergency fund, car behind, mix off, gym renewal, review', plan.tips.map(x => x.level).join('') === '🟡🟠🟡🟠ℹ️',
    plan.tips.map(x => x.level).join(''));
  const lines = summaryLines_(plan);
  check('summary lines written', lines.nextEn.indexOf('12,500') !== -1 && lines.goalEn.indexOf('short') !== -1, lines.nextEn);

  const failed = results.filter(r => r.charAt(0) === '✗').length;
  notify_(`My plan self-test: ${results.length - failed} passed, ${failed} failed`, results.join('\n'));
  return failed;
}

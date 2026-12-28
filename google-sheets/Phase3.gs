/**
 * Personal Finance — Phase 3: budgets, warnings, daily email and calendar reminders.
 *
 * Add this as a THIRD file in the same Apps Script project as Setup.gs and Phase2.gs
 * (it reuses their constants and helpers). Then run setupPhase3 once.
 *
 * What it adds:
 *   - "Budgets" tab: limits you can change any time (weekly, monthly, per category), with levels and bars.
 *   - A "Must-have / urgent" tick on the Expense page of the form. Ticked expenses still leave your
 *     account and count in all totals, but they do NOT use up your budget limits.
 *   - Budgets and warnings at the top of the Dashboard.
 *   - A daily report email at 23:00 Cairo time, every day (Friday and Saturday too), with today's entries, budgets,
 *     recurring bills, dues, warnings, stocks and the Dashboard as a PDF. Sent from your Gmail to your Gmail only.
 *   - Recurring bills (e.g. Internet, listed on the "My plan" tab from Phase 8) count in MONTHLY limits only,
 *     never in weekly limits.
 *   - Google Calendar reminders for credit card and Valu due dates (5 days before and 1 day before).
 *   - Easy options: type a new name on the Budgets tab (or the Lists tab) and the form updates itself.
 *   - Usual items (Lists tab, columns D–G), e.g. "Company restaurant" under "Eating out". They appear in
 *     the form as "Eating out › Company restaurant", count in the Eating out budget, and each gets a
 *     ⚡ quick link that opens the form already filled in (you only type the amount).
 *
 * Everything runs on Google's servers; your computer does not need to be on.
 * If you ever run setupPhase2 again, run setupPhase3 after it (or use Finance tools > Rebuild).
 */

const P3_TAB = { BUDGETS: 'Budgets' };
const CAIRO = 'Africa/Cairo';
const DAILY_EMAIL_HOUR = 23; // The report is booked for exactly 23:00 Cairo time.
const SCHEDULER_HOUR = 22; // Google starts hourly jobs anywhere in the hour, so a 22:xx job books the exact 23:00 run.
const RECURRING_YES = 'Yes'; // Calc column K: this expense is a recurring bill (filled by Phase 8).

const MUST_HAVE_QUESTION = 'Must-have / urgent? (outside my budget)';
const MUST_HAVE_YES = 'Yes';
const NEW_CATEGORIES = ['Hanging out', 'Internet bills'];

// Usual items live on the Lists tab, columns D–H. In the form they show as "Category › Item".
const ITEM_SEP = ' › ';
const USUAL = { item: 4, category: 5, amount: 6, payWith: 7, link: 8 };
const DEFAULT_USUAL_ITEMS = [['Company restaurant', 'Eating out']];
const BUDGET_OPTIONS_COL = 16; // Hidden column P on Budgets: the dropdown list (All spending + categories + items).

const ALL_SPENDING = 'All spending';
const DEFAULT_BUDGETS = [
  [ALL_SPENDING, 'Weekly', 2500],
  [ALL_SPENDING, 'Monthly', 12000],
  ['Hanging out', 'Weekly', 1000],
  ['Eating out', 'Monthly', 4000],
];

// Budgets tab layout.
const BUDGET_FIRST_ROW = 6;
const BUDGET_LAST_ROW = 15;
const MUST_WEEK_ROW = 18;
const MUST_MONTH_ROW = 19;
const DUES = { cash: 22, card: 23, valu: 24, left: 25 };
const WARN_FIRST_ROW = 28;
const WARN_LAST_ROW = 43;

// Rows added at the top of the Dashboard (below the title).
const DASH_INSERT_AT = 3;
const DASH_BUDGET_ROWS = 8;
const DASH_WARN_ROWS = 8;
const DASH_INSERTED_ROWS = 23;
const DASH_BUDGET_HEADING = 'BUDGETS — left to spend (change limits on the Budgets tab)';

const CARD_REMINDERS = [6660, 900]; // Minutes before the due day starts: 5 days before at 09:00, 1 day before at 09:00.
const VALU_REMINDERS = [3780, 900]; // Event starts on the 1st: 3 days before (= 5 days before the 3rd) and 1 day before, at 09:00.
const CARD_EVENTS_AHEAD = 12;
const CALENDAR_DAYS_AHEAD = 400; // Valu reminders are created about 13 months ahead; the daily check adds later ones.
const CALENDAR_TIME_BUDGET_MS = 4 * 60 * 1000; // Google stops any run after 6 minutes, so stop well before.

function setupPhase3() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(P2_TAB.DASH) || !ss.getSheetByName(P2_TAB.CALC)) {
    notify_('Run Phase 2 first', 'The Dashboard tab is missing. Run setupPhase2, then run this again.');
    return;
  }
  // Each step is logged, so View > Executions shows exactly where a problem happened.
  const step = (name, fn) => {
    console.log('Phase 3 step: ' + name);
    ss.toast(name + '…', 'Phase 3 setup', 10);
    return fn();
  };
  step('Time zone', () => {
    ss.setSpreadsheetTimeZone(CAIRO);
    // TODAY() then refreshes every hour even when the sheet is closed.
    ss.setRecalculationInterval(SpreadsheetApp.RecalculationInterval.HOUR);
    PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());
  });
  step('Usual items', () => ensureUsualItemsColumns_(ss));
  step('Categories and form lists', () => addCategories_(ss));
  const mustHaveReady = step('Must-have question', () => addMustHaveQuestion_(ss));
  step('Budgets tab', () => buildBudgetsTab_(ss));
  step('Dashboard', () => addBudgetsToDashboard_(ss));
  step('Daily email and auto-update triggers', () => installPhase3Triggers_(ss));
  // Calendar events are slow to create, so they are added in the background in small batches.
  step('Scheduling calendar reminders', () => scheduleCalendarCatchUp_());
  console.log('Phase 3 setup finished');

  const mustHaveNote = mustHaveReady ? '' :
    ' The new form question is still being linked — wait 1 minute, then run setupPhase3 again.';
  notify_('Phase 3 ready', 'Open the Budgets tab to check your limits. Card and Valu reminders will appear in your ' +
    'Google Calendar within about 5 minutes. Your daily report arrives every night at ' +
    DAILY_EMAIL_HOUR + ':00.' + mustHaveNote);
}

/** Rebuilds Phase 2 tabs (keeping your inputs) and then re-applies Phase 3. */
function rebuildAll() {
  setupPhase2();
  setupPhase3();
  if (typeof setupPhase4 === 'function') setupPhase4();
  if (typeof setupPhase5 === 'function') setupPhase5();
  if (typeof setupPhase6 === 'function') setupPhase6();
  if (typeof setupPhase7 === 'function') setupPhase7();
  if (typeof setupPhase8 === 'function') setupPhase8();
}

/** Menu added by an installable "on open" trigger (Setup.gs already owns onOpen). */
function phase3Menu() {
  const menu = SpreadsheetApp.getUi()
    .createMenu('Finance tools')
    .addItem('Send today\'s summary email now', 'sendSummaryNow')
    .addItem('Update form lists + quick links', 'updateFormLists')
    .addItem('Refresh calendar reminders', 'syncCalendarNow')
    .addItem('Rebuild Phase 2 + 3 tabs', 'rebuildAll');
  if (typeof setupPhase6 === 'function') {
    menu.addSeparator()
      .addItem('Update monthly review + coach', 'refreshCoachNow')
      .addItem('Email me the monthly review now', 'monthlyReview')
      .addItem('Back up now (Google Drive)', 'backupNow')
      .addItem('Run the coach self-test', 'testCoachMath');
  }
  if (typeof setupPhase8 === 'function') {
    menu.addSeparator()
      .addItem('Update my plan now', 'refreshPlanNow')
      .addItem('Run the plan self-test', 'testPlanMath');
  }
  menu.addToUi();
}

function sendSummaryNow() {
  dailyCheck();
  notify_('Sent', 'Check your Gmail for today\'s summary.');
}

function syncCalendarNow() {
  const done = syncCalendar_(openFinance_(), Date.now() + CALENDAR_TIME_BUDGET_MS);
  if (!done) scheduleCalendarCatchUp_();
  notify_('Calendar', done ? 'Card and Valu reminders are up to date in your Google Calendar.' :
    'Part of the reminders were added; the rest will be added in the background within a few minutes.');
}

/** Background run (one-off trigger): adds calendar reminders in batches until all are done. */
function calendarCatchUp() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'calendarCatchUp')
    .forEach(t => ScriptApp.deleteTrigger(t));
  const done = syncCalendar_(openFinance_(), Date.now() + CALENDAR_TIME_BUDGET_MS);
  console.log(done ? 'Calendar reminders complete' : 'Calendar reminders: more to add, continuing in 1 minute');
  if (!done) scheduleCalendarCatchUp_();
}

function scheduleCalendarCatchUp_() {
  const pending = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'calendarCatchUp');
  if (!pending) ScriptApp.newTrigger('calendarCatchUp').timeBased().after(60 * 1000).create();
}

/**
 * Runs every day between 22:00 and 23:00 (Google picks the minute) and books the report for exactly 23:00.
 * If it already is 23:00 or later, the report is sent straight away.
 */
function scheduleDailyReport() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'dailyCheck')
    .forEach(t => ScriptApp.deleteTrigger(t));
  const at = cairoTimeToday_(DAILY_EMAIL_HOUR, 0);
  if (at.getTime() - Date.now() < 60 * 1000) {
    dailyCheck();
    return;
  }
  ScriptApp.newTrigger('dailyCheck').timeBased().at(at).create();
}

/** Today's date at hh:mm Cairo time (summer time included), as a real moment in time. */
function cairoTimeToday_(hour, minute) {
  const now = new Date();
  const pad = n => (n < 10 ? '0' : '') + n;
  const offset = Utilities.formatDate(now, CAIRO, 'XXX'); // "+02:00" or "+03:00".
  return new Date(Utilities.formatDate(now, CAIRO, 'yyyy-MM-dd') + `T${pad(hour)}:${pad(minute)}:00${offset}`);
}

/** The daily report (booked for 23:00 Cairo time by scheduleDailyReport). */
function dailyCheck() {
  const ss = openFinance_();
  const budgets = ss.getSheetByName(P3_TAB.BUDGETS);
  // Phase 8: fresh plan and recurring bills before the report reads them.
  if (typeof refreshPlan_ === 'function') {
    try {
      withLock_(() => refreshPlan_(ss));
    } catch (e) {
      console.log('Plan refresh skipped: ' + e.message);
    }
  }
  // Writing here also forces TODAY() and every warning to recalculate before we read them.
  budgets.getRange('B3').setValue(new Date());
  budgets.getRange('C3').setValue('Running…');
  SpreadsheetApp.flush();
  try {
    let calendarError = '';
    try {
      if (!syncCalendar_(ss, Date.now() + 90 * 1000)) scheduleCalendarCatchUp_();
    } catch (e) {
      calendarError = e.message;
    }
    sendDailyEmail_(ss, calendarError);
    if (typeof markTradesReported_ === 'function') markTradesReported_(ss);
    budgets.getRange('C3').setValue('Email sent ✓');
  } catch (e) {
    budgets.getRange('C3').setValue('Failed: ' + e.message);
    throw e; // Google also emails you a failure notice.
  }
}

// ---------- Setup pieces ----------

function addCategories_(ss) {
  const lists = ss.getSheetByName(TAB.LISTS);
  const existing = readColumn_(lists, 1).map(v => v.toLowerCase());
  const missing = NEW_CATEGORIES.filter(c => existing.indexOf(c.toLowerCase()) === -1);
  appendToColumn_(lists, 1, missing.map(c => [c]));
  updateFormLists();
}

/** Adds rows below the last filled cell of a column (gaps above are left alone). */
function appendToColumn_(sheet, column, rows) {
  if (rows.length === 0) return;
  const values = sheet.getRange(1, column, Math.max(sheet.getLastRow(), 1), 1).getValues();
  let lastFilled = 0;
  values.forEach((r, i) => { if (String(r[0]).trim() !== '') lastFilled = i + 1; });
  sheet.getRange(lastFilled + 1, column, rows.length, rows[0].length).setValues(rows);
}

// ---------- Usual items and easy options ----------

function ensureUsualItemsColumns_(ss) {
  const lists = ss.getSheetByName(TAB.LISTS);
  const rows = 200;
  if (String(lists.getRange(1, USUAL.item).getValue()).trim() === '') {
    lists.getRange(1, USUAL.item, 1, 5).setValues([[
      'Usual items', 'Belongs to category', 'Usual amount (optional)', 'Usual payment (optional)',
      'Quick link (auto — open on your phone and add to home screen)',
    ]]).setFontWeight('bold');
    lists.getRange(2, USUAL.item, DEFAULT_USUAL_ITEMS.length, 2).setValues(DEFAULT_USUAL_ITEMS);
  }
  const fromRange = letter => SpreadsheetApp.newDataValidation()
    .requireValueInRange(lists.getRange(`${letter}2:${letter}`), true).setAllowInvalid(false).build();
  lists.getRange(2, USUAL.category, rows, 1).setDataValidation(fromRange('A'));
  lists.getRange(2, USUAL.payWith, rows, 1).setDataValidation(fromRange('C'));
  lists.getRange(2, USUAL.amount, rows, 1).setNumberFormat(EGP_FORMAT);
  lists.setColumnWidths(USUAL.item, 4, 190);
  lists.setColumnWidth(USUAL.link, 330);
}

function readUsualItems_(ss) {
  const lists = ss.getSheetByName(TAB.LISTS);
  const last = lists.getLastRow();
  if (last < 2) return [];
  return lists.getRange(2, USUAL.item, last - 1, 4).getValues()
    .map(([item, category, amount, payWith], i) => ({
      name: String(item).trim(), category: String(category).trim(),
      amount: Number(amount) || 0, payWith: String(payWith).trim(), row: i + 2,
    }))
    .filter(u => u.name !== '' && u.category !== '');
}

/** Form Category choices: each category followed by its usual items ("Eating out › Company restaurant"). */
function categoryChoices_(ss) {
  const categories = readColumn_(ss.getSheetByName(TAB.LISTS), 1);
  const items = readUsualItems_(ss);
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const choices = [];
  categories.forEach(c => {
    choices.push(c);
    items.filter(u => same(u.category, c)).forEach(u => choices.push(c + ITEM_SEP + u.name));
  });
  items.filter(u => !categories.some(c => same(c, u.category)))
    .forEach(u => choices.push(u.category + ITEM_SEP + u.name));
  return choices.filter((c, i) => choices.indexOf(c) === i);
}

/** Writes a ready-filled form link next to each usual item (type, item and optional amount/payment). */
function refreshQuickLinks_(ss, form) {
  const lists = ss.getSheetByName(TAB.LISTS);
  const last = lists.getLastRow();
  if (last >= 2) lists.getRange(2, USUAL.link, last - 1, 1).clearContent();
  const formItems = form.getItems();
  const item = title => formItems.find(i => i.getTitle() === title);
  readUsualItems_(ss).forEach(u => {
    const cell = lists.getRange(u.row, USUAL.link);
    try {
      const response = form.createResponse()
        .withItemResponse(item(Q.TYPE).asMultipleChoiceItem().createResponse(TYPE.EXPENSE))
        .withItemResponse(item(Q.CATEGORY).asListItem().createResponse(u.category + ITEM_SEP + u.name));
      if (u.amount > 0) response.withItemResponse(item(Q.AMOUNT).asTextItem().createResponse(String(u.amount)));
      if (u.payWith) response.withItemResponse(item(Q.PAID_WITH).asMultipleChoiceItem().createResponse(u.payWith));
      cell.setRichTextValue(SpreadsheetApp.newRichTextValue()
        .setText('⚡ ' + u.name).setLinkUrl(response.toPrefilledUrl()).build());
    } catch (e) {
      cell.setValue('Could not make a link: ' + e.message);
    }
  });
}

/**
 * Installable "on edit" trigger. Editing the Lists tab, or typing a new name in Budgets column A,
 * updates the form by itself — no menu needed.
 */
function onFinanceEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  const name = sheet.getName();
  const touchesColumn = (first, last) => e.range.getColumn() <= last && e.range.getLastColumn() >= first;
  let needsSync = false;
  if (name === TAB.LISTS) {
    needsSync = touchesColumn(1, USUAL.payWith);
  } else if (name === P3_TAB.BUDGETS && touchesColumn(1, 1) &&
    e.range.getLastRow() >= BUDGET_FIRST_ROW && e.range.getRow() <= BUDGET_LAST_ROW) {
    needsSync = addMissingOptions_(sheet.getParent());
  }
  if (!needsSync) return;
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(30000)) return;
  try {
    updateFormLists();
    sheet.getParent().toast('Your form has been updated ✓', 'Finance', 5);
  } finally {
    lock.releaseLock();
  }
}

/** New names typed in Budgets column A become categories (or usual items, if written "Category › Item"). */
function addMissingOptions_(ss) {
  const known = categoryChoices_(ss).concat([ALL_SPENDING]).map(v => v.toLowerCase());
  const typed = ss.getSheetByName(P3_TAB.BUDGETS)
    .getRange(BUDGET_FIRST_ROW, 1, BUDGET_LAST_ROW - BUDGET_FIRST_ROW + 1, 1).getValues()
    .map(r => String(r[0]).trim())
    .filter((v, i, all) => v !== '' && known.indexOf(v.toLowerCase()) === -1 && all.indexOf(v) === i);
  if (typed.length === 0) return false;
  const lists = ss.getSheetByName(TAB.LISTS);
  const categories = readColumn_(lists, 1).map(v => v.toLowerCase());
  typed.forEach(value => {
    const parts = value.split(ITEM_SEP);
    if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
      if (categories.indexOf(parts[0].trim().toLowerCase()) === -1) {
        appendToColumn_(lists, 1, [[parts[0].trim()]]);
        categories.push(parts[0].trim().toLowerCase());
      }
      appendToColumn_(lists, USUAL.item, [[parts[1].trim(), parts[0].trim()]]);
    } else {
      appendToColumn_(lists, 1, [[value]]);
      categories.push(value.toLowerCase());
    }
  });
  return true;
}

/** Adds the "must-have" tick to the Expense page. Returns false if the sheet column is not ready yet. */
function addMustHaveQuestion_(ss) {
  const form = getExistingForm_();
  if (!form) throw new Error('The form is missing. Run Finance > Set up / repair first.');
  const exists = form.getItems().some(i => i.getTitle() === MUST_HAVE_QUESTION);
  if (!exists) {
    const incomePage = form.getItems(FormApp.ItemType.PAGE_BREAK).find(i => i.getTitle() === 'Income');
    if (!incomePage) throw new Error('The "Income" section is missing from the form.');
    const item = form.addCheckboxItem()
      .setTitle(MUST_HAVE_QUESTION)
      .setHelpText('Tick only for urgent or must-have spending. It still comes out of your account, ' +
        'but it does not use up your weekly or monthly limits.')
      .setChoiceValues([MUST_HAVE_YES])
      .setRequired(false);
    // Moving it to the Income page break's position puts it last on the Expense page.
    form.moveItem(item.getIndex(), incomePage.getIndex());
  }

  const entries = ss.getSheetByName(TAB.ENTRIES);
  let found = false;
  for (let attempt = 0; attempt < 10 && !found; attempt++) {
    SpreadsheetApp.flush();
    found = entryHeaders_(entries).indexOf(MUST_HAVE_QUESTION) !== -1;
    if (!found) Utilities.sleep(2000);
  }
  buildPhase3CalcColumns_(ss);
  return found;
}

/**
 * Calc column I = "Yes" for must-have expenses, "No" otherwise.
 * Calc column J = main category ("Eating out › Company restaurant" → "Eating out").
 */
function buildPhase3CalcColumns_(ss) {
  const entries = ss.getSheetByName(TAB.ENTRIES);
  const calc = ss.getSheetByName(P2_TAB.CALC);
  const headers = entryHeaders_(entries);
  const typeCol = columnLetter_(headers.indexOf(Q.TYPE) + 1);
  const mustIndex = headers.indexOf(MUST_HAVE_QUESTION);
  const r = c => `Entries!${c}2:${c}`;
  const value = mustIndex === -1 ? '"No"' :
    `IF(${r(columnLetter_(mustIndex + 1))}="${MUST_HAVE_YES}","Yes","No")`;
  calc.getRange('I1:J1').setValues([['Must-have', 'Main category']]);
  calc.getRange('I2').setFormula(`=ARRAYFORMULA(IF(${r(typeCol)}="",,${value}))`);
  calc.getRange('J2').setFormula(
    `=ARRAYFORMULA(IF(D2:D="",,IFERROR(REGEXEXTRACT(D2:D,"^(.*?)${ITEM_SEP}"),D2:D)))`);
  // Column K (recurring bill) comes from Phase 8's "My plan" tab.
  if (typeof writeRecurringCalcColumn_ === 'function' && ss.getSheetByName(P8_TAB.PLAN)) writeRecurringCalcColumn_(ss);
}

function entryHeaders_(entries) {
  return entries.getRange(1, 1, 1, entries.getLastColumn()).getValues()[0].map(String);
}

// ---------- Budgets tab ----------

function buildBudgetsTab_(ss) {
  let sheet = ss.getSheetByName(P3_TAB.BUDGETS);
  const count = BUDGET_LAST_ROW - BUDGET_FIRST_ROW + 1;
  if (!sheet) {
    sheet = ss.insertSheet(P3_TAB.BUDGETS);
    sheet.getRange('A1').setValue('Budgets and warnings (EGP)').setFontWeight('bold').setFontSize(14);
    sheet.getRange(BUDGET_FIRST_ROW, 1, DEFAULT_BUDGETS.length, 3).setValues(DEFAULT_BUDGETS);
  }
  sheet.getRange('A2').setValue('Yellow cells are yours: change a limit any time. New option? Type its name in an empty ' +
    'yellow cell in column A (e.g. "Gym"), choose Weekly/Monthly and a limit — it is added to your form automatically. ' +
    'Weeks run Sunday → Saturday. Every normal expense (e.g. Eating out, Hanging out) counts in "All spending" for the week AND ' +
    'the month. Must-have / urgent expenses are not counted against these limits. Recurring bills (e.g. Internet — listed on ' +
    'the "My plan" tab, not here) count in monthly limits only.');

  // Hidden dropdown list: All spending + every category + every usual item. It updates itself.
  sheet.getRange(BUDGET_FIRST_ROW - 1, BUDGET_OPTIONS_COL).setValue('Options (auto)');
  sheet.getRange(BUDGET_FIRST_ROW, BUDGET_OPTIONS_COL).setFormula(
    `={"${ALL_SPENDING}";FILTER(Lists!A2:A,Lists!A2:A<>"");` +
    `IFERROR(FILTER(Lists!E2:E&"${ITEM_SEP}"&Lists!D2:D,Lists!D2:D<>"",Lists!E2:E<>""),"${ALL_SPENDING}")}`);
  sheet.hideColumns(BUDGET_OPTIONS_COL);

  sheet.getRange('A3').setValue('Last daily check');
  sheet.getRange('B3').setNumberFormat('ddd d mmm yyyy, hh:mm');
  sheet.getRange(BUDGET_FIRST_ROW - 1, 1, 1, 14).setValues([[
    'What (All spending or a category)', 'Period', 'Limit', 'Spent (normal)', 'Left', 'Used', 'Level',
    'Must-have (not counted)', 'Period starts', 'Period ends', 'Days left', 'OK to spend per day', 'Level bar', 'Dashboard label',
  ]]).setFontWeight('bold').setBackground(HEADING_COLOR).setWrap(true);

  const list = values => SpreadsheetApp.newDataValidation().requireValueInList(values, true).setAllowInvalid(false).build();
  // Invalid values are allowed (with a small warning) so a brand-new name can be typed; the edit trigger then adds it.
  sheet.getRange(BUDGET_FIRST_ROW, 1, count, 1).setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInRange(sheet.getRange(BUDGET_FIRST_ROW, BUDGET_OPTIONS_COL, 300, 1), true)
    .setAllowInvalid(true).build());
  sheet.getRange(BUDGET_FIRST_ROW, 2, count, 1).setDataValidation(list(['Weekly', 'Monthly']));
  sheet.getRange(BUDGET_FIRST_ROW, 1, count, 3).setBackground(INPUT_COLOR);

  // "All spending" = every expense; "Category › Item" = that item only; a category includes its usual items.
  // Weekly limits leave out recurring bills (Calc column K); monthly limits include them.
  const spentFormula = (r, mustHave) => {
    const base = `${CALC.amount},${CALC.type},"${TYPE.EXPENSE}",Calc!$I$2:$I,"${mustHave ? '' : '<>'}${MUST_HAVE_YES}",` +
      `${CALC.date},">="&$I${r},${CALC.date},"<="&$J${r}`;
    const pick = extra => `IF($A${r}="${ALL_SPENDING}",SUMIFS(${base}${extra}),` +
      `IF(ISNUMBER(SEARCH("${ITEM_SEP}",$A${r})),SUMIFS(${base}${extra},Calc!$D$2:$D,$A${r}),SUMIFS(${base}${extra},Calc!$J$2:$J,$A${r})))`;
    return `=IF($A${r}="","",IF($B${r}="Weekly",${pick(`,Calc!$K$2:$K,"<>${RECURRING_YES}"`)},${pick('')}))`;
  };
  const formulas = [];
  for (let r = BUDGET_FIRST_ROW; r <= BUDGET_LAST_ROW; r++) {
    const noLimit = `OR($A${r}="",NOT(ISNUMBER($C${r})),$C${r}<=0)`;
    formulas.push([
      spentFormula(r, false),
      `=IF(${noLimit},"",$C${r}-$D${r})`,
      `=IF(${noLimit},"",$D${r}/$C${r})`,
      `=IF($F${r}="","",IF($F${r}>=1,"🔴",IF($F${r}>=0.8,"🟠",IF($F${r}>=0.5,"🟡","🟢"))))`,
      spentFormula(r, true),
      `=IF($A${r}="","",IF($B${r}="Monthly",EOMONTH(TODAY(),-1)+1,TODAY()-WEEKDAY(TODAY(),1)+1))`,
      `=IF($A${r}="","",IF($B${r}="Monthly",EOMONTH(TODAY(),0),$I${r}+6))`,
      `=IF($A${r}="","",$J${r}-TODAY()+1)`,
      `=IF($E${r}="","",MAX(0,$E${r})/MAX(1,$K${r}))`,
      `=IF($F${r}="","",${levelBar_(`$F${r}`)})`,
      `=IF($F${r}="","",$G${r}&" "&$A${r}&" — "&IF($B${r}="Monthly","month","week")&` +
        `" ("&TEXT($D${r},"#,##0")&" / "&TEXT($C${r},"#,##0")&")")`,
    ]);
  }
  sheet.getRange(BUDGET_FIRST_ROW, 4, count, 11).setFormulas(formulas);
  sheet.getRange(BUDGET_FIRST_ROW, 3, count, 3).setNumberFormat(EGP_FORMAT);
  sheet.getRange(BUDGET_FIRST_ROW, 6, count, 1).setNumberFormat('0%');
  sheet.getRange(BUDGET_FIRST_ROW, 8, count, 1).setNumberFormat(EGP_FORMAT);
  sheet.getRange(BUDGET_FIRST_ROW, 9, count, 2).setNumberFormat('ddd d mmm');
  sheet.getRange(BUDGET_FIRST_ROW, 11, count, 1).setNumberFormat('0');
  sheet.getRange(BUDGET_FIRST_ROW, 12, count, 1).setNumberFormat(EGP_FORMAT);

  // Must-have spending, shown separately so it never hides.
  const weekStart = '(TODAY()-WEEKDAY(TODAY(),1)+1)';
  const monthStart = '(EOMONTH(TODAY(),-1)+1)';
  const mustHaveSince = (from, to) =>
    `=SUMIFS(${CALC.amount},${CALC.type},"${TYPE.EXPENSE}",Calc!$I$2:$I,"${MUST_HAVE_YES}",${CALC.date},">="&${from},${CALC.date},"<="&${to})`;
  sheet.getRange(MUST_WEEK_ROW - 1, 1).setValue('Must-have / urgent spending (not counted in the limits, but it is still spending)')
    .setFontWeight('bold');
  sheet.getRange(MUST_WEEK_ROW, 1).setValue('This week');
  sheet.getRange(MUST_WEEK_ROW, 2).setFormula(mustHaveSince(weekStart, `${weekStart}+6`));
  sheet.getRange(MUST_MONTH_ROW, 1).setValue('This month');
  sheet.getRange(MUST_MONTH_ROW, 2).setFormula(mustHaveSince(monthStart, 'EOMONTH(TODAY(),0)'));
  sheet.getRange(MUST_WEEK_ROW, 2, 2, 1).setNumberFormat(EGP_FORMAT);

  // Dues check for the next 30 days (Thndr cash excluded because withdrawals take time).
  const card = cell => `'${P2_TAB.CARD}'!$B$${cell}`;
  const valuDates = `Valu!$B$${VALU_FIRST_ROW}:$B$${VALU_LAST_ROW}`;
  const valuTotals = `Valu!$D$${VALU_FIRST_ROW}:$D$${VALU_LAST_ROW}`;
  const valuStatus = `Valu!$E$${VALU_FIRST_ROW}:$E$${VALU_LAST_ROW}`;
  sheet.getRange(DUES.cash - 1, 1, 1, 4).setValues([['Money for dues (next 30 days)', 'EGP', 'Due date', 'Next amount']])
    .setFontWeight('bold');
  sheet.getRange(DUES.cash, 1).setValue('Cash + bank now');
  sheet.getRange(DUES.cash, 2).setFormula(cashBankFormula_());
  sheet.getRange(DUES.card, 1).setValue('Credit card still to pay (if due within 30 days)');
  sheet.getRange(DUES.card, 2).setFormula(`=IF(AND(${card(13)}>0,${card(9)}-TODAY()<=30),${card(13)},0)`);
  sheet.getRange(DUES.card, 3).setFormula(`=${card(9)}`);
  sheet.getRange(DUES.card, 4).setFormula(`=${card(13)}`);
  sheet.getRange(DUES.valu, 1).setValue('Next Valu installment (if due within 30 days)');
  sheet.getRange(DUES.valu, 3).setFormula(`=IFERROR(INDEX(FILTER(${valuDates},${valuStatus}<>"Paid ✓"),1),"")`);
  sheet.getRange(DUES.valu, 4).setFormula(`=IFERROR(INDEX(FILTER(${valuTotals},${valuStatus}<>"Paid ✓"),1)-Valu!$B$2,0)`);
  sheet.getRange(DUES.valu, 2).setFormula(`=IF(AND(ISNUMBER(C${DUES.valu}),C${DUES.valu}-TODAY()<=30),D${DUES.valu},0)`);
  sheet.getRange(DUES.left, 1).setValue('Left after dues (negative = not enough)');
  sheet.getRange(DUES.left, 2).setFormula(`=B${DUES.cash}-B${DUES.card}-B${DUES.valu}`);
  sheet.getRange(DUES.cash, 2, 4, 1).setNumberFormat(EGP_FORMAT);
  sheet.getRange(DUES.card, 3, 2, 1).setNumberFormat(DATE_FORMAT);
  sheet.getRange(DUES.card, 4, 2, 1).setNumberFormat(EGP_FORMAT);

  // One warning per row; empty when there is nothing to say.
  sheet.getRange(WARN_FIRST_ROW - 1, 1).setValue('Warnings right now (also on the Dashboard and in the daily email)')
    .setFontWeight('bold');
  const warnings = [];
  for (let r = BUDGET_FIRST_ROW; r <= BUDGET_LAST_ROW; r++) {
    warnings.push(`=IF(OR($A${r}="",$F${r}=""),"",IF($F${r}>=0.5,$G${r}&" "&$A${r}&" ("&IF($B${r}="Monthly","this month","this week")&"): "&` +
      `TEXT($F${r},"0%")&" used — "&IF($E${r}>=0,TEXT($E${r},"#,##0")&" EGP left",TEXT(-$E${r},"#,##0")&" EGP over the limit"),""))`);
  }
  warnings.push(`=IF(${card(17)}>0.3,"🟠 Credit card usage is "&TEXT(${card(17)},"0%")&" of the limit (aim to stay under 30%)","")`);
  warnings.push(`=IF(AND(ISNUMBER(${card(10)}),${card(13)}>0,${card(9)}-TODAY()<=5),` +
    `IF(TODAY()>${card(9)},"🔴 Credit card payment OVERDUE: ","🔴 Credit card payment due "&TEXT(${card(9)},"ddd d mmm")&` +
    `" ("&(${card(9)}-TODAY())&" days): ")&TEXT(${card(13)},"#,##0")&" EGP still to pay","")`);
  warnings.push(`=IF(AND(NOT(ISNUMBER(${card(10)})),${card(15)}>0,${card(9)}-TODAY()<=5),` +
    `"🟡 Enter your credit card statement amount on the Credit card tab — payment is due "&TEXT(${card(9)},"ddd d mmm"),"")`);
  warnings.push(`=IF(AND(ISNUMBER(C${DUES.valu}),D${DUES.valu}>0),IF(C${DUES.valu}-TODAY()<=5,` +
    `IF(TODAY()>C${DUES.valu},"🔴 Valu installment OVERDUE: ","🔴 Valu installment due by "&TEXT(C${DUES.valu},"ddd d mmm")&" (pay from the 1st): ")&` +
    `TEXT(D${DUES.valu},"#,##0")&" EGP",""),"")`);
  warnings.push(`=IF(B${DUES.left}<0,"🔴 Cash + bank ("&TEXT(B${DUES.cash},"#,##0")&") will not cover dues in the next 30 days ("&` +
    `TEXT(B${DUES.card}+B${DUES.valu},"#,##0")&"). Short by "&TEXT(-B${DUES.left},"#,##0")&` +
    `" EGP — move money from Thndr early (stock sales take 2 working days).","")`);
  warnings.push('=IF(Accounts!$B$2>0,"🟡 "&Accounts!$B$2&" form entries need checking — see the Accounts tab, cell B2","")');
  sheet.getRange(WARN_FIRST_ROW, 1, warnings.length, 1).setFormulas(warnings.map(w => [w]));

  sheet.setColumnWidth(1, 300);
  sheet.setColumnWidths(2, 12, 110);
  sheet.setColumnWidth(13, 130);
  sheet.setColumnWidth(14, 330);
}

/** Cash + bank = every "money I have" account except Thndr cash (and, from Phase 8, "Funds & gold"). */
function cashBankFormula_() {
  const minus = name => `-SUMIF(Accounts!$A$5:$A$54,"${name}",Accounts!$F$5:$F$54)`;
  return `=SUMIF(Accounts!$B$5:$B$54,"${KIND.HAVE}",Accounts!$F$5:$F$54)${minus(THNDR_ACCOUNT)}` +
    (typeof FUNDS_ACCOUNT === 'string' ? minus(FUNDS_ACCOUNT) : '');
}

/** A small coloured bar: green under 50%, yellow from 50%, orange from 80%, red at 100%. */
function levelBar_(cell) {
  return `SPARKLINE(MIN(${cell},1),{"charttype","bar";"max",1;"color1",` +
    `IF(${cell}>=1,"#d93025",IF(${cell}>=0.8,"#f29900",IF(${cell}>=0.5,"#fbbc04","#34a853")))})`;
}

// ---------- Dashboard ----------

function addBudgetsToDashboard_(ss) {
  const sheet = ss.getSheetByName(P2_TAB.DASH);
  const top = DASH_INSERT_AT;
  if (sheet.getRange(top, 1).getValue() !== DASH_BUDGET_HEADING) {
    sheet.insertRowsBefore(top, DASH_INSERTED_ROWS);
  }
  sheet.getRange(top, 1, DASH_INSERTED_ROWS, 3).clear();

  let row = top;
  const heading = text => {
    sheet.getRange(row, 1, 1, 3).setBackground(HEADING_COLOR).setFontWeight('bold');
    sheet.getRange(row, 1).setValue(text);
    row++;
  };
  heading(DASH_BUDGET_HEADING);
  for (let i = 0; i < DASH_BUDGET_ROWS; i++) {
    const b = BUDGET_FIRST_ROW + i;
    sheet.getRange(row, 1).setFormula(`=Budgets!N${b}`);
    sheet.getRange(row, 2).setFormula(`=IF(Budgets!E${b}="","",Budgets!E${b})`).setNumberFormat(EGP_FORMAT);
    sheet.getRange(row, 3).setFormula(`=IF(Budgets!F${b}="","",${levelBar_(`Budgets!F${b}`)})`);
    row++;
  }
  sheet.getRange(row, 1).setValue('Must-have / urgent this week (not in limits)');
  sheet.getRange(row++, 2).setFormula(`=Budgets!B${MUST_WEEK_ROW}`).setNumberFormat(EGP_FORMAT);
  sheet.getRange(row, 1).setValue('Must-have / urgent this month (not in limits)');
  sheet.getRange(row++, 2).setFormula(`=Budgets!B${MUST_MONTH_ROW}`).setNumberFormat(EGP_FORMAT);
  row++;

  heading('WARNINGS');
  const warnRange = `Budgets!A${WARN_FIRST_ROW}:A${WARN_LAST_ROW}`;
  sheet.getRange(row, 1).setFormula(
    `=IFERROR(ARRAY_CONSTRAIN(FILTER(${warnRange},${warnRange}<>""),${DASH_WARN_ROWS},1),"No warnings ✓")`);
  row += DASH_WARN_ROWS;
  sheet.getRange(row, 1).setValue('Last daily check (email)');
  sheet.getRange(row, 2).setFormula(
    '=IF(Budgets!B3="","Not run yet",TEXT(Budgets!B3,"ddd d mmm, hh:mm")&" — "&Budgets!C3)');
  sheet.getRange(top, 2, DASH_INSERTED_ROWS, 1).setHorizontalAlignment('right');
  sheet.setColumnWidth(3, 120);

  // Group the Phase 2 category list (and its chart) by main category, so usual items count under it.
  const labels = sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues().map(r => r[0]);
  const categoryHeading = labels.indexOf('BY CATEGORY (this month)');
  if (categoryHeading !== -1) {
    sheet.getRange(categoryHeading + 2, 1).setFormula(
      `=ARRAY_CONSTRAIN(IFERROR(QUERY(Calc!A2:J,"select J, sum(C) where B = '${TYPE.EXPENSE}' and A >= date '"&` +
      'TEXT(EOMONTH(TODAY(),-1)+1,"yyyy-mm-dd")&"\' group by J order by sum(C) desc label sum(C) \'\'",0),' +
      '"Nothing spent yet this month"),16,2)');
  }
}

// ---------- Triggers ----------

function installPhase3Triggers_(ss) {
  ScriptApp.getProjectTriggers()
    .filter(t => ['dailyCheck', 'scheduleDailyReport', 'phase3Menu', 'onFinanceEdit'].indexOf(t.getHandlerFunction()) !== -1)
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('scheduleDailyReport').timeBased().everyDays(1).atHour(SCHEDULER_HOUR).nearMinute(0)
    .inTimezone(CAIRO).create();
  ScriptApp.newTrigger('phase3Menu').forSpreadsheet(ss).onOpen().create();
  ScriptApp.newTrigger('onFinanceEdit').forSpreadsheet(ss).onEdit().create();
}

function openFinance_() {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID'));
}

// ---------- Google Calendar ----------

/**
 * Creates or updates card and Valu reminders. Returns true when everything is done,
 * false if it stopped at the deadline (the rest is added by the next run).
 * Each saved reminder remembers its title, so Google Calendar is only contacted when something changed.
 */
function syncCalendar_(ss, deadline) {
  const props = PropertiesService.getDocumentProperties();
  let calendar = null;
  const items = calendarItems_(ss);
  for (let i = 0; i < items.length; i++) {
    if (Date.now() > deadline) return false;
    const item = items[i];
    const key = 'CAL_' + item.key;
    let saved = null;
    try {
      saved = JSON.parse(props.getProperty(key));
    } catch (e) {
      saved = { id: props.getProperty(key), title: '' }; // Saved by the first version of this script.
    }
    if (saved && saved.id && saved.title === item.title) continue;

    calendar = calendar || CalendarApp.getDefaultCalendar();
    let event = null;
    if (saved && saved.id) {
      try {
        event = calendar.getEventById(saved.id);
      } catch (e) {
        event = null;
      }
    }
    if (event) {
      event.setTitle(item.title);
    } else {
      event = calendar.createAllDayEvent(item.title, item.start, item.end, { description: item.description });
      event.removeAllReminders();
      item.reminders.forEach(minutes => event.addPopupReminder(minutes));
      Utilities.sleep(300); // Avoids Calendar's "too many events too quickly" limit.
    }
    props.setProperty(key, JSON.stringify({ id: event.getId(), title: item.title }));
  }
  return true;
}

function calendarItems_(ss) {
  const today = dayKey_(new Date());
  const [ty, tm, td] = today.split('-').map(Number);
  const horizon = dateParts_(ty, tm, td + CALENDAR_DAYS_AHEAD).key;
  const items = [];

  const card = ss.getSheetByName(P2_TAB.CARD);
  const [statementDay, dueDay] = card.getRange('B5:B6').getValues().map(r => Number(r[0]));
  const latest = card.getRange('B8').getValue();
  const currentDue = dayKey_(card.getRange('B9').getValue());
  const statementAmount = card.getRange('B10').getValue();
  const stillToPay = Number(card.getRange('B13').getValue()) || 0;
  if (latest instanceof Date && statementDay > 0 && dueDay > 0) {
    const [year, month] = dayKey_(latest).split('-').map(Number);
    for (let i = 0; i < CARD_EVENTS_AHEAD; i++) {
      const due = dateParts_(year, month + i + 1, dueDay);
      if (due.key < today) continue;
      let title = '💳 Credit card payment due';
      if (due.key === currentDue && typeof statementAmount === 'number') {
        title = stillToPay === 0 ? '✅ Paid — credit card payment' : `💳 Credit card payment due — EGP ${egp_(stillToPay)}`;
      }
      items.push({
        key: 'card_' + due.key, title,
        start: due.date, end: dateParts_(due.year, due.month, due.day + 1).date,
        reminders: CARD_REMINDERS,
        description: 'Pay the FULL statement amount to avoid interest. ' +
          'Then log it in the form as a Transfer: Bank (debit card) → Credit card.',
      });
    }
  }

  const valu = ss.getSheetByName(P2_TAB.VALU);
  const rows = valu.getRange(VALU_FIRST_ROW, 1, VALU_LAST_ROW - VALU_FIRST_ROW + 1, 5).getValues();
  rows.forEach(([number, dueDate, amount, , status]) => {
    if (!(dueDate instanceof Date)) return;
    const [y, m, d] = dayKey_(dueDate).split('-').map(Number);
    const due = dateParts_(y, m, d);
    if (due.key < today || due.key > horizon) return;
    const title = status === 'Paid ✓' ? `✅ Paid — Valu installment #${number}` :
      `🟣 Valu installment #${number} — EGP ${egp_(amount)} (pay 1st–${d})`;
    items.push({
      key: 'valu_' + number, title,
      start: dateParts_(y, m, Math.max(1, d - 2)).date, end: dateParts_(y, m, d + 1).date,
      reminders: VALU_REMINDERS,
      description: 'Pay between the 1st and the ' + d + 'th. Then log it in the form as a Transfer to "Valu".',
    });
  });
  // Phase 8: subscription renewals.
  if (typeof subscriptionCalendarItems_ === 'function') {
    subscriptionCalendarItems_(ss, today, horizon).forEach(item => items.push(item));
  }
  return items;
}

/** Normalises year/month/day (months and days may overflow) and returns a noon date, safe for all-day events. */
function dateParts_(year, month, day) {
  const utc = new Date(Date.UTC(year, month - 1, day));
  const y = utc.getUTCFullYear();
  const m = utc.getUTCMonth() + 1;
  const d = utc.getUTCDate();
  const pad = n => (n < 10 ? '0' : '') + n;
  return { year: y, month: m, day: d, key: `${y}-${pad(m)}-${pad(d)}`, date: new Date(y, m - 1, d, 12, 0, 0) };
}

// ---------- Daily email ----------

function sendDailyEmail_(ss, calendarError) {
  const now = new Date();
  const todayLabel = Utilities.formatDate(now, CAIRO, 'EEE d MMM yyyy');
  const budgets = ss.getSheetByName(P3_TAB.BUDGETS);
  const entries = todaysEntries_(ss);
  const budgetRows = budgets.getRange(BUDGET_FIRST_ROW, 1, BUDGET_LAST_ROW - BUDGET_FIRST_ROW + 1, 14).getValues()
    .filter(r => r[0] !== '' && r[5] !== '');
  const warnings = budgets.getRange(WARN_FIRST_ROW, 1, WARN_LAST_ROW - WARN_FIRST_ROW + 1, 1).getValues()
    .map(r => String(r[0])).filter(w => w !== '');
  if (calendarError) warnings.push('🟡 Calendar reminders could not be updated: ' + calendarError);

  const parts = [];
  parts.push(`<h2 style="margin:0 0 4px">💰 My daily report — ${esc_(todayLabel)}</h2>`);
  parts.push(warnings.length === 0 ? '<p style="color:#188038"><b>No warnings ✓</b></p>' :
    section_('⚠️ Warnings', '<ul>' + warnings.map(w => `<li>${esc_(w)}</li>`).join('') + '</ul>'));
  parts.push(section_('📝 Today', todaySection_(entries, ss)));
  parts.push(section_('📊 Analysis', analysisSection_(ss, budgetRows, entries)));
  parts.push(section_('🎯 Budgets', budgetsSection_(budgets, budgetRows, entries, ss)));
  if (typeof recurringEmailSection_ === 'function') {
    try {
      parts.push(section_('🔁 Recurring bills', recurringEmailSection_(ss)));
    } catch (e) {
      parts.push(`<p style="color:#888">The recurring bills could not be added today (${esc_(e.message)}).</p>`);
    }
  }
  parts.push(section_('📅 Dues', duesSection_(ss, budgets)));
  parts.push(section_('🏦 Accounts', accountsSection_(ss)));
  if (typeof portfolioEmailSection_ === 'function') {
    try {
      parts.push(section_('📈 Thndr portfolio', portfolioEmailSection_(ss)));
    } catch (e) {
      parts.push(`<p style="color:#888">The portfolio summary could not be added today (${esc_(e.message)}).</p>`);
    }
  }
  if (typeof analysisEmailSection_ === 'function') {
    try {
      parts.push(section_('🧭 Stocks: what happened, analysis and ideas · الأسهم: ما حدث والتحليل والفرص',
        analysisEmailSection_(ss, null, { daily: true })));
    } catch (e) {
      parts.push(`<p style="color:#888">The market analysis could not be added today (${esc_(e.message)}).</p>`);
    }
  }

  const dashboard = ss.getSheetByName(P2_TAB.DASH);
  const formUrl = ss.getSheetByName(TAB.START).getRange('A4').getValue();
  parts.push(`<p><a href="${ss.getUrl()}#gid=${dashboard.getSheetId()}">Open the Dashboard</a>` +
    (formUrl ? ` · <a href="${formUrl}">Log money</a>` : '') + '</p>');

  const attachments = [];
  try {
    attachments.push(dashboardPdf_(ss, dashboard, now));
  } catch (e) {
    parts.push(`<p style="color:#888">The Dashboard PDF could not be attached today (${esc_(e.message)}).</p>`);
  }
  parts.push('<p style="color:#888;font-size:12px">Sent automatically by your Personal Finance sheet every day at 23:00. ' +
    'Must-have / urgent expenses are counted in your totals but not in your limits. Recurring bills count in monthly limits only.</p>');

  const subject = `💰 Daily report — ${todayLabel}` +
    (warnings.length ? ` — ⚠️ ${warnings.length} warning${warnings.length > 1 ? 's' : ''}` : ' — all OK ✓');
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject,
    name: 'My Finance',
    htmlBody: '<div style="font-family:Arial,sans-serif;font-size:14px;max-width:640px">' + parts.join('') + '</div>',
    attachments,
  });
}

function todaysEntries_(ss) {
  const sheet = ss.getSheetByName(TAB.ENTRIES);
  const values = sheet.getDataRange().getValues();
  const headers = values.shift().map(String);
  const today = dayKey_(new Date());
  const at = title => headers.indexOf(title);
  return values
    .filter(r => String(r[at(Q.TYPE)]).trim() !== '')
    .map(r => {
      const get = title => (at(title) === -1 ? '' : r[at(title)]);
      const dated = get(Q.DATE);
      return {
        stamp: r[0],
        date: dated instanceof Date ? dated : r[0],
        type: get(Q.TYPE),
        amount: Number(get(Q.AMOUNT)) || 0,
        category: get(Q.CATEGORY),
        paidWith: get(Q.PAID_WITH),
        source: get(Q.SOURCE),
        incomeInto: get(Q.INCOME_INTO),
        from: get(Q.FROM),
        to: get(Q.TO),
        loanInto: get(Q.LOAN_INTO),
        lender: get(Q.LENDER),
        note: get(Q.NOTE),
        mustHave: String(get(MUST_HAVE_QUESTION)) === MUST_HAVE_YES,
        // Phase 4: "Buy 100 × SCEM at 87.5 …" for stock trades (already escaped HTML).
        details: typeof tradeDetails_ === 'function' ? tradeDetails_(get, r[0]) : '',
      };
    })
    // Logged today, or dated today (an entry logged earlier for today's date).
    .filter(e => dayKey_(e.stamp) === today || dayKey_(e.date) === today);
}

function todaySection_(entries, ss) {
  if (entries.length === 0) {
    return '<p>Nothing logged today. Did you spend or receive anything? Log it now so tomorrow\'s numbers are right.</p>';
  }
  const today = dayKey_(new Date());
  const details = e => {
    if (e.type === TYPE.EXPENSE) return `${e.category} · paid with ${e.paidWith}${e.mustHave ? ' · <b>must-have</b>' : ''}`;
    if (e.type === TYPE.INCOME) return `${e.source} → ${e.incomeInto}`;
    if (e.type === TYPE.TRANSFER) return `${e.from} → ${e.to}`;
    if (e.type === TYPE.LOAN) return `from ${e.lender} → ${e.loanInto} (a debt, not income)`;
    return e.details || '';
  };
  const rows = entries.map(e => [
    esc_(e.type) + (dayKey_(e.date) !== today ? `<br><small>for ${Utilities.formatDate(e.date, CAIRO, 'd MMM')}</small>` : ''),
    egp_(e.amount),
    // details() contains only names from your own lists plus the <b> tag above, so it is escaped piece by piece.
    details({ ...e, category: esc_(e.category), paidWith: esc_(e.paidWith), source: esc_(e.source),
      incomeInto: esc_(e.incomeInto), from: esc_(e.from), to: esc_(e.to), lender: esc_(e.lender), loanInto: esc_(e.loanInto) }),
    esc_(e.note),
  ]);
  const total = (type, mustHave) => entries
    .filter(e => e.type === type && (mustHave === undefined || e.mustHave === mustHave))
    .reduce((sum, e) => sum + e.amount, 0);
  const summary = [
    ['Spent (normal)', egp_(total(TYPE.EXPENSE, false))],
    ['Spent (must-have / urgent)', egp_(total(TYPE.EXPENSE, true))],
    ['Income', egp_(total(TYPE.INCOME))],
    ['Transfers between my accounts (not spending)', egp_(total(TYPE.TRANSFER))],
    ['Loans received (debt)', egp_(total(TYPE.LOAN))],
    ['Stock trades in Thndr (cash ↔ shares, not spending)', egp_(typeof STOCK_TRADE === 'string' ? total(STOCK_TRADE) : 0)],
  ].filter(r => r[1] !== '0');
  return table_(['Type', 'EGP', 'Details', 'Note'], rows, [1]) + table_(['Today\'s totals', 'EGP'], summary, [1]);
}

function analysisSection_(ss, budgetRows, entries) {
  const lines = [];
  const weekly = budgetRows.find(r => r[0] === ALL_SPENDING && r[1] === 'Weekly');
  if (weekly) {
    const [, , limit, spent, left, used, level, , , , daysLeft, perDay] = weekly;
    lines.push(`${level} This week you have used <b>${egp_(spent)}</b> of ${egp_(limit)} EGP (${pct_(used)}). ` +
      (left >= 0 ? `To stay within it, keep to about <b>${egp_(perDay)} EGP a day</b> for the next ${daysLeft} day(s).` :
        `You are <b>${egp_(-left)} EGP over</b>. Try to keep the rest of the week to must-haves only.`));
  }

  const calc = ss.getSheetByName(P2_TAB.CALC);
  const last = calc.getLastRow();
  const rows = last < 2 ? [] : calc.getRange(2, 1, last - 1, 10).getValues()
    .filter(r => r[1] === TYPE.EXPENSE && r[0] instanceof Date);
  const today = dateParts_(...dayKey_(new Date()).split('-').map(Number));
  const monthStart = dateParts_(today.year, today.month, 1).key;
  const lastMonthStart = dateParts_(today.year, today.month - 1, 1);
  const daysInLastMonth = dateParts_(today.year, today.month, 0).day;
  const lastMonthSameDay = dateParts_(lastMonthStart.year, lastMonthStart.month, Math.min(today.day, daysInLastMonth)).key;
  let thisMonth = 0;
  let lastMonthSoFar = 0;
  const byCategory = {};
  rows.forEach(r => {
    const key = dayKey_(r[0]);
    const amount = Number(r[2]) || 0;
    if (key >= monthStart && key <= today.key) {
      thisMonth += amount;
      const category = r[9] || r[3]; // Main category, so usual items count under it.
      byCategory[category] = (byCategory[category] || 0) + amount;
    } else if (key >= lastMonthStart.key && key <= lastMonthSameDay) {
      lastMonthSoFar += amount;
    }
  });
  if (lastMonthSoFar > 0) {
    const change = (thisMonth - lastMonthSoFar) / lastMonthSoFar;
    lines.push(`Month so far you spent <b>${egp_(thisMonth)} EGP</b>, compared with ${egp_(lastMonthSoFar)} EGP by the same day last month ` +
      `(${change >= 0 ? '+' : ''}${pct_(change)}).`);
  } else {
    lines.push(`Month so far you spent <b>${egp_(thisMonth)} EGP</b> (including must-haves).`);
  }
  const top = Object.keys(byCategory).sort((a, b) => byCategory[b] - byCategory[a]).slice(0, 3);
  if (top.length > 0) {
    lines.push('Biggest categories this month: ' + top.map(c => `${esc_(c)} ${egp_(byCategory[c])}`).join(' · ') + '.');
  }
  const mustToday = entries.filter(e => e.type === TYPE.EXPENSE && e.mustHave).reduce((s, e) => s + e.amount, 0);
  if (mustToday > 0) {
    lines.push(`You marked ${egp_(mustToday)} EGP as must-have today. That is fine for real emergencies — ` +
      'if it happens often, raise your limit on the Budgets tab instead, so your plan stays honest.');
  }
  return '<ul>' + lines.map(l => `<li>${l}</li>`).join('') + '</ul>';
}

function budgetsSection_(budgets, budgetRows, entries, ss) {
  const rows = budgetRows.map(r => [
    `${r[6]} ${esc_(r[0])} (${r[1] === 'Monthly' ? 'month' : 'week'})`,
    egp_(r[2]), egp_(r[3]), r[4] >= 0 ? egp_(r[4]) : `<b style="color:#d93025">−${egp_(-r[4])}</b>`, pct_(r[5]), egp_(r[11]),
  ]);
  const mustWeek = budgets.getRange(MUST_WEEK_ROW, 2).getValue();
  const mustMonth = budgets.getRange(MUST_MONTH_ROW, 2).getValue();
  const recurring = typeof recurringKeys_ === 'function' && ss ? recurringKeys_(ss) : [];
  const feed = budgetFeedLines_(entries || [], budgetRows, recurring);
  return (feed.length ? '<p style="margin:4px 0"><b>How today\'s spending adds up</b></p><ul>' +
      feed.map(l => `<li>${esc_(l)}</li>`).join('') + '</ul>' : '') +
    table_(['Budget', 'Limit', 'Spent', 'Left', 'Used', 'Per day'], rows, [1, 2, 3, 4, 5]) +
    `<p>Must-have / urgent (outside the limits): ${egp_(mustWeek)} EGP this week · ${egp_(mustMonth)} EGP this month.</p>`;
}

/**
 * One line per category spent today, showing every limit it counts in, e.g.
 * "Eating out +200 → Eating out (month) 1,200 / 4,000 · All spending (week) 1,450 / 2,500 · All spending (month) 6,100 / 12,000".
 * budgetRows are Budgets tab rows (A..N); recurring = lower-case names of recurring bills.
 */
function budgetFeedLines_(entries, budgetRows, recurring) {
  const totals = {};
  entries.filter(e => e.type === TYPE.EXPENSE).forEach(e => {
    const key = String(e.category) + (e.mustHave ? '\u0001' : '');
    totals[key] = totals[key] || { category: String(e.category), mustHave: e.mustHave, amount: 0 };
    totals[key].amount += e.amount;
  });
  return Object.keys(totals).map(key => {
    const t = totals[key];
    const main = t.category.split(ITEM_SEP)[0].trim();
    const head = `${t.category} +${egp_(t.amount)}`;
    if (t.mustHave) return `${head} (must-have) → counted in your totals, not in your limits.`;
    const isRecurring = recurring.indexOf(t.category.toLowerCase()) !== -1 || recurring.indexOf(main.toLowerCase()) !== -1;
    const counts = budgetRows.filter(r => {
      const name = String(r[0]);
      const applies = name === ALL_SPENDING || (name.indexOf(ITEM_SEP) !== -1 ? name === t.category : name === main);
      return applies && !(isRecurring && r[1] === 'Weekly');
    }).sort((x, y) => (String(x[0]) === ALL_SPENDING) - (String(y[0]) === ALL_SPENDING) || (x[1] === 'Monthly') - (y[1] === 'Monthly'))
      .map(r => `${r[0]} (${r[1] === 'Monthly' ? 'month' : 'week'}) ${egp_(r[3])} / ${egp_(r[2])}`);
    return `${head}${isRecurring ? ' (recurring bill — monthly limits only)' : ''} → ` +
      (counts.length ? counts.join(' · ') : 'no limit set for it (still counted in your totals)');
  });
}

function duesSection_(ss, budgets) {
  const card = ss.getSheetByName(P2_TAB.CARD).getRange('B8:B18').getValues().map(r => r[0]);
  const [, due, statement, , , stillToPay, status, owed, available, usage] = card;
  const [cardDue, cardAmount] = budgets.getRange(DUES.card, 3, 1, 2).getValues()[0];
  const [valuDue, valuAmount] = budgets.getRange(DUES.valu, 3, 1, 2).getValues()[0];
  const cash = budgets.getRange(DUES.cash, 2).getValue();
  const left = budgets.getRange(DUES.left, 2).getValue();
  const date = d => (d instanceof Date ? Utilities.formatDate(d, CAIRO, 'EEE d MMM') : '—');
  const rows = [
    ['Credit card — owed now', egp_(owed)],
    ['Credit card — available to spend', `${egp_(available)} (usage ${pct_(usage)})`],
    ['Credit card — statement', typeof statement === 'number' ? egp_(statement) : 'Not entered yet'],
    ['Credit card — still to pay', `${egp_(cardAmount || stillToPay)} by ${date(cardDue || due)} · ${esc_(status)}`],
    ['Valu — next installment', valuDue instanceof Date ? `${egp_(valuAmount)} by ${date(valuDue)}` : 'All paid ✓'],
    ['Cash + bank now', egp_(cash)],
    ['Left after dues in the next 30 days', left >= 0 ? egp_(left) : `<b style="color:#d93025">−${egp_(-left)} (short)</b>`],
  ];
  return table_(['', 'EGP'], rows, [1]);
}

function accountsSection_(ss) {
  const accounts = ss.getSheetByName(TAB.ACCOUNTS);
  const last = accounts.getLastRow();
  const rows = last < ACCOUNTS_FIRST_ROW ? [] : accounts.getRange(ACCOUNTS_FIRST_ROW, 1, last - ACCOUNTS_FIRST_ROW + 1, 6).getValues()
    .filter(r => String(r[0]).trim() !== '')
    .map(r => [esc_(r[0]) + (r[1] === KIND.OWE ? ' (owed)' : ''), egp_(r[5])]);
  rows.push(['<b>Net position</b>', `<b>${egp_(accounts.getRange('B1').getValue())}</b>`]);
  return table_(['Account', 'EGP'], rows, [1]);
}

function dashboardPdf_(ss, dashboard, now) {
  const url = `https://docs.google.com/spreadsheets/d/${ss.getId()}/export?format=pdf&gid=${dashboard.getSheetId()}` +
    '&size=A4&portrait=true&fitw=true&gridlines=false&printtitle=false&sheetnames=false&pagenum=UNDEFINED&fzr=false';
  const response = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 200) throw new Error('PDF export returned ' + response.getResponseCode());
  return response.getBlob().setName(`Dashboard ${Utilities.formatDate(now, CAIRO, 'yyyy-MM-dd')}.pdf`);
}

/**
 * Never called. Mentioning DriveApp makes Google ask for Drive permission once,
 * which the PDF export of your own sheet needs.
 */
function requestDrivePermission_() {
  DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId());
}

// ---------- Small helpers ----------

function section_(title, body) {
  return `<h3 style="margin:18px 0 6px;border-bottom:1px solid #ddd">${title}</h3>${body}`;
}

/** rightAligned = indexes of numeric columns. Cell values must already be escaped HTML. */
function table_(headers, rows, rightAligned) {
  if (rows.length === 0) return '';
  const cell = (tag, value, i) =>
    `<${tag} style="padding:4px 8px;border-bottom:1px solid #eee;text-align:${rightAligned.indexOf(i) !== -1 ? 'right' : 'left'}">${value}</${tag}>`;
  return '<table style="border-collapse:collapse;margin:4px 0 8px">' +
    '<tr>' + headers.map((h, i) => cell('th', esc_(h), i)).join('') + '</tr>' +
    rows.map(r => '<tr>' + r.map((v, i) => cell('td', v, i)).join('') + '</tr>').join('') +
    '</table>';
}

function dayKey_(value) {
  return value instanceof Date ? Utilities.formatDate(value, CAIRO, 'yyyy-MM-dd') : '';
}

function egp_(value) {
  const n = Math.round((Number(value) || 0) * 100) / 100;
  const [whole, cents] = Math.abs(n).toFixed(2).split('.');
  const text = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (cents === '00' ? '' : '.' + cents);
  return (n < 0 ? '−' : '') + text;
}

function pct_(fraction) {
  return Math.round((Number(fraction) || 0) * 100) + '%';
}

function esc_(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

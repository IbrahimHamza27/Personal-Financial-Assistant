/**
 * Personal Finance — Phase 6: monthly review, coach and daily backups.
 *
 * Add this as a new file "Phase6" in the same Apps Script project (it reuses Setup.gs and Phases 2–5).
 * Then run setupPhase6 once.
 *
 * What it adds:
 *   - "Monthly review" tab: where your money went, comparison with last month and your 3-month average,
 *     unusual spending, biggest expenses, budgets kept or broken, and needs / wants / savings (50/30/20).
 *   - "Coach" tab: tips from YOUR numbers (English + Arabic), your saving goal and which categories are needs.
 *   - A Dashboard block with last month's result, this month so far, the top 3 tips and the last backup.
 *   - Every night (~23:00): a backup in your Google Drive ("My Finance backups"): a Google Sheets copy (values),
 *     an Excel (.xlsx) file and CSV files of Entries and Stocks. The last 30 nights are kept.
 *   - On the 1st of each month (~09:00): the monthly review email.
 *
 * Money rules:
 *   - Saved = income − spending − installments (Valu and loan repayments).
 *   - Credit card payments are not subtracted: card purchases are already counted as spending.
 *   - Transfers, stock trades and loans received are never income or spending.
 *   - All sums are kept in piasters (whole numbers) to avoid rounding errors.
 *
 * Everything runs on Google's servers; your computer does not need to be on.
 */

const P6_TAB = { REVIEW: 'Monthly review', COACH: 'Coach', SNAPSHOTS: 'Snapshots' };

// Coach tab layout.
const CO = {
  status: 2, backup: 3, settingsHead: 5, goal: 6, stretch: 7, unusual: 8, smallCash: 9,
  summaryHead: 11, lastMonth: 12, lastMonthAr: 13, thisMonth: 14, thisMonthAr: 15,
  tipsHead: 18, tipsFirst: 19, tipsLast: 80, needCol: 5, needFirst: 6, needLast: 80,
};
const CO_DEFAULTS = { goal: 18000, stretch: 20000, unusual: 0.3, smallCash: 150 };

// Monthly review tab layout.
const RV = { status: 2, month: 4, reportFirst: 6 };
const RV_COLS = 8;

const NEED = 'Need';
const WANT = 'Want';
// Starting guess only — change any of them on the Coach tab (column F).
const NEED_CATEGORIES = ['Food & groceries', 'Transport', 'Bills & utilities', 'Phone & internet', 'Health',
  'Personal care', 'Home', 'Education', 'Fees & interest', 'Internet bills'];
const FEES_CATEGORY = 'Fees & interest';
const CASH_CHANNEL = 'Cash';

const UNUSUAL_MIN_EGP = 300; // A category must also be at least this much above normal to be "unusual".
const BIG_EXPENSE_SHARE = 0.15; // A single expense above 15% of the month's spending is "big"…
const BIG_EXPENSE_MIN_EGP = 500; // …if it is also at least 500 EGP.
const SMALL_CASH_COUNT = 15; // This many small cash payments in a month = "small leaks".

const BACKUP_FOLDER = 'My Finance backups';
const BACKUP_KEEP = 30;
const BACKUP_HOUR = 23;
const MONTHLY_HOUR = 9;
const BACKUP_PROP = 'BACKUP_FOLDER_ID';

const P6_DASH_HEADING = 'MONTH REVIEW & COACH — details on the Monthly review and Coach tabs';
const P6_DASH_ROWS = 14;

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

// ---------- Setup and schedule ----------

function setupPhase6() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(P3_TAB.BUDGETS)) {
    notify_('Run Phase 3 first', 'The Budgets tab is missing. Run setupPhase3, then run this again.');
    return;
  }
  const step = (name, fn) => {
    console.log('Phase 6 step: ' + name);
    ss.toast(name + '…', 'Phase 6 setup', 10);
    return fn();
  };
  step('Snapshots tab', () => ensureSnapshotsTab_(ss));
  step('Coach tab', () => buildCoachTab_(ss));
  step('Monthly review tab', () => buildReviewTab_(ss));
  step('Dashboard', () => addCoachToDashboard_(ss));
  step('Nightly backup and monthly email', () => installPhase6Triggers_(ss));
  step('First snapshot', () => takeSnapshot_(ss));
  step('First review and tips', () => refreshCoach_(ss));
  let backupNote;
  try {
    const result = step('First backup (about 1 minute)', () => runBackup_(ss));
    backupNote = result.ok ? 'Your first backup is in Google Drive › "' + BACKUP_FOLDER + '".' :
      'The first backup was only partly saved: ' + result.notes.join('; ');
  } catch (e) {
    backupNote = 'The first backup failed (' + e.message + '). It will try again tonight at about ' + BACKUP_HOUR + ':00.';
  }
  console.log('Phase 6 setup finished');
  notify_('Phase 6 ready', 'Open the Monthly review and Coach tabs. ' + backupNote +
    ' Backups run every night at about ' + BACKUP_HOUR + ':00; the monthly review email arrives on the 1st at about ' +
    MONTHLY_HOUR + ':00. Reload the sheet to see the new items in the Finance tools menu.');
}

function installPhase6Triggers_(ss) {
  const mine = ['nightlyJob', 'monthlyReview', 'onCoachEdit'];
  ScriptApp.getProjectTriggers()
    .filter(t => mine.indexOf(t.getHandlerFunction()) !== -1)
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('nightlyJob').timeBased().everyDays(1).atHour(BACKUP_HOUR).nearMinute(0).inTimezone(CAIRO).create();
  ScriptApp.newTrigger('monthlyReview').timeBased().onMonthDay(1).atHour(MONTHLY_HOUR).nearMinute(0).inTimezone(CAIRO).create();
  ScriptApp.newTrigger('onCoachEdit').forSpreadsheet(ss).onEdit().create();
}

/** Every night: snapshot of your balances, fresh review and tips, then the backup. */
function nightlyJob() {
  const ss = openFinance_();
  const problems = [];
  try {
    if (typeof refreshPlan_ === 'function') refreshPlan_(ss); // Phase 8: roll renewal dates and refresh the plan first.
  } catch (e) {
    problems.push('plan: ' + e.message);
  }
  try {
    takeSnapshot_(ss);
  } catch (e) {
    problems.push('snapshot: ' + e.message);
  }
  try {
    refreshCoach_(ss);
  } catch (e) {
    problems.push('review: ' + e.message);
  }
  const result = runBackup_(ss);
  if (!result.ok) problems.push('backup: ' + result.notes.join('; '));
  if (problems.length) throw new Error(problems.join(' | ')); // Google then emails you a failure notice.
}

/** 1st of each month: the review of last month by email. */
function monthlyReview() {
  const ss = openFinance_();
  ss.getSheetByName(P6_TAB.REVIEW).getRange(RV.month, 2).clearContent(); // Always review the month that just ended.
  const data = refreshCoach_(ss);
  sendMonthlyEmail_(ss, data);
}

function backupNow() {
  const result = runBackup_(openFinance_());
  notify_('Backup', result.ok ? 'Saved ✓ — Google Drive › "' + BACKUP_FOLDER + '" › ' + result.stamp :
    'Partly saved: ' + result.notes.join('; '));
}

function refreshCoachNow() {
  refreshCoach_(openFinance_());
  notify_('Updated', 'The Monthly review and Coach tabs are up to date.');
}

/** Edit trigger: changing the review month, a Coach setting or a Need/Want choice refreshes the tabs. */
function onCoachEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  const name = sheet.getName();
  const r = e.range;
  const hits = (row1, row2, col1, col2) => r.getRow() <= row2 && r.getLastRow() >= row1 && r.getColumn() <= col2 && r.getLastColumn() >= col1;
  const relevant = (name === P6_TAB.REVIEW && hits(RV.month, RV.month, 2, 2)) ||
    (name === P6_TAB.COACH && (hits(CO.goal, CO.smallCash, 2, 2) || hits(CO.needFirst, CO.needLast, CO.needCol + 1, CO.needCol + 1)));
  if (!relevant) return;
  withLock_(() => {
    refreshCoach_(sheet.getParent());
    sheet.getParent().toast('Review and tips updated ✓', 'Coach', 5);
  });
}

// ---------- Tabs ----------

function ensureSnapshotsTab_(ss) {
  let sheet = ss.getSheetByName(P6_TAB.SNAPSHOTS);
  if (sheet) return sheet;
  sheet = ss.insertSheet(P6_TAB.SNAPSHOTS);
  sheet.getRange('A1:G1').setValues([['Date', 'Net worth', 'Cash + bank', 'Thndr (cash + shares)', 'Credit card owed',
    'Valu left', 'Loans owed']]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  sheet.getRange('A:A').setNumberFormat(DATE_FORMAT);
  sheet.getRange('B:G').setNumberFormat(EGP_FORMAT);
  sheet.hideSheet();
  return sheet;
}

function buildCoachTab_(ss) {
  let sheet = ss.getSheetByName(P6_TAB.COACH);
  const isNew = !sheet;
  if (isNew) sheet = ss.insertSheet(P6_TAB.COACH);
  sheet.getRange('A1').setValue('Coach — tips from your own numbers · المدرب المالي').setFontWeight('bold').setFontSize(14);
  sheet.getRange(CO.settingsHead, 1, 1, 3).setValues([['MY SETTINGS (yellow = you can change)', 'Value', 'Meaning']])
    .setFontWeight('bold').setBackground(HEADING_COLOR);
  const settings = [
    [CO.goal, 'Monthly saving goal (EGP)', CO_DEFAULTS.goal, EGP_FORMAT, 'Saved = income − spending − installments (Valu, loans).'],
    [CO.stretch, 'Stretch goal (EGP)', CO_DEFAULTS.stretch, EGP_FORMAT, 'A great month.'],
    [CO.unusual, 'Unusual = this much above my 3-month average', CO_DEFAULTS.unusual, '0%',
      `And at least ${UNUSUAL_MIN_EGP} EGP above it, so tiny amounts are ignored.`],
    [CO.smallCash, 'Small cash payment = under (EGP)', CO_DEFAULTS.smallCash, EGP_FORMAT,
      `${SMALL_CASH_COUNT}+ of these in a month counts as "small leaks".`],
  ];
  settings.forEach(([row, label, value, format, meaning]) => {
    sheet.getRange(row, 1).setValue(label);
    if (isNew) sheet.getRange(row, 2).setValue(value);
    sheet.getRange(row, 2).setBackground(INPUT_COLOR).setNumberFormat(format);
    sheet.getRange(row, 3).setValue(meaning).setFontColor('#5f6368');
  });
  sheet.getRange(CO.summaryHead, 1).setValue('SUMMARY (also on the Dashboard)').setFontWeight('bold').setBackground(HEADING_COLOR);
  sheet.getRange(CO.tipsHead, 1).setValue('TIPS FROM YOUR NUMBERS — most important first · نصائح من أرقامك')
    .setFontWeight('bold').setBackground(HEADING_COLOR);

  sheet.getRange(CO.needFirst - 1, CO.needCol, 1, 2).setValues([['Category', 'Need or Want?']])
    .setFontWeight('bold').setBackground(HEADING_COLOR);
  sheet.getRange(CO.needFirst, CO.needCol + 1, CO.needLast - CO.needFirst + 1, 1).setBackground(INPUT_COLOR)
    .setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList([NEED, WANT], true).build());
  syncNeedsTable_(ss);

  sheet.setColumnWidth(1, 560);
  sheet.setColumnWidth(2, 110);
  sheet.setColumnWidth(3, 260);
  sheet.setColumnWidth(4, 20);
  sheet.setColumnWidth(CO.needCol, 180);
  sheet.setColumnWidth(CO.needCol + 1, 110);
  sheet.getRange(CO.lastMonth, 1, CO.tipsLast - CO.lastMonth + 1, 1).setWrap(true).setVerticalAlignment('top');
}

/** Keeps the Need/Want table in step with your categories (your choices are kept; new ones get a first guess). */
function syncNeedsTable_(ss) {
  const sheet = ss.getSheetByName(P6_TAB.COACH);
  const count = CO.needLast - CO.needFirst + 1;
  const current = sheet.getRange(CO.needFirst, CO.needCol, count, 2).getValues();
  const chosen = {};
  current.forEach(([cat, kind]) => {
    if (String(cat).trim()) chosen[String(cat).trim().toLowerCase()] = kind === NEED || kind === WANT ? kind : '';
  });
  const guess = cat => (NEED_CATEGORIES.some(c => c.toLowerCase() === cat.toLowerCase()) ? NEED : WANT);
  const rows = readColumn_(ss.getSheetByName(TAB.LISTS), 1).slice(0, count)
    .map(cat => [cat, chosen[cat.toLowerCase()] || guess(cat)]);
  while (rows.length < count) rows.push(['', '']);
  sheet.getRange(CO.needFirst, CO.needCol, count, 2).setValues(rows);
}

/** { 'eating out': 'Want', … } in lower case. */
function readNeeds_(ss) {
  const sheet = ss.getSheetByName(P6_TAB.COACH);
  const needs = {};
  sheet.getRange(CO.needFirst, CO.needCol, CO.needLast - CO.needFirst + 1, 2).getValues().forEach(([cat, kind]) => {
    if (String(cat).trim()) needs[String(cat).trim().toLowerCase()] = kind === NEED ? NEED : WANT;
  });
  return needs;
}

function readCoachSettings_(ss) {
  const sheet = ss.getSheetByName(P6_TAB.COACH);
  const num = (row, fallback) => {
    const v = sheet.getRange(row, 2).getValue();
    return v === '' || isNaN(Number(v)) ? fallback : Number(v);
  };
  const unusual = num(CO.unusual, CO_DEFAULTS.unusual);
  return {
    goal: Math.round(num(CO.goal, CO_DEFAULTS.goal) * 100),
    stretch: Math.round(num(CO.stretch, CO_DEFAULTS.stretch) * 100),
    unusual: unusual > 1 ? unusual / 100 : unusual, // Typed "30" instead of "30%".
    smallCash: Math.round(num(CO.smallCash, CO_DEFAULTS.smallCash) * 100),
  };
}

function buildReviewTab_(ss) {
  let sheet = ss.getSheetByName(P6_TAB.REVIEW);
  if (!sheet) sheet = ss.insertSheet(P6_TAB.REVIEW);
  sheet.getRange('A1').setValue('Monthly review — where my money went · المراجعة الشهرية').setFontWeight('bold').setFontSize(14);
  sheet.getRange(RV.month, 1).setValue('Month to review (empty = last full month). Type e.g. 1/11/2026 for November 2026:');
  sheet.getRange(RV.month, 2).setBackground(INPUT_COLOR).setNumberFormat('mmm yyyy');
  sheet.setColumnWidth(1, 420);
  sheet.setColumnWidths(2, RV_COLS - 1, 115);
}

// ---------- Pure calculations (no Google services, so testCoachMath can check them) ----------

/** '2026-11-05' → '2026-11'. */
function monthOf_(key) {
  return String(key).slice(0, 7);
}

/** addMonths_('2026-01', -1) → '2025-12'. */
function addMonths_(month, n) {
  const [y, m] = month.split('-').map(Number);
  return monthOf_(dateParts_(y, m + n, 1).key);
}

function daysInMonth_(month) {
  const [y, m] = month.split('-').map(Number);
  return dateParts_(y, m + 1, 0).day;
}

function monthLabel_(month, arabic) {
  const [y, m] = month.split('-').map(Number);
  return (arabic ? MONTHS_AR : MONTHS_EN)[m - 1] + ' ' + y;
}

/** One Calc row (A..K) → a plain object with the amount in piasters. */
function toCalcRow_(v) {
  const category = String(v[3]).trim();
  return {
    key: v[0] instanceof Date ? dayKey_(v[0]) : String(v[0]).trim().slice(0, 10),
    type: String(v[1]).trim(),
    amount: Math.round((Number(v[2]) || 0) * 100),
    category,
    paidWith: String(v[4]).trim(),
    from: String(v[5]).trim(),
    to: String(v[6]).trim(),
    mustHave: String(v[8]).trim() === MUST_HAVE_YES,
    main: String(v[9]).trim() || category.split(ITEM_SEP)[0].trim(),
    recurring: String(v[10] === undefined ? '' : v[10]).trim() === RECURRING_YES,
  };
}

function isNeed_(row, needs) {
  return row.mustHave || (needs || {})[row.main.toLowerCase()] === NEED;
}

function kindOf_(category, needs) {
  return (needs || {})[String(category).toLowerCase()] === NEED ? NEED : WANT;
}

/**
 * Totals for one month (all in piasters).
 * opts: { needs: {category: 'Need'|'Want'}, smallCash: piasters }
 */
function summarizeMonth_(rows, month, opts) {
  opts = opts || {};
  const s = {
    month, entries: 0, days: 0, income: 0, spend: 0, mustHave: 0, need: 0, want: 0, valu: 0, loans: 0,
    installments: 0, card: 0, toThndr: 0, saved: 0, rate: null, byCategory: {}, byChannel: {},
    smallCashCount: 0, smallCashTotal: 0, expenses: [],
  };
  const days = {};
  rows.forEach(r => {
    if (monthOf_(r.key) !== month || !r.type) return;
    s.entries++;
    days[r.key] = true;
    if (r.type === TYPE.INCOME) {
      s.income += r.amount;
    } else if (r.type === TYPE.EXPENSE) {
      s.spend += r.amount;
      if (r.mustHave) s.mustHave += r.amount;
      if (isNeed_(r, opts.needs)) s.need += r.amount; else s.want += r.amount;
      const cat = r.main || 'Other';
      s.byCategory[cat] = (s.byCategory[cat] || 0) + r.amount;
      const channel = r.paidWith || '(not set)';
      s.byChannel[channel] = (s.byChannel[channel] || 0) + r.amount;
      if (r.paidWith === CASH_CHANNEL && opts.smallCash && r.amount < opts.smallCash) {
        s.smallCashCount++;
        s.smallCashTotal += r.amount;
      }
      s.expenses.push(r);
    } else if (r.type === TYPE.TRANSFER) {
      if (r.to === VALU_ACCOUNT) s.valu += r.amount;
      if (r.to === LOANS_ACCOUNT) s.loans += r.amount;
      if (r.to === CARD_ACCOUNT) s.card += r.amount;
      if (r.to === THNDR_ACCOUNT) s.toThndr += r.amount;
      if (r.from === THNDR_ACCOUNT) s.toThndr -= r.amount;
    }
    // Loans received and stock trades are neither income nor spending.
  });
  s.days = Object.keys(days).length;
  s.installments = s.valu + s.loans;
  s.saved = s.income - s.spend - s.installments;
  s.rate = s.income > 0 ? s.saved / s.income : null;
  return s;
}

/**
 * A month compared with last month and the average of up to 3 earlier months that have entries.
 * opts: { needs, smallCash, unusual (0.3 = 30%) }
 */
function reviewMonth_(rows, month, opts) {
  opts = opts || {};
  const unusual = opts.unusual === undefined ? CO_DEFAULTS.unusual : opts.unusual;
  const cur = summarizeMonth_(rows, month, opts);
  const prior = [1, 2, 3].map(n => summarizeMonth_(rows, addMonths_(month, -n), opts));
  const prev = prior[0];
  const withData = prior.filter(p => p.entries > 0);
  const hasHistory = withData.length > 0;
  const minDiff = UNUSUAL_MIN_EGP * 100;

  const names = {};
  [cur].concat(prior).forEach(p => Object.keys(p.byCategory).forEach(c => { names[c] = true; }));
  const categories = Object.keys(names).map(name => {
    const amount = cur.byCategory[name] || 0;
    const last = prev.byCategory[name] || 0;
    const before = prior[1].byCategory[name] || 0;
    const avg = hasHistory ? Math.round(withData.reduce((t, p) => t + (p.byCategory[name] || 0), 0) / withData.length) : 0;
    const c = { name, kind: kindOf_(name, opts.needs), amount, last, avg, change: avg > 0 ? amount / avg - 1 : null };
    c.unusual = avg > 0 && amount >= avg * (1 + unusual) && amount - avg >= minDiff;
    c.isNew = hasHistory && avg === 0 && amount >= minDiff;
    c.rising = prior[1].entries > 0 && before > 0 && last >= before * 1.1 && amount >= last * 1.1;
    return c;
  }).filter(c => c.amount > 0 || c.last > 0 || c.avg > 0)
    .sort((a, b) => b.amount - a.amount || b.last - a.last);

  const bigLimit = Math.max(cur.spend * BIG_EXPENSE_SHARE, BIG_EXPENSE_MIN_EGP * 100);
  const big = cur.expenses.filter(e => e.amount >= bigLimit).sort((a, b) => b.amount - a.amount).slice(0, 5);

  return {
    month, cur, prev, hasHistory, categories, big,
    flagged: categories.filter(c => c.unusual || c.isNew),
    rising: categories.filter(c => c.rising),
  };
}

/**
 * budgets: [{ name, period: 'Weekly'|'Monthly', limit: piasters }]. Must-have expenses never count (same as Phase 3).
 * Recurring bills (Calc column K) count in monthly limits only.
 */
function budgetResults_(rows, month, budgets) {
  const matches = (name, r) => {
    const n = name.toLowerCase();
    if (n === ALL_SPENDING.toLowerCase()) return true;
    if (name.indexOf(ITEM_SEP) !== -1) return r.category.toLowerCase() === n;
    return r.main.toLowerCase() === n;
  };
  const spentBetween = (name, from, to, weekly) => rows.reduce((t, r) =>
    (r.type === TYPE.EXPENSE && !r.mustHave && !(weekly && r.recurring) && r.key >= from && r.key <= to &&
      matches(name, r) ? t + r.amount : t), 0);
  const first = month + '-01';
  const last = month + '-' + String(daysInMonth_(month)).padStart(2, '0');

  return budgets.filter(b => b.name && b.limit > 0).map(b => {
    if (b.period === 'Monthly') {
      const spent = spentBetween(b.name, first, last);
      return { name: b.name, period: b.period, limit: b.limit, spent, over: spent > b.limit ? 1 : 0, total: 1, kept: spent <= b.limit };
    }
    const weeks = [];
    for (let key = first; key <= last; key = addDaysKey_(key, 1)) {
      if (weekdayOfKey_(key) === 0) weeks.push({ start: key, spent: spentBetween(b.name, key, addDaysKey_(key, 6), true) });
    }
    const over = weeks.filter(w => w.spent > b.limit).length;
    const worst = weeks.reduce((m, w) => Math.max(m, w.spent), 0);
    return { name: b.name, period: b.period, limit: b.limit, spent: worst, weeks, over, total: weeks.length, kept: over === 0 };
  });
}

/**
 * Was the latest card statement whose due date has passed paid in full?
 * statements: [{ key, amount: piasters }]; payments = Transfers to the card after the statement date, up to the due date.
 */
function cardStatementCheck_(statements, dueDay, rows, todayKey) {
  const due = s => {
    const [y, m] = s.key.split('-').map(Number);
    return dateParts_(y, m + 1, dueDay).key;
  };
  const past = statements.filter(s => s.key && s.amount > 0 && due(s) < todayKey).sort((a, b) => (a.key < b.key ? 1 : -1));
  if (!past.length) return null;
  const s = past[0];
  const dueKey = due(s);
  const paid = rows.reduce((t, r) =>
    (r.type === TYPE.TRANSFER && r.to === CARD_ACCOUNT && r.key > s.key && r.key <= dueKey ? t + r.amount : t), 0);
  return { statement: s.key, due: dueKey, amount: s.amount, paid, full: paid >= s.amount, short: Math.max(0, s.amount - paid) };
}

/** snaps: [{ key, netWorth: piasters }]. Change from the last snapshot before the month to the last one in it. */
function netWorthChange_(snaps, month) {
  const sorted = snaps.filter(s => s.key).slice().sort((a, b) => (a.key < b.key ? -1 : 1));
  const inMonth = sorted.filter(s => monthOf_(s.key) === month);
  if (!inMonth.length) return null;
  const before = sorted.filter(s => s.key < month + '-01');
  const start = before.length ? before[before.length - 1] : inMonth[0];
  const end = inMonth[inMonth.length - 1];
  if (start.key === end.key) return null;
  return { from: start.key, to: end.key, start: start.netWorth, end: end.netWorth, change: end.netWorth - start.netWorth };
}

/** Backup folder names (yyyy-MM-dd) to delete so only the newest `keep` remain. */
function backupsToRemove_(names, keep) {
  return names.filter(n => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort().reverse().slice(keep);
}

// ---------- Coach tips (English + Arabic) ----------

const TIP_LEVELS = ['🔴', '🟠', '🟡', '🟢', 'ℹ️'];

/** Money in piasters → "1,234 EGP" / "1,234 جنيه". */
function money_(p) {
  return egp_(p / 100) + ' EGP';
}
function moneyAr_(p) {
  return egp_(p / 100) + ' جنيه';
}

/**
 * Tips from your numbers, most urgent first. Every number is in piasters.
 * ctx: { today, settings{goal,stretch}, last (reviewMonth_ of last full month, or null), now (summarizeMonth_ of this month),
 *        monthlyBudget, card{check, usage}, duesLeft, cashBank, valu{remaining, monthsLeft, lastDue, amount} }
 */
function coachTips_(ctx) {
  const tips = [];
  const add = (level, en, ar) => tips.push({ level, en, ar });
  const goal = ctx.settings.goal;
  const stretch = ctx.settings.stretch;
  const last = ctx.last;
  const L = last ? monthLabel_(last.month) : '';
  const LA = last ? monthLabel_(last.month, true) : '';

  // 1. Last full month's savings.
  if (!last) {
    add('ℹ️', 'Your first full monthly review arrives on the 1st of next month, after a whole month of entries. Keep logging every day.',
      'ستصلك أول مراجعة شهرية كاملة في أول الشهر القادم بعد شهر كامل من التسجيل. استمر في تسجيل كل مصروف يوميًا.');
  } else {
    const c = last.cur;
    const topWant = last.categories.filter(x => x.kind === WANT && x.amount > 0)[0];
    if (c.income === 0) {
      add('🟡', `No income was logged in ${L}, so your savings can't be measured. Log your salary as "Income" each month.`,
        `لم يُسجَّل أي دخل في ${LA}، لذلك لا يمكن حساب ادخارك. سجّل راتبك كـ"دخل" كل شهر.`);
    } else if (c.saved < 0) {
      add('🔴', `In ${L} you spent ${money_(-c.saved)} more than you earned (after installments). ` +
        (topWant ? `Your biggest "want" was ${topWant.name} (${money_(topWant.amount)}) — start there.` : 'Check the Monthly review tab to see where it went.'),
        `في ${LA} صرفت ${moneyAr_(-c.saved)} أكثر من دخلك (بعد الأقساط). ` +
        (topWant ? `أكبر بند "رغبات" كان ${topWant.name} (${moneyAr_(topWant.amount)}) — ابدأ بتقليله.` : 'راجع تبويب المراجعة الشهرية لترى أين ذهبت الأموال.'));
    } else if (c.saved >= stretch) {
      add('🟢', `Excellent: you saved ${money_(c.saved)} in ${L} (${pct_(c.rate)} of income), above your stretch goal of ${money_(stretch)}. ` +
        'Move it to savings or investments early in the month, before it gets spent ("pay yourself first").',
        `ممتاز: ادخرت ${moneyAr_(c.saved)} في ${LA} (${pct_(c.rate)} من الدخل)، وهذا أعلى من هدفك الطموح ${moneyAr_(stretch)}. ` +
        'انقل المبلغ إلى الادخار أو الاستثمار في بداية الشهر قبل أن يُصرف ("ادفع لنفسك أولًا").');
    } else if (c.saved >= goal) {
      add('🟢', `Goal met: you saved ${money_(c.saved)} in ${L} (${pct_(c.rate)} of income); your goal is ${money_(goal)}.`,
        `حققت هدفك: ادخرت ${moneyAr_(c.saved)} في ${LA} (${pct_(c.rate)} من الدخل)، وهدفك ${moneyAr_(goal)}.`);
    } else {
      const gap = goal - c.saved;
      add('🟠', `You saved ${money_(c.saved)} in ${L}, ${money_(gap)} short of your ${money_(goal)} goal. ` +
        (topWant ? `Your biggest "want" was ${topWant.name} (${money_(topWant.amount)}); spending a third less on it saves ` +
          `${money_(Math.round(topWant.amount / 3))}.` : ''),
        `ادخرت ${moneyAr_(c.saved)} في ${LA}، أي أقل من هدفك ${moneyAr_(goal)} بـ${moneyAr_(gap)}. ` +
        (topWant ? `أكبر بند "رغبات" كان ${topWant.name} (${moneyAr_(topWant.amount)})؛ تقليله بمقدار الثلث يوفر ` +
          `${moneyAr_(Math.round(topWant.amount / 3))}.` : ''));
    }
  }

  // 2. This month's pace against the monthly spending budget (must-have spending is outside budgets).
  const now = ctx.now;
  const day = Number(String(ctx.today).slice(8, 10));
  if (now && ctx.monthlyBudget > 0 && day >= 5) {
    const normal = now.spend - now.mustHave;
    const total = daysInMonth_(now.month);
    const daysLeft = total - day;
    const projected = Math.round(normal / day * total / 100) * 100;
    const left = ctx.monthlyBudget - normal;
    if (left <= 0) {
      add('🔴', `You have already used your whole monthly budget (${money_(normal)} of ${money_(ctx.monthlyBudget)}), with ${daysLeft} days left.`,
        `استهلكت ميزانيتك الشهرية بالكامل (${moneyAr_(normal)} من ${moneyAr_(ctx.monthlyBudget)}) وما زال باقيًا ${daysLeft} يومًا.`);
    } else if (projected > ctx.monthlyBudget) {
      const perDay = Math.floor((daysLeft > 0 ? left / daysLeft : left) / 100) * 100;
      add('🟠', `At this pace you'll spend about ${money_(projected)} this month (budget ${money_(ctx.monthlyBudget)}). ` +
        `To stay within it, keep to about ${money_(perDay)} a day for the remaining ${daysLeft} days.`,
        `بهذا المعدل ستصرف حوالي ${moneyAr_(projected)} هذا الشهر (الميزانية ${moneyAr_(ctx.monthlyBudget)}). ` +
        `لتبقى داخلها، لا تتجاوز حوالي ${moneyAr_(perDay)} يوميًا خلال الـ${daysLeft} يومًا الباقية.`);
    } else {
      add('🟢', `On track this month: ${money_(normal)} spent so far, heading for about ${money_(projected)} (budget ${money_(ctx.monthlyBudget)}).`,
        `أنت على المسار الصحيح هذا الشهر: صرفت ${moneyAr_(normal)} حتى الآن، والمتوقع حوالي ${moneyAr_(projected)} (الميزانية ${moneyAr_(ctx.monthlyBudget)}).`);
    }
  }

  // 3. Credit card.
  const card = ctx.card || {};
  if (card.check && !card.check.full) {
    add('🔴', `The card statement of ${niceKey_(card.check.statement)} (${money_(card.check.amount)}) was not paid in full by ${niceKey_(card.check.due)}: ` +
      `you paid ${money_(card.check.paid)}, ${money_(card.check.short)} short. The bank charges high interest on any unpaid amount — ` +
      'always pay the full statement, not just the minimum.',
      `كشف حساب البطاقة بتاريخ ${niceKey_(card.check.statement)} (${moneyAr_(card.check.amount)}) لم يُسدَّد بالكامل حتى ${niceKey_(card.check.due)}: ` +
      `دفعت ${moneyAr_(card.check.paid)} وباقي ${moneyAr_(card.check.short)}. البنك يحسب فوائد عالية على أي مبلغ غير مسدد — ` +
      'ادفع الكشف كاملًا دائمًا وليس الحد الأدنى فقط.');
  } else if (card.check && card.check.full) {
    add('🟢', `You paid the ${niceKey_(card.check.statement)} card statement in full — no interest. Keep doing this every month.`,
      `سددت كشف البطاقة بتاريخ ${niceKey_(card.check.statement)} بالكامل — بدون فوائد. استمر على ذلك كل شهر.`);
  }
  if (card.usage > 0.3) {
    add('🟠', `Your credit card usage is ${pct_(card.usage)} of the limit. Try to keep it under 30%: high usage makes it easy to ` +
      'owe more than you can pay at once.',
      `استخدامك للبطاقة الائتمانية ${pct_(card.usage)} من الحد. حاول أن يبقى أقل من 30%؛ فالاستخدام العالي يجعل من السهل ` +
      'أن تدين بأكثر مما تستطيع سداده مرة واحدة.');
  }

  // 4. Fees and interest.
  if (last) {
    const fees = last.categories.filter(x => x.name.toLowerCase() === FEES_CATEGORY.toLowerCase())[0];
    if (fees && fees.amount > 0) {
      add('🔴', `You paid ${money_(fees.amount)} in fees & interest in ${L}. That is money that buys nothing — pay the card in full ` +
        'and on time to bring this to zero.',
        `دفعت ${moneyAr_(fees.amount)} رسومًا وفوائد في ${LA}. هذه أموال لا تشتري شيئًا — سدد البطاقة بالكامل وفي موعدها لتصبح صفرًا.`);
    }
  }

  // 5. Dues not covered.
  if (ctx.duesLeft !== null && ctx.duesLeft !== undefined && ctx.duesLeft < 0) {
    add('🔴', `Your cash + bank won't cover the card and Valu payments due in the next 30 days (short by ${money_(-ctx.duesLeft)}). ` +
      'Do not invest this money. If needed, withdraw from Thndr now — money from selling shares takes about 2 working days to arrive.',
      `رصيدك النقدي والبنكي لا يغطي مستحقات البطاقة وفاليو خلال الـ30 يومًا القادمة (العجز ${moneyAr_(-ctx.duesLeft)}). ` +
      'لا تستثمر هذا المبلغ، وإذا احتجت فاسحب من ثاندر الآن — أموال بيع الأسهم تحتاج حوالي يومي عمل لتصل.');
  }

  if (last) {
    const c = last.cur;
    // 6. Unusual categories.
    last.flagged.slice(0, 2).forEach(x => {
      if (x.isNew) {
        add('🟡', `New in ${L}: ${money_(x.amount)} on ${x.name}, which you didn't spend on in the months before. Was it planned?`,
          `جديد في ${LA}: ${moneyAr_(x.amount)} على ${x.name}، ولم تصرف عليه في الشهور السابقة. هل كان مخططًا له؟`);
      } else {
        add('🟡', `${x.name} was unusual in ${L}: ${money_(x.amount)} vs your usual ${money_(x.avg)} (+${pct_(x.change)}).`,
          `${x.name} كان أعلى من المعتاد في ${LA}: ${moneyAr_(x.amount)} مقابل ${moneyAr_(x.avg)} عادةً (+${pct_(x.change)}).`);
      }
    });
    // 7. Rising three months in a row.
    last.rising.filter(x => !x.unusual && !x.isNew).slice(0, 2).forEach(x => {
      add('🟡', `${x.name} has gone up 3 months in a row (now ${money_(x.amount)}). Small increases add up — set a budget for it on the Budgets tab.`,
        `${x.name} زاد 3 شهور متتالية (الآن ${moneyAr_(x.amount)}). الزيادات الصغيرة تتراكم — ضع له ميزانية في تبويب الميزانيات.`);
    });
    // 8. Wants compared with income (50/30/20 rule: at most 30% on wants).
    if (c.income > 0 && c.want / c.income > 0.3) {
      add('🟠', `"Wants" were ${pct_(c.want / c.income)} of your income in ${L}. The 50/30/20 rule suggests at most 30% for wants.`,
        `"الرغبات" كانت ${pct_(c.want / c.income)} من دخلك في ${LA}. قاعدة 50/30/20 تقترح ألا تزيد الرغبات عن 30%.`);
    }
    // 9. Small cash leaks.
    if (c.smallCashCount >= SMALL_CASH_COUNT) {
      add('🟡', `${c.smallCashCount} small cash payments in ${L} added up to ${money_(c.smallCashTotal)}. ` +
        'Small amounts are easy to forget; a weekly cash allowance helps.',
        `${c.smallCashCount} مدفوعات نقدية صغيرة في ${LA} وصل مجموعها إلى ${moneyAr_(c.smallCashTotal)}. ` +
        'المبالغ الصغيرة سهلة النسيان؛ ومصروف نقدي أسبوعي ثابت يساعدك.');
    }
    // 10. Too much marked "must-have".
    if (c.spend > 0 && c.mustHave / c.spend > 0.25) {
      add('🟡', `${pct_(c.mustHave / c.spend)} of your spending in ${L} was marked "must-have" (outside budgets). ` +
        'Use it only for real emergencies, otherwise your budgets look better than reality.',
        `${pct_(c.mustHave / c.spend)} من مصروفاتك في ${LA} سُجّلت كـ"ضرورية" (خارج الميزانية). ` +
        'استخدمها للطوارئ الحقيقية فقط، وإلا ستبدو ميزانياتك أفضل من الواقع.');
    }
    // 12. Logging habit.
    if (c.days < 10) {
      add('🟡', `You logged entries on only ${c.days} days in ${L}. Logging every day makes the review and these tips accurate.`,
        `سجّلت في ${c.days} أيام فقط خلال ${LA}. التسجيل اليومي يجعل المراجعة والنصائح أدق.`);
    }
  }

  // 11. Valu.
  const valu = ctx.valu;
  if (valu && valu.monthsLeft > 0) {
    add('ℹ️', `Valu: ${valu.monthsLeft} installments left (${money_(valu.remaining)}), the last one due ${valu.lastDue}. ` +
      `When it ends, keep putting the ${money_(valu.amount)} a month into savings instead of spending it.`,
      `فاليو: باقي ${valu.monthsLeft} أقساط (${moneyAr_(valu.remaining)})، وآخر قسط في ${valu.lastDue}. ` +
      `عند انتهائها استمر في ادخار ${moneyAr_(valu.amount)} شهريًا بدل صرفها.`);
  }

  // 13. Emergency fund.
  if (last && last.cur.spend > 0 && !ctx.planHandlesEmergency) {
    const monthly = last.cur.spend + last.cur.installments;
    const low = monthly * 3;
    const high = monthly * 6;
    const have = ctx.cashBank || 0;
    const ok = have >= low;
    add(ok ? '🟢' : 'ℹ️', `Emergency fund: aim to keep 3–6 months of spending (${money_(low)}–${money_(high)}) in cash or a bank ` +
      `savings account, separate from stocks. You have ${money_(have)} in cash + bank now.` +
      (ok ? ' Well done.' : ' Build it up before investing more.'),
      `صندوق الطوارئ: احتفظ بمصروف 3 إلى 6 شهور (${moneyAr_(low)} – ${moneyAr_(high)}) نقدًا أو في حساب توفير بنكي، ` +
      `بعيدًا عن الأسهم. لديك الآن ${moneyAr_(have)} نقدًا وفي البنك.` + (ok ? ' أحسنت.' : ' كوّنه قبل أن تستثمر أكثر.'));
  }

  return tips.map((t, i) => ({ t, i }))
    .sort((a, b) => TIP_LEVELS.indexOf(a.t.level) - TIP_LEVELS.indexOf(b.t.level) || a.i - b.i)
    .map(x => x.t);
}

// ---------- Reading the tabs ----------

function niceKey_(key) {
  if (!key) return '';
  const [y, m, d] = key.split('-').map(Number);
  return `${d} ${MONTHS_EN[m - 1].slice(0, 3)} ${y}`;
}

function cairoNow_(pattern) {
  return Utilities.formatDate(new Date(), CAIRO, pattern || 'yyyy-MM-dd');
}

function readCalcRows_(ss) {
  const calc = ss.getSheetByName(P2_TAB.CALC);
  const last = calc ? calc.getLastRow() : 0;
  if (last < 2) return [];
  return calc.getRange(2, 1, last - 1, 11).getValues().map(toCalcRow_).filter(r => r.key && r.type);
}

function readBudgetList_(ss) {
  const sheet = ss.getSheetByName(P3_TAB.BUDGETS);
  return sheet.getRange(BUDGET_FIRST_ROW, 1, BUDGET_LAST_ROW - BUDGET_FIRST_ROW + 1, 3).getValues()
    .map(([name, period, limit]) => ({ name: String(name).trim(), period: String(period).trim(), limit: Math.round((Number(limit) || 0) * 100) }))
    .filter(b => b.name && b.limit > 0);
}

function readCard_(ss, rows, todayKey) {
  const sheet = ss.getSheetByName(P2_TAB.CARD);
  if (!sheet) return {};
  const statements = sheet.getRange(CARD_TABLE_FIRST_ROW, 1, CARD_STATEMENT_ROWS, 2).getValues()
    .map(([date, amount]) => ({ key: dayKey_(date), amount: Math.round((Number(amount) || 0) * 100) }));
  const dueDay = Number(sheet.getRange('B6').getValue()) || CARD_DUE_DAY;
  return {
    check: cardStatementCheck_(statements, dueDay, rows, todayKey),
    owed: Math.round((Number(sheet.getRange('B15').getValue()) || 0) * 100),
    usage: Number(sheet.getRange('B17').getValue()) || 0,
  };
}

function readValu_(ss) {
  const sheet = ss.getSheetByName(P2_TAB.VALU);
  if (!sheet) return null;
  const paid = Number(sheet.getRange('B2').getValue()) || 0;
  const total = Number(sheet.getRange('B3').getValue()) || 0;
  const count = VALU_LAST_ROW - VALU_FIRST_ROW + 1;
  const status = sheet.getRange(VALU_FIRST_ROW, 5, count, 1).getValues();
  return {
    remaining: Math.round(Math.max(0, total - paid) * 100),
    monthsLeft: status.filter(r => String(r[0]) !== 'Paid ✓').length,
    lastDue: niceKey_(dayKey_(sheet.getRange(VALU_LAST_ROW, 2).getValue())),
    amount: VALU_AMOUNTS[0] * 100,
  };
}

function readSnapshots_(ss) {
  const sheet = ss.getSheetByName(P6_TAB.SNAPSHOTS);
  const last = sheet ? sheet.getLastRow() : 0;
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, 2).getValues()
    .map(([date, nw]) => ({ key: dayKey_(date), netWorth: Math.round((Number(nw) || 0) * 100) }))
    .filter(s => s.key);
}

/** Everything the review, the coach, the Dashboard and the email need — read once. */
function coachData_(ss) {
  const rows = readCalcRows_(ss);
  const settings = readCoachSettings_(ss);
  const opts = { needs: readNeeds_(ss), smallCash: settings.smallCash, unusual: settings.unusual };
  const today = cairoNow_();
  const thisMonth = monthOf_(today);
  const lastMonth = addMonths_(thisMonth, -1);
  const chosen = ss.getSheetByName(P6_TAB.REVIEW).getRange(RV.month, 2).getValue();
  const reviewMonth = chosen instanceof Date ? monthOf_(dayKey_(chosen)) : lastMonth;

  const reviewed = reviewMonth_(rows, reviewMonth, opts);
  const lastReview = reviewMonth === lastMonth ? reviewed : reviewMonth_(rows, lastMonth, opts);
  const now = summarizeMonth_(rows, thisMonth, opts);
  const budgetList = readBudgetList_(ss);
  const monthly = budgetList.filter(b => b.name.toLowerCase() === ALL_SPENDING.toLowerCase() && b.period === 'Monthly')[0];
  const budgetSheet = ss.getSheetByName(P3_TAB.BUDGETS);
  const cashBank = Math.round((Number(budgetSheet.getRange(DUES.cash, 2).getValue()) || 0) * 100);
  const duesCell = budgetSheet.getRange(DUES.left, 2).getValue();

  const data = {
    today, thisMonth, lastMonth, reviewMonth, settings, reviewed, now,
    last: lastReview.cur.entries > 0 ? lastReview : null,
    budgets: budgetResults_(rows, reviewMonth, budgetList),
    monthlyBudget: monthly ? monthly.limit : 0,
    card: readCard_(ss, rows, today),
    cashBank,
    duesLeft: duesCell === '' || isNaN(Number(duesCell)) ? null : Math.round(Number(duesCell) * 100),
    valu: readValu_(ss),
    netWorth: netWorthChange_(readSnapshots_(ss), reviewMonth),
    // Phase 8 sizes the emergency fund from funds you mark "Emergency fund", so its tip replaces tip 13 below.
    planHandlesEmergency: typeof planTips_ === 'function' && !!ss.getSheetByName(P8_TAB.PLAN),
  };
  data.tips = coachTips_(data);
  if (data.planHandlesEmergency) {
    try {
      const planTips = planTips_(planData_(ss));
      data.tips = data.tips.concat(planTips).map((t, i) => ({ t, i }))
        .sort((a, b) => TIP_LEVELS.indexOf(a.t.level) - TIP_LEVELS.indexOf(b.t.level) || a.i - b.i)
        .map(x => x.t);
    } catch (e) {
      console.log('Plan tips skipped: ' + e.message);
    }
  }
  return data;
}

/** Re-reads everything and rewrites the Monthly review and Coach tabs. */
function refreshCoach_(ss) {
  syncNeedsTable_(ss);
  const data = coachData_(ss);
  writeReviewTab_(ss, data);
  writeCoachTab_(ss, data);
  return data;
}

// ---------- Writing the tabs ----------

function signedEgp_(p) {
  return (p > 0 ? '+' : '') + egp_(p / 100);
}

/** Short one-line result of a month, in English or Arabic. */
function monthLine_(s, settings, arabic, soFar) {
  if (!s || s.entries === 0) {
    return arabic ? `${monthLabel_(s.month, true)}: لا توجد تسجيلات بعد.` : `${monthLabel_(s.month)}: no entries yet.`;
  }
  const rate = s.rate === null ? '' : ` (${pct_(s.rate)})`;
  const goalMet = s.saved >= settings.goal;
  if (arabic) {
    return `${monthLabel_(s.month, true)}${soFar ? ' حتى الآن' : ''}: الدخل ${moneyAr_(s.income)} · المصروف ${moneyAr_(s.spend)} · ` +
      `الأقساط ${moneyAr_(s.installments)} · الادخار ${moneyAr_(s.saved)}${rate}` +
      (soFar ? '' : (goalMet ? ' — حققت الهدف ✓' : ` — أقل من الهدف ${moneyAr_(settings.goal)}`));
  }
  return `${monthLabel_(s.month)}${soFar ? ' so far' : ''}: income ${money_(s.income)} · spent ${money_(s.spend)} · ` +
    `installments ${money_(s.installments)} · saved ${money_(s.saved)}${rate}` +
    (soFar ? '' : (goalMet ? ' — goal met ✓' : ` — below the ${money_(settings.goal)} goal`));
}

function writeReviewTab_(ss, data) {
  const sheet = ss.getSheetByName(P6_TAB.REVIEW);
  const rv = data.reviewed;
  const c = rv.cur;
  const p = rv.prev;
  const rows = [];
  const styles = { h1: [], th: [], ar: [], muted: [], good: [], bad: [] };
  const push = (style, cells) => {
    const row = cells.slice(0, RV_COLS);
    while (row.length < RV_COLS) row.push('');
    rows.push(row);
    if (style) styles[style].push(`A${RV.reportFirst + rows.length - 1}:${columnLetter_(RV_COLS)}${RV.reportFirst + rows.length - 1}`);
  };
  const pair = (en, ar, style) => {
    push(style || '', [en]);
    push('ar', [ar]);
  };
  const blank = () => push('', ['']);
  const share = (part, whole) => (whole > 0 ? pct_(part / whole) : '—');

  push('h1', [`${monthLabel_(rv.month).toUpperCase()} — REVIEW · مراجعة ${monthLabel_(rv.month, true)}`]);
  if (c.entries === 0) {
    push('muted', ['No entries in this month yet. Pick another month in the yellow cell above. · لا توجد تسجيلات في هذا الشهر.']);
  } else {
    push('th', ['', 'This month', 'Last month', 'Change']);
    const line = (label, a, b) => push('', [label, egp_(a / 100), p.entries ? egp_(b / 100) : '—', p.entries ? signedEgp_(a - b) : '']);
    line('Income (salary, gifts, bonus… not loans)', c.income, p.income);
    line('Spending (all expenses)', c.spend, p.spend);
    line('   of which must-have / urgent', c.mustHave, p.mustHave);
    line('Installments (Valu + loan repayments)', c.installments, p.installments);
    line('SAVED = income − spending − installments', c.saved, p.saved);
    push('', ['Savings rate (saved ÷ income)', c.rate === null ? '—' : pct_(c.rate), p.rate === null ? '—' : pct_(p.rate), '']);
    push(c.saved >= data.settings.goal ? 'good' : 'bad', ['My saving goal', egp_(data.settings.goal / 100),
      c.saved >= data.settings.goal ? 'met ✓' : 'not met', '']);
    line('Moved into Thndr (net)', c.toThndr, p.toThndr);
    line('Credit card payments (not spending — purchases already counted)', c.card, p.card);
    const nw = data.netWorth;
    push('', ['Net worth change' + (nw ? ` (${niceKey_(nw.from)} → ${niceKey_(nw.to)})` : ''),
      nw ? signedEgp_(nw.change) : 'needs nightly snapshots', '', '']);
    pair(monthLine_(c, data.settings, false), monthLine_(c, data.settings, true));
    blank();

    push('h1', ['WHERE THE MONEY WENT — أين ذهبت أموالك']);
    push('th', ['Category', 'Need / Want', 'This month', 'Last month', '3-month average', 'vs average', 'Note']);
    rv.categories.forEach(x => {
      const note = x.unusual ? '⚠️ unusual' : x.isNew ? '🆕 new' : x.rising ? '📈 up 3 months' : '';
      push(x.unusual || x.isNew ? 'bad' : '', [x.name, x.kind, egp_(x.amount / 100), egp_(x.last / 100),
        rv.hasHistory ? egp_(x.avg / 100) : '—', x.change === null ? '—' : (x.change > 0 ? '+' : '') + pct_(x.change), note]);
    });
    push('th', ['Total', '', egp_(c.spend / 100), egp_(p.spend / 100), '', '', '']);
    push('muted', ['Need / Want comes from the table on the Coach tab. "Must-have" expenses always count as needs. ' +
      `Unusual = ${pct_(data.settings.unusual)} and ${UNUSUAL_MIN_EGP} EGP above your average of up to 3 earlier months.`]);
    blank();

    push('h1', ['BY PAYMENT METHOD — حسب طريقة الدفع']);
    push('th', ['Paid with', 'This month', 'Last month', 'Share']);
    Object.keys(c.byChannel).sort((a, b) => c.byChannel[b] - c.byChannel[a]).forEach(ch =>
      push('', [ch, egp_(c.byChannel[ch] / 100), egp_((p.byChannel[ch] || 0) / 100), share(c.byChannel[ch], c.spend)]));
    if (c.smallCashCount) {
      push('muted', [`Small cash payments (under ${egp_(data.settings.smallCash / 100)} EGP): ${c.smallCashCount}, ` +
        `total ${money_(c.smallCashTotal)}.`]);
    }
    blank();

    push('h1', ['UNUSUAL SPENDING — مصروفات غير معتادة']);
    const unusualList = rv.flagged.concat(rv.rising.filter(x => !x.unusual && !x.isNew));
    if (!rv.hasHistory) {
      push('muted', ['Needs at least one earlier month of entries to compare. · يحتاج شهرًا سابقًا على الأقل للمقارنة.']);
    } else if (!unusualList.length) {
      push('good', ['Nothing unusual this month ✓ · لا توجد مصروفات غير معتادة هذا الشهر']);
    }
    unusualList.forEach(x => {
      if (x.unusual) {
        pair(`${x.name}: ${money_(x.amount)} vs usual ${money_(x.avg)} (+${pct_(x.change)}).`,
          `${x.name}: ${moneyAr_(x.amount)} مقابل ${moneyAr_(x.avg)} عادةً (+${pct_(x.change)}).`, 'bad');
      } else if (x.isNew) {
        pair(`${x.name}: ${money_(x.amount)} — nothing spent on it in earlier months.`,
          `${x.name}: ${moneyAr_(x.amount)} — لم تصرف عليه في الشهور السابقة.`, 'bad');
      } else {
        pair(`${x.name} went up 3 months in a row: now ${money_(x.amount)} (last month ${money_(x.last)}).`,
          `${x.name} زاد 3 شهور متتالية: الآن ${moneyAr_(x.amount)} (الشهر الماضي ${moneyAr_(x.last)}).`);
      }
    });
    blank();

    push('h1', ['BIGGEST SINGLE EXPENSES — أكبر المصروفات']);
    if (!rv.big.length) push('muted', [`No single expense above ${pct_(BIG_EXPENSE_SHARE)} of the month's spending.`]);
    else push('th', ['Date', 'Category', 'Amount', 'Paid with', 'Share of month']);
    rv.big.forEach(e => push('', [niceKey_(e.key), e.category, egp_(e.amount / 100), e.paidWith, share(e.amount, c.spend)]));
    blank();

    push('h1', ['BUDGETS — kept or broken · الميزانيات']);
    if (!data.budgets.length) push('muted', ['No budgets set. Add them on the Budgets tab.']);
    else push('th', ['Budget', 'Period', 'Limit', 'Spent', 'Result']);
    data.budgets.forEach(b => {
      const spent = b.period === 'Monthly' ? egp_(b.spent / 100) : `worst week ${egp_(b.spent / 100)}`;
      const result = b.kept ? '✓ kept' : b.period === 'Monthly' ? '✗ broken' : `✗ ${b.over} of ${b.total} weeks over`;
      push(b.kept ? 'good' : 'bad', [b.name, b.period, egp_(b.limit / 100), spent, result]);
    });
    if (data.budgets.length) push('muted', ['Must-have expenses do not count against budgets (same as the Budgets tab).']);
    blank();

    push('h1', ['NEEDS / WANTS / SAVED — the 50/30/20 rule · قاعدة 50/30/20']);
    if (c.income > 0) {
      const needs = c.need + c.installments;
      push('th', ['', 'Amount', '% of income', 'Rule of thumb']);
      push('', ['Needs (incl. installments)', egp_(needs / 100), share(needs, c.income), 'about 50%']);
      push(c.want / c.income > 0.3 ? 'bad' : '', ['Wants', egp_(c.want / 100), share(c.want, c.income), 'at most 30%']);
      push(c.saved >= data.settings.goal ? 'good' : 'bad', ['Saved', egp_(c.saved / 100), share(c.saved, c.income),
        `at least 20% — your goal: ${egp_(data.settings.goal / 100)} (${share(data.settings.goal, c.income)})`]);
      pair('50/30/20 is a simple guide: about half of your income on needs, at most 30% on wants, and at least 20% saved. ' +
        'Your own goal is higher than 20%, which is great.',
        'قاعدة 50/30/20 دليل بسيط: حوالي نصف الدخل للاحتياجات، وحتى 30% للرغبات، و20% على الأقل للادخار. ' +
        'وهدفك الشخصي أعلى من 20%، وهذا ممتاز.', 'muted');
    } else {
      push('muted', ['Log your income for this month to see this.']);
    }
    blank();
    push('muted', ['Tips based on these numbers are on the Coach tab. · النصائح المبنية على هذه الأرقام في تبويب المدرب.']);
  }

  sheet.getRange(RV.status, 1).setValue(`Updated ${cairoNow_('EEE d MMM yyyy HH:mm')} · reviewing ${monthLabel_(rv.month)}` +
    (data.reviewMonth === data.lastMonth ? ' (last full month)' : ''));
  const last = Math.max(sheet.getLastRow(), RV.reportFirst);
  sheet.getRange(RV.reportFirst, 1, last - RV.reportFirst + 1, RV_COLS).clear();
  sheet.getRange(RV.reportFirst, 1, rows.length, RV_COLS).setValues(rows);
  sheet.getRange(RV.reportFirst, 1, rows.length, 1).setWrap(true).setVerticalAlignment('top');
  sheet.getRange(RV.reportFirst, 2, rows.length, RV_COLS - 1).setHorizontalAlignment('right');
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

function writeCoachTab_(ss, data) {
  const sheet = ss.getSheetByName(P6_TAB.COACH);
  sheet.getRange(CO.status, 1).setValue(`Updated ${cairoNow_('EEE d MMM yyyy HH:mm')}`).setFontColor('#5f6368');
  const lastSummary = data.last ? data.last.cur : { month: data.lastMonth, entries: 0 };
  sheet.getRange(CO.lastMonth, 1, 4, 1).setValues([
    ['Last month — ' + monthLine_(lastSummary, data.settings, false)],
    ['الشهر الماضي — ' + monthLine_(lastSummary, data.settings, true)],
    ['This month — ' + monthLine_(data.now, data.settings, false, true)],
    ['هذا الشهر — ' + monthLine_(data.now, data.settings, true, true)],
  ]);
  sheet.getRange(CO.lastMonth, 1, 4, 1).setHorizontalAlignment('left');
  sheet.getRangeList([`A${CO.lastMonthAr}`, `A${CO.thisMonthAr}`]).setHorizontalAlignment('right');

  const count = CO.tipsLast - CO.tipsFirst + 1;
  const values = [];
  const arRows = [];
  data.tips.forEach(t => {
    if (values.length + 2 > count) return;
    values.push([`${t.level} ${t.en}`]);
    values.push([`${t.ar} ${t.level}`]);
    arRows.push(`A${CO.tipsFirst + values.length - 1}`);
  });
  while (values.length < count) values.push(['']);
  sheet.getRange(CO.tipsFirst, 1, count, 1).setValues(values).setHorizontalAlignment('left').setFontColor(null);
  if (arRows.length) sheet.getRangeList(arRows).setHorizontalAlignment('right').setFontColor('#3c4043');
}

function addCoachToDashboard_(ss) {
  const sheet = ss.getSheetByName(P2_TAB.DASH);
  const top = DASH_INSERT_AT + DASH_INSERTED_ROWS +
    (typeof P4_DASH_ROWS === 'number' ? P4_DASH_ROWS : 0) + (typeof P5_DASH_ROWS === 'number' ? P5_DASH_ROWS : 0);
  if (sheet.getRange(top, 1).getValue() !== P6_DASH_HEADING) sheet.insertRowsBefore(top, P6_DASH_ROWS);
  sheet.getRange(top, 1, P6_DASH_ROWS, 3).clear();
  const co = row => `'${P6_TAB.COACH}'!A${row}`;
  const ref = row => [`=IF(${co(row)}="","",${co(row)})`, '', ''];
  const rows = [[P6_DASH_HEADING, '', '']];
  for (let r = CO.lastMonth; r <= CO.thisMonthAr; r++) rows.push(ref(r));
  rows.push(['COACH — top tips (all tips on the Coach tab)', '', '']);
  const tipsAt = rows.length;
  for (let r = CO.tipsFirst; r < CO.tipsFirst + 6; r++) rows.push(ref(r));
  rows.push(ref(CO.backup));
  const backupIndex = rows.length - 1;
  while (rows.length < P6_DASH_ROWS) rows.push(['', '', '']);
  sheet.getRange(top, 1, P6_DASH_ROWS, 3).setValues(rows);
  sheet.getRange(top, 1, 1, 3).setBackground(HEADING_COLOR).setFontWeight('bold');
  sheet.getRange(top + tipsAt - 1, 1).setFontWeight('bold');
  sheet.getRange(top + 1, 1, P6_DASH_ROWS - 1, 1).setWrap(true);
  // Arabic lines: last month and this month (rows 2 and 4), then every second tip line.
  const arabic = [top + 2, top + 4, top + tipsAt + 1, top + tipsAt + 3, top + tipsAt + 5].map(r => `A${r}`);
  sheet.getRangeList(arabic).setHorizontalAlignment('right');
  sheet.getRange(top + backupIndex, 1).setFontColor('#5f6368').setFontSize(9);
}

// ---------- Nightly snapshot of balances ----------

function takeSnapshot_(ss) {
  const sheet = ensureSnapshotsTab_(ss);
  const num = (tab, a1) => {
    const s = ss.getSheetByName(tab);
    return s ? Number(s.getRange(a1).getValue()) || 0 : 0;
  };
  const accountsSheet = ss.getSheetByName(TAB.ACCOUNTS);
  const accounts = readAccounts_(ss).map(a => ({ name: a.name, kind: a.kind,
    balance: Number(accountsSheet.getRange(a.row, 6).getValue()) || 0 }));
  const balance = name => (accounts.filter(a => a.name === name)[0] || { balance: 0 }).balance;
  const fallbackNetWorth = accounts.reduce((t, a) => t + (a.kind === KIND.OWE ? -Math.abs(a.balance) : a.balance), 0);
  const hasPortfolio = typeof P4_TAB === 'object' && ss.getSheetByName(P4_TAB.PORTFOLIO);
  const netWorth = hasPortfolio ? num(P4_TAB.PORTFOLIO, `B${PF.netWorth}`) : fallbackNetWorth;
  const thndr = hasPortfolio ? num(P4_TAB.PORTFOLIO, `B${PF.total}`) : balance(THNDR_ACCOUNT);
  const valuLeft = Math.max(0, num(P2_TAB.VALU, 'B3') - num(P2_TAB.VALU, 'B2'));
  const today = cairoNow_();
  const [y, m, d] = today.split('-').map(Number);
  const row = [new Date(y, m - 1, d), netWorth, num(P3_TAB.BUDGETS, `B${DUES.cash}`), thndr, num(P2_TAB.CARD, 'B15'), valuLeft,
    Math.abs(balance(LOANS_ACCOUNT))];
  const last = sheet.getLastRow();
  const keys = last < 2 ? [] : sheet.getRange(2, 1, last - 1, 1).getValues().map(r => dayKey_(r[0]));
  const at = keys.indexOf(today);
  sheet.getRange(at === -1 ? last + 1 : at + 2, 1, 1, row.length).setValues([row]);
}

// ---------- Backups (Google Drive) ----------

function backupRoot_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(BACKUP_PROP);
  if (id) {
    try {
      const folder = DriveApp.getFolderById(id);
      if (!folder.isTrashed()) return folder;
    } catch (e) {
      // Deleted or not reachable: find or create it again below.
    }
  }
  const found = DriveApp.getRootFolder().getFoldersByName(BACKUP_FOLDER);
  const folder = found.hasNext() ? found.next() : DriveApp.createFolder(BACKUP_FOLDER);
  props.setProperty(BACKUP_PROP, folder.getId());
  return folder;
}

/**
 * Saves tonight's backup in "My Finance backups/<date>":
 *   1. a Google Sheets copy with values only (easy to open and read on the phone),
 *   2. an Excel .xlsx file (keeps the formulas),
 *   3. CSV files of Entries and Stocks (your raw data).
 * Then deletes backup folders older than the newest 30.
 */
function runBackup_(ss) {
  const stamp = cairoNow_();
  const notes = [];
  const root = backupRoot_();
  const same = root.getFoldersByName(stamp);
  while (same.hasNext()) same.next().setTrashed(true);
  const folder = root.createFolder(stamp);

  try {
    valuesCopy_(ss, folder, stamp);
  } catch (e) {
    notes.push('Sheets copy: ' + e.message);
  }
  try {
    folder.createFile(exportBlob_(ss, 'xlsx').setName(`Finance backup ${stamp}.xlsx`));
  } catch (e) {
    notes.push('Excel file: ' + e.message);
  }
  [TAB.ENTRIES, typeof P4_TAB === 'object' ? P4_TAB.STOCKS : ''].forEach(name => {
    const sheet = name && ss.getSheetByName(name);
    if (!sheet) return;
    try {
      folder.createFile(exportBlob_(ss, 'csv', sheet.getSheetId()).setName(`${name} ${stamp}.csv`));
    } catch (e) {
      notes.push(name + ' CSV: ' + e.message);
    }
  });

  const byName = {};
  const all = root.getFolders();
  while (all.hasNext()) {
    const f = all.next();
    (byName[f.getName()] = byName[f.getName()] || []).push(f);
  }
  backupsToRemove_(Object.keys(byName), BACKUP_KEEP).forEach(name => byName[name].forEach(f => f.setTrashed(true)));

  const ok = notes.length === 0;
  const when = cairoNow_('EEE d MMM yyyy HH:mm');
  const label = (ok ? `Last backup: ✓ ${when} — Google Drive › ${BACKUP_FOLDER} (click to open)` :
    `⚠️ Last backup ${when} had problems: ${notes.join('; ')}`).replace(/"/g, "'");
  const coach = ss.getSheetByName(P6_TAB.COACH);
  if (coach) coach.getRange(CO.backup, 1).setFormula(`=HYPERLINK("${root.getUrl()}","${label.slice(0, 240)}")`);
  console.log(label);
  return { ok, notes, stamp, url: folder.getUrl() };
}

/** A plain copy of every tab: values and number formats, no formulas (a full copy would also copy the linked Form). */
function valuesCopy_(ss, folder, stamp) {
  const copy = SpreadsheetApp.create(`Finance backup ${stamp}`);
  DriveApp.getFileById(copy.getId()).moveTo(folder);
  const blank = copy.getSheets()[0].setName('__blank__');
  ss.getSheets().forEach(src => {
    const target = copy.insertSheet(src.getName());
    const rows = src.getLastRow();
    const cols = src.getLastColumn();
    if (!rows || !cols) return;
    if (rows > target.getMaxRows()) target.insertRowsAfter(target.getMaxRows(), rows - target.getMaxRows());
    if (cols > target.getMaxColumns()) target.insertColumnsAfter(target.getMaxColumns(), cols - target.getMaxColumns());
    const range = src.getRange(1, 1, rows, cols);
    // Text starting with = + - @ # would be read as a formula or error, so it is stored as plain text.
    const values = range.getValues().map(r => r.map(v => (typeof v === 'string' && /^[=+\-@#]/.test(v) ? "'" + v : v)));
    target.getRange(1, 1, rows, cols).setValues(values).setNumberFormats(range.getNumberFormats());
  });
  copy.deleteSheet(blank);
}

function exportBlob_(ss, format, gid) {
  const url = `https://docs.google.com/spreadsheets/d/${ss.getId()}/export?format=${format}` + (gid === undefined ? '' : `&gid=${gid}`);
  const params = { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true };
  let response = UrlFetchApp.fetch(url, params);
  if (response.getResponseCode() !== 200) {
    Utilities.sleep(5000);
    response = UrlFetchApp.fetch(url, params);
  }
  if (response.getResponseCode() !== 200) throw new Error('Google export failed (HTTP ' + response.getResponseCode() + ')');
  return response.getBlob();
}

// ---------- Monthly email (Gmail, 1st of the month) ----------

function sendMonthlyEmail_(ss, data) {
  const rv = data.last;
  const month = monthLabel_(data.lastMonth);
  const arP = text => `<p dir="rtl" style="margin:2px 0 8px;color:#333">${esc_(text)}</p>`;
  const link = (tab, text) => {
    const sheet = ss.getSheetByName(tab);
    return sheet ? `<a href="${ss.getUrl()}#gid=${sheet.getSheetId()}">${esc_(text)}</a>` : '';
  };
  const e = p => esc_(egp_(p / 100));
  const parts = [];

  if (!rv) {
    parts.push(`<p>No entries were logged in ${esc_(month)}, so there is nothing to review yet.</p>`,
      arP(`لم تُسجَّل أي عمليات في ${monthLabel_(data.lastMonth, true)}، لذلك لا توجد مراجعة بعد.`));
  } else {
    const c = rv.cur;
    const p = rv.prev;
    parts.push(`<p style="margin:2px 0">${esc_(monthLine_(c, data.settings, false))}</p>`, arP(monthLine_(c, data.settings, true)));
    const row = (label, a, b) => [esc_(label), e(a), p.entries ? e(b) : '—', p.entries ? esc_(signedEgp_(a - b)) : ''];
    const summary = [
      row('Income', c.income, p.income), row('Spending', c.spend, p.spend), row('Installments', c.installments, p.installments),
      row('Saved', c.saved, p.saved),
      [esc_('Savings rate'), esc_(c.rate === null ? '—' : pct_(c.rate)), esc_(p.rate === null ? '—' : pct_(p.rate)), ''],
      row('Moved into Thndr (net)', c.toThndr, p.toThndr),
    ];
    if (data.netWorth) summary.push([esc_('Net worth change'), esc_(signedEgp_(data.netWorth.change)), '', '']);
    parts.push(section_(`${esc_(month)} in numbers`, table_(['', 'This month', 'Last month', 'Change'], summary, [1, 2, 3])));

    const tips = data.tips.slice(0, 5);
    parts.push(section_('Coach — top tips · نصائح المدرب', tips.map(t =>
      `<p style="margin:6px 0 2px">${esc_(t.level + ' ' + t.en)}</p>${arP(t.ar)}`).join('')));

    parts.push(section_('Where the money went', table_(['Category', 'Need/Want', 'This month', 'Last month', 'vs average'],
      rv.categories.filter(x => x.amount > 0).slice(0, 10).map(x => [esc_(x.name + (x.unusual ? ' ⚠️' : x.isNew ? ' 🆕' : '')),
        esc_(x.kind), e(x.amount), e(x.last), esc_(x.change === null ? '—' : (x.change > 0 ? '+' : '') + pct_(x.change))]), [2, 3, 4])));

    if (data.budgets.length) {
      parts.push(section_('Budgets', table_(['Budget', 'Period', 'Limit', 'Result'], data.budgets.map(b => [esc_(b.name), esc_(b.period),
        e(b.limit), esc_(b.kept ? '✓ kept' : b.period === 'Monthly' ? `✗ broken (spent ${egp_(b.spent / 100)})` :
          `✗ ${b.over} of ${b.total} weeks over`)]), [2])));
    }

    if (c.income > 0) {
      const needs = c.need + c.installments;
      parts.push(section_('Needs / wants / saved (50/30/20)', table_(['', 'Amount', '% of income', 'Guide'], [
        [esc_('Needs (incl. installments)'), e(needs), esc_(pct_(needs / c.income)), esc_('about 50%')],
        [esc_('Wants'), e(c.want), esc_(pct_(c.want / c.income)), esc_('at most 30%')],
        [esc_('Saved'), e(c.saved), esc_(pct_(c.saved / c.income)), esc_(`at least 20% · your goal ${egp_(data.settings.goal / 100)}`)],
      ], [1, 2])));
    }
  }

  const backup = ss.getSheetByName(P6_TAB.COACH).getRange(CO.backup, 1).getDisplayValue();
  parts.push(`<p style="color:#5f6368;font-size:12px">${esc_(backup)}</p>`);
  parts.push(`<p>${link(P6_TAB.REVIEW, 'Open the full Monthly review')} · ${link(P6_TAB.COACH, 'Open the Coach tab')} · ` +
    `${link(P2_TAB.DASH, 'Dashboard')}</p>`);

  const savedText = rv ? ` · saved ${egp_(rv.cur.saved / 100)} EGP` : '';
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: `📅 Monthly review — ${month}${savedText}`,
    name: 'My Finance',
    htmlBody: '<div style="font-family:Arial,sans-serif;font-size:14px;max-width:680px">' + parts.join('') + '</div>',
  });
}

function testCoachMath() {
  const results = [];
  const check = (name, ok, detail) => results.push(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ' — ' + detail}`);
  const row = (key, type, egp, category, extra) => Object.assign({
    key, type, amount: Math.round(egp * 100), category, paidWith: 'Bank (debit card)', from: '', to: '', mustHave: false,
    main: String(category || '').split(ITEM_SEP)[0],
  }, extra || {});
  const E = TYPE.EXPENSE;
  const rows = [
    row('2026-09-10', E, 3000, 'Food & groceries'), row('2026-09-12', E, 1000, 'Eating out'),
    row('2026-10-10', E, 3000, 'Food & groceries'), row('2026-10-12', E, 1200, 'Eating out'),
    row('2026-10-20', TYPE.TRANSFER, 3000, '', { to: CARD_ACCOUNT }),
    row('2026-11-01', TYPE.INCOME, 39000, ''),
    row('2026-11-01', TYPE.TRANSFER, 20000, '', { from: 'Bank', to: THNDR_ACCOUNT }),
    row('2026-11-02', TYPE.LOAN, 10000, ''),
    row('2026-11-02', E, 1500, 'Eating out'), row('2026-11-10', E, 500, 'Eating out'),
    row('2026-11-03', E, 3000, 'Food & groceries'),
    row('2026-11-03', TYPE.TRANSFER, 7220, '', { to: VALU_ACCOUNT }),
    row('2026-11-05', TYPE.TRANSFER, 5000, '', { to: CARD_ACCOUNT }),
    row('2026-11-15', E, 500, 'Shopping', { mustHave: true }),
  ];
  for (let d = 1; d <= 20; d++) rows.push(row(`2026-11-${String(d).padStart(2, '0')}`, E, 50, 'Other', { paidWith: CASH_CHANNEL }));
  const needs = { 'food & groceries': NEED, 'eating out': WANT, other: WANT, shopping: WANT };
  const opts = { needs, smallCash: 15000, unusual: 0.3 };

  check('month helpers', addMonths_('2026-01', -1) === '2025-12' && addMonths_('2026-11', 2) === '2027-01' &&
    daysInMonth_('2028-02') === 29 && monthOf_('2026-11-05') === '2026-11', 'wrong');
  const parsed = toCalcRow_(['2026-11-03', 'Expense', 12.34, 'Eating out › Company restaurant', 'Cash', '', '', '', 'Yes', '']);
  check('Calc row → piasters, main category, must-have', parsed.amount === 1234 && parsed.main === 'Eating out' && parsed.mustHave,
    JSON.stringify(parsed));

  const nov = summarizeMonth_(rows, '2026-11', opts);
  check('spending 6,500 (transfers, loans not counted)', nov.spend === 650000, nov.spend);
  check('income 39,000 (loan not income)', nov.income === 3900000, nov.income);
  check('installments 7,220 (card payment not subtracted)', nov.installments === 722000 && nov.card === 500000, nov.installments);
  check('saved 25,280', nov.saved === 2528000, nov.saved);
  check('needs 3,500 (food + must-have), wants 3,000', nov.need === 350000 && nov.want === 300000, `${nov.need} ${nov.want}`);
  check('20 small cash payments = 1,000', nov.smallCashCount === 20 && nov.smallCashTotal === 100000, nov.smallCashCount);
  check('moved into Thndr 20,000', nov.toThndr === 2000000, nov.toThndr);

  const rv = reviewMonth_(rows, '2026-11', opts);
  const cat = name => rv.categories.filter(c => c.name === name)[0] || {};
  check('Eating out unusual (2,000 vs avg 1,100) and rising', cat('Eating out').unusual && cat('Eating out').avg === 110000 &&
    cat('Eating out').rising, JSON.stringify(cat('Eating out')));
  check('Food not unusual', !cat('Food & groceries').unusual && !cat('Food & groceries').isNew, JSON.stringify(cat('Food & groceries')));
  check('Other is new', cat('Other').isNew, JSON.stringify(cat('Other')));
  check('2 big expenses, biggest 3,000', rv.big.length === 2 && rv.big[0].amount === 300000, rv.big.length);

  const budgets = budgetResults_(rows, '2026-11', [
    { name: 'Eating out', period: 'Monthly', limit: 150000 },
    { name: 'Eating out', period: 'Weekly', limit: 100000 },
    { name: ALL_SPENDING, period: 'Monthly', limit: 1200000 },
  ]);
  check('monthly Eating out 1,500 broken', !budgets[0].kept && budgets[0].spent === 200000, JSON.stringify(budgets[0]));
  check('weekly Eating out: 1 of 5 weeks over', budgets[1].over === 1 && budgets[1].total === 5, JSON.stringify(budgets[1]));
  check('All spending excludes must-have (6,000) → kept', budgets[2].kept && budgets[2].spent === 600000, JSON.stringify(budgets[2]));
  const bill = [row('2026-11-04', E, 900, 'Internet bills', { recurring: true }), row('2026-11-04', E, 200, 'Eating out')];
  const billBudgets = budgetResults_(bill, '2026-11', [
    { name: ALL_SPENDING, period: 'Weekly', limit: 250000 }, { name: ALL_SPENDING, period: 'Monthly', limit: 1200000 }]);
  check('recurring bill: weekly counts only Eating out 200, monthly counts 1,100', billBudgets[0].spent === 20000 &&
    billBudgets[1].spent === 110000, JSON.stringify(billBudgets));
  check('Calc column K "Yes" → recurring', toCalcRow_(['2026-11-04', 'Expense', 900, 'Internet bills', '', '', '', '', 'No',
    'Internet bills', 'Yes']).recurring === true, 'not recurring');

  const card = cardStatementCheck_([{ key: '2026-10-15', amount: 1000000 }, { key: '2026-11-15', amount: 400000 }], 5, rows, '2026-12-02');
  check('card statement 10,000, paid 8,000 → not in full', card && card.statement === '2026-10-15' && card.paid === 800000 &&
    !card.full && card.short === 200000, JSON.stringify(card));

  const nw = netWorthChange_([{ key: '2026-10-31', netWorth: 10000000 }, { key: '2026-11-15', netWorth: 1 },
    { key: '2026-11-30', netWorth: 12000000 }], '2026-11');
  check('net worth change +20,000', nw && nw.change === 2000000 && nw.from === '2026-10-31', JSON.stringify(nw));

  const names = ['notes'];
  for (let i = 0; i < 35; i++) names.push(addDaysKey_('2026-01-01', i));
  const remove = backupsToRemove_(names, 30);
  check('backups: delete the 5 oldest of 35', remove.length === 5 && remove.indexOf('2026-01-01') !== -1 &&
    remove.indexOf('2026-01-06') === -1 && remove.indexOf('notes') === -1, JSON.stringify(remove));

  const ctx = {
    today: '2026-12-02', settings: { goal: 1800000, stretch: 2000000 }, last: rv, now: summarizeMonth_(rows, '2026-12', opts),
    monthlyBudget: 1200000, card: { check: card, usage: 0.1 }, duesLeft: -50000, cashBank: 1000000,
    valu: { remaining: 15720000, monthsLeft: 21, lastDue: '3 Sep 2028', amount: 722000 },
  };
  const tips = coachTips_(ctx);
  const text = tips.map(t => t.en + ' ' + t.ar).join(' ');
  check('most urgent tip first (🔴)', tips[0].level === '🔴', tips[0].level);
  check('card and dues warnings', tips.filter(t => t.level === '🔴').length === 2, tips.map(t => t.level).join(''));
  check('stretch goal praised (🟢)', tips.some(t => t.level === '🟢' && t.en.indexOf('stretch') !== -1), 'missing');
  check('small cash leaks tip', tips.some(t => t.en.indexOf('small cash') !== -1), 'missing');
  check('every tip has English and Arabic, no undefined/NaN', tips.every(t => t.en && t.ar) && !/undefined|NaN/.test(text), text);
  const first = coachTips_(Object.assign({}, ctx, { last: null, card: {}, duesLeft: 0 }));
  check('no full month yet → "first review" note', first.some(t => t.level === 'ℹ️' && t.en.indexOf('first full monthly review') !== -1),
    JSON.stringify(first));

  const failed = results.filter(line => line.charAt(0) === '✗').length;
  console.log(results.join('\n'));
  notify_(failed ? `Coach self-test: ${failed} failed` : 'Coach self-test passed ✓', results.join('\n'));
  return failed;
}

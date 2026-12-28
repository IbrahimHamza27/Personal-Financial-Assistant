/**
 * My Money app — step 1 (Home, Quick add, Limits) and step 2 (Stocks, stock trades, "cash from Thndr" helper).
 * A private web page made by this script. It READS the numbers the sheet already calculates
 * and SAVES entries through the same Google Form, so everything still lands in "Entries" and is counted.
 *
 * Deploy: Deploy > New deployment > Web app; Execute as: "User accessing the web app";
 * Who has access: "Anyone with Google account". Only people the Finance sheet (and form) are shared with can use it.
 * Needs the files Setup (Code), Phase2 and Phase3, plus the HTML file "AppPage" (an HTML file cannot share a name with a script file).
 * The Stocks screen also needs Phase4 (and Phase5 for the advice).
 */

const WEBAPP_TITLE = 'My Money';
const WEBAPP_RECENT_ROWS = 6;
const WEBAPP_MAX_NOTE = 200;
const WEBAPP_MAX_NAME = 60;
const WEBAPP_MAX_AMOUNT = 100000000;
// Home cards in their default order (credit card and Valu at the bottom). Each person's own order is kept per Google account.
const WEBAPP_HOME_CARDS = ['networth', 'warnings', 'spending', 'accounts', 'categories', 'recent', 'card', 'valu'];
const WEBAPP_LAYOUT_PROP = 'MY_MONEY_HOME_ORDER';

// ---------- Page ----------

function doGet() {
  return HtmlService.createHtmlOutputFromFile('AppPage')
    .setTitle(WEBAPP_TITLE)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .addMetaTag('mobile-web-app-capable', 'yes');
}

/** Finance > Open my app: shows the app link (after the first deployment). */
function showAppLink() {
  const url = ScriptApp.getService().getUrl();
  if (!url) {
    notify_('App not published yet', 'In Apps Script click Deploy > New deployment > Web app first (see the User Guide, "My Money app").');
    return;
  }
  const safe = url.replace(/"/g, '&quot;');
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(
    `<p style="font-family:sans-serif">Open this link on your phone and add it to the Home screen:</p>` +
    `<p style="font-family:sans-serif;word-break:break-all"><a href="${safe}" target="_blank">${safe}</a></p>` +
    `<p style="font-family:sans-serif;color:#666">If the link ends with /dev, use the link from Deploy > Manage deployments instead.</p>`)
    .setWidth(460).setHeight(220), 'My Money app');
}

// ---------- Called from the app ----------

/** Everything the three screens show, in one trip. */
function webAppData() {
  const ss = openFinance_();
  const tz = ss.getSpreadsheetTimeZone();
  try {
    webAppFillEmptyDates_(ss, tz);
  } catch (e) {
    console.log('Could not fill empty dates: ' + e.message);
  }
  const today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const data = {
    user: Session.getActiveUser().getEmail() || '',
    today,
    updated: Utilities.formatDate(new Date(), tz, 'HH:mm'),
    sheetUrl: ss.getUrl(),
    accounts: webAppAccounts_(ss),
    limits: [],
    warnings: [],
    mustHave: { week: 0, month: 0 },
    dues: null,
    card: null,
    valu: null,
    thndr: null,
    lists: webAppLists_(ss),
    layout: webAppLayout_(),
    rows: ss.getSheetByName(TAB.ENTRIES).getLastRow(),
  };
  const accounts = ss.getSheetByName(TAB.ACCOUNTS);
  data.netWorth = webAppNumber_(accounts.getRange('B1').getValue());
  data.netWorthWithStocks = false;
  data.cashBank = data.accounts.filter(a => a.kind === 'have' && a.name !== THNDR_ACCOUNT)
    .reduce((sum, a) => sum + webAppPiasters_(a.balance), 0) / 100;

  const portfolio = typeof P4_TAB === 'object' && ss.getSheetByName(P4_TAB.PORTFOLIO);
  if (portfolio) {
    const v = portfolio.getRange(PF.value, 2, PF.netWorth - PF.value + 1, 1).getValues().map(r => r[0]);
    const worth = v[PF.netWorth - PF.value];
    if (typeof worth === 'number') {
      data.netWorth = worth;
      data.netWorthWithStocks = true;
    }
    data.thndr = { stocks: webAppNumber_(v[0]), cash: webAppNumber_(v[PF.cash - PF.value]), total: webAppNumber_(v[PF.total - PF.value]) };
  }

  Object.assign(data, webAppSpending_(ss, tz, today));
  webAppBudgets_(ss, data);
  data.card = webAppCard_(ss, tz);
  data.valu = webAppValu_(ss, tz);
  return data;
}

/** Saves one entry by submitting the form, waits until it reaches "Entries", then returns fresh numbers. */
function webAppSave(entry) {
  const ss = openFinance_();
  const form = webAppForm_(ss);
  const tz = ss.getSpreadsheetTimeZone();
  entry = webAppPrepareEntry_(entry);
  webAppCheckSell_(ss, entry, 0);
  const response = webAppBuildWithRepair_(ss, form, entry, tz).response;
  const entries = ss.getSheetByName(TAB.ENTRIES);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Busy saving another entry. Try again in a few seconds.');
  let arrived = false, before = 0;
  try {
    before = entries.getLastRow();
    response.submit();
    for (let i = 0; i < 20 && !arrived; i++) {
      Utilities.sleep(i < 5 ? 500 : 1000);
      SpreadsheetApp.flush();
      arrived = entries.getLastRow() > before;
    }
  } finally {
    lock.releaseLock();
  }
  const out = { ok: true, pending: !arrived, waitFor: before + 1, amount: Number(entry.amount) };
  if (webAppIsTrade_(entry.type)) {
    // The form trigger also does this; doing it here means the app shows the new shares at once.
    withLock_(() => refreshPortfolio_(ss));
    out.stocks = webAppStocksRead_(ss);
  }
  out.data = webAppData();
  return out;
}

/** Trades: the total is always shares × price ± the fees Thndr charged (in whole piasters), never typed by hand. */
function webAppPrepareEntry_(entry) {
  if (!entry || typeof entry !== 'object') throw new Error('Nothing to save.');
  const clean = Object.assign({}, entry);
  if (webAppIsTrade_(clean.type)) clean.amount = webAppTradeTotal_(clean).amount;
  return clean;
}

/** → { gross, fees, amount } in EGP (text with 2 decimals for amount). Fees are optional (0 if empty). */
function webAppTradeTotal_(entry) {
  const shares = String(entry.shares === undefined || entry.shares === null ? '' : entry.shares).trim();
  if (!/^\d+$/.test(shares) || Number(shares) <= 0) throw new Error('Shares must be a whole number above 0.');
  const price = String(entry.price === undefined || entry.price === null ? '' : entry.price).trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,4})?$/.test(price) || Number(price) <= 0) throw new Error('Enter the price per share, e.g. 87.5');
  const feeText = String(entry.fees === undefined || entry.fees === null ? '' : entry.fees).trim().replace(/,/g, '');
  if (feeText && !/^\d+(\.\d{1,2})?$/.test(feeText)) throw new Error('Fees must be a number like 4.50 (or leave it empty).');
  const gross = Math.round(Number(shares) * Number(price) * 100);
  const fees = Math.round(Number(feeText || 0) * 100);
  const total = entry.side === SIDE.SELL ? gross - fees : gross + fees;
  if (gross <= 0) throw new Error('Shares × price must be more than 0.');
  if (total <= 0) throw new Error('The fees cannot be as big as the sale itself.');
  if (fees > gross * 0.05) throw new Error('The fees look too high (more than 5% of the order). Check them.');
  return { gross: gross / 100, fees: fees / 100, amount: (total / 100).toFixed(2) };
}

/**
 * Checks the entry against the form. If a choice or a stock question is missing (the sheet changed but the form
 * was not updated yet), it repairs the form once and tries again.
 */
function webAppBuildWithRepair_(ss, form, entry, tz, editing) {
  try {
    return webAppBuildResponse_(form, entry, tz, editing);
  } catch (e) {
    if (!e.missingChoice) throw e;
    syncFormLists_(ss, form, true);
    if (webAppIsTrade_(entry.type) && typeof addStockTradeSection_ === 'function') addStockTradeSection_(ss, form);
    return webAppBuildResponse_(form, entry, tz, editing);
  }
}

// ---------- All entries: list, change, delete ----------

/** One month of entries (newest date first) with everything needed to change or delete one. month = 'yyyy-MM' or ''. */
function webAppEntries(month) {
  const ss = openFinance_();
  const tz = ss.getSpreadsheetTimeZone();
  const values = ss.getSheetByName(TAB.ENTRIES).getDataRange().getValues();
  const headers = values.shift().map(h => String(h).trim());
  const all = [];
  const months = {};
  values.forEach((r, i) => {
    const e = webAppEntryFromRow_(headers, r, i + 2, tz);
    if (!e) return;
    months[e.date.slice(0, 7)] = true;
    all.push(e);
  });
  const list = Object.keys(months).sort().reverse();
  const thisMonth = Utilities.formatDate(new Date(), tz, 'yyyy-MM');
  const pick = /^\d{4}-\d{2}$/.test(String(month || '')) ? String(month) : (months[thisMonth] || !list.length ? thisMonth : list[0]);
  if (list.indexOf(pick) === -1) list.unshift(pick);
  const monthText = m => Utilities.formatDate(new Date(m + '-15T12:00:00Z'), tz, 'MMMM yyyy');
  return {
    month: pick, monthText: monthText(pick),
    months: list.sort().reverse().map(m => ({ key: m, text: monthText(m) })),
    entries: all.filter(e => e.date.slice(0, 7) === pick)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.row - a.row)),
  };
}

/** Changes one entry (same checks as a new entry). change = { row, stamp, month, entry }. */
function webAppEditEntry(change) {
  const ss = openFinance_();
  const tz = ss.getSpreadsheetTimeZone();
  const sheet = ss.getSheetByName(TAB.ENTRIES);
  if (!change || typeof change !== 'object') throw new Error('Nothing to change.');
  const entry = webAppPrepareEntry_(change.entry);
  if (!String(entry.date || '').trim()) throw new Error('Choose the date.');
  const old = webAppCheckRow_(sheet, change.row, change.stamp);
  const oldEntry = webAppEntryFromRow_(old.headers, old.values, old.row, tz) || {};
  let allowance = 0;
  if (webAppIsTrade_(oldEntry.type) && oldEntry.stock === String(entry.stock || '').trim().toUpperCase()) {
    allowance = oldEntry.side === SIDE.SELL ? Number(oldEntry.shares) : -Number(oldEntry.shares);
  }
  webAppCheckSell_(ss, entry, allowance);
  const answers = webAppBuildWithRepair_(ss, webAppForm_(ss), entry, tz, true).answers;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Busy saving another entry. Try again in a few seconds.');
  try {
    const now = webAppCheckRow_(sheet, change.row, change.stamp);
    const managed = webAppAnswerTitles_();
    const numbers = [Q.AMOUNT].concat(typeof P4Q === 'object' ? [P4Q.SHARES, P4Q.PRICE] : []);
    const next = now.values.map((v, c) => {
      const title = now.headers[c];
      if (c === 0 || managed.indexOf(title) === -1) return v;
      const value = answers[title];
      if (value === undefined || value === '') return '';
      if (numbers.indexOf(title) !== -1) return Number(value);
      if (typeof value === 'string' && /^[=+\-@]/.test(value)) return "'" + value; // Stored as text, never as a formula.
      return value;
    });
    sheet.getRange(now.row, 1, 1, next.length).setValues([next]);
    webAppLog_(ss, 'Changed', now.headers, now.values, next);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  if ((webAppIsTrade_(oldEntry.type) || webAppIsTrade_(entry.type)) && typeof refreshPortfolio_ === 'function') withLock_(() => refreshPortfolio_(ss));
  return { ok: true, data: webAppData(), list: webAppEntries(change.month || String(entry.date).slice(0, 7)) };
}

/** Deletes one entry; a copy is kept on the hidden "Deleted & changed entries" tab. change = { row, stamp, month }. */
function webAppDeleteEntry(change) {
  const ss = openFinance_();
  const sheet = ss.getSheetByName(TAB.ENTRIES);
  if (!change || typeof change !== 'object') throw new Error('Nothing to delete.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Busy saving another entry. Try again in a few seconds.');
  let wasTrade = false;
  try {
    const old = webAppCheckRow_(sheet, change.row, change.stamp);
    wasTrade = webAppIsTrade_(String(old.values[old.headers.indexOf(Q.TYPE)] || '').trim());
    webAppLog_(ss, 'Deleted', old.headers, old.values, null);
    sheet.deleteRow(old.row);
    // The daily report remembers the last trade row it described; rows below the deleted one move up by 1.
    if (typeof LAST_TRADE_PROP === 'string') {
      const props = PropertiesService.getScriptProperties();
      const last = Number(props.getProperty(LAST_TRADE_PROP));
      if (last && old.row <= last) props.setProperty(LAST_TRADE_PROP, String(last - 1));
    }
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  if (wasTrade && typeof refreshPortfolio_ === 'function') withLock_(() => refreshPortfolio_(ss));
  return { ok: true, data: webAppData(), list: webAppEntries(change.month) };
}

/** The row must still be the same entry (same timestamp) — rows move when something above them is deleted. */
function webAppCheckRow_(sheet, row, stamp) {
  const r = Number(row);
  if (!(r >= 2) || Math.floor(r) !== r || r > sheet.getLastRow()) throw new Error('This entry is no longer in the sheet. Reload the list.');
  const width = sheet.getLastColumn();
  const values = sheet.getRange(r, 1, 1, width).getValues()[0];
  if (!(values[0] instanceof Date) || values[0].getTime() !== Number(stamp)) {
    throw new Error('This entry moved or changed in the sheet. Reload the list and try again.');
  }
  return { row: r, values, headers: sheet.getRange(1, 1, 1, width).getValues()[0].map(h => String(h).trim()) };
}

/** The answer columns the app may write (everything else in the row is left untouched). */
function webAppAnswerTitles_() {
  const titles = Object.keys(Q).map(k => Q[k]).concat([MUST_HAVE_QUESTION]);
  if (typeof P4Q === 'object') Object.keys(P4Q).forEach(k => titles.push(P4Q[k]));
  return titles;
}

/** One Entries row → what the app shows and edits, or null for an empty row. */
function webAppEntryFromRow_(headers, r, row, tz) {
  if (!(r[0] instanceof Date)) return null;
  const get = title => (headers.indexOf(title) === -1 ? '' : r[headers.indexOf(title)]);
  const text = title => String(get(title) === null ? '' : get(title)).trim();
  const type = text(Q.TYPE);
  if (!type) return null;
  const dated = get(Q.DATE);
  const date = Utilities.formatDate(dated instanceof Date ? dated : r[0], tz, 'yyyy-MM-dd');
  const e = {
    row, stamp: r[0].getTime(), date, dateText: Utilities.formatDate(dated instanceof Date ? dated : r[0], tz, 'EEE d MMM'),
    type, amount: webAppNumber_(Number(get(Q.AMOUNT))), note: text(Q.NOTE),
  };
  if (type === TYPE.EXPENSE) {
    Object.assign(e, { category: text(Q.CATEGORY), paidWith: text(Q.PAID_WITH), mustHave: text(MUST_HAVE_QUESTION) === MUST_HAVE_YES });
    e.detail = [e.category, e.paidWith, e.mustHave ? 'must-have' : ''].filter(Boolean).join(' · ');
  } else if (type === TYPE.INCOME) {
    Object.assign(e, { source: text(Q.SOURCE), into: text(Q.INCOME_INTO) });
    e.detail = `${e.source} → ${e.into}`;
  } else if (type === TYPE.TRANSFER) {
    Object.assign(e, { from: text(Q.FROM), to: text(Q.TO) });
    e.detail = `${e.from} → ${e.to}`;
  } else if (type === TYPE.LOAN) {
    Object.assign(e, { into: text(Q.LOAN_INTO), lender: text(Q.LENDER) });
    e.detail = `From ${e.lender} → ${e.into}`;
  } else if (webAppIsTrade_(type)) {
    const t = tradeFromAnswers_(get, r[0], row);
    if (t.problem) {
      e.detail = t.problem;
    } else {
      Object.assign(e, { side: t.side, stock: t.code, shares: t.shares, price: t.price, fees: Math.max(0, t.fees) });
      e.detail = `${t.side} ${t.shares} ${t.code} at ${t.price}`;
    }
  } else {
    e.detail = '';
  }
  return e;
}

const WEBAPP_LOG_TAB = 'Deleted & changed entries';

/** Keeps a readable copy of every deleted or changed entry (hidden tab), so a mistake can always be undone by hand. */
function webAppLog_(ss, action, headers, before, after) {
  const tz = ss.getSpreadsheetTimeZone();
  let log = ss.getSheetByName(WEBAPP_LOG_TAB);
  if (!log) {
    log = ss.insertSheet(WEBAPP_LOG_TAB);
    log.getRange(1, 1, 1, 5).setValues([['When', 'Who', 'What', 'Entry before', 'Entry after']]).setFontWeight('bold');
    log.setFrozenRows(1);
    log.setColumnWidths(4, 2, 420);
    log.hideSheet();
  }
  const describe = values => headers.map((h, c) => [h, values[c]])
    .filter(p => p[0] && p[1] !== '' && p[1] !== null && p[1] !== undefined)
    .map(p => `${p[0]}: ${p[1] instanceof Date ? Utilities.formatDate(p[1], tz, 'yyyy-MM-dd HH:mm') : p[1]}`).join(' | ');
  log.appendRow([new Date(), Session.getActiveUser().getEmail() || '', action, describe(before), after ? describe(after) : '']);
}

/** Saves the order of the Home cards for the Google account using the app. */
function webAppSaveLayout(order) {
  const clean = webAppCleanLayout_(order);
  PropertiesService.getUserProperties().setProperty(WEBAPP_LAYOUT_PROP, JSON.stringify(clean));
  return clean;
}

/**
 * Everything the Stocks screen shows: Portfolio tab numbers plus the advice from the Analysis tab.
 * Recalculates the portfolio from Entries first, so trades logged in the Google Form or the sheet show at once.
 */
function webAppStocks() {
  const ss = openFinance_();
  if (typeof P4_TAB === 'object' && ss.getSheetByName(P4_TAB.PORTFOLIO)) withLock_(() => refreshPortfolio_(ss));
  return webAppStocksRead_(ss);
}

/** "🔄 Update prices now": live prices during the trading day, then the newest closing prices, the portfolio and the analysis (up to ~4 minutes). */
function webAppUpdatePrices() {
  const ss = openFinance_();
  if (typeof runPriceUpdate_ !== 'function' || !ss.getSheetByName(P4_TAB.PORTFOLIO)) throw new Error('Install Phase 4 first.');
  let liveMessage = '';
  if (typeof liveRefreshIfOpen_ === 'function') {
    try {
      liveMessage = liveRefreshIfOpen_(ss);
    } catch (e) {
      liveMessage = 'Live prices failed: ' + e.message;
    }
  }
  const result = runPriceUpdate_(ss, true);
  const out = webAppStocksRead_(ss);
  out.updateMessage = [liveMessage, webAppEnglish_(result && result.message)].filter(String).join(' · ') || 'Prices checked.';
  return out;
}

/** Newest automatic price per stock (Stocks tab): { CODE: { price, key } }. */
function webAppStockPrices_(ss) {
  const out = {};
  const sheet = typeof P4_TAB === 'object' ? ss.getSheetByName(P4_TAB.STOCKS) : null;
  if (!sheet) return out;
  sheet.getRange(STOCK_FIRST_ROW, 1, STOCK_LAST_ROW - STOCK_FIRST_ROW + 1, SC.priceDate).getValues().forEach(r => {
    const code = String(r[0]).trim().toUpperCase();
    if (!code || out[code]) return;
    const close = webAppNumber_(r[SC.close - 1]);
    const manual = webAppNumber_(r[SC.manual - 1]);
    const date = r[SC.priceDate - 1];
    out[code] = { price: close || manual, key: close && date instanceof Date ? dayKey_(date) : '', manual: !close && manual > 0 };
  });
  return out;
}

/** Are the prices from the latest trading day? → { latest, latestText, stale: [codes], oldest, oldestText } */
function webAppPriceFreshness_(ss, codes) {
  const tz = ss.getSpreadsheetTimeZone();
  const now = new Date();
  const latest = latestTradingDay_(dayKey_(now), Number(Utilities.formatDate(now, CAIRO, 'H')), readHolidays_(ss));
  const prices = webAppStockPrices_(ss);
  const live = typeof liveQuotes_ === 'function' ? liveQuotes_(dayKey_(now)) : {};
  const text = key => (key ? Utilities.formatDate(new Date(key + 'T12:00:00Z'), tz, 'EEE d MMM') : '');
  const stale = [];
  let oldest = '';
  codes.forEach(code => {
    const p = prices[code];
    let key = p ? p.key : '';
    if (live[code] && live[code].key > key) key = live[code].key;
    if (!key || key < latest) stale.push(code);
    if (key && (!oldest || key < oldest)) oldest = key;
  });
  return { latest, latestText: text(latest), stale, oldest, oldestText: text(oldest) };
}

function webAppStocksRead_(ss) {
  const tz = ss.getSpreadsheetTimeZone();
  const pf = typeof P4_TAB === 'object' ? ss.getSheetByName(P4_TAB.PORTFOLIO) : null;
  if (!pf) return { ready: false };
  const top = pf.getRange(1, 1, PF.start, 3).getValues();
  const at = (row, col) => top[row - 1][col - 1];
  const n = webAppNumber_;
  const orNull = v => (typeof v === 'number' && isFinite(v) ? v : null);
  const result = {
    ready: true,
    status: webAppEnglish_(at(2, 1)),
    calcTime: webAppEnglish_(at(3, 1)),
    summary: {
      value: n(at(PF.value, 2)), cash: n(at(PF.cash, 2)), total: n(at(PF.total, 2)), cost: n(at(PF.cost, 2)),
      unrealized: n(at(PF.unrealized, 2)), unrealizedPct: orNull(at(PF.unrealized, 3)), realized: n(at(PF.realized, 2)),
      today: n(at(PF.today, 2)), todayPct: orNull(at(PF.today, 3)), retMine: orNull(at(PF.ret, 2)), retIndex: orNull(at(PF.ret, 3)),
      invest: n(at(PF.invest, 2)),
    },
    problems: webAppEnglish_(pf.getRange(PF.problems, 1).getValue()),
    holdings: webAppHoldings_(pf, tz),
    analysis: null,
  };

  const an = typeof P5_TAB === 'object' ? ss.getSheetByName(P5_TAB.ANALYSIS) : null;
  if (an) {
    const rows = an.getRange(1, 1, AN.review, 3).getValues();
    const text = row => webAppEnglish_(rows[row - 1][0]);
    const level = v => (typeof v === 'number' && v > 0 ? Math.round(v * 100) / 100 : null);
    const advice = {};
    for (let r = AN.holdFirst; r <= AN.holdLast; r++) {
      const line = text(r);
      if (!line) continue;
      const code = line.split(NAME_SEP)[0].split(':')[0].trim();
      advice[code] = { text: line.slice(line.indexOf(': ') + 2), stop: level(rows[r - 1][1]), target: level(rows[r - 1][2]) };
    }
    result.holdings.forEach(h => { h.advice = advice[h.code] || null; });
    const ideas = [];
    for (let r = AN.ideaFirst; r <= AN.ideaLast; r++) {
      if (text(r)) ideas.push({ text: text(r), stop: level(rows[r - 1][1]), target: level(rows[r - 1][2]) });
    }
    result.analysis = {
      status: text(2), disclaimer: webAppEnglish_(an.getRange(AN.disclaimerEn).getValue()) || webAppEnglish_(DISCLAIMER.en),
      market: text(AN.market), ideas, alerts: text(AN.alerts), tip: text(AN.review),
    };
  }
  const fresh = webAppPriceFreshness_(ss, result.holdings.map(h => h.code));
  result.prices = fresh;
  result.holdings.forEach(h => { h.stale = fresh.stale.indexOf(h.code) !== -1; });
  result.scan = null;
  if (typeof techReadScanner_ === 'function') {
    try {
      result.scan = techReadScanner_(ss);
      const byCode = {};
      result.scan.rows.forEach(r => { byCode[r.code] = r; });
      result.holdings.forEach(h => { h.tech = byCode[h.code] || null; });
    } catch (e) {
      result.scan = null;
    }
  }
  result.live = null;
  if (typeof liveInfo_ === 'function') {
    try {
      result.live = liveInfo_(ss);
    } catch (e) {
      result.live = null;
    }
  }
  result.names = [];
  if (typeof taStockNames_ === 'function') {
    try {
      const names = taStockNames_(ss);
      result.names = Object.keys(names).sort().map(code => ({ code, name: names[code] }));
    } catch (e) {
      result.names = [];
    }
  }
  return result;
}

/** "🔍 Scan now" on the Stocks screen: the technical analyst on fresh prices (Phase 10). */
function webAppScanNow() {
  if (typeof techScanAuto_ !== 'function') throw new Error('Install Phase 10 first.');
  const ss = openFinance_();
  const advice = techScanAuto_(ss);
  const out = webAppStocksRead_(ss);
  const T = advice && advice.tech;
  out.updateMessage = T ? `Scan done: ${T.list.filter(A => A.enough).length} stocks graded.` : 'Scan could not finish — try again in a minute.';
  return out;
}

/** One stock's chart, checklists, plan and "What should I do?" for the app's detail screen. */
function webAppStockDetail(code) {
  if (typeof techAnalyseOne_ !== 'function') throw new Error('Install Phase 10 first.');
  const detail = techAnalyseOne_(openFinance_(), String(code || '').trim().toUpperCase());
  if (detail.choices) throw new Error(`Several stocks match ${code}: ${detail.choices.map(c => c.code).join(', ')}.`);
  return detail;
}

/** "🔎 Analyse a stock": a code or part of a name → the full analysis, or a short list to pick from. */
function webAppAnalyseStock(query) {
  if (typeof techAnalyseOne_ !== 'function') throw new Error('Install Phase 10 first.');
  const q = String(query || '').trim() ? webAppCleanName_(query, true) : '';
  if (!q) throw new Error('Type a stock code (for example SCEM) or part of its name.');
  return techAnalyseOne_(openFinance_(), q);
}

/** "✔️ Check my prices": the saved closing prices of your stocks (plus one more code) next to a second source. */
function webAppPriceCheck(extraCode) {
  if (typeof priceCheck_ !== 'function') throw new Error('Install the new Phase 4 first.');
  const ss = openFinance_();
  const pf = ss.getSheetByName(P4_TAB.PORTFOLIO);
  const codes = pf ? webAppHoldings_(pf, ss.getSpreadsheetTimeZone()).map(h => h.code) : [];
  const extra = String(extraCode || '').trim().toUpperCase();
  if (extra && /^[A-Z0-9]{2,8}$/.test(extra) && codes.indexOf(extra) === -1) codes.unshift(extra);
  const out = priceCheck_(ss, codes);
  out.callsLeft = Math.max(0, PRICE_PROVIDERS.eodhd.dailyCallLimit - callsUsedToday_());
  out.reserve = PRICE_CHECK_RESERVE;
  return out;
}

/** Same check with EODHD for one stock and one day (uses 1 of the 20 free calls). */
function webAppPriceCheckEodhd(ask) {
  const code = String((ask && ask.code) || '').trim().toUpperCase();
  const date = String((ask && ask.date) || '').trim();
  if (!/^[A-Z0-9]{2,8}$/.test(code) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Unknown stock or date.');
  const bar = priceCheckEodhd_(code, date);
  return bar ? { code, date, close: bar.close } : { code, date, close: null };
}

/** "Correct this price": you type the official close; the portfolio is recalculated at once. */
function webAppFixPrice(fix) {
  const ss = openFinance_();
  if (typeof fixPrice_ !== 'function') throw new Error('Install the new Phase 4 first.');
  const code = String((fix && fix.code) || '').trim().toUpperCase();
  const price = Number(String((fix && fix.price) || '').trim().replace(/,/g, ''));
  const done = withLock_(() => {
    const r = fixPrice_(ss, code, fix && fix.date, price);
    refreshPortfolio_(ss);
    return r;
  });
  const out = webAppStocksRead_(ss);
  out.updateMessage = done.added ? `Added ${code}'s official close for ${fix.date}.` :
    Math.abs(done.before - price) < 0.0005 ? `${code} on ${fix.date}: ${price} confirmed as the official close (marked "${PRICE_FIXED_BY_YOU}").` :
      `${code} on ${fix.date}: ${done.before} → ${price} (marked "${PRICE_FIXED_BY_YOU}"). Values are recalculated; the analysis uses it from the next scan.`;
  return out;
}

/** "I need X EGP from Thndr": Thndr cash first, then the weakest stocks (same rule as the Portfolio tab). */
function webAppWithdrawPlan(amount) {
  const need = webAppAmount_(amount);
  const ss = openFinance_();
  const pf = typeof P4_TAB === 'object' ? ss.getSheetByName(P4_TAB.PORTFOLIO) : null;
  if (!pf) throw new Error('The Portfolio tab is missing. Install Phase 4 first.');
  withLock_(() => refreshPortfolio_(ss));
  const cash = webAppNumber_(pf.getRange(PF.cash, 2).getValue());
  const held = webAppHoldings_(pf, ss.getSpreadsheetTimeZone()).map(h => ({ code: h.code, shares: h.shares, price: h.price }));
  if (typeof latestScores_ === 'function') {
    const scores = latestScores_(readPrices_(ss), held.map(h => h.code));
    held.forEach(h => {
      if (typeof scores[h.code] === 'number') h.score = scores[h.code];
    });
  }
  const plan = Object.assign({ need, cash }, planWithdrawalSteps_(need, cash, held));
  const fresh = webAppPriceFreshness_(ss, plan.sells.map(s => s.code));
  plan.stale = fresh.stale;
  if (fresh.stale.length) {
    plan.notes.unshift(`⚠️ The prices of ${fresh.stale.join(', ')} are older than the latest trading day (${fresh.latestText}). ` +
      'Tap "🔄 Update prices now" first, or check the live price in Thndr before you sell.');
  }
  return plan;
}

/** Everything the Plan screen shows: next pound, emergency fund, goals, mix, bills and the coach (read only). */
function webAppPlan() {
  const ss = openFinance_();
  const out = { ready: false, tips: [], coach: null };
  const e = webAppEnglish_;
  const p = x => (typeof x === 'number' ? x / 100 : null);
  if (typeof planData_ === 'function' && ss.getSheetByName(P8_TAB.PLAN)) {
    try {
      const plan = planData_(ss);
      const lines = summaryLines_(plan);
      Object.assign(out, {
        ready: true,
        estimated: !!plan.history.estimated,
        months: plan.history.months,
        free: p(plan.free),
        monthly: p(plan.monthly),
        next: plan.next.map(s => ({ amount: p(s.amount), text: e(stepTexts_(s, plan).en) })),
        ef: { have: p(plan.ef.have), target: p(plan.ef.target), months: Math.round(plan.ef.months * 10) / 10, goalMonths: plan.settings.efMonths },
        goals: plan.goals.map(g => ({
          name: e(g.name), saved: p(g.saved), from: p(g.from), upTo: p(g.upTo), by: g.byKey ? niceKey_(g.byKey) : '',
          monthsLeft: g.monthsLeft, needed: p(g.needed), projected: p(g.projected), done: g.done, onTrack: g.onTrack,
        })),
        goalLine: e(lines.goalEn),
        mix: plan.drift.map(x => ({ name: BUCKET[x.key].en, share: x.share, target: x.target, off: x.off, under: x.diff < 0 })),
        mixLine: e(lines.mix),
        subs: {
          perMonth: p(plan.subs.perMonth),
          list: plan.subs.list.map(s => ({ name: e(s.name), amount: p(s.amount), every: s.every, keep: s.keep, next: s.nextKey ? niceKey_(s.nextKey) : '' })),
        },
        infl: e(lines.infl),
        proj: e(lines.proj),
        tips: planTips_(plan).map(t => ({ level: t.level, text: e(t.en) })),
        payHow: Object.keys(PAY_HOW).map(k => PAY_HOW[k]),
        kinds: [NEED, WANT],
      });
    } catch (err) {
      out.problem = 'My plan could not be read: ' + err.message;
    }
  }
  if (typeof coachData_ === 'function' && ss.getSheetByName(P6_TAB.COACH)) {
    try {
      const c = coachData_(ss); // Its tips already include the plan tips.
      out.tips = c.tips.map(t => ({ level: t.level, text: e(t.en) }));
      const r = c.reviewed;
      out.coach = {
        thisMonth: e(monthLine_(c.now, c.settings, false, true)),
        lastMonth: c.last ? e(monthLine_(c.last.cur, c.settings, false, false)) : '',
        goal: p(c.settings.goal),
        reviewMonth: monthLabel_(c.reviewMonth),
        unusual: r.flagged.map(x => ({ name: e(x.name), amount: p(x.amount), avg: p(x.avg), isNew: x.isNew })),
        big: r.big.map(x => ({ date: niceKey_(x.key), name: e(x.category || x.main || ''), amount: p(x.amount) })),
      };
    } catch (err) {
      out.problem = (out.problem ? out.problem + ' ' : '') + 'The coach could not be read: ' + err.message;
    }
  }
  return out;
}

/** "Can I afford it?" for a price typed in the app. Nothing is written to the sheet. */
function webAppAfford(ask) {
  if (typeof affordCheck_ !== 'function') throw new Error('The My plan tab is not set up yet (Phase 8).');
  const ss = openFinance_();
  if (!ss.getSheetByName(P8_TAB.PLAN)) throw new Error('The My plan tab is not set up yet (Phase 8).');
  const price = webAppPiasters_(webAppAmount_(ask && ask.price));
  const how = String(ask.how || PAY_HOW.NOW);
  if (Object.keys(PAY_HOW).map(k => PAY_HOW[k]).indexOf(how) === -1) throw new Error('Choose how you would pay.');
  const kind = ask.kind === NEED ? NEED : WANT;
  const months = Math.max(0, Math.round(Number(ask.months) || 0));
  const d = planData_(ss);
  const r = affordCheck_({ price, how, months, kind }, { free: d.free, efHave: d.ef.have, monthly: d.monthly, card: d.card, top: d.top });
  return { level: r.level, lines: r.en.map(t => webAppEnglish_(t)) };
}

/** Adds, changes or removes one limit on the Budgets tab. */
function webAppSaveLimit(change) {
  const ss = openFinance_();
  const sheet = ss.getSheetByName(P3_TAB.BUDGETS);
  if (!sheet) throw new Error('The Budgets tab is missing. Run setupPhase3 first.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Busy. Try again in a few seconds.');
  try {
    let row = Number(change && change.row) || 0;
    if (row && (row < BUDGET_FIRST_ROW || row > BUDGET_LAST_ROW)) throw new Error('Unknown limit row.');
    if (change.remove) {
      if (!row) throw new Error('Unknown limit row.');
      sheet.getRange(row, 1, 1, 3).clearContent();
      return { ok: true, data: webAppData() };
    }
    const name = webAppCleanName_(change.name, true);
    if (['Weekly', 'Monthly'].indexOf(change.period) === -1) throw new Error('Choose Weekly or Monthly.');
    const limit = webAppAmount_(change.limit);
    if (!row) {
      const names = sheet.getRange(BUDGET_FIRST_ROW, 1, BUDGET_LAST_ROW - BUDGET_FIRST_ROW + 1, 2).getValues();
      const clash = names.findIndex(r => String(r[0]).trim().toLowerCase() === name.toLowerCase() && r[1] === change.period);
      if (clash !== -1) throw new Error(`"${name}" already has a ${change.period.toLowerCase()} limit. Change that one instead.`);
      const free = names.findIndex(r => String(r[0]).trim() === '');
      if (free === -1) throw new Error('All 10 limit rows are used. Remove one first.');
      row = BUDGET_FIRST_ROW + free;
    }
    sheet.getRange(row, 1, 1, 3).setValues([[name, change.period, limit]]);
    if (addMissingOptions_(ss)) syncFormLists_(ss, webAppForm_(ss), true);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, data: webAppData() };
}

/** Adds a new category, or a usual item under a category (e.g. Eating out › Company restaurant). */
function webAppAddOption(option) {
  const ss = openFinance_();
  const lists = ss.getSheetByName(TAB.LISTS);
  const name = webAppCleanName_(option && option.name, false);
  const categories = readColumn_(lists, 1);
  const has = (list, value) => list.some(v => v.toLowerCase() === value.toLowerCase());
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Busy. Try again in a few seconds.');
  try {
    if (option.kind === 'category') {
      if (has(categories, name)) throw new Error(`"${name}" is already a category.`);
      appendToColumn_(lists, 1, [[name]]);
    } else if (option.kind === 'item') {
      const category = categories.find(c => c.toLowerCase() === String(option.category || '').trim().toLowerCase());
      if (!category) throw new Error('Choose the category this item belongs to.');
      if (readUsualItems_(ss).some(u => u.name.toLowerCase() === name.toLowerCase() && u.category.toLowerCase() === category.toLowerCase())) {
        throw new Error(`"${name}" already exists under ${category}.`);
      }
      const amount = String(option.amount || '').trim() === '' ? '' : webAppAmount_(option.amount);
      const payWith = String(option.payWith || '').trim();
      if (payWith && !has(readColumn_(lists, 3), payWith)) throw new Error('Unknown payment method.');
      appendToColumn_(lists, USUAL.item, [[name, category, amount, payWith]]);
    } else {
      throw new Error('Unknown option type.');
    }
    syncFormLists_(ss, webAppForm_(ss), true);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, data: webAppData() };
}

// ---------- Reading ----------

function webAppAccounts_(ss) {
  const sheet = ss.getSheetByName(TAB.ACCOUNTS);
  const last = sheet.getLastRow();
  if (last < ACCOUNTS_FIRST_ROW) return [];
  return sheet.getRange(ACCOUNTS_FIRST_ROW, 1, last - ACCOUNTS_FIRST_ROW + 1, 6).getValues()
    .filter(r => String(r[0]).trim() !== '')
    .map(r => ({ name: String(r[0]).trim(), kind: r[1] === KIND.OWE ? 'owe' : 'have', balance: webAppNumber_(r[5]) }));
}

function webAppLists_(ss) {
  const lists = ss.getSheetByName(TAB.LISTS);
  const accounts = readAccounts_(ss);
  const budgets = ss.getSheetByName(P3_TAB.BUDGETS);
  let limitOptions = [];
  if (budgets) {
    limitOptions = budgets.getRange(BUDGET_FIRST_ROW, BUDGET_OPTIONS_COL, 300, 1).getValues()
      .map(r => String(r[0]).trim()).filter((v, i, all) => v !== '' && all.indexOf(v) === i);
  }
  const entries = ss.getSheetByName(TAB.ENTRIES);
  const hasStocks = typeof P4_TAB === 'object' && !!ss.getSheetByName(P4_TAB.STOCKS);
  const prices = hasStocks ? webAppStockPrices_(ss) : {};
  const pf = hasStocks ? ss.getSheetByName(P4_TAB.PORTFOLIO) : null;
  const held = {};
  if (pf) webAppHoldings_(pf, ss.getSpreadsheetTimeZone()).forEach(h => { held[h.code] = h.shares; });
  return {
    categories: categoryChoices_(ss),
    mainCategories: readColumn_(lists, 1),
    usual: readUsualItems_(ss).map(u => ({ name: u.name, category: u.category, amount: u.amount, payWith: u.payWith })),
    sources: readColumn_(lists, 2),
    payWith: readColumn_(lists, 3),
    accountsAll: accounts.map(a => a.name),
    accountsHave: accounts.filter(a => a.kind === KIND.HAVE).map(a => a.name),
    limitOptions,
    itemSep: ITEM_SEP,
    hasMustHave: !!entries && entryHeaders_(entries).indexOf(MUST_HAVE_QUESTION) !== -1,
    hasStockTrade: typeof P4Q === 'object' && !!entries && entryHeaders_(entries).indexOf(P4Q.SIDE) !== -1,
    stocks: hasStocks ? readStocks_(ss).map(s => ({ code: s.code, name: s.en, price: prices[s.code] ? prices[s.code].price : 0,
      held: held[s.code] || 0 })) : [],
  };
}

/** Stocks you hold now, from the Portfolio tab (biggest first). */
function webAppHoldings_(pf, tz) {
  const n = webAppNumber_;
  return pf.getRange(PF.posFirst, 1, PF.posLast - PF.posFirst + 1, POSITION_HEADERS.length).getValues()
    .filter(r => String(r[0]).trim() !== '' && n(r[3]) > 0)
    .map(r => ({
      code: String(r[0]).trim(), name: webAppEnglish_(r[1]), shares: n(r[3]), avg: n(r[4]), cost: n(r[5]), price: n(r[6]),
      value: n(r[7]), pl: n(r[8]), plPct: typeof r[9] === 'number' ? r[9] : null, weight: n(r[10]),
      dayPct: typeof r[11] === 'number' ? r[11] : null, dayChange: n(r[12]),
      priceDate: r[14] instanceof Date ? Utilities.formatDate(r[14], tz, 'EEE d MMM') : String(r[14] || ''),
    }));
}

function webAppLayout_() {
  let saved = null;
  try {
    saved = JSON.parse(PropertiesService.getUserProperties().getProperty(WEBAPP_LAYOUT_PROP) || 'null');
  } catch (e) {
    saved = null;
  }
  return webAppCleanLayout_(saved);
}

/** Known card names only, each once; any card missing from the saved order is added at the end. */
function webAppCleanLayout_(order) {
  const list = Array.isArray(order) ? order.map(String).filter((id, i, all) =>
    WEBAPP_HOME_CARDS.indexOf(id) !== -1 && all.indexOf(id) === i) : [];
  return list.concat(WEBAPP_HOME_CARDS.filter(id => list.indexOf(id) === -1));
}

/** Spending totals, spending by category, and the latest entries, from the hidden Calc tab. */
function webAppSpending_(ss, tz, today) {
  const calc = ss.getSheetByName(P2_TAB.CALC);
  const entries = ss.getSheetByName(TAB.ENTRIES);
  const result = { spend: { week: 0, month: 0, lastMonth: 0, incomeMonth: 0 }, byCategory: [], recent: [] };
  const rows = Math.max(0, entries.getLastRow() - 1);
  if (!calc || rows === 0) return result;
  const width = Math.min(calc.getLastColumn(), 11);
  const values = calc.getRange(2, 1, rows, width).getValues();

  const t = today.split('-').map(Number);
  const key = d => Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd');
  const now = new Date(Date.UTC(t[0], t[1] - 1, t[2]));
  const weekStart = key(new Date(now.getTime() - now.getUTCDay() * 86400000));
  const monthStart = key(new Date(Date.UTC(t[0], t[1] - 1, 1)));
  const lastMonthStart = key(new Date(Date.UTC(t[0], t[1] - 2, 1)));

  const sums = { week: 0, month: 0, lastMonth: 0, incomeMonth: 0 };
  const byCategory = {};
  values.forEach(r => {
    if (!(r[0] instanceof Date) || r[1] === '') return;
    const day = Utilities.formatDate(r[0], tz, 'yyyy-MM-dd');
    const p = webAppPiasters_(r[2]);
    if (r[1] === TYPE.EXPENSE) {
      if (day >= weekStart && day <= today) sums.week += p;
      if (day >= monthStart && day <= today) {
        sums.month += p;
        const main = String((width >= 10 && r[9]) || r[3] || 'Other');
        byCategory[main] = (byCategory[main] || 0) + p;
      }
      if (day >= lastMonthStart && day < monthStart) sums.lastMonth += p;
    } else if (r[1] === TYPE.INCOME && day >= monthStart && day <= today) {
      sums.incomeMonth += p;
    }
  });
  Object.keys(sums).forEach(k => { result.spend[k] = sums[k] / 100; });
  result.byCategory = Object.keys(byCategory).map(name => ({ name, amount: byCategory[name] / 100 }))
    .sort((a, b) => b.amount - a.amount);

  // Newest DATE first (the date you chose, not when you typed it); same day → the one logged later first.
  const dated = [];
  values.forEach((r, i) => {
    if (r[1] !== '' && r[0] instanceof Date) dated.push({ i, day: Utilities.formatDate(r[0], tz, 'yyyy-MM-dd') });
  });
  dated.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : b.i - a.i));
  dated.slice(0, WEBAPP_RECENT_ROWS).forEach(({ i, day }) => {
    const r = values[i];
    result.recent.push({
      row: i + 2, month: day.slice(0, 7), date: Utilities.formatDate(r[0], tz, 'EEE d MMM'), type: String(r[1]),
      amount: webAppNumber_(r[2]), detail: webAppCalcDetail_(r),
    });
  });
  return result;
}

/** One line describing a Calc row (type-specific). */
function webAppCalcDetail_(r) {
  if (r[1] === TYPE.EXPENSE) return [r[3], r[4]].filter(String).join(' · ');
  if (r[1] === TYPE.INCOME) return String(r[7] || '');
  if (r[1] === TYPE.TRANSFER) return `${r[5]} → ${r[6]}`;
  if (r[1] === TYPE.LOAN) return 'Loan (debt)';
  return 'Thndr shares — not spending or income';
}

function webAppBudgets_(ss, data) {
  const sheet = ss.getSheetByName(P3_TAB.BUDGETS);
  if (!sheet) return;
  const count = BUDGET_LAST_ROW - BUDGET_FIRST_ROW + 1;
  sheet.getRange(BUDGET_FIRST_ROW, 1, count, 12).getValues().forEach((r, i) => {
    if (String(r[0]).trim() === '') return;
    data.limits.push({
      row: BUDGET_FIRST_ROW + i, name: String(r[0]).trim(), period: String(r[1]), limit: webAppNumber_(r[2]),
      spent: webAppNumber_(r[3]), left: r[4] === '' ? null : webAppNumber_(r[4]),
      used: r[5] === '' ? null : webAppNumber_(r[5]), level: String(r[6]),
      daysLeft: r[10] === '' ? null : webAppNumber_(r[10]), perDay: r[11] === '' ? null : webAppNumber_(r[11]),
    });
  });
  data.mustHave = {
    week: webAppNumber_(sheet.getRange(MUST_WEEK_ROW, 2).getValue()),
    month: webAppNumber_(sheet.getRange(MUST_MONTH_ROW, 2).getValue()),
  };
  const dues = sheet.getRange(DUES.cash, 2, DUES.left - DUES.cash + 1, 1).getValues().map(r => webAppNumber_(r[0]));
  data.dues = { cashBank: dues[0], card: dues[1], valu: dues[2], left: dues[3] };
  data.warnings = sheet.getRange(WARN_FIRST_ROW, 1, WARN_LAST_ROW - WARN_FIRST_ROW + 1, 1).getValues()
    .map(r => webAppEnglish_(r[0])).filter(String);
}

function webAppCard_(ss, tz) {
  const sheet = ss.getSheetByName(P2_TAB.CARD);
  if (!sheet) return null;
  const v = sheet.getRange('B4:B17').getValues().map(r => r[0]);
  const at = row => v[row - 4];
  return {
    limit: webAppNumber_(at(4)), owed: webAppNumber_(at(15)), available: webAppNumber_(at(16)), usage: webAppNumber_(at(17)),
    due: at(9) instanceof Date ? Utilities.formatDate(at(9), tz, 'EEE d MMM') : '',
    stillToPay: webAppNumber_(at(13)), status: webAppEnglish_(at(14)),
  };
}

function webAppValu_(ss, tz) {
  const sheet = ss.getSheetByName(P2_TAB.VALU);
  if (!sheet) return null;
  const rows = sheet.getRange(VALU_FIRST_ROW, 2, VALU_LAST_ROW - VALU_FIRST_ROW + 1, 4).getValues();
  const next = rows.find(r => r[3] !== 'Paid ✓');
  return {
    paid: webAppNumber_(sheet.getRange('B2').getValue()), total: webAppNumber_(sheet.getRange('B3').getValue()),
    paidCount: rows.filter(r => r[3] === 'Paid ✓').length, count: rows.length,
    nextDue: next && next[0] instanceof Date ? Utilities.formatDate(next[0], tz, 'EEE d MMM yyyy') : '',
    nextAmount: next ? webAppNumber_(next[1]) : 0, nextStatus: next ? String(next[3]) : '',
  };
}

// ---------- Saving ----------

function webAppForm_(ss) {
  const url = ss.getSheetByName(TAB.ENTRIES).getFormUrl();
  if (!url) throw new Error('The Entries tab is not linked to a form. In the sheet: Finance > Check & fix form link.');
  try {
    return FormApp.openByUrl(url);
  } catch (e) {
    throw new Error('This Google account cannot open the form. The owner must add you as an editor of the form (see the User Guide).');
  }
}

/**
 * Checks every value against the form's own choices, so nothing un-countable is ever saved.
 * → { response (ready to submit), answers: { question title: value } } (edits write the same answers into the row).
 */
function webAppBuildResponse_(form, entry, tz, editing) {
  if (!entry || typeof entry !== 'object') throw new Error('Nothing to save.');
  const items = form.getItems();
  const response = form.createResponse();
  const answers = {};
  const answer = (title, value) => {
    const item = items.find(i => i.getTitle() === title);
    if (!item) {
      const err = new Error(`The form question "${title}" is missing and the app could not add it back. In the sheet: Finance > Set up / repair, then try again.`);
      err.missingChoice = true;
      throw err;
    }
    const type = item.getType();
    const text = String(value).trim();
    const choices = () => {
      const typed = type === FormApp.ItemType.LIST ? item.asListItem() :
        type === FormApp.ItemType.MULTIPLE_CHOICE ? item.asMultipleChoiceItem() : item.asCheckboxItem();
      return typed.getChoices().map(c => c.getValue());
    };
    if (type === FormApp.ItemType.TEXT) {
      response.withItemResponse(item.asTextItem().createResponse(text));
      answers[title] = text;
    } else if (type === FormApp.ItemType.DATE) {
      response.withItemResponse(item.asDateItem().createResponse(value));
      answers[title] = value;
    } else {
      if (choices().indexOf(text) === -1) {
        const err = new Error(`"${text}" is not a choice of the form question "${title}". If it is new, add it on the Add screen ` +
          '("＋ Add a new category or usual item"); otherwise in the sheet run Finance > Update form lists.');
        err.missingChoice = true;
        throw err;
      }
      if (type === FormApp.ItemType.LIST) response.withItemResponse(item.asListItem().createResponse(text));
      else if (type === FormApp.ItemType.MULTIPLE_CHOICE) response.withItemResponse(item.asMultipleChoiceItem().createResponse(text));
      else response.withItemResponse(item.asCheckboxItem().createResponse([text]));
      answers[title] = text;
    }
  };
  const required = (value, label) => {
    if (String(value || '').trim() === '') throw new Error(`Choose ${label}.`);
    return value;
  };

  const amount = webAppAmount_(entry.amount);
  const allowed = [TYPE.EXPENSE, TYPE.INCOME, TYPE.TRANSFER, TYPE.LOAN];
  if (typeof STOCK_TRADE === 'string') allowed.push(STOCK_TRADE);
  if (allowed.indexOf(entry.type) === -1) throw new Error('Choose a type.');
  answer(Q.AMOUNT, String(amount));
  answer(Q.TYPE, entry.type);

  const today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  // The date is always written (also when it is today), so the Date column in Entries is never empty.
  const date = String(entry.date || '').trim() || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('The date is not valid.');
  if (date > today) throw new Error('The date is in the future. Log it on the day you pay.');
  const [y, m, d] = date.split('-').map(Number);
  answer(Q.DATE, new Date(y, m - 1, d, 12)); // Noon, so no time-zone shift can move it to another day.
  const note = String(entry.note || '').trim();
  if (note.length > WEBAPP_MAX_NOTE) throw new Error(`The note is too long (max ${WEBAPP_MAX_NOTE} characters).`);
  if (note) answer(Q.NOTE, note);

  if (entry.type === TYPE.EXPENSE) {
    answer(Q.CATEGORY, required(entry.category, 'a category'));
    answer(Q.PAID_WITH, required(entry.paidWith, 'how you paid'));
    if (entry.mustHave) answer(MUST_HAVE_QUESTION, MUST_HAVE_YES);
  } else if (entry.type === TYPE.INCOME) {
    answer(Q.SOURCE, required(entry.source, 'the income source'));
    answer(Q.INCOME_INTO, required(entry.into, 'where the money went'));
  } else if (entry.type === TYPE.TRANSFER) {
    required(entry.from, 'the "from" account');
    required(entry.to, 'the "to" account');
    if (entry.from === entry.to) throw new Error('"From" and "To" must be different accounts.');
    answer(Q.FROM, entry.from);
    answer(Q.TO, entry.to);
  } else if (webAppIsTrade_(entry.type)) {
    webAppTradeAnswers_(items, entry, amount, answer);
  } else {
    answer(Q.LOAN_INTO, required(entry.into, 'where the money went'));
    const lender = String(required(entry.lender, 'who lent you the money')).trim();
    if (lender.length > WEBAPP_MAX_NAME) throw new Error('The lender name is too long.');
    answer(Q.LENDER, lender);
  }
  return { response, answers };
}

// ---------- Small helpers ----------

/**
 * Entries rows with an empty Date (Google Form "leave empty for today", or older app entries) get the day of their
 * timestamp, in the column's own date format. Runs each time the app loads, so the Date column is never empty.
 */
function webAppFillEmptyDates_(ss, tz) {
  const sheet = ss.getSheetByName(TAB.ENTRIES);
  const last = sheet ? sheet.getLastRow() : 0;
  if (last < 2) return 0;
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
  const col = headers.indexOf(Q.DATE) + 1;
  if (!col) return 0;
  const stamps = sheet.getRange(2, 1, last - 1, 1).getValues();
  const range = sheet.getRange(2, col, last - 1, 1);
  const dates = range.getValues();
  const filled = webAppEmptyDates_(stamps.map(r => r[0]), dates.map(r => r[0]), tz);
  if (!filled.length) return 0;
  const formats = range.getNumberFormats();
  const shown = dates.findIndex(r => r[0] instanceof Date);
  const format = shown !== -1 ? formats[shown][0] : 'yyyy-mm-dd';
  filled.forEach(f => {
    dates[f.index][0] = f.date;
    formats[f.index][0] = format;
  });
  range.setValues(dates).setNumberFormats(formats);
  return filled.length;
}

/** Pure: rows with a timestamp but no date → [{ index, date (that day at 00:00, as a Date) }]. */
function webAppEmptyDates_(stamps, dates, tz) {
  const out = [];
  stamps.forEach((stamp, i) => {
    if (!(stamp instanceof Date) || dates[i] instanceof Date || String(dates[i] === null ? '' : dates[i]).trim() !== '') return;
    const [y, m, d] = Utilities.formatDate(stamp, tz, 'yyyy-MM-dd').split('-').map(Number);
    out.push({ index: i, date: new Date(y, m - 1, d) });
  });
  return out;
}

/** Positive amount with at most 2 decimals (whole piasters). */
function webAppAmount_(value) {
  const text = String(value === undefined || value === null ? '' : value).trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) throw new Error('Enter an amount like 150 or 75.50 (numbers only).');
  const piasters = Math.round(Number(text) * 100);
  if (piasters <= 0) throw new Error('The amount must be more than 0.');
  if (piasters > WEBAPP_MAX_AMOUNT * 100) throw new Error('That amount is too large.');
  return piasters / 100;
}

/** A name typed in the app: no formulas, no "›" (it separates category and item), not too long. */
function webAppCleanName_(value, allowItemSep) {
  const name = String(value || '').replace(/\s+/g, ' ').trim();
  if (!name) throw new Error('Type a name.');
  if (name.length > WEBAPP_MAX_NAME) throw new Error(`The name is too long (max ${WEBAPP_MAX_NAME} characters).`);
  if (/^[=+\-@]/.test(name)) throw new Error('A name cannot start with = + - or @.');
  if (!allowItemSep && name.indexOf(ITEM_SEP.trim()) !== -1) throw new Error('A name cannot contain "›".');
  return name;
}

function webAppNumber_(value) {
  return typeof value === 'number' && isFinite(value) ? value : 0;
}

function webAppPiasters_(value) {
  return Math.round(webAppNumber_(value) * 100);
}

function webAppIsTrade_(type) {
  return typeof STOCK_TRADE === 'string' && type === STOCK_TRADE;
}

/** Stock trade answers: Buy/Sell, the stock (from the list, or "Other" + its code), shares and price. */
function webAppTradeAnswers_(items, entry, amount, answer) {
  if ([SIDE.BUY, SIDE.SELL].indexOf(entry.side) === -1) throw new Error('Choose Buy or Sell.');
  const code = String(entry.stock || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{2,10}$/.test(code)) throw new Error('Choose the stock, or type its code (e.g. SCEM).');
  const shares = String(entry.shares === undefined || entry.shares === null ? '' : entry.shares).trim();
  if (!/^\d+$/.test(shares) || Number(shares) <= 0) throw new Error('Shares must be a whole number above 0.');
  const price = String(entry.price === undefined || entry.price === null ? '' : entry.price).trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,4})?$/.test(price) || Number(price) <= 0) throw new Error('Enter the price per share, e.g. 87.5');
  const gross = Number(shares) * Number(price);
  const fees = entry.side === SIDE.BUY ? amount - gross : gross - amount;
  if (fees < -0.5) {
    throw new Error(`The total (${egp_(amount)}) does not match ${shares} × ${price} = ${egp_(gross)}. ` +
      'Type the total Thndr shows: for a buy including fees, for a sell after fees.');
  }
  answer(P4Q.SIDE, entry.side);
  const stockItem = items.find(i => i.getTitle() === P4Q.STOCK);
  const label = stockItem ? stockItem.asListItem().getChoices().map(c => c.getValue())
    .find(v => v !== OTHER_STOCK && v.split(NAME_SEP)[0].trim().toUpperCase() === code) : null;
  if (label) {
    answer(P4Q.STOCK, label);
  } else {
    answer(P4Q.STOCK, OTHER_STOCK);
    answer(P4Q.OTHER, code);
  }
  answer(P4Q.SHARES, shares);
  answer(P4Q.PRICE, price);
}

/** A sale cannot be bigger than what you hold (checked against the Portfolio tab). allowance: shares freed by an edited row. */
function webAppCheckSell_(ss, entry, allowance) {
  if (!webAppIsTrade_(entry.type) || entry.side !== SIDE.SELL) return;
  const pf = ss.getSheetByName(P4_TAB.PORTFOLIO);
  if (!pf) return;
  withLock_(() => refreshPortfolio_(ss)); // Counts trades logged in the form too.
  const code = String(entry.stock || '').trim().toUpperCase();
  const holdings = webAppHoldings_(pf, ss.getSpreadsheetTimeZone());
  const held = holdings.find(h => h.code === code);
  const have = (held ? held.shares : 0) + (Number(allowance) || 0);
  const full = holdings.length >= PF.posLast - PF.posFirst + 1; // A full table may not list a small holding.
  if (have <= 0 && !full) throw new Error(`You don't hold ${code} (according to the Portfolio tab).`);
  if ((held || allowance) && Number(entry.shares) > have) throw new Error(`You hold only ${have} ${code} shares.`);
}

/** The app is English-only: drops Arabic words and the "(Arabic)" or "— Arabic" parts the sheet adds. */
function webAppEnglish_(value) {
  const ar = '\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF';
  return String(value === undefined || value === null ? '' : value)
    .replace(new RegExp(`\\s*\\([^()]*[${ar}][^()]*\\)`, 'g'), '')
    .replace(new RegExp(`\\s*(—|·|/)\\s*[^—·/:]*[${ar}][^—·/:]*`, 'g'), '')
    .replace(new RegExp(`[${ar}]+`, 'g'), '')
    .replace(/\s*\/\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

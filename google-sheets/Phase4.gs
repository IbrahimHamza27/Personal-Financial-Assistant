/**
 * Personal Finance — Phase 4: Thndr portfolio and EGX prices.
 *
 * Add this as a FOURTH file in the same Apps Script project (next to Code.gs, Phase2.gs and Phase3.gs).
 * Then add your price key (see below) and run setupPhase4 once.
 *
 * What it adds:
 *   - "Stock trade" in the form: Buy or Sell, stock, shares, price. Buying moves money from "Thndr cash"
 *     into shares; selling moves it back. Trades are never counted as spending or income.
 *   - "Stocks" tab: your stocks and watchlist with English and Arabic names, your start holdings,
 *     and an optional "my price" cell if automatic prices ever fail.
 *   - "Portfolio" tab: value, average cost, profit/loss, allocation pie, a withdrawal helper,
 *     watchlist prices, and your return compared with the EGX30 index.
 *   - "Prices" and "Portfolio history" tabs: one year of daily prices and your daily value history.
 *   - An investments block on the Dashboard and in the daily email.
 *
 * Prices come from EODHD (free plan: end-of-day prices, 20 calls a day, 1 year of history).
 * When EODHD's 20 calls are used up (or a stock is missing there), Yahoo Finance is used as a backup
 * (free, no key, but unofficial — it may stop working one day; then EODHD alone keeps working).
 * The price key is stored in Script Properties (never in the sheet or the code):
 *   Apps Script > Project Settings (gear) > Script properties > Add: EODHD_API_KEY = your key.
 *
 * Everything runs on Google's servers; your computer does not need to be on.
 */

const P4_TAB = { STOCKS: 'Stocks', PORTFOLIO: 'Portfolio', PRICES: 'Prices', HISTORY: 'Portfolio history' };
const STOCK_TRADE = 'Stock trade';
const STOCK_PAGE_TITLE = 'Stock trade (Thndr)';
const P4Q = {
  SIDE: 'Buy or sell',
  STOCK: 'Stock',
  OTHER: 'Other stock code (only if it is not in the list)',
  SHARES: 'Number of shares',
  PRICE: 'Price per share (EGP)',
};
const SIDE = { BUY: 'Buy', SELL: 'Sell', OPEN: 'Start holding' };
const OTHER_STOCK = 'Other (type the code below)';
const NAME_SEP = ' — ';
const INDEX_CODE = 'EGX30';

// Names checked against the EODHD EGX list; Arabic names are the common EGX names — edit them on the Stocks tab if you prefer.
const DEFAULT_STOCKS = [ // [code, English name, Arabic name, start shares, start average price]
  ['SCEM', 'Sinai Cement', 'أسمنت سيناء', 1205, 87.72],
  ['SVCE', 'South Valley Cement', 'جنوب الوادي للأسمنت', 2809, 8.8],
  ['MBSC', 'Misr Beni Suef Cement', 'مصر بني سويف للأسمنت', 71, 306],
  ['ADIB', 'Abu Dhabi Islamic Bank – Egypt', 'مصرف أبوظبي الإسلامي – مصر', '', ''],
  ['TMGH', 'Talaat Moustafa Group Holding', 'مجموعة طلعت مصطفى القابضة', '', ''],
  ['SAUD', 'Al Baraka Bank Egypt', 'بنك البركة مصر', '', ''],
  ['ETEL', 'Telecom Egypt', 'المصرية للاتصالات', '', ''],
  ['ABUK', 'Abou Kir Fertilizers', 'أبوقير للأسمدة', '', ''],
  ['HRHO', 'EFG Holding', 'المجموعة المالية هيرميس', '', ''],
  ['SWDY', 'Elsewedy Electric', 'السويدي إليكتريك', '', ''],
  ['EFIH', 'e-finance', 'إي فاينانس للاستثمارات المالية والرقمية', '', ''],
  ['FWRY', 'Fawry', 'فوري لتكنولوجيا البنوك والمدفوعات الإلكترونية', '', ''],
  ['ORAS', 'Orascom Construction', 'أوراسكوم كونستراكشون', '', ''],
];

// Stocks tab: rows 5–34, one stock per row.
const STOCK_FIRST_ROW = 5;
const STOCK_LAST_ROW = 34;
const SC = { code: 1, en: 2, ar: 3, openShares: 4, openPrice: 5, start: 6, manual: 7, close: 8, prev: 9, priceDate: 10, status: 11, holidays: 13 };

// Portfolio tab layout.
const PF = {
  status: 'A2', calcTime: 'A3',
  value: 5, cash: 6, total: 7, cost: 8, unrealized: 9, realized: 10, today: 11, ret: 12, netWorth: 13, invest: 14, start: 15,
  posHeader: 17, posFirst: 18, posLast: 29, problems: 30,
  needRow: 33, helperFirst: 34, helperLast: 40,
  watchHeader: 43, watchFirst: 44, watchLast: 73,
};
const POSITION_HEADERS = ['Code', 'Company', 'الشركة', 'Shares', 'Average cost', 'Cost', 'Price', 'Value',
  'Profit/loss', 'Profit/loss %', 'Share of portfolio', 'Day change %', 'Day change', 'Profit from sales', 'Price date'];
const WATCH_HEADERS = ['Code', 'Company', 'الشركة', 'Price', 'Day change %', '1 month %', '1 year %',
  '52-week high', '52-week low', 'Price date'];

// Dashboard block, placed right under the Phase 3 budgets block.
const P4_DASH_HEADING = 'MY INVESTMENTS (Thndr) — details on the Portfolio tab';
const P4_DASH_ROWS = 19;
const P4_DASH_HOLDINGS = 6;

const PRICE_HOUR = 18; // Daily price update at about 18:00 Cairo (the market closes at 14:30).
const PRICES_READY_HOUR = 15; // Before this hour, today's closing prices cannot exist yet.
const PRICE_RETRY_HOURS = 2;
const PRICE_MAX_RETRIES = 2; // So at most 18:00, 20:00 and 22:00.
const PRICE_TIME_BUDGET_MS = 4 * 60 * 1000;
const HISTORY_DAYS = 360; // The free plan gives about one year of history.
const PRICE_SOURCE_COL = 9; // Prices tab column I: where the closing price came from.
const PRICE_MATCH_TOLERANCE = 0.005; // Price check: two sources "match" when they differ by at most 0.5%.
const PRICE_FIXED_BY_YOU = 'You (official)';
const PRICE_CHECK_RESERVE = 5; // EODHD calls kept for the 18:00 closing prices when you ask for an EODHD check.
const PRICE_PROBE_GAP_MS = 45 * 60 * 1000; // After "today's prices are not published yet", don't spend another call on it for 45 minutes.
const INDEX_NONE = 'NONE';
const PROP = {
  provider: 'PRICE_PROVIDER', indexSymbol: 'INDEX_SYMBOL', calls: 'PRICE_CALLS', retries: 'PRICE_RETRIES',
  backup: 'BACKUP_PRICE_PROVIDER', // 'yahoo' (default) or 'none' to switch the backup off.
  probe: 'PRICE_PROBE', // 'yyyy-MM-dd:time' of the last check that found that day's prices unpublished.
};

/**
 * May a Market-list stock you don't own use one EODHD call? (pure)
 * On a trading day the calls are kept until your stocks' closing prices for today are loaded (live prices and
 * the 18:00 closing prices need them). Always kept: 1 (EGX30) + 1 per stock you own, for a manual press.
 */
function sparePriceCallOk_(tradingToday, coreDoneToday, used, limit, owned) {
  if (tradingToday && !coreDoneToday) return false;
  return used + 1 <= limit - (1 + owned);
}

/**
 * Price sources. Every provider has the same shape, so a different source can replace EODHD later
 * by adding an entry here and setting the PRICE_PROVIDER script property to its name.
 *   daily(key, symbol, fromKey, toKey) → [{ date: 'yyyy-MM-dd', open, high, low, close, adjClose, volume }]
 */
const PRICE_PROVIDERS = {
  eodhd: {
    label: 'EODHD end-of-day (free plan)',
    keyProperty: 'EODHD_API_KEY',
    dailyCallLimit: 20, // Resets at midnight GMT (02:00 Cairo).
    symbol: code => code + '.EGX',
    indexCandidates: ['EGX30.INDX', 'CASE30.INDX', 'EGX30.EGX', 'CASE30.EGX'],
    daily: (key, symbol, fromKey, toKey) => {
      const url = `https://eodhd.com/api/eod/${encodeURIComponent(symbol)}?api_token=${encodeURIComponent(key)}` +
        `&fmt=json&period=d&from=${fromKey}&to=${toKey}`;
      const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      const status = response.getResponseCode();
      // Messages never include the URL, so the key cannot leak into the sheet or logs.
      if (status === 401) throw priceError_('key', 'the price key was not accepted');
      if (status === 402 || status === 429) throw priceError_('limit', 'the free daily limit of the price source was reached');
      if (status !== 200) throw priceError_('symbol', `${symbol} is not available (code ${status})`);
      let data;
      try {
        data = JSON.parse(response.getContentText());
      } catch (e) {
        throw priceError_('symbol', `unexpected answer for ${symbol}`);
      }
      if (!Array.isArray(data)) throw priceError_('symbol', `${symbol} is not available`);
      return data
        .filter(d => d && d.date && Number(d.close) > 0)
        .map(d => ({
          date: String(d.date).slice(0, 10),
          open: Number(d.open) || '',
          high: Number(d.high) || '',
          low: Number(d.low) || '',
          close: Number(d.close),
          adjClose: Number(d.adjusted_close) || Number(d.close),
          volume: Number(d.volume) || 0,
        }));
    },
  },
  yahoo: {
    label: 'Yahoo Finance (backup, unofficial)',
    keyProperty: '', // No key needed.
    dailyCallLimit: Infinity,
    symbol: code => code + '.CA',
    indexCandidates: ['^CASE30'], // Gives only the latest day for the index, never a history.
    daily: (key, symbol, fromKey, toKey) => {
      const seconds = k => Math.floor(Date.UTC(...k.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0))) / 1000);
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
        `?period1=${seconds(fromKey)}&period2=${seconds(addDaysKey_(toKey, 1))}&interval=1d`;
      const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
      const status = response.getResponseCode();
      if (status === 404) throw priceError_('symbol', `${symbol} is not available on the backup source`);
      if (status === 429) throw priceError_('backup', 'the backup source is busy (too many requests)');
      if (status !== 200) throw priceError_('backup', `the backup source did not answer (code ${status})`);
      let data;
      try {
        data = JSON.parse(response.getContentText());
      } catch (e) {
        throw priceError_('backup', 'the backup source gave an unexpected answer');
      }
      return yahooBars_(data, symbol);
    },
  },
};

/** Yahoo chart answer → bars (pure, so it can be tested). Days with no close yet are skipped. */
function yahooBars_(data, symbol) {
  const result = data && data.chart && data.chart.result && data.chart.result[0];
  if (!result) throw priceError_('symbol', `${symbol} is not available on the backup source`);
  const stamps = result.timestamp || [];
  const quote = (result.indicators && result.indicators.quote && result.indicators.quote[0]) || {};
  const adjusted = (result.indicators && result.indicators.adjclose && result.indicators.adjclose[0] &&
    result.indicators.adjclose[0].adjclose) || [];
  const offset = Number(result.meta && result.meta.gmtoffset) || 2 * 3600; // Cairo time, so the date is the trading day.
  const at = (list, i) => (list && list[i] !== null && list[i] !== undefined ? Number(list[i]) : NaN);
  const bars = [];
  stamps.forEach((stamp, i) => {
    const close = at(quote.close, i);
    if (!(close > 0)) return;
    const date = new Date((Number(stamp) + offset) * 1000).toISOString().slice(0, 10);
    bars.push({ date, open: at(quote.open, i) || '', high: at(quote.high, i) || '', low: at(quote.low, i) || '', close,
      adjClose: at(adjusted, i) || close, volume: at(quote.volume, i) || 0 });
  });
  return bars.filter((b, i) => i === bars.length - 1 || b.date !== bars[i + 1].date);
}

function priceError_(kind, message) {
  const error = new Error(message);
  error.kind = kind;
  return error;
}

function priceProvider_() {
  const name = PropertiesService.getScriptProperties().getProperty(PROP.provider) || 'eodhd';
  const provider = PRICE_PROVIDERS[name];
  if (!provider) throw new Error('Unknown price provider: ' + name);
  return Object.assign({ name }, provider);
}

/** The backup source (Yahoo unless switched off with BACKUP_PRICE_PROVIDER = none). */
function backupProvider_(main) {
  const name = PropertiesService.getScriptProperties().getProperty(PROP.backup) || 'yahoo';
  if (name === 'none' || name === main.name || !PRICE_PROVIDERS[name]) return null;
  return Object.assign({ name }, PRICE_PROVIDERS[name]);
}

// ---------- Setup and menu ----------

function setupPhase4() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(P3_TAB.BUDGETS)) {
    notify_('Run Phase 3 first', 'The Budgets tab is missing. Run setupPhase3, then run this again.');
    return;
  }
  const step = (name, fn) => {
    console.log('Phase 4 step: ' + name);
    ss.toast(name + '…', 'Phase 4 setup', 10);
    return fn();
  };
  step('Stocks tab', () => buildStocksTab_(ss));
  step('Prices tabs', () => ensurePriceTabs_(ss));
  const formReady = step('Stock trade section in the form', () => addStockTradeSection_(ss));
  step('Thndr cash balance', () => writeAccountFormulas_(ss, ss.getSheetByName(TAB.ENTRIES)));
  step('Portfolio tab', () => buildPortfolioTab_(ss));
  step('Dashboard', () => addPortfolioToDashboard_(ss));
  step('Start tab', () => ss.getSheetByName(TAB.START).getRange('A13').setValue(
    '• Stock trade = buying or selling shares in Thndr. Amount = the total Thndr shows (buy: including fees; ' +
    'sell: after fees). It is not spending or income — it only moves money between Thndr cash and shares.'));
  step('Daily price update and auto-refresh', () => installPhase4Triggers_(ss));

  let priceNote;
  try {
    const result = step('Loading one year of prices', () =>
      loadPrices_(ss, { probe: false, deadline: Date.now() + 3 * 60 * 1000 }));
    if (result.incomplete) schedulePriceRetry_(1);
    priceNote = result.message;
  } catch (e) {
    priceNote = 'Prices could not be loaded yet: ' + e.message;
  }
  step('Calculating the portfolio', () => refreshPortfolio_(ss));
  console.log('Phase 4 setup finished');

  const formNote = formReady ? '' :
    ' The new form questions are still being linked — wait 1 minute, then run setupPhase4 again.';
  notify_('Phase 4 ready', 'Open the Portfolio tab. ' + priceNote + formNote);
}

/** Menu added by an installable "on open" trigger. */
function phase4Menu() {
  const menu = SpreadsheetApp.getUi()
    .createMenu('Investments')
    .addItem('Update prices now', 'updatePricesNow')
    .addItem('Recalculate portfolio', 'refreshPortfolioNow')
    .addItem('Test price connection', 'testPriceConnection')
    .addItem('Run the portfolio math self-test', 'testPortfolioMath');
  if (typeof setupPhase9 === 'function') {
    menu.addSeparator()
      .addItem('Update live prices now (trading hours)', 'updateLivePricesNow')
      .addItem('Run the live price self-test', 'testLiveMath');
  }
  if (typeof runAnalysisNow === 'function') {
    menu.addSeparator()
      .addItem('Run market analysis now', 'runAnalysisNow')
      .addItem('Send me the weekly outlook now', 'weeklyOutlook')
      .addItem('Run the analysis self-test', 'testAdvisorMath');
  }
  if (typeof setupPhase7 === 'function') {
    menu.addSeparator()
      .addItem('Update the Market list now (prices + analysis)', 'updateMarketNow')
      .addItem('Run the Market list self-test', 'testMarketMath');
  }
  if (typeof setupPhase10 === 'function') {
    menu.addSeparator()
      .addItem('Scan all stocks now (technical analyst)', 'scanStocksNow')
      .addItem('Run the technical analyst self-test', 'testTechMath');
  }
  menu.addToUi();
}

function updatePricesNow() {
  const result = runPriceUpdate_(openFinance_(), true);
  notify_('Prices', result.message);
}

function refreshPortfolioNow() {
  refreshPortfolio_(openFinance_());
  notify_('Done', 'The Portfolio tab and the Dashboard are up to date.');
}

/** Checks the key with one call and, if needed, finds the EGX30 code again. */
function testPriceConnection() {
  const ss = openFinance_();
  const provider = priceProvider_();
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty(provider.keyProperty);
  if (!key) {
    notify_('No price key', `Add ${provider.keyProperty} in Apps Script > Project Settings > Script properties.`);
    return;
  }
  const lines = [];
  const today = dayKey_(new Date());
  try {
    const bars = fetchBars_(provider, key, provider.symbol('SCEM'), addDaysKey_(today, -14), today);
    lines.push(bars.length ? `✓ Key works. Sinai Cement (SCEM) last close: ${bars[bars.length - 1].close} on ${bars[bars.length - 1].date}.` :
      '⚠️ Key works, but no recent SCEM prices came back.');
  } catch (e) {
    lines.push('✗ ' + e.message);
  }
  const backup = backupProvider_(provider);
  if (backup) {
    try {
      const bars = fetchBars_(backup, '', backup.symbol('SCEM'), addDaysKey_(today, -14), today);
      lines.push(bars.length ? `✓ Backup source (${backup.label}) works: SCEM ${bars[bars.length - 1].close} on ${bars[bars.length - 1].date}.` :
        '⚠️ The backup source answered but had no recent SCEM prices.');
    } catch (e) {
      lines.push(`⚠️ Backup source (${backup.label}): ${e.message}. EODHD alone still works.`);
    }
  }
  if (props.getProperty(PROP.indexSymbol) === INDEX_NONE) props.deleteProperty(PROP.indexSymbol);
  const result = loadPrices_(ss, { probe: false, deadline: Date.now() + PRICE_TIME_BUDGET_MS });
  refreshPortfolio_(ss);
  const symbol = props.getProperty(PROP.indexSymbol);
  lines.push(symbol && symbol !== INDEX_NONE ? `✓ EGX30 index found as ${symbol}.` :
    '⚠️ EGX30 is not available from this source on the free plan; the comparison will stay empty.');
  lines.push(result.message);
  notify_('Price connection', lines.join('\n'));
}

// ---------- Triggers ----------

function installPhase4Triggers_(ss) {
  const mine = ['dailyPriceUpdate', 'priceRetry', 'phase4Menu', 'onPortfolioEdit', 'onTradeSubmit'];
  ScriptApp.getProjectTriggers()
    .filter(t => mine.indexOf(t.getHandlerFunction()) !== -1)
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('dailyPriceUpdate').timeBased().everyDays(1).atHour(PRICE_HOUR).nearMinute(0)
    .inTimezone(CAIRO).create();
  ScriptApp.newTrigger('phase4Menu').forSpreadsheet(ss).onOpen().create();
  ScriptApp.newTrigger('onPortfolioEdit').forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger('onTradeSubmit').forSpreadsheet(ss).onFormSubmit().create();
}

/** Runs every day at about 18:00 Cairo time. Only spends calls when a trading day's prices are missing. */
function dailyPriceUpdate() {
  runPriceUpdate_(openFinance_());
}

/** One-off follow-up run (prices not published yet, or more prices left to load). */
function priceRetry() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'priceRetry')
    .forEach(t => ScriptApp.deleteTrigger(t));
  runPriceUpdate_(openFinance_());
}

/** manual = a press of "Update prices now": it never uses up the evening retries and never repeats a check made minutes ago. */
function runPriceUpdate_(ss, manual) {
  const result = loadPrices_(ss, { probe: true, manual: Boolean(manual), deadline: Date.now() + PRICE_TIME_BUDGET_MS });
  if (result.incomplete) {
    schedulePriceRetry_(1 / 60);
  } else if (result.waiting && !manual) {
    const props = PropertiesService.getScriptProperties();
    const today = dayKey_(new Date());
    const [day, count] = String(props.getProperty(PROP.retries) || '').split(':');
    const done = day === today ? Number(count) || 0 : 0;
    if (done < PRICE_MAX_RETRIES) {
      props.setProperty(PROP.retries, `${today}:${done + 1}`);
      schedulePriceRetry_(PRICE_RETRY_HOURS);
    }
  }
  refreshPortfolio_(ss);
  // Phase 5: market analysis, advice and stock alerts right after new prices.
  if (typeof runAnalysis_ === 'function') {
    try {
      runAnalysis_(ss, { alerts: true });
    } catch (e) {
      console.log('Analysis failed: ' + e.message);
    }
  }
  console.log(result.message);
  return result;
}

function schedulePriceRetry_(hours) {
  const pending = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'priceRetry');
  if (!pending) ScriptApp.newTrigger('priceRetry').timeBased().after(Math.round(hours * 60 * 60 * 1000)).create();
}

/** Installable "on form submit" trigger: a new stock trade updates the portfolio straight away. */
function onTradeSubmit(e) {
  const type = e && e.namedValues && e.namedValues[Q.TYPE] ? String(e.namedValues[Q.TYPE][0]) : '';
  if (type !== STOCK_TRADE) return;
  withLock_(() => refreshPortfolio_(openFinance_()));
}

/** Installable "on edit" trigger: Stocks tab changes and the withdrawal helper update by themselves. */
function onPortfolioEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  const ss = sheet.getParent();
  if (sheet.getName() === P4_TAB.STOCKS && e.range.getLastRow() >= STOCK_FIRST_ROW) {
    withLock_(() => {
      if (e.range.getColumn() <= SC.ar) {
        const form = getExistingForm_();
        if (form) updateStockChoices_(ss, form);
      }
      refreshPortfolio_(ss);
      if (typeof runAnalysis_ === 'function') runAnalysis_(ss, { alerts: false });
      ss.toast('Portfolio and form updated ✓', 'Investments', 5);
    });
  } else if (sheet.getName() === P4_TAB.PORTFOLIO && e.range.getRow() <= PF.needRow && e.range.getLastRow() >= PF.needRow &&
    e.range.getColumn() <= 2 && e.range.getLastColumn() >= 2) {
    withLock_(() => refreshPortfolio_(ss));
  } else if (typeof onAnalysisEdit_ === 'function') {
    onAnalysisEdit_(e);
  }
}

function withLock_(fn) {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(30000)) return;
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

// ---------- Stocks tab ----------

function buildStocksTab_(ss) {
  let sheet = ss.getSheetByName(P4_TAB.STOCKS);
  const isNew = !sheet;
  if (isNew) sheet = ss.insertSheet(P4_TAB.STOCKS);
  const count = STOCK_LAST_ROW - STOCK_FIRST_ROW + 1;
  sheet.getRange('A1').setValue('My stocks and watchlist (EGX)').setFontWeight('bold').setFontSize(14);
  sheet.getRange('A2').setValue('Yellow = you type. To follow a new stock, type its EGX code (e.g. EFID) and its names in an ' +
    'empty row — prices load at the next update and it appears in the form. "Start holding" = what you owned on the start ' +
    'date; log every later buy or sell with the form (Type = Stock trade).');
  sheet.getRange('A3').setValue('"My price" is optional: it is used only for a stock that has no automatic price ' +
    '(the newest automatic price always wins, so a typed price can never get stuck).');
  sheet.getRange(4, 1, 1, SC.status).setValues([[
    'Code', 'Company (English)', 'الشركة (عربي)', 'Start holding: shares', 'Start holding: average price',
    'Start date', 'My price (optional)', 'Last close (auto)', 'Previous close (auto)', 'Price date (auto)', 'Price status (auto)',
  ]]).setFontWeight('bold').setWrap(true).setBackground(HEADING_COLOR);
  sheet.getRange(4, SC.holidays).setValue('Market holidays (optional: days the EGX is closed)')
    .setFontWeight('bold').setWrap(true).setBackground(HEADING_COLOR);

  if (isNew) {
    const start = dateParts_(...dayKey_(new Date()).split('-').map(Number)).date;
    const rows = DEFAULT_STOCKS.map(([code, en, ar, shares, price]) => [code, en, ar, shares, price, shares ? start : '']);
    sheet.getRange(STOCK_FIRST_ROW, 1, rows.length, 6).setValues(rows);
  }
  sheet.getRange(STOCK_FIRST_ROW, 1, count, SC.manual).setBackground(INPUT_COLOR);
  sheet.getRange(STOCK_FIRST_ROW, SC.holidays, count, 1).setBackground(INPUT_COLOR).setNumberFormat(DATE_FORMAT);
  sheet.getRange(STOCK_FIRST_ROW, SC.openShares, count, 1).setNumberFormat('#,##0');
  sheet.getRange(STOCK_FIRST_ROW, SC.openPrice, count, 1).setNumberFormat('#,##0.00');
  sheet.getRange(STOCK_FIRST_ROW, SC.start, count, 1).setNumberFormat(DATE_FORMAT);
  sheet.getRange(STOCK_FIRST_ROW, SC.manual, count, 3).setNumberFormat('#,##0.00');
  sheet.getRange(STOCK_FIRST_ROW, SC.priceDate, count, 1).setNumberFormat(DATE_FORMAT);
  sheet.getRange(STOCK_FIRST_ROW, SC.ar, count, 1).setHorizontalAlignment('right');
  sheet.setFrozenRows(4);
  sheet.setFrozenColumns(1);
  sheet.setRowHeight(4, 48);
  sheet.setColumnWidth(SC.code, 70);
  sheet.setColumnWidths(SC.en, 2, 230);
  sheet.setColumnWidths(SC.openShares, 7, 115);
  sheet.setColumnWidth(SC.status, 260);
  sheet.setColumnWidth(SC.holidays, 170);
}

/** Stocks listed on the Stocks tab (code in upper case). */
function readStocks_(ss) {
  const sheet = ss.getSheetByName(P4_TAB.STOCKS);
  return sheet.getRange(STOCK_FIRST_ROW, 1, STOCK_LAST_ROW - STOCK_FIRST_ROW + 1, SC.manual).getValues()
    .map((r, i) => ({
      code: String(r[0]).trim().toUpperCase(),
      en: String(r[1]).trim(),
      ar: String(r[2]).trim(),
      openShares: Number(r[3]) || 0,
      openPrice: Number(r[4]) || 0,
      start: r[5] instanceof Date ? dayKey_(r[5]) : '',
      manual: Number(r[6]) || 0,
      row: STOCK_FIRST_ROW + i,
    }))
    .filter(s => s.code !== '')
    .filter((s, i, all) => all.findIndex(o => o.code === s.code) === i);
}

function readHolidays_(ss) {
  const sheet = ss.getSheetByName(P4_TAB.STOCKS);
  return sheet.getRange(STOCK_FIRST_ROW, SC.holidays, STOCK_LAST_ROW - STOCK_FIRST_ROW + 1, 1).getValues()
    .map(r => (r[0] instanceof Date ? dayKey_(r[0]) : ''))
    .filter(k => k !== '');
}

/** "SCEM — Sinai Cement — أسمنت سيناء" (the form and the dashboard use this). */
function stockLabel_(stock) {
  return [stock.code, stock.en, stock.ar].filter(Boolean).join(NAME_SEP);
}

// ---------- Prices and history tabs ----------

function ensurePriceTabs_(ss) {
  let prices = ss.getSheetByName(P4_TAB.PRICES);
  if (!prices) {
    prices = ss.insertSheet(P4_TAB.PRICES);
    prices.getRange('A1:H1').setValues([['Date', 'Code', 'Open', 'High', 'Low', 'Close', 'Adjusted close', 'Volume']])
      .setFontWeight('bold');
    prices.setFrozenRows(1);
    prices.getRange('A:A').setNumberFormat('@'); // Dates are kept as text (yyyy-mm-dd) so they never shift by time zone.
  }
  // Column I (added later): where each closing price came from — EODHD, Yahoo or "You (official)".
  if (prices.getRange(1, PRICE_SOURCE_COL).getValue() === '') prices.getRange(1, PRICE_SOURCE_COL).setValue('Source').setFontWeight('bold');
  let history = ss.getSheetByName(P4_TAB.HISTORY);
  if (!history) {
    history = ss.insertSheet(P4_TAB.HISTORY);
    history.getRange('A1:G1').setValues([[
      'Date', 'Stocks value', 'Money put in (+) / taken out (−)', 'Day return', 'My stocks (start = 100)',
      'EGX30 close', 'EGX30 (start = 100)',
    ]]).setFontWeight('bold').setWrap(true);
    history.setFrozenRows(1);
    history.getRange('A:A').setNumberFormat(DATE_FORMAT);
    history.getRange('B:C').setNumberFormat(EGP_FORMAT);
    history.getRange('D:D').setNumberFormat('0.00%');
    history.getRange('E:G').setNumberFormat('#,##0.0');
    history.setColumnWidths(1, 7, 130);
  }
  history.getCharts().forEach(chart => history.removeChart(chart));
  history.insertChart(history.newChart()
    .asLineChart()
    .addRange(history.getRange('A1:A400'))
    .addRange(history.getRange('E1:E400'))
    .addRange(history.getRange('G1:G400'))
    .setNumHeaders(1)
    .setPosition(2, 9, 0, 0)
    .setOption('title', 'My stocks vs EGX30 (both start at 100)')
    .setOption('legend', { position: 'bottom' })
    .build());
}

/** Prices tab → { CODE: [bars sorted by date] }. */
function readPrices_(ss) {
  const sheet = ss.getSheetByName(P4_TAB.PRICES);
  const last = sheet.getLastRow();
  const byCode = {};
  if (last < 2) return byCode;
  sheet.getRange(2, 1, last - 1, PRICE_SOURCE_COL).getValues().forEach(r => {
    const date = r[0] instanceof Date ? dayKey_(r[0]) : String(r[0]).trim();
    const code = String(r[1]).trim();
    const close = Number(r[5]);
    if (!date || !code || !(close > 0)) return;
    (byCode[code] = byCode[code] || []).push({
      date, open: Number(r[2]) || close, high: Number(r[3]) || close, low: Number(r[4]) || close,
      close, adjClose: Number(r[6]) || close, volume: Number(r[7]) || 0, source: String(r[8] || '').trim(),
    });
  });
  Object.keys(byCode).forEach(code => {
    const bars = byCode[code].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    byCode[code] = bars.filter((b, i) => i === 0 || b.date !== bars[i - 1].date);
  });
  return byCode;
}

// ---------- Form: "Stock trade" ----------

/** Adds the Stock trade section (to `form`, or the form linked to Entries). Returns false if the sheet columns are not linked yet. */
function addStockTradeSection_(ss, targetForm) {
  const form = targetForm || getExistingForm_();
  if (!form) throw new Error('The form is missing. Run Finance > Set up / repair first.');
  let page = form.getItems(FormApp.ItemType.PAGE_BREAK).find(i => i.getTitle() === STOCK_PAGE_TITLE);
  const number = help => FormApp.createTextValidation().setHelpText(help).requireNumberGreaterThan(0).build();
  const questions = [ // In order. Each one is added if it is missing (e.g. deleted by hand in the form editor).
    [P4Q.SIDE, () => form.addMultipleChoiceItem().setTitle(P4Q.SIDE).setRequired(true).setChoiceValues([SIDE.BUY, SIDE.SELL])],
    [P4Q.STOCK, () => form.addListItem().setTitle(P4Q.STOCK).setRequired(true).setChoiceValues([OTHER_STOCK])],
    [P4Q.OTHER, () => form.addTextItem().setTitle(P4Q.OTHER).setRequired(false).setHelpText('For example EFID. Leave empty if you picked a stock above.')],
    [P4Q.SHARES, () => form.addTextItem().setTitle(P4Q.SHARES).setRequired(true)
      .setValidation(FormApp.createTextValidation().setHelpText('A whole number, e.g. 100').requireWholeNumber().build())],
    [P4Q.PRICE, () => form.addTextItem().setTitle(P4Q.PRICE).setRequired(true).setValidation(number('A number above 0, e.g. 87.5'))],
  ];
  if (!page) {
    page = form.addPageBreakItem().setTitle(STOCK_PAGE_TITLE)
      .setHelpText('Amount (at the top) = the total Thndr shows for the order: for a buy, what you paid including fees; ' +
        'for a sell, what you received after fees.')
      .setGoToPage(FormApp.PageNavigationType.SUBMIT); // The section before it (Loan) still ends with Submit.
    questions.forEach(q => q[1]());
  } else {
    page = page.asPageBreakItem();
    const plain = t => String(t).toLowerCase().replace(/[^a-z0-9]/g, '');
    questions.forEach((q, n) => {
      const items = form.getItems();
      if (items.some(i => i.getTitle() === q[0])) return;
      // Same question with a slightly different title (e.g. "number of shares") → give it the expected title back.
      const near = items.find(i => i.getType() !== FormApp.ItemType.PAGE_BREAK && plain(i.getTitle()) === plain(q[0]));
      if (near) {
        near.setTitle(q[0]);
        return;
      }
      const created = q[1]();
      // Put it back inside the Stock trade section: after the question before it, or right after the section start.
      const before = questions.slice(0, n).reverse().map(p => items.find(i => i.getTitle() === p[0])).find(Boolean);
      const at = (before || page).getIndex() + 1;
      if (created.getIndex() !== at) form.moveItem(created.getIndex(), at);
    });
  }

  // Add "Stock trade" to the Type question, keeping where every other answer goes.
  const typeItem = form.getItems().find(i => i.getTitle() === Q.TYPE).asMultipleChoiceItem();
  const choices = typeItem.getChoices();
  if (!choices.some(c => c.getValue() === STOCK_TRADE)) {
    const rebuilt = choices.map(c => (c.getGotoPage() ?
      typeItem.createChoice(c.getValue(), c.getGotoPage()) : typeItem.createChoice(c.getValue(), c.getPageNavigationType())));
    rebuilt.push(typeItem.createChoice(STOCK_TRADE, page));
    typeItem.setChoices(rebuilt);
    typeItem.setHelpText('Transfer = moving your own money, e.g. Thndr → Bank or paying the credit card or Valu. ' +
      'Stock trade = buying or selling shares in Thndr.');
  }
  updateStockChoices_(ss, form);

  const entries = ss.getSheetByName(TAB.ENTRIES);
  for (let attempt = 0; attempt < 10; attempt++) {
    SpreadsheetApp.flush();
    if (entryHeaders_(entries).indexOf(P4Q.SIDE) !== -1) return true;
    Utilities.sleep(2000);
  }
  return false;
}

function updateStockChoices_(ss, form) {
  const labels = readStocks_(ss).map(stockLabel_);
  setChoices_(form, P4Q.STOCK, labels.concat([OTHER_STOCK]));
}

/**
 * Called by writeAccountFormulas_ (Code.gs): buying shares takes money out of "Thndr cash",
 * selling puts it back. Returns null for every other account.
 */
function stockCashFlows_(ss, account, range, col) {
  if (account.name !== THNDR_ACCOUNT) return null;
  const headers = entryHeaders_(ss.getSheetByName(TAB.ENTRIES));
  const sideIndex = headers.indexOf(P4Q.SIDE);
  if (sideIndex === -1) return null;
  const side = range(columnLetter_(sideIndex + 1));
  const sum = which => `SUMIFS(${range(col.amount)},${range(col.type)},"${STOCK_TRADE}",${side},"${which}")`;
  return { in: sum(SIDE.SELL), out: sum(SIDE.BUY) };
}

// ---------- Reading trades ----------

/** All stock trades from the Entries tab. Problems found are added to `problems`. */
function readTrades_(ss, problems) {
  const values = ss.getSheetByName(TAB.ENTRIES).getDataRange().getValues();
  const headers = values.shift().map(String);
  const plain = t => String(t).toLowerCase().replace(/[^a-z0-9]/g, '');
  // Exact column title first; a column whose title differs only in case or spaces (renamed form question) also counts.
  const at = title => (headers.indexOf(title) !== -1 ? headers.indexOf(title) : headers.findIndex(h => plain(h) === plain(title)));
  if (at(P4Q.SIDE) === -1) return [];
  const trades = [];
  values.forEach((r, i) => {
    if (String(r[at(Q.TYPE)]).trim() !== STOCK_TRADE) return;
    const trade = tradeFromAnswers_(title => (at(title) === -1 ? '' : r[at(title)]), r[0], i + 2);
    if (trade.problem) {
      problems.push(trade.problem);
      return;
    }
    if (trade.warning) problems.push(trade.warning);
    trades.push(trade);
  });
  return trades;
}

/** One form answer → { key, seq, code, side, shares, price, amount, fees } or { problem }. */
function tradeFromAnswers_(get, stamp, row) {
  const dated = get(Q.DATE);
  const key = dayKey_(dated instanceof Date ? dated : stamp);
  const picked = String(get(P4Q.STOCK)).trim();
  const code = (picked && picked !== OTHER_STOCK ? picked.split(NAME_SEP)[0] : String(get(P4Q.OTHER)))
    .trim().toUpperCase();
  const side = String(get(P4Q.SIDE)).trim();
  const shares = Number(get(P4Q.SHARES));
  const price = Number(get(P4Q.PRICE));
  const amount = Number(get(Q.AMOUNT));
  const where = `Entries row ${row} (${key})`;
  if (!code) return { problem: `${where}: the stock code is missing.` };
  if (side !== SIDE.BUY && side !== SIDE.SELL) return { problem: `${where}: choose Buy or Sell.` };
  if (!(shares > 0) || !(price > 0) || !(amount > 0)) {
    return { problem: `${where}: shares, price and amount must all be numbers above 0.` };
  }
  const gross = shares * price;
  const fees = Math.round((side === SIDE.BUY ? amount - gross : gross - amount) * 100) / 100;
  let warning = '';
  if (fees < -0.5) {
    warning = `${where}: Amount ${egp_(amount)} does not match ${shares} × ${price} = ${egp_(gross)}. ` +
      `Amount should be the total Thndr shows (${side === SIDE.BUY ? 'including' : 'after'} fees).`;
  } else if (fees > gross * 0.02) {
    warning = `${where}: fees look high (${egp_(fees)} EGP = ${pct_(fees / gross)}). Please check the amount.`;
  }
  return { key, seq: row, code, side, shares, price, amount, fees, warning };
}

/** Used by the daily email (Phase3.gs) to describe a stock trade. Returns escaped HTML, or '' for other types. */
function tradeDetails_(get, stamp) {
  if (String(get(Q.TYPE)).trim() !== STOCK_TRADE) return '';
  const t = tradeFromAnswers_(get, stamp, '?');
  if (t.problem) return esc_(t.problem);
  return esc_(`${t.side} ${t.shares} × ${t.code} at ${t.price} (fees ${egp_(t.fees)}) · ` +
    (t.side === SIDE.BUY ? 'Thndr cash → shares' : 'shares → Thndr cash') + ' · not spending or income');
}

// ---------- Trading days (dates are 'yyyy-MM-dd' text, so no time-zone surprises) ----------

function addDaysKey_(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  return dateParts_(y, m, d + days).key;
}

/** 0 = Sunday … 5 = Friday, 6 = Saturday. */
function weekdayOfKey_(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** The EGX trades Sunday to Thursday, except the holidays you list on the Stocks tab. */
function isTradingDay_(key, holidays) {
  const weekday = weekdayOfKey_(key);
  return weekday !== 5 && weekday !== 6 && (holidays || []).indexOf(key) === -1;
}

/** The latest trading day whose closing prices should exist (today only after 15:00 Cairo). */
function latestTradingDay_(todayKey, cairoHour, holidays) {
  let key = todayKey;
  if (!(isTradingDay_(key, holidays) && cairoHour >= PRICES_READY_HOUR)) key = addDaysKey_(key, -1);
  while (!isTradingDay_(key, holidays)) key = addDaysKey_(key, -1);
  return key;
}

// ---------- Loading prices ----------

/** Daily call counter (the free plan resets at midnight GMT). */
function callsUsedToday_() {
  const utcDay = Utilities.formatDate(new Date(), 'GMT', 'yyyy-MM-dd');
  const [day, count] = String(PropertiesService.getScriptProperties().getProperty(PROP.calls) || '').split(':');
  return day === utcDay ? Number(count) || 0 : 0;
}

function fetchBars_(provider, key, symbol, fromKey, toKey) {
  if (!isFinite(provider.dailyCallLimit)) return provider.daily(key, symbol, fromKey, toKey);
  const used = callsUsedToday_();
  if (used >= provider.dailyCallLimit) throw priceError_('limit', 'the free daily limit of the price source was reached');
  const utcDay = Utilities.formatDate(new Date(), 'GMT', 'yyyy-MM-dd');
  PropertiesService.getScriptProperties().setProperty(PROP.calls, `${utcDay}:${used + 1}`);
  return provider.daily(key, symbol, fromKey, toKey);
}

/**
 * Brings the Prices tab up to the latest trading day.
 * Order: the EGX30 index, the stocks you own, then everything else (your Stocks tab and the Market list),
 * starting with the stock whose prices are oldest. So with only EODHD's 20 free calls the list is covered
 * in rotation (about 16 stocks a day), and while the backup source works everything is refreshed daily.
 *   probe: true  → if the first stock fetched has no price for that day yet, stop (prices not published) and retry later.
 *   deadline     → stop in time; the rest continues in a follow-up run.
 * Returns { message, waiting, incomplete }.
 */
function loadPrices_(ss, options) {
  const main = priceProvider_();
  const backup = backupProvider_(main);
  const props = PropertiesService.getScriptProperties();
  const key = main.keyProperty ? props.getProperty(main.keyProperty) : '';
  const result = { message: '', waiting: false, incomplete: false };
  let mainOk = Boolean(key) || !main.keyProperty;
  let mainNote = mainOk ? '' : `no price key yet — add ${main.keyProperty} in Apps Script > Project Settings > Script properties`;
  let backupOk = Boolean(backup);
  let backupNote = '';
  if (!mainOk && !backupOk) {
    result.message = '⚠️ ' + mainNote + '.';
    writePriceStatus_(ss, result.message);
    return result;
  }
  const now = new Date();
  const holidays = readHolidays_(ss);
  const target = latestTradingDay_(dayKey_(now), Number(Utilities.formatDate(now, CAIRO, 'H')), holidays);
  const backfillFrom = addDaysKey_(target, -HISTORY_DAYS);
  const prices = readPrices_(ss);
  const lastDate = code => (prices[code] && prices[code].length ? prices[code][prices[code].length - 1].date : '');
  const statuses = {};
  const newRows = [];
  let backupCount = 0;
  const save = (code, bars, source) => {
    const last = lastDate(code);
    const fresh = bars.filter(b => b.date > last && b.date <= target);
    fresh.forEach(b => newRows.push([b.date, code, b.open, b.high, b.low, b.close, b.adjClose, b.volume, source]));
    prices[code] = (prices[code] || []).concat(fresh);
    return fresh.length;
  };
  const stopMain = e => {
    mainOk = false;
    mainNote = e.kind === 'limit' ? 'EODHD free daily limit reached' :
      e.kind === 'key' ? 'the EODHD key was not accepted — check EODHD_API_KEY' : 'EODHD: ' + e.message;
  };

  const todayKey = dayKey_(now);
  const tradingToday = isTradingDay_(todayKey, holidays);
  let coreCount = 0;
  let coreCodes = [];
  // Market-list stocks you don't own ("spare" jobs) may only use EODHD calls that your own stocks will not need:
  // never on a trading day before today's closing prices of your stocks are loaded (the calls are kept for the
  // live prices and the closing prices), and always leaving 1 + your stocks for a manual press.
  const spareMainOk = () => mainOk && sparePriceCallOk_(tradingToday, coreCodes.every(c => lastDate(c) >= todayKey),
    callsUsedToday_(), main.dailyCallLimit, coreCount);
  const fromBackup = (job, fromKey) => {
    try {
      const bars = fetchBars_(backup, '', job.backupSymbol, fromKey, target);
      backupCount++;
      return { bars, backup: true };
    } catch (e) {
      if (e.kind === 'symbol') throw e;
      backupOk = false;
      backupNote = 'backup: ' + e.message;
      return null;
    }
  };

  // One stock. Your stocks and the index: the main source first, then the backup.
  // Spare stocks: the free backup first; EODHD only if the backup has nothing new and a spare call is allowed.
  // Throws 'symbol' errors (skip this stock) or 'none' (stop).
  const fetchJob = (job, fromKey) => {
    if (!job.core) {
      let got = null;
      let symbolError = null;
      if (backupOk && job.backupSymbol) {
        try {
          got = fromBackup(job, fromKey);
        } catch (e) {
          symbolError = e;
        }
      }
      const fresh = got && got.bars.some(b => b.date >= target);
      if (!fresh && job.mainSymbol && spareMainOk()) {
        try {
          return { bars: fetchBars_(main, key, job.mainSymbol, fromKey, target), backup: false };
        } catch (e) {
          if (e.kind !== 'symbol') stopMain(e);
          else if (!got) throw e;
        }
      }
      if (got) return got;
      if (symbolError) throw symbolError;
      if (!mainOk && !backupOk) throw priceError_('none', [mainNote, backupNote].filter(Boolean).join(' · '));
      throw priceError_('skip', 'waiting: the free backup has no new price and EODHD calls are kept for your stocks');
    }
    if (mainOk && job.mainSymbol) {
      try {
        return { bars: fetchBars_(main, key, job.mainSymbol, fromKey, target), backup: false };
      } catch (e) {
        if (e.kind !== 'symbol') stopMain(e);
        if (!(backupOk && job.backupSymbol)) throw e.kind === 'symbol' ? e : priceError_('none', mainNote);
      }
    }
    if (backupOk && job.backupSymbol) {
      try {
        const bars = fetchBars_(backup, '', job.backupSymbol, fromKey, target);
        backupCount++;
        return { bars, backup: true };
      } catch (e) {
        if (e.kind === 'symbol') throw e;
        backupOk = false;
        backupNote = 'backup: ' + e.message;
      }
    }
    throw priceError_('none', [mainNote, backupNote].filter(Boolean).join(' · ') || 'no price source for this stock');
  };

  let stopReason = '';
  try {
    // 1) Find the EGX30 code once (it is not on the official EODHD list, so a few likely codes are tried).
    let indexSymbol = props.getProperty(PROP.indexSymbol);
    if (!indexSymbol && mainOk) {
      for (const candidate of main.indexCandidates) {
        let bars = [];
        try {
          bars = fetchBars_(main, key, candidate, backfillFrom, target);
        } catch (e) {
          if (e.kind !== 'symbol') throw e;
        }
        if (bars.length) {
          indexSymbol = candidate;
          save(INDEX_CODE, bars, priceSourceName_(main.name));
          break;
        }
      }
      indexSymbol = indexSymbol || INDEX_NONE;
      props.setProperty(PROP.indexSymbol, indexSymbol);
    }

    // 2) The index, stocks you own, then the rest — oldest prices first (this makes the rotation).
    const stocks = readStocks_(ss);
    const owned = ownedCodes_(ss, stocks);
    const job = code => ({ code, mainSymbol: main.symbol(code), backupSymbol: backup ? backup.symbol(code) : '' });
    const jobs = [];
    const mainIndex = indexSymbol && indexSymbol !== INDEX_NONE ? indexSymbol : '';
    const backupIndex = backup && backup.indexCandidates.length ? backup.indexCandidates[0] : '';
    if (mainIndex || backupIndex) jobs.push({ code: INDEX_CODE, mainSymbol: mainIndex, backupSymbol: backupIndex, core: true });
    owned.forEach(code => jobs.push(Object.assign(job(code), { core: true })));
    coreCodes = owned.slice();
    coreCount = owned.length;
    const others = stocks.map(s => s.code)
      .concat(typeof marketCodesForPrices_ === 'function' ? marketCodesForPrices_(ss) : [])
      .filter((code, i, all) => owned.indexOf(code) === -1 && all.indexOf(code) === i);
    others.sort((x, y) => (lastDate(x) < lastDate(y) ? -1 : lastDate(x) > lastDate(y) ? 1 : 0))
      .forEach(code => jobs.push(job(code)));

    // A press of "Update prices now" soon after a check that found today's prices unpublished would only waste a call.
    const probeKey = target + ':';
    const lastProbe = String(props.getProperty(PROP.probe) || '');
    const coreBehind = jobs.some(j => j.core && lastDate(j.code) < target);
    if (options.probe && options.manual && coreBehind && lastProbe.indexOf(probeKey) === 0 &&
      Date.now() - Number(lastProbe.slice(probeKey.length)) < PRICE_PROBE_GAP_MS) {
      result.waiting = true;
      result.throttled = true;
      stopReason = `prices for ${target} are not published yet (checked at ` +
        Utilities.formatDate(new Date(Number(lastProbe.slice(probeKey.length))), CAIRO, 'HH:mm') + ') — they usually appear in the evening';
      jobs.length = 0;
    }

    let firstFetch = true;
    for (const j of jobs) {
      const last = lastDate(j.code);
      if (last >= target) {
        statuses[j.code] = statuses[j.code] || '✓ up to date';
        continue;
      }
      if (!mainOk && !backupOk) {
        stopReason = mainNote + ' — the rest loads tomorrow';
        break;
      }
      if (Date.now() > options.deadline) {
        result.incomplete = true;
        stopReason = 'more prices will load in a minute';
        break;
      }
      let got;
      try {
        got = fetchJob(j, last ? addDaysKey_(last, 1) : backfillFrom);
      } catch (e) {
        if (e.kind === 'none') {
          stopReason = e.message + ' — the rest loads tomorrow';
          break;
        }
        statuses[j.code] = (e.kind === 'skip' ? '… ' : '✗ ') + e.message;
        continue;
      }
      const added = save(j.code, got.bars, priceSourceName_(got.backup ? backup.name : main.name));
      const nowLast = lastDate(j.code);
      const via = got.backup ? ' · backup source' : '';
      statuses[j.code] = (nowLast >= target ? `✓ updated (+${added} day${added === 1 ? '' : 's'})` :
        `… no price for ${target} yet` + (added ? ` (+${added} older days)` : '')) + via;
      if (options.probe && firstFetch && nowLast < target) {
        result.waiting = true;
        stopReason = `prices for ${target} are not published yet — ` + (options.manual ? 'the automatic update tries at 18:00, 20:00 and 22:00' : 'trying again later');
        props.setProperty(PROP.probe, probeKey + Date.now());
        break;
      }
      firstFetch = false;
    }
  } catch (e) {
    stopReason = e.kind === 'limit' ? 'free daily limit reached — the rest loads tomorrow' :
      e.kind === 'key' ? 'the price key was not accepted — check EODHD_API_KEY' : e.message;
  }

  if (newRows.length) {
    const sheet = ss.getSheetByName(P4_TAB.PRICES);
    if (sheet.getRange(1, PRICE_SOURCE_COL).getValue() === '') sheet.getRange(1, PRICE_SOURCE_COL).setValue('Source').setFontWeight('bold');
    sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, PRICE_SOURCE_COL).setValues(newRows);
  }
  writeStockStatuses_(ss, statuses);
  if (typeof writeMarketStatuses_ === 'function') writeMarketStatuses_(ss, statuses);
  const behind = Object.keys(prices).filter(code => code !== INDEX_CODE && lastDate(code) < target).length;
  const notes = [stopReason, !stopReason && !mainOk ? mainNote : '', backupNote]
    .filter((n, i, all) => n && all.indexOf(n) === i && !(i === 2 && stopReason.indexOf(n) >= 0));
  const reached = coreCodes.map(lastDate).filter(Boolean).sort()[0] || target;
  result.message = (notes.length ? '⚠️ ' : '✓ ') +
    (reached >= target ? `Prices up to ${target}` : `Your stocks have closing prices up to ${reached} (${target} not loaded yet)`) +
    (behind && reached >= target ? ` (${behind} stock${behind > 1 ? 's' : ''} older — they refresh in rotation)` : '') +
    (notes.length ? ' · ' + notes.join(' · ') : '') +
    ` · ${callsUsedToday_()}/${main.dailyCallLimit} free EODHD calls used today` +
    (backupCount ? ` · ${backupCount} from the backup source (Yahoo, unofficial)` : '') +
    ' · end-of-day prices';
  writePriceStatus_(ss, result.message);
  return result;
}

/** Codes you own (start holdings or any trade), so their prices load before the watchlist. */
function ownedCodes_(ss, stocks) {
  const codes = stocks.filter(s => s.openShares > 0).map(s => s.code);
  readTrades_(ss, []).forEach(t => {
    if (codes.indexOf(t.code) === -1) codes.push(t.code);
  });
  return codes;
}

// ---------- Price check (are the saved closing prices the official ones?) ----------

const priceSourceName_ = name => ({ eodhd: 'EODHD', yahoo: 'Yahoo' })[name] || String(name || '');

/** Recent daily bars from Yahoo for many codes at once (free, unofficial): { CODE: [bars] }. range like '5d' or '1mo'. */
function yahooRecentBars_(list, range) {
  const out = {};
  for (let k = 0; k < list.length; k += 25) {
    const part = list.slice(k, k + 25);
    const responses = UrlFetchApp.fetchAll(part.map(s => ({
      url: `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s.symbol)}?range=${range}&interval=1d`,
      muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } })));
    responses.forEach((res, j) => {
      if (res.getResponseCode() !== 200) return;
      try {
        const bars = yahooBars_(JSON.parse(res.getContentText()), part[j].symbol).map(b => {
          const close = Number(b.close);
          const num = x => (x === '' || x === null || x === undefined || isNaN(Number(x)) ? close : Number(x));
          return { date: b.date, open: num(b.open), high: num(b.high), low: num(b.low), close, volume: Number(b.volume) || 0 };
        }).filter(b => b.close > 0);
        if (bars.length) out[part[j].code] = bars;
      } catch (e) {
        console.log(`Yahoo ${part[j].symbol}: ${e}`);
      }
    });
  }
  return out;
}

/**
 * One stock's check (pure, so it can be tested):
 *   bars   saved bars (Prices tab), other = bars from a second source, live = today's live quote (or null).
 * status: 'match' (≤ 0.5% apart), 'differs', 'nocheck' (the second source has no price for that day) or 'none' (nothing saved).
 * Yahoo and EODHD are NOT the official source, so 'match' only means "a second source agrees".
 * confirmed = you checked this close against the official close (EGX / Mubasher) and saved it as "You (official)".
 */
function priceCheckRow_(code, bars, other, otherName, live, latest, today) {
  const last = bars && bars.length ? bars[bars.length - 1] : null;
  const out = { code, saved: null, upToDate: false, other: null, otherName, diff: null, status: 'none', sameSource: false, confirmed: false, newer: null, live: null,
    link: `https://english.mubasher.info/markets/EGX/stocks/${encodeURIComponent(code)}` };
  if (live && live.key === today && (!last || last.date < today)) out.live = { price: live.price, ms: live.ms, src: live.src || '' };
  if (!last) return out;
  out.saved = { date: last.date, close: last.close, source: last.source || '' };
  out.upToDate = last.date >= latest;
  out.confirmed = last.source === PRICE_FIXED_BY_YOU;
  out.sameSource = /^yahoo/i.test(last.source || '') && /^yahoo/i.test(otherName || '');
  const same = (other || []).filter(b => b.date === last.date)[0];
  if (same) {
    out.other = { date: same.date, close: same.close };
    out.diff = same.close / last.close - 1;
    out.status = Math.abs(out.diff) <= PRICE_MATCH_TOLERANCE + 1e-9 ? 'match' : 'differs';
  } else {
    out.status = 'nocheck';
  }
  const newest = (other || []).filter(b => b.date > last.date && b.date <= latest).slice(-1)[0];
  if (newest) out.newer = { date: newest.date, close: newest.close };
  return out;
}

/** Checks the saved closing prices of these codes against Yahoo (free) → { latest, rows, note }. */
function priceCheck_(ss, codes) {
  const now = new Date();
  const today = dayKey_(now);
  const hour = Number(Utilities.formatDate(now, CAIRO, 'H'));
  const holidays = readHolidays_(ss);
  const latest = latestTradingDay_(today, hour, holidays);
  const saved = readPrices_(ss);
  const live = typeof liveQuotes_ === 'function' ? liveQuotes_(today) : {};
  const yahoo = yahooRecentBars_(codes.map(code => ({ code, symbol: code + '.CA' })), '1mo');
  const rows = codes.map(code => priceCheckRow_(code, saved[code] || [], yahoo[code] || [], 'Yahoo', live[code], latest, today));
  const minutes = hour * 60 + Number(Utilities.formatDate(now, CAIRO, 'm'));
  const trading = isTradingDay_(today, holidays);
  let note = '';
  if (trading && minutes < 10 * 60) note = 'The market opens at 10:00. The prices shown are the saved closes of the last trading day — a good time to compare them with the official close.';
  else if (trading && minutes < 18 * 60) note = 'The market is open or just closed. During the day the app shows live prices (about 15 minutes delayed) and these change; ' +
    'the official closing prices load at about 18:00. For an exact match, check after 18:00 or on Friday/Saturday.';
  else note = 'Good time to check. Yahoo is only a second opinion, not the official source: compare each "saved close" with the official "Close" for the same date ' +
    '(EGX website or Mubasher), then tap "It matches the official close" or correct it.';
  return { latest, today, rows, note };
}

/** Uses 1 EODHD call (only if enough calls are left for the 18:00 prices) to read one day's close for one stock. */
function priceCheckEodhd_(code, dateKey) {
  const main = PRICE_PROVIDERS.eodhd;
  const key = PropertiesService.getScriptProperties().getProperty(main.keyProperty);
  if (!key) throw new Error('There is no EODHD key, so this check is not possible.');
  if (callsUsedToday_() + 1 + PRICE_CHECK_RESERVE > main.dailyCallLimit) {
    throw new Error(`Only ${Math.max(0, main.dailyCallLimit - callsUsedToday_())} EODHD calls are left today and they are kept for the closing prices. Try again tomorrow (they reset at 2 am).`);
  }
  const bars = fetchBars_(Object.assign({ name: 'eodhd' }, main), key, main.symbol(code), dateKey, dateKey);
  return bars.filter(b => b.date === dateKey)[0] || null;
}

/**
 * "Correct this price": sets one day's close (from the official source) and marks it "You (official)".
 * An existing day is corrected; a missing day can be added only for the latest trading day.
 */
function fixPrice_(ss, code, dateKey, close) {
  code = String(code || '').trim().toUpperCase();
  dateKey = String(dateKey || '').trim();
  close = Math.round(Number(close) * 1000) / 1000;
  if (!/^[A-Z0-9^.]{2,12}$/.test(code)) throw new Error('Unknown stock code.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new Error('The date must look like 2026-12-24.');
  if (!(close > 0) || close > 1000000) throw new Error('Type the official closing price, for example 81.60.');
  const sheet = ss.getSheetByName(P4_TAB.PRICES);
  if (sheet.getRange(1, PRICE_SOURCE_COL).getValue() === '') sheet.getRange(1, PRICE_SOURCE_COL).setValue('Source').setFontWeight('bold');
  const last = sheet.getLastRow();
  const keys = last >= 2 ? sheet.getRange(2, 1, last - 1, 2).getValues() : [];
  let at = -1;
  keys.forEach((r, k) => {
    const d = r[0] instanceof Date ? dayKey_(r[0]) : String(r[0]).trim();
    if (d === dateKey && String(r[1]).trim().toUpperCase() === code) at = k + 2;
  });
  if (at > 0) {
    const r = sheet.getRange(at, 3, 1, 7).getValues()[0];
    const oldClose = Number(r[3]);
    const ratio = oldClose > 0 && Number(r[4]) > 0 ? Number(r[4]) / oldClose : 1;
    const high = Math.max(Number(r[1]) || close, close);
    const low = Math.min(Number(r[2]) || close, close);
    sheet.getRange(at, 4, 1, 4).setValues([[high, low, close, Math.round(close * ratio * 1000) / 1000]]);
    sheet.getRange(at, PRICE_SOURCE_COL).setValue(PRICE_FIXED_BY_YOU);
    return { added: false, before: oldClose };
  }
  const now = new Date();
  const latest = latestTradingDay_(dayKey_(now), Number(Utilities.formatDate(now, CAIRO, 'H')), readHolidays_(ss));
  if (dateKey !== latest) throw new Error(`There is no saved price for ${code} on ${dateKey}. You can only add a missing price for the latest trading day (${latest}).`);
  sheet.getRange(last + 1, 1, 1, PRICE_SOURCE_COL).setValues([[dateKey, code, close, close, close, close, close, 0, PRICE_FIXED_BY_YOU]]);
  return { added: true, before: null };
}

function writeStockStatuses_(ss, statuses) {
  const sheet = ss.getSheetByName(P4_TAB.STOCKS);
  readStocks_(ss).forEach(s => {
    if (statuses[s.code]) sheet.getRange(s.row, SC.status).setValue(statuses[s.code]);
  });
}

function writePriceStatus_(ss, message) {
  const sheet = ss.getSheetByName(P4_TAB.PORTFOLIO);
  if (sheet) {
    sheet.getRange(PF.status).setValue(
      message + ' · checked ' + Utilities.formatDate(new Date(), CAIRO, 'EEE d MMM HH:mm'));
  }
}

// ---------- Portfolio math (pure functions; money in piasters = whole numbers, never floats) ----------

const toPiasters_ = egp => Math.round(Number(egp) * 100);

/** Opening holdings (Stocks tab) + trades (form) → events sorted by date. */
function buildEvents_(stocks, trades, fallbackStart) {
  const events = stocks.filter(s => s.openShares > 0 && s.openPrice > 0).map(s => ({
    key: s.start || fallbackStart, seq: 0, code: s.code, side: SIDE.OPEN, shares: s.openShares,
    amount: toPiasters_(s.openShares * s.openPrice),
  }));
  trades.forEach(t => events.push({ key: t.key, seq: Number(t.seq) || 1, code: t.code, side: t.side, shares: t.shares,
    amount: toPiasters_(t.amount) }));
  return events.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.seq - b.seq));
}

/**
 * Average-cost method: a buy adds its full amount (fees included) to the cost; a sell removes the
 * average cost of the shares sold, and "profit from sales" = what you received − that cost.
 */
function applyTrade_(pos, event, problems) {
  if (event.side === SIDE.BUY || event.side === SIDE.OPEN) {
    pos.shares += event.shares;
    pos.cost += event.amount;
    return;
  }
  if (pos.shares <= 0) {
    problems.push(`${event.key}: sold ${event.shares} ${event.code} but you held none — this sale was ignored.`);
    return;
  }
  let sold = event.shares;
  let received = event.amount;
  if (sold > pos.shares) {
    problems.push(`${event.key}: sold ${sold} ${event.code} but you held only ${pos.shares} — counted as ${pos.shares}.`);
    received = Math.round(received * pos.shares / sold);
    sold = pos.shares;
  }
  const costOut = Math.round(pos.cost * sold / pos.shares);
  pos.cost -= costOut;
  pos.shares -= sold;
  pos.realized += received - costOut;
}

/** → { positions: { CODE: { code, shares, cost, realized } }, problems: [] } */
function computePositions_(events) {
  const positions = {};
  const problems = [];
  events.forEach(e => {
    const pos = positions[e.code] = positions[e.code] || { code: e.code, shares: 0, cost: 0, realized: 0 };
    applyTrade_(pos, e, problems);
  });
  return { positions, problems };
}

/** Last bar on or before `key` (bars sorted by date), or null. */
function barOnOrBefore_(bars, key) {
  let lo = 0;
  let hi = (bars || []).length - 1;
  let found = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].date <= key) {
      found = bars[mid];
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/**
 * Daily history from the first event. "My stocks" is a time-weighted index (start = 100):
 * each day's return ignores money you put in or took out, so buying more does not look like profit.
 *   day return = (value today − money put in today − value yesterday) / value yesterday
 * Returns rows [dateKey, valueEGP, flowEGP, dayReturn, myIndex, indexClose, indexNormalised].
 */
function computeHistory_(events, pricesByCode, indexBars, todayKey) {
  if (!events.length) return [];
  const firstKey = events[0].key;
  const days = {};
  Object.keys(pricesByCode).forEach(code => {
    if (code === INDEX_CODE) return;
    pricesByCode[code].forEach(b => {
      if (b.date >= firstKey && b.date <= todayKey) days[b.date] = true;
    });
  });
  const keys = Object.keys(days).sort();
  const positions = {};
  const problems = [];
  const rows = [];
  let next = 0;
  let prevValue = 0;
  let myIndex = 100;
  let indexStart = null;
  keys.forEach((day, i) => {
    let flow = 0;
    while (next < events.length && events[next].key <= day) {
      const e = events[next++];
      const pos = positions[e.code] = positions[e.code] || { code: e.code, shares: 0, cost: 0, realized: 0 };
      flow += e.side === SIDE.SELL ? -e.amount : e.amount;
      applyTrade_(pos, e, problems);
    }
    let value = 0;
    Object.keys(positions).forEach(code => {
      const pos = positions[code];
      if (pos.shares <= 0) return;
      const bar = barOnOrBefore_(pricesByCode[code], day);
      value += bar ? Math.round(pos.shares * bar.close * 100) : pos.cost; // No price yet → valued at cost.
    });
    const dayReturn = i > 0 && prevValue > 0 ? (value - flow - prevValue) / prevValue : 0;
    myIndex *= 1 + dayReturn;
    const indexBar = barOnOrBefore_(indexBars, day);
    if (indexBar && indexStart === null) indexStart = indexBar.close;
    rows.push([day, value / 100, flow / 100, dayReturn, myIndex, indexBar ? indexBar.close : '',
      indexBar && indexStart ? indexBar.close / indexStart * 100 : '']);
    prevValue = value;
  });
  return rows;
}

/**
 * How to get `need` EGP out of Thndr: Thndr cash first, then sell. With Phase 5 scores, the weakest
 * stock (lowest score) is sold first; without them, the biggest holding first.
 * holdings: [{ code, shares, price, score? }] (price in EGP). Returns lines of plain English.
 */
function planWithdrawal_(need, cash, holdings) {
  const plan = planWithdrawalSteps_(need, cash, holdings);
  const lines = [];
  if (plan.fromCash > 0) lines.push(`1. Withdraw ${egp_(plan.fromCash)} EGP from Thndr cash (no selling needed for this part).`);
  plan.sells.forEach(s => lines.push(`${lines.length + 1}. Sell ${s.shares} ${s.code} (about ${egp_(s.value)} EGP at ${s.price}) — ${s.why}.`));
  if (plan.short > 0) lines.push(`⚠️ Even selling everything leaves you ${egp_(plan.short)} EGP short.`);
  plan.notes.forEach(n => lines.push(n));
  return lines;
}

/** The same plan as data (the My Money app uses it): { fromCash, sells: [{ code, shares, price, value, why }], short, notes }. */
function planWithdrawalSteps_(need, cash, holdings) {
  const plan = { fromCash: 0, sells: [], short: 0, notes: [] };
  if (!(need > 0)) return plan;
  plan.fromCash = Math.min(need, Math.max(0, cash));
  let left = Math.round((need - plan.fromCash) * 100) / 100;
  const byTrend = holdings.some(h => typeof h.score === 'number');
  const scoreOf = h => (typeof h.score === 'number' ? h.score : 99);
  const sorted = holdings.filter(h => h.shares > 0 && h.price > 0)
    .sort((a, b) => (byTrend && scoreOf(a) !== scoreOf(b) ? scoreOf(a) - scoreOf(b) : b.shares * b.price - a.shares * a.price));
  for (const h of sorted) {
    if (left <= 0) break;
    const shares = Math.min(h.shares, Math.ceil(left / h.price));
    const value = Math.round(shares * h.price * 100) / 100;
    const why = byTrend ? `its technical score is ${scoreOf(h) === 99 ? 'unknown' : h.score + '/100'} (average of its short- and long-term grades), ` +
      'the weakest you have left' : 'your biggest holding left';
    plan.sells.push({ code: h.code, shares, price: h.price, value, why });
    left = Math.round((left - value) * 100) / 100;
  }
  if (left > 0) plan.short = left;
  if (plan.sells.length || plan.short > 0) {
    plan.notes.push('Sale money arrives after 2 trading days (T+2). Thndr "Instant Settlement" makes it usable now for ' +
      '0.3% (min 5 EGP). Fees lower what you receive slightly, so sell a little extra.');
    plan.notes.push(byTrend ? 'Weakest technical score first = keep the stocks the analyst grades best (see the Scanner tab).' :
      'This simple rule sells the biggest holding first.');
  }
  return plan;
}

// ---------- Portfolio tab ----------

/** Net worth = accounts + stocks (+ funds and gold at today's price, from Phase 8). */
function portfolioNetWorthFormula_() {
  return `=Accounts!B1+B${PF.value}` + (typeof planNetWorthExtra_ === 'function' ? '+' + planNetWorthExtra_() : '');
}

function buildPortfolioTab_(ss) {
  let sheet = ss.getSheetByName(P4_TAB.PORTFOLIO);
  if (!sheet) sheet = ss.insertSheet(P4_TAB.PORTFOLIO);
  const need = sheet.getRange(PF.needRow, 2).getValue(); // Keep what you typed in the withdrawal helper.
  sheet.getCharts().forEach(chart => sheet.removeChart(chart));
  sheet.getRange(1, 1, PF.watchLast, POSITION_HEADERS.length).clearFormat();

  sheet.getRange('A1').setValue('My Thndr portfolio').setFontWeight('bold').setFontSize(14);
  if (sheet.getRange(PF.status).getValue() === '') sheet.getRange(PF.status).setValue('Prices not loaded yet.');
  sheet.getRange(PF.status).setFontColor('#5f6368');
  sheet.getRange(PF.calcTime).setFontColor('#5f6368');
  const heading = (row, text) => {
    sheet.getRange(row, 1, 1, POSITION_HEADERS.length).setBackground(HEADING_COLOR).setFontWeight('bold');
    sheet.getRange(row, 1).setValue(text);
  };
  heading(4, 'SUMMARY (EGP)');

  const thndrCash = `SUMIF(Accounts!$A$5:$A$54,"${THNDR_ACCOUNT}",Accounts!$F$5:$F$54)`;
  const posCol = col => `${columnLetter_(col)}$${PF.posFirst}:${columnLetter_(col)}$${PF.posLast}`;
  const P = c => `Planned!$${c}$${PLANNED_FIRST_ROW}:$${c}$${PLANNED_LAST_ROW}`;
  const planned30 = `ARRAYFORMULA(SUMPRODUCT((${P('A')}<>"")*(${P('F')}<>"Done")*(${P('F')}<>"Dropped")*` +
    `ISNUMBER(${P('E')})*(${P('E')}<=TODAY()+30)*IF(ISNUMBER(${P('B')}),${P('B')},0)))`;
  const monthLeft = `SUMIFS(Budgets!$E$${BUDGET_FIRST_ROW}:$E$${BUDGET_LAST_ROW},Budgets!$A$${BUDGET_FIRST_ROW}:$A$${BUDGET_LAST_ROW},` +
    `"${ALL_SPENDING}",Budgets!$B$${BUDGET_FIRST_ROW}:$B$${BUDGET_LAST_ROW},"Monthly")`;
  const summary = [ // [row, label, B, C]
    [PF.value, 'Stocks value now', `=SUM(${posCol(8)})`, ''],
    [PF.cash, 'Thndr cash (not invested)', `=${thndrCash}`, ''],
    [PF.total, 'Total in Thndr', `=B${PF.value}+B${PF.cash}`, ''],
    [PF.cost, 'What the shares you hold cost you', `=SUM(${posCol(6)})`, ''],
    [PF.unrealized, 'Profit/loss not sold yet (B) and % (C)', `=B${PF.value}-B${PF.cost}`,
      `=IF(B${PF.cost}>0,B${PF.unrealized}/B${PF.cost},"")`],
    [PF.realized, 'Profit/loss from sales so far', '', ''],
    [PF.today, 'Last trading day change (B) and % (C)', `=SUM(${posCol(13)})`,
      `=IF(B${PF.value}-B${PF.today}>0,B${PF.today}/(B${PF.value}-B${PF.today}),"")`],
    [PF.ret, 'Return since start: my stocks (B) vs EGX30 index (C)', '', ''],
    [PF.netWorth, 'Net worth including stocks', portfolioNetWorthFormula_(), ''],
    [PF.invest, '💡 Money you could invest now', `=MAX(0,Budgets!B${DUES.cash}+B${PF.cash}-Budgets!B${DUES.card}-` +
      `Budgets!B${DUES.valu}-MAX(0,${monthLeft})-${planned30})`,
      'How: cash + bank + Thndr cash − card and Valu due in 30 days − rest of this month\'s spending limit − planned items'],
    [PF.start, 'Tracking since', '', ''],
  ];
  summary.forEach(([row, label, formulaB, c]) => {
    sheet.getRange(row, 1).setValue(label);
    if (formulaB) sheet.getRange(row, 2).setFormula(formulaB);
    if (c.charAt(0) === '=') sheet.getRange(row, 3).setFormula(c);
    else if (c) sheet.getRange(row, 3).setValue(c).setFontColor('#5f6368');
  });
  sheet.getRange(PF.value, 2, PF.netWorth - PF.value + 2, 1).setNumberFormat(EGP_FORMAT);
  sheet.getRange(PF.unrealized, 3).setNumberFormat('0.0%');
  sheet.getRange(PF.today, 3).setNumberFormat('0.0%');
  sheet.getRange(PF.ret, 2, 1, 2).setNumberFormat('0.0%');
  sheet.getRange(PF.start, 2).setNumberFormat(DATE_FORMAT);
  sheet.getRange(PF.invest, 1, 1, 2).setFontWeight('bold');

  sheet.getRange(PF.posHeader, 1, 1, POSITION_HEADERS.length).setValues([POSITION_HEADERS])
    .setFontWeight('bold').setBackground(HEADING_COLOR).setWrap(true);
  const posRows = PF.posLast - PF.posFirst + 1;
  sheet.getRange(PF.posFirst, 4, posRows, 1).setNumberFormat('#,##0');
  sheet.getRange(PF.posFirst, 5, posRows, 1).setNumberFormat('#,##0.00');
  sheet.getRange(PF.posFirst, 6, posRows, 1).setNumberFormat(EGP_FORMAT);
  sheet.getRange(PF.posFirst, 7, posRows, 1).setNumberFormat('#,##0.00');
  sheet.getRange(PF.posFirst, 8, posRows, 2).setNumberFormat(EGP_FORMAT);
  sheet.getRange(PF.posFirst, 10, posRows, 3).setNumberFormat('0.0%');
  sheet.getRange(PF.posFirst, 13, posRows, 2).setNumberFormat(EGP_FORMAT);
  sheet.getRange(PF.posFirst, 15, posRows, 1).setNumberFormat(DATE_FORMAT);
  sheet.getRange(PF.posFirst, 3, posRows, 1).setHorizontalAlignment('right');
  sheet.getRange(PF.problems, 1).setFontColor('#c5221f').setWrap(false);

  heading(PF.needRow - 1, 'NEED CASH FROM THNDR? Type the amount in the yellow cell');
  sheet.getRange(PF.needRow, 1).setValue('Amount I need (EGP)');
  sheet.getRange(PF.needRow, 2).setValue(need).setBackground(INPUT_COLOR).setNumberFormat(EGP_FORMAT);

  heading(PF.watchHeader - 1, 'ALL MY STOCKS AND WATCHLIST (end-of-day prices)');
  sheet.getRange(PF.watchHeader, 1, 1, WATCH_HEADERS.length).setValues([WATCH_HEADERS])
    .setFontWeight('bold').setBackground(HEADING_COLOR).setWrap(true);
  const watchRows = PF.watchLast - PF.watchFirst + 1;
  sheet.getRange(PF.watchFirst, 4, watchRows, 1).setNumberFormat('#,##0.00');
  sheet.getRange(PF.watchFirst, 5, watchRows, 3).setNumberFormat('0.0%');
  sheet.getRange(PF.watchFirst, 8, watchRows, 2).setNumberFormat('#,##0.00');
  sheet.getRange(PF.watchFirst, 10, watchRows, 1).setNumberFormat(DATE_FORMAT);
  sheet.getRange(PF.watchFirst, 3, watchRows, 1).setHorizontalAlignment('right');

  sheet.setColumnWidth(1, 300);
  sheet.setColumnWidths(2, 2, 190);
  sheet.setColumnWidths(4, POSITION_HEADERS.length - 3, 95);
  sheet.setFrozenRows(0);
  sheet.insertChart(sheet.newChart()
    .asPieChart()
    .addRange(sheet.getRange(PF.posFirst, 1, posRows, 1))
    .addRange(sheet.getRange(PF.posFirst, 8, posRows, 1))
    .setPosition(4, POSITION_HEADERS.length + 2, 0, 0)
    .setOption('title', 'Where my stock money is (by value)')
    .setOption('pieHole', 0.4)
    .build());
}

/** Recalculates the Stocks price columns, Portfolio tab and Portfolio history from the sheet data. */
function refreshPortfolio_(ss) {
  const sheet = ss.getSheetByName(P4_TAB.PORTFOLIO);
  if (!sheet) return;
  const todayKey = dayKey_(new Date());
  const toDate = key => (key ? dateParts_(...key.split('-').map(Number)).date : '');
  const problems = [];
  const stocks = readStocks_(ss);
  const names = {};
  stocks.forEach(s => (names[s.code] = s));
  const trades = readTrades_(ss, problems);
  const events = buildEvents_(stocks, trades, todayKey);
  const { positions, problems: mathProblems } = computePositions_(events);
  problems.push(...mathProblems);
  const prices = readPrices_(ss);
  const lastBars = code => {
    const bars = prices[code] || [];
    return { last: bars[bars.length - 1] || null, prev: bars[bars.length - 2] || null };
  };

  // Stocks tab: automatic price columns.
  const stockSheet = ss.getSheetByName(P4_TAB.STOCKS);
  const stockRows = STOCK_LAST_ROW - STOCK_FIRST_ROW + 1;
  const autoCols = [];
  for (let i = 0; i < stockRows; i++) autoCols.push(['', '', '']);
  stocks.forEach(s => {
    const { last, prev } = lastBars(s.code);
    autoCols[s.row - STOCK_FIRST_ROW] = [last ? last.close : '', prev ? prev.close : '', last ? toDate(last.date) : ''];
  });
  stockSheet.getRange(STOCK_FIRST_ROW, SC.close, stockRows, 3).setValues(autoCols);

  // Current price: the newest automatic close; "My price" only when no automatic price exists
  // (an old typed price must never freeze the value, the advice or the withdrawal plan).
  // Phase 9: a live price from today (about 15 minutes delayed) wins until today's closing price is loaded.
  const live = typeof liveQuotes_ === 'function' ? liveQuotes_(todayKey) : {};
  let usedLive = false;
  const priceOf = code => {
    const manual = names[code] && names[code].manual;
    const { last, prev } = lastBars(code);
    const q = live[code];
    if (q && (!last || q.key > last.date)) {
      const base = q.prev || (last ? last.close : 0);
      usedLive = true;
      return { price: q.price, date: '', live: Utilities.formatDate(new Date(q.ms), CAIRO, 'HH:mm'),
        dayPct: base ? q.price / base - 1 : '', change: base ? q.price - base : 0 };
    }
    if (!last) return manual ? { price: manual, date: '', dayPct: '', change: 0, manual: true } : null;
    return { price: last.close, date: last.date, dayPct: prev ? last.close / prev.close - 1 : '', change: prev ? last.close - prev.close : 0 };
  };
  stocks.forEach(s => {
    const { last } = lastBars(s.code);
    if (s.manual && last && s.manual !== last.close) {
      problems.push(`${s.code}: your "My price" ${s.manual} is not used — the automatic price ${last.close} of ${last.date} is. Clear it on the Stocks tab if you like.`);
    }
  });

  // Positions you hold now.
  let realized = 0;
  const held = [];
  Object.keys(positions).forEach(code => {
    const pos = positions[code];
    realized += pos.realized;
    if (pos.shares <= 0) return;
    const p = priceOf(code);
    if (!p) problems.push(`${code}: no price yet — valued at what it cost you until prices load.`);
    const cost = pos.cost / 100;
    const price = p ? p.price : cost / pos.shares;
    held.push({ code, shares: pos.shares, cost, price, value: Math.round(pos.shares * price * 100) / 100,
      realized: pos.realized / 100, p });
  });
  held.sort((a, b) => b.value - a.value);
  const totalValue = held.reduce((sum, h) => sum + h.value, 0);
  const posRows = PF.posLast - PF.posFirst + 1;
  if (held.length > posRows) problems.push(`Only the ${posRows} biggest holdings are listed (the totals include all).`);
  const rows = held.slice(0, posRows).map(h => {
    const n = names[h.code] || {};
    const pl = h.value - h.cost;
    return [h.code, n.en || '', n.ar || '', h.shares, h.cost / h.shares, h.cost, h.price, h.value, pl,
      h.cost > 0 ? pl / h.cost : '', totalValue > 0 ? h.value / totalValue : '',
      h.p ? h.p.dayPct : '', h.p && h.p.change ? Math.round(h.shares * h.p.change * 100) / 100 : 0,
      h.realized, h.p && h.p.date ? toDate(h.p.date) : h.p && h.p.live ? 'live ' + h.p.live : (h.p && h.p.manual ? 'my price' : '')];
  });
  // Shares no longer held still count in "profit from sales" (they are not in the table).
  sheet.getRange(PF.posFirst, 1, posRows, POSITION_HEADERS.length).clearContent();
  if (rows.length) sheet.getRange(PF.posFirst, 1, rows.length, POSITION_HEADERS.length).setValues(rows);
  sheet.getRange(PF.problems, 1).setValue(problems.length ? '⚠️ ' + problems.slice(0, 5).join('  ·  ') +
    (problems.length > 5 ? `  · (+${problems.length - 5} more)` : '') : '');

  // History and return vs EGX30.
  const history = computeHistory_(events, prices, prices[INDEX_CODE] || [], todayKey);
  const historySheet = ss.getSheetByName(P4_TAB.HISTORY);
  if (historySheet.getLastRow() > 1) historySheet.getRange(2, 1, historySheet.getLastRow() - 1, 7).clearContent();
  if (history.length) historySheet.getRange(2, 1, history.length, 7).setValues(history.map(r => [toDate(r[0])].concat(r.slice(1))));
  const lastHistory = history[history.length - 1];
  sheet.getRange(PF.realized, 2).setValue(realized / 100);
  sheet.getRange(PF.ret, 2, 1, 2).setValues([[
    lastHistory ? lastHistory[4] / 100 - 1 : '',
    lastHistory && lastHistory[6] !== '' ? lastHistory[6] / 100 - 1 : '',
  ]]);
  sheet.getRange(PF.start, 2).setValue(events.length ? toDate(events[0].key) : '');

  // Watchlist: every stock on the Stocks tab.
  const watchRows = PF.watchLast - PF.watchFirst + 1;
  const watch = stocks.slice(0, watchRows).map(s => {
    const bars = prices[s.code] || [];
    const last = bars[bars.length - 1];
    if (!last) return [s.code, s.en, s.ar, '', '', '', '', '', '', ''];
    const prev = bars[bars.length - 2];
    const ago = days => {
      const bar = barOnOrBefore_(bars, addDaysKey_(last.date, -days));
      return bar ? last.close / bar.close - 1 : '';
    };
    const year = bars.filter(b => b.date > addDaysKey_(last.date, -365));
    return [s.code, s.en, s.ar, last.close, prev ? last.close / prev.close - 1 : '', ago(30), ago(365),
      Math.max(...year.map(b => b.high)), Math.min(...year.map(b => b.low)), toDate(last.date)];
  });
  sheet.getRange(PF.watchFirst, 1, watchRows, WATCH_HEADERS.length).clearContent();
  if (watch.length) sheet.getRange(PF.watchFirst, 1, watch.length, WATCH_HEADERS.length).setValues(watch);

  // Withdrawal helper.
  SpreadsheetApp.flush();
  const need = Number(sheet.getRange(PF.needRow, 2).getValue()) || 0;
  const cash = Number(sheet.getRange(PF.cash, 2).getValue()) || 0;
  if (typeof latestScores_ === 'function') {
    const scores = latestScores_(prices, held.map(h => h.code));
    held.forEach(h => {
      if (typeof scores[h.code] === 'number') h.score = scores[h.code];
    });
  }
  const plan = planWithdrawal_(need, cash, held).slice(0, PF.helperLast - PF.helperFirst + 1);
  const helperRows = PF.helperLast - PF.helperFirst + 1;
  sheet.getRange(PF.helperFirst, 1, helperRows, 1).clearContent();
  if (plan.length) sheet.getRange(PF.helperFirst, 1, plan.length, 1).setValues(plan.map(l => [l]));
  sheet.getRange(PF.calcTime).setValue('Calculated ' + Utilities.formatDate(new Date(), CAIRO, 'EEE d MMM HH:mm') +
    (usedLive ? ' · some prices are live (about 15 minutes delayed); closing prices replace them after the market closes.' :
      ' · prices are end-of-day (after the market closes), not live.'));
}

// ---------- Dashboard and email ----------

function addPortfolioToDashboard_(ss) {
  const sheet = ss.getSheetByName(P2_TAB.DASH);
  const top = DASH_INSERT_AT + DASH_INSERTED_ROWS;
  if (sheet.getRange(top, 1).getValue() !== P4_DASH_HEADING) sheet.insertRowsBefore(top, P4_DASH_ROWS);
  sheet.getRange(top, 1, P4_DASH_ROWS, 3).clear();
  const pf = cell => `='${P4_TAB.PORTFOLIO}'!${cell}`;
  const rows = [
    [P4_DASH_HEADING, '', ''],
    ['Stocks value', pf(`B${PF.value}`), ''],
    ['Thndr cash (not invested)', pf(`B${PF.cash}`), ''],
    ['Last trading day change', pf(`B${PF.today}`), pf(`C${PF.today}`)],
    ['Profit/loss not sold yet', pf(`B${PF.unrealized}`), pf(`C${PF.unrealized}`)],
    ['Profit/loss from sales', pf(`B${PF.realized}`), ''],
    ['Return since start: me (B) vs EGX30 (C)', pf(`B${PF.ret}`), pf(`C${PF.ret}`)],
    ['Net worth including stocks', pf(`B${PF.netWorth}`), ''],
    ['💡 Money you could invest now', pf(`B${PF.invest}`), ''],
    [pf(PF.status), '', ''],
    ['MY STOCKS (value · profit/loss %)', '', ''],
  ];
  for (let i = 0; i < P4_DASH_HOLDINGS; i++) {
    const r = PF.posFirst + i;
    const p = c => `'${P4_TAB.PORTFOLIO}'!${c}${r}`;
    rows.push([`=IF(${p('A')}="","",${p('A')}&" · "&${p('B')}&" · "&${p('C')})`, `=IF(${p('A')}="","",${p('H')})`,
      `=IF(${p('A')}="","",${p('J')})`]);
  }
  while (rows.length < P4_DASH_ROWS) rows.push(['', '', '']);
  sheet.getRange(top, 1, P4_DASH_ROWS, 3).setValues(rows);
  [0, 10].forEach(i => sheet.getRange(top + i, 1, 1, 3).setBackground(HEADING_COLOR).setFontWeight('bold'));
  sheet.getRange(top + 1, 2, P4_DASH_ROWS - 1, 1).setNumberFormat(EGP_FORMAT).setHorizontalAlignment('right');
  sheet.getRange(top + 1, 3, P4_DASH_ROWS - 1, 1).setNumberFormat('0.0%').setHorizontalAlignment('right');
  sheet.getRange(top + 6, 2).setNumberFormat('0.0%');
  sheet.getRange(top + 8, 1, 1, 2).setFontWeight('bold');
  sheet.getRange(top + 9, 1).setFontColor('#5f6368').setFontSize(9);

  // The Phase 2 "net position" line does not include stocks; say so now that stocks have their own line.
  const labels = sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues().map(r => r[0]);
  const old = labels.indexOf('Net position (stocks added in Phase 4)');
  if (old !== -1) sheet.getRange(old + 1, 1).setValue('Net position without stocks (see "Net worth including stocks")');
}

/** HTML for the daily email (Phase3.gs adds it when Phase 4 exists). */
function portfolioEmailSection_(ss) {
  const sheet = ss.getSheetByName(P4_TAB.PORTFOLIO);
  if (!sheet) return '';
  const v = cell => sheet.getRange(cell).getValue();
  const signed = n => (Number(n) > 0 ? '+' : '') + egp_(n);
  const pctText = n => (n === '' ? '—' : (Number(n) > 0 ? '+' : '') + (Number(n) * 100).toFixed(1) + '%');
  const lines = [
    ['Stocks value', egp_(v(`B${PF.value}`))],
    ['Thndr cash', egp_(v(`B${PF.cash}`))],
    ['Last trading day change', `${signed(v(`B${PF.today}`))} (${pctText(v(`C${PF.today}`))})`],
    ['Profit/loss not sold yet', `${signed(v(`B${PF.unrealized}`))} (${pctText(v(`C${PF.unrealized}`))})`],
    ['Profit/loss from sales', signed(v(`B${PF.realized}`))],
    ['Return since start: me vs EGX30', `${pctText(v(`B${PF.ret}`))} vs ${pctText(v(`C${PF.ret}`))}`],
    ['💡 Money you could invest now', egp_(v(`B${PF.invest}`))],
  ].map(([a, b]) => [esc_(a), esc_(b)]);
  const holdings = sheet.getRange(PF.posFirst, 1, PF.posLast - PF.posFirst + 1, POSITION_HEADERS.length).getValues()
    .filter(r => r[0] !== '')
    .map(r => [esc_(`${r[0]} · ${r[1]}`) + `<br><small dir="rtl">${esc_(r[2])}</small>`, egp_(r[7]),
      esc_(pctText(r[9])), esc_(pctText(r[11]))]);
  const problems = String(v(`A${PF.problems}`));
  return table_(['Portfolio', 'EGP'], lines, [1]) +
    table_(['Stock', 'Value', 'Profit/loss', 'Day'], holdings, [1, 2, 3]) +
    `<p style="color:#888;font-size:12px">${esc_(v(PF.status))}</p>` +
    (problems ? `<p style="color:#c5221f">${esc_(problems)}</p>` : '');
}

// ---------- Self-test (Investments > Run the portfolio math self-test) ----------

function testPortfolioMath() {
  const results = [];
  const check = (name, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    results.push(`${ok ? '✓' : '✗'} ${name}` + (ok ? '' : ` — got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`));
  };
  const ev = (key, seq, side, shares, amountEgp, code) =>
    ({ key, seq, code: code || 'TEST', side, shares, amount: toPiasters_(amountEgp) });

  // Average cost: buy 100 for 1,005 and 100 for 1,205, then sell 50 for 745.
  let r = computePositions_([ev('2025-01-05', 2, SIDE.BUY, 100, 1005), ev('2025-01-06', 3, SIDE.BUY, 100, 1205),
    ev('2025-01-07', 4, SIDE.SELL, 50, 745)]);
  check('average cost after a sale', [r.positions.TEST.shares, r.positions.TEST.cost, r.positions.TEST.realized],
    [150, 165750, 19250]);
  check('opening SCEM cost (1,205 × 87.72) in piasters',
    buildEvents_([{ code: 'SCEM', openShares: 1205, openPrice: 87.72, start: '2025-01-05' }], [], '')[0].amount, 10570260);
  r = computePositions_([ev('2025-01-05', 2, SIDE.BUY, 10, 100), ev('2025-01-06', 3, SIDE.SELL, 15, 150)]);
  check('selling more than you own is capped', [r.positions.TEST.shares, r.positions.TEST.realized, r.problems.length],
    [0, 0, 1]);

  // Time-weighted return: price 10 → 11 → 12, buying 10 more for 120 on day 3 is not counted as profit.
  const bars = [['2025-01-05', 10], ['2025-01-06', 11], ['2025-01-07', 12]].map(([date, close]) =>
    ({ date, close, high: close, low: close }));
  const h = computeHistory_([ev('2025-01-05', 0, SIDE.OPEN, 10, 100), ev('2025-01-07', 2, SIDE.BUY, 10, 120)],
    { TEST: bars }, [], '2025-01-31');
  check('time-weighted return ignores new money', Math.round(h[2][4] * 1000) / 1000, 120);
  check('history value on day 3', h[2][1], 240);

  // Fees from the amount Thndr shows.
  const answers = { [Q.TYPE]: STOCK_TRADE, [P4Q.SIDE]: SIDE.BUY, [P4Q.STOCK]: 'SCEM — Sinai Cement — أسمنت سيناء',
    [P4Q.SHARES]: 100, [P4Q.PRICE]: 87.5, [Q.AMOUNT]: 8765, [Q.DATE]: '' };
  const t = tradeFromAnswers_(title => (answers[title] === undefined ? '' : answers[title]), new Date(2025, 0, 5, 12), 2);
  check('trade code and fees', [t.code, t.fees, t.warning], ['SCEM', 15, '']);

  // EODHD calls for Market-list stocks you don't own (3 owned → always keep 4).
  check('spare call: trading day, your closing prices not loaded yet → no', sparePriceCallOk_(true, false, 0, 20, 3), false);
  check('spare call: trading day after your closing prices → yes (5 used)', sparePriceCallOk_(true, true, 5, 20, 3), true);
  check('spare call: keeps 1 + 3 calls for a manual press', [sparePriceCallOk_(false, false, 15, 20, 3), sparePriceCallOk_(false, false, 16, 20, 3)],
    [true, false]);

  // Withdrawal: 5,000 needed, 1,000 in Thndr cash, one stock at 10 → sell 400 shares.
  const plan = planWithdrawal_(5000, 1000, [{ code: 'TEST', shares: 1000, price: 10 }]);
  check('withdrawal plan', plan.slice(0, 2).map(l => l.split(' (')[0]),
    ['1. Withdraw 1,000 EGP from Thndr cash', '2. Sell 400 TEST']);

  // Trading days (Fri 3 Jan 2025, Sun 5 Jan 2025, Tue 7 Jan 2025 as a listed holiday).
  check('Friday → Thursday', latestTradingDay_('2025-01-03', 20, []), '2025-01-02');
  check('Sunday morning → Thursday', latestTradingDay_('2025-01-05', 10, []), '2025-01-02');
  check('Sunday evening → Sunday', latestTradingDay_('2025-01-05', 16, []), '2025-01-05');
  check('holiday → day before', latestTradingDay_('2025-01-07', 18, ['2025-01-07']), '2025-01-06');

  // Price check: saved 81.60 on Thursday vs the second source.
  const saved = [{ date: '2025-01-01', close: 80, source: 'EODHD' }, { date: '2025-01-02', close: 81.6, source: 'EODHD' }];
  const pc = (other, src, latest) => priceCheckRow_('SCEM', saved, other, src || 'Yahoo', null, latest || '2025-01-02', '2025-01-03');
  let c = pc([{ date: '2025-01-02', close: 81.6 }]);
  check('price check: same close → match', [c.status, c.upToDate, c.sameSource], ['match', true, false]);
  check('price check: 0.4% apart → match', pc([{ date: '2025-01-02', close: 81.92 }]).status, 'match');
  check('price check: 1% apart → differs', pc([{ date: '2025-01-02', close: 82.42 }]).status, 'differs');
  check('price check: no price that day', pc([{ date: '2025-01-01', close: 80 }]).status, 'nocheck');
  c = pc([{ date: '2025-01-02', close: 81.6 }, { date: '2025-01-05', close: 83 }], 'Yahoo', '2025-01-05');
  check('price check: newer close elsewhere, behind', [c.upToDate, c.newer && c.newer.date], [false, '2025-01-05']);
  check('price check: Yahoo vs Yahoo is not independent',
    priceCheckRow_('X', [{ date: '2025-01-02', close: 5, source: 'Yahoo' }], [], 'Yahoo', null, '2025-01-02', '2025-01-03').sameSource, true);
  check('price check: Yahoo agreeing is not "confirmed official"', c.confirmed, false);
  check('price check: confirmed by you vs the official close',
    priceCheckRow_('X', [{ date: '2025-01-02', close: 5, source: PRICE_FIXED_BY_YOU }], [], 'Yahoo', null, '2025-01-02', '2025-01-03').confirmed, true);

  const failed = results.filter(line => line.charAt(0) === '✗').length;
  console.log(results.join('\n'));
  notify_(failed ? `Self-test: ${failed} failed` : 'Self-test passed ✓', results.join('\n'));
  return failed;
}

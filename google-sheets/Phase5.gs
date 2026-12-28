/**
 * Personal Finance — Phase 5: daily market analysis, advice and stock alerts (educational).
 *
 * Add this as a FIFTH file in the same Apps Script project, then run setupPhase5 once.
 *
 * How it works (all on Google's servers — your computer can be off):
 *   1. About 18:00 Cairo time, Phase 4 loads the day's closing prices (Sunday–Thursday).
 *   2. Right after, this file analyses the EGX30 and every stock on the Stocks tab:
 *      trend, moving averages, RSI, support/resistance, volume and strength vs the EGX30.
 *   3. It writes the "Analysis" tab and the Dashboard block, and emails you at once if a stock you own
 *      closes below its stop-loss, reaches its target, or moves a lot in one day.
 *   4. The 23:00 daily report email includes all of this every day (Friday, Saturday and holidays reuse the last
 *      trading day's data and say so); on Saturday at 10:00 you also get a weekly outlook.
 *   5. Two kinds of ideas: ⚡ quick wins (short-term setups, days to 4 weeks) and 🌱 longer-term ideas (1–12 months),
 *      each compared with the stocks you own, with the reasoning in plain English and Arabic.
 *
 * It only uses past prices. It cannot read news and it cannot predict the future: every result
 * is analysis to help your decision, with a confidence level — never a guarantee.
 */

const P5_TAB = { ANALYSIS: 'Analysis' };
const AN = {
  status: 'A2', disclaimerEn: 'A3', disclaimerAr: 'A4',
  risk: 6, maxShare: 7, fee: 8, bigMove: 9, quickRisk: 10,
  summaryHeading: 11, market: 12, marketAr: 13, holdFirst: 14, holdLast: 19, ideaFirst: 20, ideaLast: 22,
  alerts: 23, review: 24, reportFirst: 26,
};
const ANALYSIS_DEFAULTS = { risk: 0.03, maxShare: 0.8, bigMove: 0.05, quickRisk: 0.05 };
// Quick wins (short-term setups): stop at least 1 ATR away, at most 10% risk, reward at least 2× the risk,
// give up after 4 weeks if neither the stop nor the target is reached.
const QUICK = { lookback: 20, maxRiskPct: 0.1, minRR: 2, holdDays: 28, max: 3 };
const LAST_TRADE_PROP = 'LAST_REPORTED_TRADE_ROW';
const FIRST_REPORT_DAYS = 7;
const DEFAULT_FEE = 0.005; // Assumption until you log trades: about 0.5% per buy or sell. Edit it on the Analysis tab.
const CAREFUL_SHARE = 0.3; // Above this share of your stocks, "consider adding" needs High confidence.
const STOCK_STOP_COL = 15; // Stocks tab column O: your own stop-loss (optional).
const STOCK_TARGET_COL = 16; // Stocks tab column P: your own target (optional).
const MIN_BARS = 60; // About 3 months of prices before a stock is analysed.
const MAX_IDEAS = 3;
const IDEA_MAX_AGE_DAYS = 7; // An idea's last price may be at most this many days older than the newest prices.
const WEEKLY_HOUR = 10;
const REPORT_COLS = 12;
const P5_DASH_HEADING = 'MARKET & ADVICE — details on the Analysis tab';
const P5_DASH_ROWS = 17;
const ALERTS_PROP = 'ALERTS_SENT';

const ACTION = {
  HOLD: { en: 'Hold', ar: 'احتفاظ' },
  ADD: { en: 'Consider adding', ar: 'النظر في الزيادة' },
  REDUCE: { en: 'Consider reducing', ar: 'النظر في التخفيف' },
  WATCH: { en: 'Hold — watch closely', ar: 'احتفاظ مع متابعة دقيقة' },
  STOP: { en: 'Review — closed below stop-loss', ar: 'مراجعة — أُغلق السعر دون حد إيقاف الخسارة' },
  TARGET: { en: 'Review — target reached', ar: 'مراجعة — بلغ السعر المستهدف' },
  NODATA: { en: 'Not enough price data yet', ar: 'لا تتوفر بيانات أسعار كافية بعد' },
};
const CONF_AR = { High: 'مرتفعة', Medium: 'متوسطة', Low: 'منخفضة' };

const DISCLAIMER = {
  en: 'Educational analysis of past prices to help your decision — not licensed financial advice and not a guarantee. ' +
    'Prices are end-of-day. News is not read automatically. You make the final decision.',
  ar: 'هذا تحليل تعليمي للأسعار السابقة لمساعدتك في اتخاذ القرار، وليس نصيحة مالية مرخّصة ولا ضمانًا. ' +
    'الأسعار هي أسعار نهاية اليوم، ولا تُقرأ الأخبار تلقائيًا، والقرار النهائي لك.',
};

const GLOSSARY = [
  ['Trend — the general direction of the price over weeks or months (up, down or sideways).',
    'الاتجاه: المسار العام للسعر على مدى أسابيع أو أشهر (صاعد أو هابط أو عرضي).'],
  ['Moving average (MA) — the average closing price of the last 20, 50 or 200 trading days. Price above it = strength; below = weakness.',
    'المتوسط المتحرك: متوسط أسعار الإغلاق لآخر 20 أو 50 أو 200 جلسة تداول. وجود السعر فوقه يدل على القوة، ودونه يدل على الضعف.'],
  ['RSI (Relative Strength Index, 0–100) — how fast the price moved recently. Above 70 = overbought (rose fast, may pause); below 30 = oversold (fell fast, may bounce).',
    'مؤشر القوة النسبية (RSI) من 0 إلى 100: يقيس سرعة تحرك السعر مؤخرًا. فوق 70 تشبّع شرائي (ارتفع بسرعة وقد يتوقف)، ودون 30 تشبّع بيعي (هبط بسرعة وقد يرتد).'],
  ['Support — a recent price floor where buyers stepped in. Resistance — a recent ceiling where sellers stepped in.',
    'الدعم: مستوى سعري حديث توقف عنده الهبوط بدخول المشترين. المقاومة: مستوى سعري حديث توقف عنده الصعود بدخول البائعين.'],
  ['Volume — how many shares traded. A move on high volume is more convincing.',
    'حجم التداول: عدد الأسهم المتداولة، والحركة المصحوبة بحجم تداول مرتفع أكثر إقناعًا.'],
  ['Compared with EGX30 — whether the stock did better or worse than the 30 biggest EGX companies over 3 months.',
    'المقارنة بمؤشر EGX30: هل كان أداء السهم أفضل أم أسوأ من أكبر 30 شركة في البورصة المصرية خلال ثلاثة أشهر.'],
  ['Stop-loss — the price where you exit to keep a loss small (suggested just below support).',
    'حد إيقاف الخسارة: السعر الذي تخرج عنده للحد من الخسارة، ويُقترح أن يكون أدنى مستوى الدعم بقليل.'],
  ['Target — a price where you plan to take profit, usually near resistance.',
    'السعر المستهدف: السعر الذي تخطط عنده لجني الأرباح، ويكون عادةً قرب مستوى المقاومة.'],
  ['Risk/reward — possible gain to the target ÷ possible loss to the stop-loss. 2 or more is good.',
    'نسبة العائد إلى المخاطرة: الربح المحتمل حتى السعر المستهدف مقسومًا على الخسارة المحتملة حتى حد إيقاف الخسارة، ويُعد 2 فأكثر جيدًا.'],
  ['Score — positive signals minus negative signals (−6 to +6). Confidence — how strongly the signals agree (High / Medium / Low); it is not a probability or a guarantee.',
    'التقييم: عدد الإشارات الإيجابية ناقص عدد الإشارات السلبية (من −6 إلى +6). درجة الثقة: مدى اتفاق الإشارات (مرتفعة / متوسطة / منخفضة)، وهي ليست احتمالًا ولا ضمانًا.'],
  ['News — not read automatically (no free source). Check company disclosures on the EGX website (egx.com.eg) before you act.',
    'الأخبار: لا تُقرأ تلقائيًا لعدم توفر مصدر مجاني؛ لذا راجع إفصاحات الشركات على موقع البورصة المصرية (egx.com.eg) قبل اتخاذ أي قرار.'],
  ['ATR (Average True Range) — the size of a normal day\'s move. A stop-loss closer than 1 ATR gets hit by ordinary noise.',
    'متوسط المدى الحقيقي (ATR): حجم حركة اليوم المعتاد. حد الإيقاف الأقرب من ATR واحد يُضرب بسهولة بسبب التذبذب العادي.'],
  ['Quick win — a short trade (days to 4 weeks) on a clear setup: breakout, bounce from support, oversold rebound or pullback in an up-trend. It has a stop-loss, a target and a "give up by" date.',
    'الفرصة السريعة: صفقة قصيرة (من أيام حتى 4 أسابيع) على نمط واضح: اختراق، أو ارتداد من الدعم، أو ارتداد بعد تشبّع بيعي، أو تراجع مؤقت داخل اتجاه صاعد؛ ولها حد إيقاف وهدف وتاريخ للخروج.'],
  ['Longer-term idea — a stock whose trend and strength look good for 1–12 months; judged mostly by moving averages and its 3-month and 1-year moves.',
    'الفرصة طويلة المدى: سهم يبدو اتجاهه وقوته جيدين لمدة 1–12 شهرًا؛ ويُقيَّم أساسًا بالمتوسطات المتحركة وأدائه خلال 3 أشهر وعام.'],
  ['52-week range — the lowest and highest price of the last year.', 'نطاق 52 أسبوعًا: أدنى وأعلى سعر خلال العام الماضي.'],
  ['T+2 — money from a sale reaches your Thndr cash 2 trading days later (Instant Settlement costs about 0.3%).',
    'T+2: تصل حصيلة البيع إلى رصيدك في ثاندر بعد يومي تداول (والتسوية الفورية تكلّف نحو 0.3%).'],
];

// ---------- Setup ----------

function setupPhase5() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(P4_TAB.PORTFOLIO)) {
    notify_('Run Phase 4 first', 'The Portfolio tab is missing. Run setupPhase4, then run this again.');
    return;
  }
  const step = (name, fn) => {
    console.log('Phase 5 step: ' + name);
    ss.toast(name + '…', 'Phase 5 setup', 10);
    return fn();
  };
  step('Analysis tab', () => buildAnalysisTab_(ss));
  step('Your own stop-loss and target columns', () => addLevelColumns_(ss));
  step('Dashboard', () => addAdviceToDashboard_(ss));
  step('Weekly outlook (Saturday)', () => installPhase5Triggers_());
  step('First analysis', () => runAnalysis_(ss, { alerts: false }));
  step('Withdrawal helper by trend', () => refreshPortfolio_(ss));
  console.log('Phase 5 setup finished');
  notify_('Phase 5 ready', 'Open the Analysis tab. From now on it updates by itself after the daily price update ' +
    '(about 18:00, Sunday–Thursday). Reload the sheet to see the new items in the Investments menu.');
}

function installPhase5Triggers_() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'weeklyOutlook')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('weeklyOutlook').timeBased().onWeekDay(ScriptApp.WeekDay.SATURDAY).atHour(WEEKLY_HOUR)
    .nearMinute(0).inTimezone(CAIRO).create();
}

function runAnalysisNow() {
  const ss = openFinance_();
  runAnalysis_(ss, { alerts: true });
  refreshPortfolio_(ss);
  notify_('Analysis updated', 'Open the Analysis tab. It uses the latest closing prices on the Prices tab.');
}

/** Called by Phase 4's edit trigger: changing a setting on the Analysis tab re-runs the analysis. */
function onAnalysisEdit_(e) {
  const sheet = e.range.getSheet();
  if (sheet.getName() !== P5_TAB.ANALYSIS) return;
  if (e.range.getLastRow() < AN.risk || e.range.getRow() > AN.quickRisk || e.range.getColumn() > 2) return;
  withLock_(() => {
    runAnalysis_(sheet.getParent(), { alerts: false });
    sheet.getParent().toast('Analysis updated with your new settings ✓', 'Analysis', 5);
  });
}

function buildAnalysisTab_(ss) {
  let sheet = ss.getSheetByName(P5_TAB.ANALYSIS);
  const isNew = !sheet;
  if (isNew) sheet = ss.insertSheet(P5_TAB.ANALYSIS);
  sheet.getRange('A1').setValue('Market analysis and advice — التحليل والتوصيات').setFontWeight('bold').setFontSize(14);
  sheet.getRange(AN.disclaimerEn).setValue('ℹ️ ' + DISCLAIMER.en).setFontColor('#5f6368').setWrap(true);
  sheet.getRange(AN.disclaimerAr).setValue('ℹ️ ' + DISCLAIMER.ar).setFontColor('#5f6368').setWrap(true)
    .setHorizontalAlignment('right');
  sheet.getRange(AN.risk - 1, 1, 1, 3).setValues([['MY SETTINGS (yellow = you can change)', 'Value', 'Meaning']])
    .setFontWeight('bold').setBackground(HEADING_COLOR);
  const settings = [
    [AN.risk, 'Risk per trade', ANALYSIS_DEFAULTS.risk,
      'The most you accept to lose on one new stock if its stop-loss is hit, as a share of all your Thndr money.'],
    [AN.maxShare, 'Max share of one stock', ANALYSIS_DEFAULTS.maxShare,
      `"Consider adding" never goes above this. Above ${CAREFUL_SHARE * 100}% it also needs High confidence.`],
    [AN.fee, 'Fee per buy or sell (estimate)', '',
      'Leave empty = worked out from your logged trades (or 0.5% until you log one). Used to check if a switch is worth it.'],
    [AN.bigMove, 'Alert me when a stock I own moves more than', ANALYSIS_DEFAULTS.bigMove, 'In one trading day.'],
    [AN.quickRisk, 'Risk per QUICK-WIN trade', ANALYSIS_DEFAULTS.quickRisk,
      'Your choice for ⚡ quick wins. Careful: the usual guideline is 1–2%. At 5%, five stop-losses in a row cost about 23% ' +
      'of your Thndr money.'],
  ];
  settings.forEach(([row, label, value, meaning]) => {
    sheet.getRange(row, 1).setValue(label);
    if (isNew || (value !== '' && sheet.getRange(row, 2).getValue() === '')) sheet.getRange(row, 2).setValue(value);
    sheet.getRange(row, 2).setBackground(INPUT_COLOR).setNumberFormat('0.0%');
    sheet.getRange(row, 3).setValue(meaning).setFontColor('#5f6368');
  });
  sheet.getRange(AN.summaryHeading, 1, 1, 3).setValues([['SUMMARY (also on the Dashboard)', 'Stop-loss', 'Target']])
    .setFontWeight('bold').setBackground(HEADING_COLOR);
  sheet.getRange(AN.market, 1, AN.review - AN.market + 1, 1).setWrap(true);
  sheet.getRange(AN.marketAr, 1).setHorizontalAlignment('right');
  sheet.getRange(AN.holdFirst, 2, AN.ideaLast - AN.holdFirst + 1, 2).setNumberFormat('#,##0.00');
  sheet.setColumnWidth(1, 560);
  sheet.setColumnWidths(2, REPORT_COLS - 1, 95);
}

function addLevelColumns_(ss) {
  const sheet = ss.getSheetByName(P4_TAB.STOCKS);
  const count = STOCK_LAST_ROW - STOCK_FIRST_ROW + 1;
  sheet.getRange(4, STOCK_STOP_COL, 1, 2).setValues([['My stop-loss (optional)', 'My target (optional)']])
    .setFontWeight('bold').setWrap(true).setBackground(HEADING_COLOR);
  sheet.getRange(STOCK_FIRST_ROW, STOCK_STOP_COL, count, 2).setBackground(INPUT_COLOR).setNumberFormat('#,##0.00');
  sheet.setColumnWidths(STOCK_STOP_COL, 2, 115);
}

/** Your own stop-loss / target per code (Stocks tab columns O and P). */
function readOwnLevels_(ss) {
  const sheet = ss.getSheetByName(P4_TAB.STOCKS);
  const count = STOCK_LAST_ROW - STOCK_FIRST_ROW + 1;
  const codes = sheet.getRange(STOCK_FIRST_ROW, 1, count, 1).getValues();
  const levels = sheet.getRange(STOCK_FIRST_ROW, STOCK_STOP_COL, count, 2).getValues();
  const own = {};
  codes.forEach((r, i) => {
    const code = String(r[0]).trim().toUpperCase();
    if (code) own[code] = { stop: Number(levels[i][0]) || 0, target: Number(levels[i][1]) || 0 };
  });
  return own;
}

function readAnalysisSettings_(ss, trades) {
  const sheet = ss.getSheetByName(P5_TAB.ANALYSIS);
  // Typed "3" instead of "3%"? Treat numbers above 1 as percentages.
  const asShare = n => (n > 1 ? n / 100 : n);
  const value = (row, fallback) => {
    const v = sheet.getRange(row, 2).getValue();
    return v === '' || isNaN(Number(v)) ? fallback : asShare(Number(v));
  };
  // Fee: your setting, else the average from your logged trades, else the 0.5% assumption.
  const gross = trades.reduce((sum, t) => sum + t.shares * t.price, 0);
  const fees = trades.reduce((sum, t) => sum + Math.max(0, t.fees), 0);
  const fromTrades = gross > 0 ? fees / gross : null;
  const typedFee = sheet.getRange(AN.fee, 2).getValue();
  const fee = typedFee !== '' && !isNaN(Number(typedFee)) ? asShare(Number(typedFee)) :
    (fromTrades !== null ? fromTrades : DEFAULT_FEE);
  return {
    risk: value(AN.risk, ANALYSIS_DEFAULTS.risk),
    maxShare: value(AN.maxShare, ANALYSIS_DEFAULTS.maxShare),
    bigMove: value(AN.bigMove, ANALYSIS_DEFAULTS.bigMove),
    quickRisk: value(AN.quickRisk, ANALYSIS_DEFAULTS.quickRisk),
    fee,
    feeSource: typedFee !== '' ? 'your setting' : (fromTrades !== null ? 'from your trades' : 'assumption — check your Thndr fees'),
  };
}

// ---------- Indicators (pure functions; bars = [{ date, close, high, low, volume }] sorted by date) ----------

const p2_ = x => (x === null || x === undefined || x === '' ? '—' : Number(x).toFixed(2));
const sgnPct_ = f => (f === null || f === undefined || f === '' || isNaN(f) ? '—' :
  (f > 0 ? '+' : '') + (f * 100).toFixed(1) + '%');
const round2_ = x => Math.round(x * 100) / 100;

/** Average of values[end-n+1 … end], or null if there are not enough values. */
function smaAt_(values, n, end) {
  if (end - n + 1 < 0 || end >= values.length) return null;
  let sum = 0;
  for (let i = end - n + 1; i <= end; i++) sum += values[i];
  return sum / n;
}

/** RSI with Wilder smoothing (the usual 14-day RSI). */
function rsi_(closes, n) {
  if (closes.length < n + 1) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= n;
  loss /= n;
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
  }
  if (loss === 0) return gain === 0 ? 50 : 100;
  return 100 - 100 / (1 + gain / loss);
}

/** Average True Range: the usual size of one day's move, used to place the stop-loss. */
function atr_(bars, n) {
  if (bars.length < n + 1) return null;
  const tr = i => Math.max(bars[i].high - bars[i].low, Math.abs(bars[i].high - bars[i - 1].close),
    Math.abs(bars[i].low - bars[i - 1].close));
  let atr = 0;
  for (let i = 1; i <= n; i++) atr += tr(i);
  atr /= n;
  for (let i = n + 1; i < bars.length; i++) atr = (atr * (n - 1) + tr(i)) / n;
  return atr;
}

/** Change since about `days` calendar days before the last bar. */
function changeSince_(bars, days) {
  if (!bars || !bars.length) return null;
  const last = bars[bars.length - 1];
  const then = barOnOrBefore_(bars, addDaysKey_(last.date, -days));
  return then && then.date < last.date ? last.close / then.close - 1 : null;
}

/**
 * Full analysis of one stock (or the index). Every signal is +1 (good), −1 (bad) or 0 (neutral),
 * with a plain-English and a formal-Arabic sentence that explains it with the real numbers.
 */
function analyseStock_(bars, indexBars) {
  const n = bars ? bars.length : 0;
  const last = n ? bars[n - 1] : null;
  if (n < MIN_BARS) return { enough: false, bars: n, close: last ? last.close : null, date: last ? last.date : '' };
  const closes = bars.map(b => b.close);
  const prev = bars[n - 2];
  const close = last.close;
  const sma20 = smaAt_(closes, 20, n - 1);
  const sma50 = smaAt_(closes, 50, n - 1);
  const sma50Before = smaAt_(closes, 50, n - 11);
  const sma200 = n >= 200 ? smaAt_(closes, 200, n - 1) : null;
  const rsi = rsi_(closes, 14);
  const atr = atr_(bars, 14) || close * 0.03;
  const recent20 = bars.slice(-20);
  const recent60 = bars.slice(-60);
  const support = Math.min(...recent20.map(b => b.low));
  const resistance = Math.max(...recent20.map(b => b.high));
  const resistance60 = Math.max(...recent60.map(b => b.high));
  const year = bars.filter(b => b.date > addDaysKey_(last.date, -365));
  const before = bars.slice(-21, -1).map(b => b.volume).filter(v => v > 0);
  const avgVolume = before.length ? before.reduce((a, b) => a + b, 0) / before.length : 0;
  const volRatio = avgVolume > 0 && last.volume > 0 ? last.volume / avgVolume : null;
  const dayPct = close / prev.close - 1;
  const ret1w = changeSince_(bars, 7);
  const ret1m = changeSince_(bars, 30);
  const ret3m = changeSince_(bars, 91);
  let index3m = null;
  if (indexBars && indexBars.length) {
    const upTo = indexBars.filter(b => b.date <= last.date);
    index3m = changeSince_(upTo, 91);
  }

  const signals = [];
  const add = (value, en, ar) => signals.push({ value, en, ar });
  add(close > sma50 ? 1 : -1,
    close > sma50 ? `Price ${p2_(close)} is above its 50-day average ${p2_(sma50)} — the medium-term trend is up.` :
      `Price ${p2_(close)} is below its 50-day average ${p2_(sma50)} — the medium-term trend is down.`,
    close > sma50 ? `السعر ${p2_(close)} أعلى من متوسطه لخمسين يومًا ${p2_(sma50)}؛ أي أن الاتجاه متوسط المدى صاعد.` :
      `السعر ${p2_(close)} أدنى من متوسطه لخمسين يومًا ${p2_(sma50)}؛ أي أن الاتجاه متوسط المدى هابط.`);
  if (sma200 !== null) {
    add(sma50 > sma200 ? 1 : -1,
      sma50 > sma200 ? `The 50-day average is above the 200-day average (${p2_(sma200)}) — the long-term trend is up.` :
        `The 50-day average is below the 200-day average (${p2_(sma200)}) — the long-term trend is down.`,
      sma50 > sma200 ? `المتوسط لخمسين يومًا أعلى من المتوسط لمئتي يوم (${p2_(sma200)})؛ أي أن الاتجاه طويل المدى صاعد.` :
        `المتوسط لخمسين يومًا أدنى من المتوسط لمئتي يوم (${p2_(sma200)})؛ أي أن الاتجاه طويل المدى هابط.`);
  }
  add(sma50 > sma50Before ? 1 : -1,
    sma50 > sma50Before ? 'The 50-day average is rising over the last 2 weeks.' : 'The 50-day average is falling over the last 2 weeks.',
    sma50 > sma50Before ? 'المتوسط لخمسين يومًا في ارتفاع خلال الأسبوعين الماضيين.' : 'المتوسط لخمسين يومًا في انخفاض خلال الأسبوعين الماضيين.');
  const r = Math.round(rsi);
  if (rsi >= 70) {
    add(-1, `RSI is ${r} — overbought: the price rose fast and often pauses or pulls back.`,
      `مؤشر القوة النسبية ${r}، أي في منطقة تشبّع شرائي: ارتفع السعر بسرعة، وكثيرًا ما يتوقف أو يتراجع بعد ذلك.`);
  } else if (rsi >= 50) {
    add(1, `RSI is ${r} — healthy buying momentum.`, `مؤشر القوة النسبية ${r}، ما يدل على زخم شرائي صحي.`);
  } else if (rsi >= 30) {
    add(-1, `RSI is ${r} — momentum is weak.`, `مؤشر القوة النسبية ${r}، ما يدل على زخم ضعيف.`);
  } else {
    add(0, `RSI is ${r} — oversold: the price fell fast; a bounce is possible but not certain.`,
      `مؤشر القوة النسبية ${r}، أي في منطقة تشبّع بيعي: هبط السعر بسرعة، وقد يرتد لكن ذلك غير مؤكد.`);
  }
  if (ret3m !== null && index3m !== null) {
    const better = ret3m > index3m;
    add(better ? 1 : -1,
      `Over 3 months it moved ${sgnPct_(ret3m)} vs EGX30 ${sgnPct_(index3m)} — ${better ? 'stronger' : 'weaker'} than the market.`,
      `خلال ثلاثة أشهر تغيّر بنسبة ${sgnPct_(ret3m)} مقابل ${sgnPct_(index3m)} لمؤشر EGX30؛ أي أنه ${better ? 'أقوى' : 'أضعف'} من السوق.`);
  } else if (ret3m !== null) {
    add(ret3m > 0 ? 1 : -1, `Over 3 months it moved ${sgnPct_(ret3m)}.`, `خلال ثلاثة أشهر تغيّر بنسبة ${sgnPct_(ret3m)}.`);
  }
  if (volRatio !== null && volRatio >= 1.5 && Math.abs(dayPct) >= 0.005) {
    const up = dayPct > 0;
    add(up ? 1 : -1,
      `The last session's ${up ? 'rise' : 'fall'} came with ${volRatio.toFixed(1)}× normal volume — ${up ? 'buyers' : 'sellers'} are active.`,
      `جاء ${up ? 'ارتفاع' : 'انخفاض'} آخر جلسة بحجم تداول يبلغ ${volRatio.toFixed(1)} ضعف المعتاد؛ ما يدل على نشاط ${up ? 'المشترين' : 'البائعين'}.`);
  } else if (volRatio !== null) {
    add(0, `Volume in the last session was ${volRatio.toFixed(1)}× normal — no strong signal.`,
      `بلغ حجم التداول في آخر جلسة ${volRatio.toFixed(1)} ضعف المعتاد؛ ولا يعطي إشارة قوية.`);
  }

  const score = signals.reduce((sum, s) => sum + s.value, 0);
  const available = signals.length;
  let confidence = Math.abs(score) >= 4 && n >= 200 ? 'High' : Math.abs(score) >= 2 ? 'Medium' : 'Low';
  if (n < 120 && confidence === 'High') confidence = 'Medium';

  // Suggested levels: stop just below recent support (within 3 normal daily moves); target near resistance or 2× the risk.
  let stop = Math.max(support - 0.5 * atr, close - 3 * atr);
  if (stop >= close * 0.995) stop = close - 1.5 * atr;
  stop = round2_(Math.max(stop, 0.01));
  const risk = close - stop;
  const target = round2_(resistance60 >= close + 1.5 * risk ? resistance60 : close + 2 * risk);
  const trend = score >= 2 ? { en: 'Up-trend', ar: 'اتجاه صاعد' } : score <= -2 ? { en: 'Down-trend', ar: 'اتجاه هابط' } :
    { en: 'Sideways / mixed', ar: 'اتجاه عرضي أو متذبذب' };

  return {
    enough: true, bars: n, date: last.date, close, prevClose: prev.close, dayPct, ret1w, ret1m, ret3m, index3m,
    ret1y: changeSince_(bars, 365), atrPct: atr / close,
    sma20, sma50, sma200, rsi, atr, support: round2_(support), resistance: round2_(resistance),
    high52: Math.max(...year.map(b => b.high)), low52: Math.min(...year.map(b => b.low)), volRatio,
    signals, score, available, confidence, trend, stop, target, rr: risk > 0 ? (target - close) / risk : null,
  };
}

/** Scores for the withdrawal helper (Phase 4): { CODE: score } for the codes given. */
function latestScores_(prices, codes) {
  if (typeof techScores_ === 'function') return techScores_(prices, codes);
  const scores = {};
  codes.forEach(code => {
    const a = analyseStock_(prices[code] || [], prices[INDEX_CODE] || []);
    if (a.enough) scores[code] = a.score;
  });
  return scores;
}

// ---------- Decisions (pure) ----------

/**
 * Advice for a stock you own.
 *   a: analyseStock_ result · h: { weight } · levels: { stop, target, own } used for "hit" checks
 *   ctx: { invest, maxShare }
 */
function decideHolding_(a, h, levels, ctx) {
  if (!a.enough) return { action: ACTION.NODATA, en: 'Analysis starts after about 3 months of prices.', ar: 'يبدأ التحليل بعد توفر أسعار نحو ثلاثة أشهر.' };
  const positive = a.signals.filter(s => s.value > 0).length;
  const negative = a.signals.filter(s => s.value < 0).length;
  const count = { en: `${positive} of ${a.available} signals are positive and ${negative} negative.`,
    ar: `عدد الإشارات الإيجابية ${positive} من ${a.available}، والسلبية ${negative}.` };
  if (levels.stop && a.close <= levels.stop) {
    return { action: ACTION.STOP, alert: 'stop',
      en: `The close (${p2_(a.close)}) is at or below the stop-loss (${p2_(levels.stop)}). Your plan says to exit or re-check here. ${count.en}`,
      ar: `سعر الإغلاق (${p2_(a.close)}) عند حد إيقاف الخسارة (${p2_(levels.stop)}) أو دونه، وخطتك تقضي بالخروج أو إعادة التقييم عند هذا المستوى. ${count.ar}` };
  }
  if (levels.target && a.close >= levels.target) {
    return { action: ACTION.TARGET, alert: 'target',
      en: `The close (${p2_(a.close)}) reached the target (${p2_(levels.target)}). Consider taking some profit, or raise the stop-loss to protect the gain. ${count.en}`,
      ar: `بلغ سعر الإغلاق (${p2_(a.close)}) السعر المستهدف (${p2_(levels.target)}). يمكنك النظر في جني جزء من الأرباح، أو رفع حد إيقاف الخسارة لحماية المكسب. ${count.ar}` };
  }
  if (a.score >= 3) {
    const blockers = [];
    if (!(ctx.invest > 0)) blockers.push({ en: 'you have no free money now', ar: 'لا يتوفر لديك مبلغ حر الآن' });
    if (h.weight >= ctx.maxShare) {
      blockers.push({ en: `it is already ${Math.round(h.weight * 100)}% of your stocks (your max is ${Math.round(ctx.maxShare * 100)}%)`,
        ar: `يمثل بالفعل ${Math.round(h.weight * 100)}% من أسهمك (والحد الأقصى لديك ${Math.round(ctx.maxShare * 100)}%)` });
    } else if (h.weight > CAREFUL_SHARE && a.confidence !== 'High') {
      blockers.push({ en: `it is already ${Math.round(h.weight * 100)}% of your stocks and confidence is not High`,
        ar: `يمثل بالفعل ${Math.round(h.weight * 100)}% من أسهمك ودرجة الثقة ليست مرتفعة` });
    }
    if (a.rsi >= 70) blockers.push({ en: 'it looks stretched (RSI above 70)', ar: 'يبدو مرتفعًا أكثر من اللازم (RSI أعلى من 70)' });
    if (!blockers.length) {
      return { action: ACTION.ADD, en: `Signals are mostly positive. ${count.en}`, ar: `الإشارات إيجابية في معظمها. ${count.ar}` };
    }
    return { action: ACTION.HOLD,
      en: `Signals are mostly positive, but no adding because ${blockers.map(b => b.en).join(' and ')}. ${count.en}`,
      ar: `الإشارات إيجابية في معظمها، لكن لا يُنصح بالزيادة لأنه ${blockers.map(b => b.ar).join('، و')}. ${count.ar}` };
  }
  if (a.score <= -3) {
    return { action: ACTION.REDUCE, en: `Most signals are negative. ${count.en}`, ar: `معظم الإشارات سلبية. ${count.ar}` };
  }
  if (a.score === -2) {
    return { action: ACTION.WATCH, en: `Signals lean negative. ${count.en}`, ar: `الإشارات تميل إلى السلبية. ${count.ar}` };
  }
  return { action: ACTION.HOLD, en: `Signals are mixed — no clear reason to act. ${count.en}`,
    ar: `الإشارات متباينة، ولا يوجد سبب واضح للتحرك. ${count.ar}` };
}

/** How many shares of an idea fit your risk rule and your max share of one stock. */
function sizeIdea_(a, totalThndr, settings) {
  const riskPerShare = a.close - a.stop;
  if (!(riskPerShare > 0) || !(totalThndr > 0)) return { shares: 0, cost: 0, loss: 0 };
  const byRisk = Math.floor(totalThndr * settings.risk / riskPerShare);
  const byShare = Math.floor(totalThndr * settings.maxShare / a.close);
  const shares = Math.max(0, Math.min(byRisk, byShare));
  return { shares, cost: round2_(shares * a.close), loss: round2_(shares * riskPerShare) };
}

/**
 * Is switching part of a holding into an idea worth it?
 * Better only when the idea is clearly stronger (score +3 or more), confidence is at least Medium,
 * and its extra room to its target beats the fees of selling and buying.
 */
function compareSwitch_(idea, hold, h, fee) {
  const ideaUp = (idea.target - idea.close) / idea.close;
  const holdUp = hold.enough ? (hold.target - hold.close) / hold.close : 0;
  const holdScore = hold.enough ? hold.score : 0;
  const diff = idea.score - holdScore;
  const roundTrip = 2 * fee;
  const reasons = [];
  if (diff < 3) {
    reasons.push({ en: `${idea.code} is not clearly stronger (score ${idea.score > 0 ? '+' : ''}${idea.score} vs ${holdScore > 0 ? '+' : ''}${holdScore})`,
      ar: `${idea.code} ليس أقوى بوضوح (التقييم ${idea.score} مقابل ${holdScore})` });
  }
  if (idea.confidence === 'Low') reasons.push({ en: 'confidence is low', ar: 'درجة الثقة منخفضة' });
  if (ideaUp - holdUp <= roundTrip) {
    reasons.push({ en: `the extra room to target (${sgnPct_(ideaUp - holdUp)}) does not cover about ${(roundTrip * 100).toFixed(1)}% fees for selling and buying`,
      ar: `الربح الإضافي المحتمل حتى السعر المستهدف (${sgnPct_(ideaUp - holdUp)}) لا يغطي رسوم البيع والشراء المقدّرة بنحو ${(roundTrip * 100).toFixed(1)}%` });
  }
  const result = { better: reasons.length === 0, diff, ideaUp, holdUp, edge: ideaUp - holdUp - roundTrip };
  if (!result.better) {
    result.en = `Keep ${h.code}: ${reasons.map(x => x.en).join('; ')}.`;
    result.ar = `يُفضَّل الاحتفاظ بـ ${h.code}: ${reasons.map(x => x.ar).join('؛ ')}.`;
    return result;
  }
  const sell = Math.max(1, Math.ceil(h.shares / 3)); // Partial first: about a third.
  const money = sell * h.price * (1 - fee);
  const buy = Math.floor(money / (idea.close * (1 + fee)));
  result.sell = sell;
  result.buy = buy;
  result.en = `${idea.code} looks better than ${h.code}. Partial switch: sell about ${sell} ${h.code} (≈ ${egp_(sell * h.price)} EGP) ` +
    `and buy about ${buy} ${idea.code}. Sale money arrives after 2 trading days (T+2) unless you pay 0.3% for Instant Settlement.`;
  result.ar = `يبدو ${idea.code} أفضل من ${h.code}. تحويل جزئي مقترح: بيع نحو ${sell} سهم من ${h.code} (نحو ${egp_(sell * h.price)} جنيه) ` +
    `وشراء نحو ${buy} سهم من ${idea.code}. تصل حصيلة البيع بعد يومي تداول (T+2) ما لم تدفع 0.3% مقابل التسوية الفورية.`;
  return result;
}

// ---------- Quick wins and longer-term reasoning (pure) ----------

const SETUP = {
  breakout: { en: 'Breakout', ar: 'اختراق',
    how: 'Breakout = the price closed above the highest price of the last 20 sessions on strong volume. ' +
      'A ceiling that held for a month broke, which often brings in more buyers for a few days or weeks.',
    howAr: 'الاختراق: أغلق السعر أعلى من أعلى سعر في آخر 20 جلسة مع حجم تداول قوي. سقف صمد لمدة شهر تم كسره، ' +
      'وهذا كثيرًا ما يجذب مشترين جددًا لأيام أو أسابيع.' },
  bounce: { en: 'Bounce from support', ar: 'ارتداد من الدعم',
    how: 'Bounce = the price came back near its recent floor (support) and turned up, while momentum (RSI) is improving. ' +
      'Buying close to the floor keeps the stop-loss near, so the possible loss is small compared with the possible gain.',
    howAr: 'الارتداد: عاد السعر قرب أرضيته الحديثة (الدعم) ثم بدأ في الصعود، مع تحسن الزخم (RSI). ' +
      'الشراء قرب الأرضية يجعل حد إيقاف الخسارة قريبًا، فتكون الخسارة المحتملة صغيرة مقارنةً بالربح المحتمل.' },
  oversold: { en: 'Oversold rebound', ar: 'ارتداد بعد تشبّع بيعي',
    how: 'Oversold rebound = RSI was below 30 (the price fell too fast) and today it climbed back above 30 on an up day. ' +
      'Sellers look tired; prices often bounce back part of the fall. It is riskier: the main trend may still be down.',
    howAr: 'الارتداد بعد التشبّع البيعي: كان RSI دون 30 (هبط السعر بسرعة كبيرة) وعاد اليوم فوق 30 في يوم صاعد. ' +
      'يبدو أن البائعين قد تعبوا، وكثيرًا ما يسترد السعر جزءًا من هبوطه. لكنه أعلى مخاطرة لأن الاتجاه الرئيسي قد يظل هابطًا.' },
  pullback: { en: 'Pullback in an up-trend', ar: 'تراجع مؤقت داخل اتجاه صاعد',
    how: 'Pullback = the long-term trend is up, and the price dipped back to its 20-day average and turned up again. ' +
      'It is like buying a strong stock "on a small discount".',
    howAr: 'التراجع المؤقت: الاتجاه طويل المدى صاعد، وتراجع السعر إلى متوسطه لعشرين يومًا ثم عاد للصعود. ' +
      'كأنك تشتري سهمًا قويًا "بخصم بسيط".' },
};

/**
 * A short-term setup on one stock, or null. bars = its prices, a = analyseStock_(bars), indexUp = EGX30 above its 50-day average.
 * Returns the setup, the reasons (en/ar), entry, stop, target, risk/reward, confidence and a "give up by" date.
 */
function quickWin_(bars, a, indexUp) {
  if (!a || !a.enough || !bars || bars.length < MIN_BARS) return null;
  const n = bars.length;
  const closes = bars.map(b => b.close);
  const last = bars[n - 1];
  const close = last.close;
  const upDay = close > bars[n - 2].close;
  const high20 = Math.max(...bars.slice(-QUICK.lookback - 1, -1).map(b => b.high));
  const low20 = Math.min(...bars.slice(-QUICK.lookback).map(b => b.low));
  const rsiPrev = rsi_(closes.slice(0, -1), 14);
  const rsi3 = rsi_(closes.slice(0, -3), 14);
  const atr = a.atr;
  let type = null;
  if (close > high20 && a.volRatio !== null && a.volRatio >= 1.5 && a.rsi < 75) type = 'breakout';
  else if (upDay && rsiPrev !== null && rsiPrev < 30 && a.rsi >= 30) type = 'oversold';
  else if (upDay && a.rsi >= 30 && a.rsi <= 45 && rsi3 !== null && a.rsi > rsi3 && close - low20 <= atr) type = 'bounce';
  else if (upDay && a.sma200 !== null && a.sma50 > a.sma200 && close > a.sma50 && Math.abs(close / a.sma20 - 1) <= 0.02 &&
    a.rsi >= 40 && a.rsi <= 55) type = 'pullback';
  if (!type) return null;

  const floor = type === 'breakout' ? high20 - 0.5 * atr : type === 'pullback' ? a.sma50 - 0.5 * atr : low20 - 0.5 * atr;
  const stop = round2_(Math.max(0.01, Math.min(floor, close - atr)));
  const risk = close - stop;
  if (!(risk > 0) || risk / close > QUICK.maxRiskPct) return null;
  const target = round2_(type === 'breakout' ? close + 2 * risk : Math.max(...bars.slice(-QUICK.lookback).map(b => b.high)));
  const rr = (target - close) / risk;
  if (rr < QUICK.minRR - 1e-9) return null;

  const factors = [
    { ok: close > a.sma50, en: `price above its 50-day average (${p2_(a.sma50)})`, ar: `السعر أعلى من متوسطه لخمسين يومًا (${p2_(a.sma50)})` },
    { ok: !!indexUp, en: 'EGX30 itself is in an up-trend', ar: 'مؤشر EGX30 نفسه في اتجاه صاعد' },
    { ok: a.volRatio !== null && a.volRatio >= 1.2, en: `volume ${a.volRatio === null ? '—' : a.volRatio.toFixed(1) + '×'} normal (1.2× or more helps)`,
      ar: `حجم التداول ${a.volRatio === null ? '—' : a.volRatio.toFixed(1) + ' ضعف'} المعتاد (1.2 ضعف أو أكثر يدعم الحركة)` },
    { ok: rr >= 2.5, en: `risk/reward ${rr.toFixed(1)} (2.5 or more is strong)`, ar: `نسبة العائد إلى المخاطرة ${rr.toFixed(1)} (2.5 فأكثر قوية)` },
  ];
  const agree = factors.filter(f => f.ok).length;
  const confidence = agree >= 3 ? 'High' : agree === 2 ? 'Medium' : 'Low';

  const what = {
    breakout: { en: `Closed at ${p2_(close)}, above the 20-session high of ${p2_(high20)}, with ${a.volRatio ? a.volRatio.toFixed(1) : '—'}× normal volume; RSI ${Math.round(a.rsi)}.`,
      ar: `أغلق عند ${p2_(close)}، أعلى من قمة آخر 20 جلسة (${p2_(high20)})، بحجم تداول ${a.volRatio ? a.volRatio.toFixed(1) : '—'} ضعف المعتاد؛ وRSI عند ${Math.round(a.rsi)}.` },
    bounce: { en: `Closed at ${p2_(close)}, only ${p2_(close - low20)} above the 20-session low of ${p2_(low20)}; RSI rose from ${Math.round(rsi3)} to ${Math.round(a.rsi)} in 3 sessions.`,
      ar: `أغلق عند ${p2_(close)}، أعلى من قاع آخر 20 جلسة (${p2_(low20)}) بفارق ${p2_(close - low20)} فقط؛ وارتفع RSI من ${Math.round(rsi3)} إلى ${Math.round(a.rsi)} خلال 3 جلسات.` },
    oversold: { en: `RSI went from ${Math.round(rsiPrev)} (oversold) to ${Math.round(a.rsi)}, and the price rose ${sgnPct_(a.dayPct)} to ${p2_(close)}.`,
      ar: `انتقل RSI من ${Math.round(rsiPrev)} (تشبّع بيعي) إلى ${Math.round(a.rsi)}، وارتفع السعر ${sgnPct_(a.dayPct)} إلى ${p2_(close)}.` },
    pullback: { en: `50-day average ${p2_(a.sma50)} is above the 200-day ${p2_(a.sma200)} (up-trend); the price ${p2_(close)} came back to the 20-day average ${p2_(a.sma20)} and rose ${sgnPct_(a.dayPct)}; RSI ${Math.round(a.rsi)}.`,
      ar: `المتوسط لخمسين يومًا ${p2_(a.sma50)} أعلى من متوسط مئتي يوم ${p2_(a.sma200)} (اتجاه صاعد)؛ وعاد السعر ${p2_(close)} إلى متوسط عشرين يومًا ${p2_(a.sma20)} ثم ارتفع ${sgnPct_(a.dayPct)}؛ وRSI عند ${Math.round(a.rsi)}.` },
  }[type];
  const stopWhy = {
    en: `Stop-loss ${p2_(stop)}: ${type === 'breakout' ? 'just under the old ceiling — if the price falls back below it, the breakout failed' :
      type === 'pullback' ? 'just under the 50-day average — below it, the up-trend is in doubt' :
        'just under the recent floor — below it, the floor broke'} (and at least one normal daily move, ATR ${p2_(atr)}, away). ` +
      `Target ${p2_(target)}: ${type === 'breakout' ? '2× the risk above the price' : 'the top of the last 20 sessions'}.`,
    ar: `حد إيقاف الخسارة ${p2_(stop)}: ${type === 'breakout' ? 'أسفل السقف القديم مباشرةً؛ فإن عاد السعر تحته فقد فشل الاختراق' :
      type === 'pullback' ? 'أسفل متوسط خمسين يومًا مباشرةً؛ وتحته يصبح الاتجاه الصاعد موضع شك' :
        'أسفل الأرضية الحديثة مباشرةً؛ وتحته تكون الأرضية قد كُسرت'} (وعلى بُعد حركة يومية معتادة على الأقل، ATR ${p2_(atr)}). ` +
      `الهدف ${p2_(target)}: ${type === 'breakout' ? 'ضعف المخاطرة فوق السعر' : 'قمة آخر 20 جلسة'}.`,
  };
  return { type, setup: SETUP[type], what, stopWhy, factors, agree, confidence, entry: close, stop, target, risk, rr,
    up: (target - close) / close, giveUpKey: addDaysKey_(last.date, QUICK.holdDays), date: last.date };
}

/** Shares for a quick win: your quick-win risk rule, your max share of one stock, and the fees. */
function sizeQuick_(q, totalThndr, settings) {
  if (!(q.risk > 0) || !(totalThndr > 0)) return { shares: 0, cost: 0, loss: 0, gain: 0 };
  const byRisk = Math.floor(totalThndr * settings.quickRisk / q.risk);
  const byShare = Math.floor(totalThndr * settings.maxShare / q.entry);
  const shares = Math.max(0, Math.min(byRisk, byShare));
  const buyFee = shares * q.entry * settings.fee;
  return {
    shares,
    cost: round2_(shares * q.entry + buyFee),
    loss: round2_(shares * q.risk + buyFee + shares * q.stop * settings.fee),
    gain: round2_(shares * (q.target - q.entry) - buyFee - shares * q.target * settings.fee),
  };
}

/**
 * Should money move from your weakest stock into this quick win?
 * Yes only when that stock's signals are not positive (score 0 or less), the quick win is not Low confidence,
 * and the quick win's room to its target, after selling and buying fees, beats the stock's own room to its target.
 */
function compareQuick_(q, weakest, fee) {
  if (!weakest) {
    return { better: false, en: 'You own no stocks to switch from — free money is the only way.',
      ar: 'لا تملك أسهمًا للتحويل منها؛ فالمبلغ الحر هو الطريق الوحيد.' };
  }
  const h = weakest;
  const holdScore = h.a.enough ? h.a.score : 0;
  // A falling stock is not expected to reach its target within a quick win's 4 weeks, so its room counts as 0.
  const holdUp = h.a.enough && h.target && holdScore >= 0 ? (h.target - h.a.close) / h.a.close : 0;
  const falling = h.a.enough && holdScore < 0 ? { en: ' (falling, so no near-term room is counted)', ar: ' (في هبوط، لذا لا يُحتسب له ربح قريب)' } :
    { en: '', ar: '' };
  const edge = q.up - 2 * fee - holdUp;
  const reasons = [];
  if (holdScore > 0) reasons.push({ en: `${h.code}'s own signals are still positive (score ${signed_(holdScore)})`, ar: `إشارات ${h.code} ما زالت إيجابية (التقييم ${signed_(holdScore)})` });
  if (q.confidence === 'Low') reasons.push({ en: 'the quick win\'s confidence is low', ar: 'درجة الثقة في الفرصة السريعة منخفضة' });
  if (edge <= 0) {
    reasons.push({ en: `after about ${(2 * fee * 100).toFixed(1)}% fees, its room to target (${sgnPct_(q.up)}) does not beat ${h.code}'s (${sgnPct_(holdUp)})`,
      ar: `بعد رسوم تقارب ${(2 * fee * 100).toFixed(1)}%، لا يتفوق الربح المحتمل حتى الهدف (${sgnPct_(q.up)}) على ${h.code} (${sgnPct_(holdUp)})` });
  }
  if (reasons.length) {
    return { better: false, edge, code: h.code, en: `Compared with your weakest stock ${h.code}: keep ${h.code} — ${reasons.map(r => r.en).join('; ')}.`,
      ar: `مقارنةً بأضعف أسهمك ${h.code}: احتفظ بـ ${h.code}؛ لأن ${reasons.map(r => r.ar).join('؛ ')}.` };
  }
  return { better: true, edge, code: h.code,
    en: `Better than your weakest stock ${h.code} (score ${signed_(holdScore)}, room to target ${sgnPct_(holdUp)}${falling.en}): the quick win offers ` +
      `${sgnPct_(q.up)} to its target, about ${sgnPct_(edge)} more after fees. You could move part of ${h.code} into it. ` +
      'Sale money arrives after 2 trading days (T+2) unless you pay 0.3% for Instant Settlement — the setup may change by then.',
    ar: `أفضل من أضعف أسهمك ${h.code} (التقييم ${signed_(holdScore)}، والربح المحتمل حتى هدفه ${sgnPct_(holdUp)}${falling.ar}): الفرصة السريعة تتيح ` +
      `${sgnPct_(q.up)} حتى هدفها، أي نحو ${sgnPct_(edge)} أكثر بعد الرسوم. يمكنك تحويل جزء من ${h.code} إليها. ` +
      'تصل حصيلة البيع بعد يومي تداول (T+2) ما لم تدفع 0.3% للتسوية الفورية، وقد يتغير الوضع خلال ذلك.' };
}

/** Why an idea suits 1–12 months: where it sits in its yearly range, its 1-year move, its 200-day average and how much it swings. */
function longTermWhy_(a) {
  const lines = [];
  if (a.high52 > a.low52) {
    const pos = (a.close - a.low52) / (a.high52 - a.low52);
    lines.push({ en: `52-week range ${p2_(a.low52)}–${p2_(a.high52)}: the price is ${Math.round(pos * 100)}% of the way up ` +
        `(${pos >= 0.8 ? 'near the top — strong, but less room before old highs' : pos <= 0.3 ? 'near the bottom — cheap, but check why it fell' : 'in the middle'}).`,
      ar: `نطاق 52 أسبوعًا ${p2_(a.low52)}–${p2_(a.high52)}: السعر عند ${Math.round(pos * 100)}% من النطاق ` +
        `(${pos >= 0.8 ? 'قرب القمة؛ قوي لكن المسافة حتى القمم السابقة أقل' : pos <= 0.3 ? 'قرب القاع؛ رخيص لكن تحقق من سبب الهبوط' : 'في المنتصف'}).` });
  }
  if (a.ret1y !== null && a.ret1y !== undefined) {
    lines.push({ en: `Over 1 year it moved ${sgnPct_(a.ret1y)}.`, ar: `خلال عام تغيّر بنسبة ${sgnPct_(a.ret1y)}.` });
  }
  if (a.sma200 !== null) {
    const d = a.close / a.sma200 - 1;
    lines.push({ en: `It is ${sgnPct_(d)} from its 200-day average (${p2_(a.sma200)}) — ${d >= 0 ? 'above it, the long-term trend is up' : 'below it, the long-term trend is still weak'}.`,
      ar: `يبعد ${sgnPct_(d)} عن متوسطه لمئتي يوم (${p2_(a.sma200)})؛ ${d >= 0 ? 'وفوقه يكون الاتجاه طويل المدى صاعدًا' : 'وتحته يظل الاتجاه طويل المدى ضعيفًا'}.` });
  }
  lines.push({ en: `A normal day moves it about ${(a.atrPct * 100).toFixed(1)}% (ATR) — ${a.atrPct >= 0.04 ? 'a jumpy stock: use a smaller amount' : 'a calm-to-normal stock'}.`,
    ar: `يتحرك في اليوم المعتاد بنحو ${(a.atrPct * 100).toFixed(1)}% (ATR)؛ ${a.atrPct >= 0.04 ? 'سهم متقلب، فاستخدم مبلغًا أصغر' : 'سهم هادئ إلى متوسط الحركة'}.` });
  return lines;
}

// ---------- Performance review (pure) ----------

function daysBetween_(fromKey, toKey) {
  const utc = key => {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(toKey) - utc(fromKey)) / 86400000);
}

/** One result per sale: profit (EGP), profit % of the cost sold, and days since that position was opened. */
function sellResults_(events) {
  const book = {};
  const results = [];
  events.forEach(e => {
    const pos = book[e.code] = book[e.code] || { code: e.code, shares: 0, cost: 0, realized: 0, openKey: e.key };
    if (e.side !== SIDE.SELL) {
      if (pos.shares <= 0) pos.openKey = e.key;
      applyTrade_(pos, e, []);
      return;
    }
    if (pos.shares <= 0) return;
    const realizedBefore = pos.realized;
    const costBefore = pos.cost;
    applyTrade_(pos, e, []);
    const costOut = costBefore - pos.cost;
    const profit = pos.realized - realizedBefore;
    results.push({ code: e.code, key: e.key, seq: e.seq, profit: profit / 100, pct: costOut > 0 ? profit / costOut : 0,
      days: daysBetween_(pos.openKey, e.key) });
  });
  return results;
}

/** Did a past buy or sell work, judged by today's price? (Fees are taken into account.) */
function judgeDecision_(side, price, now, fee) {
  const change = now / price - 1;
  const margin = 2 * fee;
  if (side === SIDE.SELL) {
    if (change < -margin) return { good: true, en: `✓ Good sale: the price fell ${sgnPct_(change)} since`, ar: `✓ بيع موفق: انخفض السعر ${sgnPct_(change)} منذ البيع` };
    if (change > margin) return { good: false, en: `✗ Sold early: the price rose ${sgnPct_(change)} since`, ar: `✗ بيع مبكر: ارتفع السعر ${sgnPct_(change)} منذ البيع` };
    return { good: null, en: `≈ Neutral: the price moved ${sgnPct_(change)} since`, ar: `≈ محايد: تغيّر السعر ${sgnPct_(change)} منذ البيع` };
  }
  if (change > margin) return { good: true, en: `✓ Working so far: ${sgnPct_(change)}`, ar: `✓ ناجح حتى الآن: ${sgnPct_(change)}` };
  if (change < -margin) return { good: false, en: `✗ Not working so far: ${sgnPct_(change)}`, ar: `✗ غير ناجح حتى الآن: ${sgnPct_(change)}` };
  return { good: null, en: `≈ Flat: ${sgnPct_(change)}`, ar: `≈ دون تغيير يُذكر: ${sgnPct_(change)}` };
}

/** Plain-language tips from your own numbers. Each tip = { en, ar }. */
function reviewTips_(sells, holdings, settings, returns) {
  const tips = [];
  if (!sells.length) {
    tips.push({ en: 'No completed sales yet — the win/loss numbers start after your first sale.',
      ar: 'لا توجد عمليات بيع مكتملة بعد؛ وتبدأ إحصاءات الربح والخسارة بعد أول عملية بيع.' });
  } else {
    const wins = sells.filter(s => s.profit > 0);
    const losses = sells.filter(s => s.profit < 0);
    const avg = list => (list.length ? list.reduce((sum, s) => sum + s.pct, 0) / list.length : 0);
    const avgDays = Math.round(sells.reduce((sum, s) => sum + s.days, 0) / sells.length);
    tips.push({ en: `You made money on ${wins.length} of ${sells.length} sales (win rate ${Math.round(wins.length / sells.length * 100)}%). ` +
        `Average gain ${sgnPct_(avg(wins))} vs average loss ${sgnPct_(avg(losses))}. Average holding time: ${avgDays} days.`,
      ar: `حققت ربحًا في ${wins.length} من أصل ${sells.length} عمليات بيع (نسبة النجاح ${Math.round(wins.length / sells.length * 100)}%). ` +
        `متوسط الربح ${sgnPct_(avg(wins))} مقابل متوسط الخسارة ${sgnPct_(avg(losses))}. متوسط مدة الاحتفاظ: ${avgDays} يومًا.` });
    if (losses.length && Math.abs(avg(losses)) > avg(wins)) {
      tips.push({ en: 'Your average loss is bigger than your average gain — use stop-losses to exit losing trades earlier.',
        ar: 'متوسط خسارتك أكبر من متوسط ربحك؛ استخدم حد إيقاف الخسارة للخروج من الصفقات الخاسرة مبكرًا.' });
    }
  }
  const top = holdings.slice().sort((a, b) => b.weight - a.weight)[0];
  if (top && top.weight > 0.5) {
    const conf = top.a.enough ? top.a.confidence : 'Low';
    tips.push({ en: `${top.code} is ${Math.round(top.weight * 100)}% of your stocks. You allow up to ${Math.round(settings.maxShare * 100)}% ` +
        `with strong signs — today its confidence is ${conf}${conf === 'High' ? '.' : ', so consider spreading the risk.'}`,
      ar: `يمثل ${top.code} نسبة ${Math.round(top.weight * 100)}% من أسهمك. أنت تسمح بما يصل إلى ${Math.round(settings.maxShare * 100)}% ` +
        `عند توفر إشارات قوية، ودرجة الثقة فيه اليوم ${CONF_AR[conf]}${conf === 'High' ? '.' : '؛ لذا يُستحسن توزيع المخاطر.'}` });
  }
  if (typeof returns.mine === 'number' && typeof returns.index === 'number') {
    const beat = returns.mine >= returns.index;
    tips.push({ en: `Since you started tracking, your stocks returned ${sgnPct_(returns.mine)} vs EGX30 ${sgnPct_(returns.index)} — ` +
        (beat ? 'you beat the market so far.' : 'the market did better so far.'),
      ar: `منذ بدء المتابعة حققت أسهمك عائدًا قدره ${sgnPct_(returns.mine)} مقابل ${sgnPct_(returns.index)} لمؤشر EGX30؛ ` +
        (beat ? 'أي أنك تفوقت على السوق حتى الآن.' : 'أي أن أداء السوق كان أفضل حتى الآن.') });
  }
  const noStop = holdings.filter(h => !h.ownStop).map(h => h.code);
  if (noStop.length) {
    tips.push({ en: `No personal stop-loss for: ${noStop.join(', ')}. The suggested one is used; type your own on the Stocks tab (column O) to make alerts follow your plan.`,
      ar: `لم تحدد حدًا شخصيًا لإيقاف الخسارة لـ: ${noStop.join('، ')}. يُستخدم الحد المقترح؛ ويمكنك كتابة حدك في تبويب Stocks (العمود O) لتتبع التنبيهات خطتك.` });
  }
  if (settings.risk > 0.02) {
    tips.push({ en: `Your risk per trade is ${Math.round(settings.risk * 100)}%. Many traders use 1–2%; at ${Math.round(settings.risk * 100)}%, a few stop-losses in a row hurt more.`,
      ar: `نسبة المخاطرة لكل صفقة لديك ${Math.round(settings.risk * 100)}%، بينما يستخدم كثير من المتداولين 1–2%؛ ومع هذه النسبة يكون أثر عدة خسائر متتالية أشد.` });
  }
  tips.push({ en: 'Coach note: many people keep 3–6 months of expenses as emergency cash outside stocks. You chose no buffer — this is only a reminder.',
    ar: 'ملاحظة توجيهية: يحتفظ كثيرون بمصروفات ثلاثة إلى ستة أشهر نقدًا للطوارئ خارج الأسهم. لقد اخترت عدم تخصيص احتياطي، وهذه مجرد تذكرة.' });
  return tips;
}

// ---------- Building the advice from the sheet ----------

function buildAdvice_(ss, extra) {
  const todayKey = dayKey_(new Date());
  const stocks = readStocks_(ss);
  const names = {};
  stocks.forEach(s => (names[s.code] = s));
  const prices = extra && extra.prices ? extra.prices : readPrices_(ss);
  const problems = [];
  const trades = readTrades_(ss, problems);
  const settings = readAnalysisSettings_(ss, trades);
  const events = buildEvents_(stocks, trades, todayKey);
  const { positions } = computePositions_(events);
  const own = readOwnLevels_(ss);
  const indexBars = prices[INDEX_CODE] || [];
  const portfolio = ss.getSheetByName(P4_TAB.PORTFOLIO);
  const num = cell => Number(portfolio.getRange(cell).getValue()) || 0;
  const invest = num(`B${PF.invest}`);
  const total = num(`B${PF.total}`);
  const returns = { mine: portfolio.getRange(`B${PF.ret}`).getValue(), index: portfolio.getRange(`C${PF.ret}`).getValue() };
  // Phase 7: the Market list (EGX30 + EGX70), exclusions, sectors and purification.
  const marketList = typeof marketInfo_ === 'function' ? marketInfo_(ss) : {};
  const excluded = code => (typeof isExcludedStock_ === 'function' ? isExcludedStock_(code, marketList) : false);
  const label = code => (names[code] ? stockLabel_(names[code]) :
    marketList[code] && marketList[code].en ? code + NAME_SEP + marketList[code].en : code);

  const codes = stocks.map(s => s.code);
  Object.keys(positions).concat(Object.keys(marketList).filter(code => !excluded(code))).forEach(code => {
    if (codes.indexOf(code) === -1) codes.push(code);
  });
  const analyses = {};
  codes.forEach(code => {
    analyses[code] = Object.assign(analyseStock_(prices[code] || [], indexBars), { code, label: label(code) });
  });
  const dataDate = codes.concat([INDEX_CODE]).reduce((max, code) => {
    const bars = prices[code] || [];
    return bars.length && bars[bars.length - 1].date > max ? bars[bars.length - 1].date : max;
  }, '');

  // Stocks you own.
  const holdings = Object.keys(positions).filter(code => positions[code].shares > 0).map(code => {
    const pos = positions[code];
    const a = analyses[code];
    const manual = names[code] && names[code].manual;
    const price = a.close || manual || pos.cost / 100 / pos.shares;
    return { code, label: label(code), shares: pos.shares, cost: pos.cost / 100, price, value: round2_(pos.shares * price), a,
      ownStop: own[code] ? own[code].stop : 0, ownTarget: own[code] ? own[code].target : 0 };
  });
  const stocksValue = holdings.reduce((sum, h) => sum + h.value, 0);
  holdings.forEach(h => {
    h.weight = stocksValue > 0 ? h.value / stocksValue : 0;
    // "Hit" checks use the levels that were in place before today's close (yours, or yesterday's suggestion).
    const before = analyseStock_((prices[h.code] || []).slice(0, -1), indexBars);
    h.levels = { stop: h.ownStop || (before.enough ? before.stop : 0), target: h.ownTarget || (before.enough ? before.target : 0) };
    h.stop = h.ownStop || (h.a.enough ? h.a.stop : '');
    h.target = h.ownTarget || (h.a.enough ? h.a.target : '');
    h.decision = decideHolding_(h.a, h, h.levels, { invest, maxShare: settings.maxShare });
    h.alerts = [];
    if (h.a.enough && h.a.date === dataDate) {
      if (h.decision.alert === 'stop') h.alerts.push({ type: 'stop', en: `${h.code} closed at ${p2_(h.a.close)}, at or below the stop-loss ${p2_(h.levels.stop)}.` });
      if (h.decision.alert === 'target') h.alerts.push({ type: 'target', en: `${h.code} closed at ${p2_(h.a.close)}, at or above the target ${p2_(h.levels.target)}.` });
      if (Math.abs(h.a.dayPct) >= settings.bigMove) h.alerts.push({ type: 'move', en: `${h.code} moved ${sgnPct_(h.a.dayPct)} today (close ${p2_(h.a.close)}).` });
    }
  });
  holdings.sort((x, y) => y.value - x.value);

  // New ideas: strongest stocks you don't own (excluded stocks and stale prices skipped), each compared with every stock you own.
  const held = holdings.map(h => h.code);
  const ideas = codes
    .filter(code => held.indexOf(code) === -1 && !excluded(code))
    .map(code => analyses[code])
    .filter(a => a.enough && a.score >= 3 && a.confidence !== 'Low' && a.rsi < 75 &&
      daysBetween_(a.date, dataDate) <= IDEA_MAX_AGE_DAYS)
    .sort((x, y) => (y.score - x.score) ||
      ((y.ret3m || 0) - (y.index3m || 0)) - ((x.ret3m || 0) - (x.index3m || 0)))
    .slice(0, MAX_IDEAS)
    .map(a => {
      const size = sizeIdea_(a, total, settings);
      const byCash = Math.min(size.shares, Math.floor(invest / (a.close * (1 + settings.fee))));
      const switches = holdings.map(h => Object.assign(compareSwitch_(a, h.a, h, settings.fee), { code: h.code }));
      const best = switches.filter(s => s.better).sort((x, y) => y.edge - x.edge)[0] || null;
      return { a, size, byCash, switches, best };
    });

  // Market overview.
  const index = analyseStock_(indexBars, null);
  const today = codes.map(code => analyses[code]).filter(a => a.enough && a.date === dataDate);
  const market = { index, up: today.filter(a => a.dayPct > 0).length, down: today.filter(a => a.dayPct < 0).length,
    tracked: today.length };

  // ⚡ Quick wins: short-term setups on stocks you don't own, compared with your weakest stock.
  const indexUp = index.enough && index.close > index.sma50;
  const weakest = holdings.filter(h => h.a.enough).sort((x, y) => x.a.score - y.a.score)[0] || null;
  const confRank = { High: 2, Medium: 1, Low: 0 };
  const quickWins = codes
    .filter(code => held.indexOf(code) === -1 && !excluded(code))
    .filter(code => analyses[code].enough && daysBetween_(analyses[code].date, dataDate) <= IDEA_MAX_AGE_DAYS)
    .map(code => {
      const q = quickWin_(prices[code] || [], analyses[code], indexUp);
      return q && q.confidence !== 'Low' ? Object.assign(q, { code, label: analyses[code].label, a: analyses[code] }) : null;
    })
    .filter(Boolean)
    .sort((x, y) => (confRank[y.confidence] - confRank[x.confidence]) || (y.rr - x.rr))
    .slice(0, QUICK.max)
    .map(q => {
      q.size = sizeQuick_(q, total, settings);
      q.byCash = Math.min(q.size.shares, Math.floor(invest / (q.entry * (1 + settings.fee))));
      q.vsWeakest = compareQuick_(q, weakest, settings.fee);
      return q;
    });

  // Performance review.
  const sells = sellResults_(events);
  const lastClose = code => (analyses[code] && analyses[code].close) || null;
  const decisions = trades.slice().sort((x, y) => (x.key < y.key ? 1 : x.key > y.key ? -1 : y.seq - x.seq)).slice(0, 10)
    .filter(t => lastClose(t.code))
    .map(t => Object.assign({ t }, judgeDecision_(t.side, t.price, lastClose(t.code), settings.fee)));
  const starts = stocks.filter(s => s.openShares > 0 && lastClose(s.code))
    .map(s => ({ s, j: judgeDecision_(SIDE.BUY, s.openPrice, lastClose(s.code), settings.fee) }));
  const tips = reviewTips_(sells, holdings, settings, returns);
  const sectorTip = typeof sectorTip_ === 'function' ? sectorTip_(holdings, marketList) : null;
  if (sectorTip) tips.unshift(sectorTip);
  const dividends = typeof dividendsByCode_ === 'function' ? dividendsByCode_(ss, problems) : {};

  const result = { todayKey, dataDate, settings, invest, total, stocksValue, returns, market, holdings, ideas, quickWins, sells, decisions,
    starts, tips, analyses, problems, marketList, dividends, trades, holidays: readHolidays_(ss) };
  // Phase 10: the technical analyst (grades, setups, holding actions). The older analysis stays as a fallback.
  if (typeof techAdvice_ === 'function') {
    try {
      result.tech = techAdvice_(result, prices, extra);
    } catch (e) {
      console.log('Technical analyst failed: ' + (e && e.stack || e));
    }
  }
  return result;
}

// ---------- Daily report helpers ----------

/** Which day's market data the report uses, and why (weekend, holiday or prices not in yet). */
function dataDateNote_(advice) {
  const today = advice.todayKey;
  const date = advice.dataDate;
  if (!date) return { fresh: false, en: 'No prices loaded yet.', ar: 'لم تُحمَّل أسعار بعد.' };
  if (date === today) {
    return { fresh: true, en: `📅 Based on today's closing prices (${niceDate_(date)}).`,
      ar: `📅 مبني على أسعار إغلاق اليوم (${niceDate_(date)}).` };
  }
  const wd = weekdayOfKey_(today);
  const why = wd === 5 || wd === 6 ? { en: 'EGX is closed today (weekend: Friday and Saturday)', ar: 'البورصة مغلقة اليوم (عطلة الجمعة والسبت)' } :
    !isTradingDay_(today, advice.holidays) ? { en: 'EGX is closed today (holiday)', ar: 'البورصة مغلقة اليوم (عطلة رسمية)' } :
      { en: 'Today\'s closing prices are not in yet', ar: 'لم تصل أسعار إغلاق اليوم بعد' };
  return { fresh: false, en: `📅 ${why.en} — this part is based on market data of ${niceDate_(date)}.`,
    ar: `📅 ${why.ar}؛ وهذا الجزء مبني على بيانات السوق ليوم ${niceDate_(date)}.` };
}

/** Stock buys and sells logged since the last daily report (first report: the last 7 days). */
function tradesSinceReport_(advice) {
  const lastRow = Number(PropertiesService.getScriptProperties().getProperty(LAST_TRADE_PROP));
  const since = addDaysKey_(advice.todayKey, -FIRST_REPORT_DAYS);
  const list = advice.trades.filter(t => (lastRow ? Number(t.seq) > lastRow : t.key >= since))
    .sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : x.seq - y.seq));
  return list.map(t => {
    const sale = t.side === SIDE.SELL ? advice.sells.filter(s => s.code === t.code && s.seq === t.seq)[0] : null;
    return Object.assign({ sale }, t);
  });
}

/** After the daily report is sent: remember the newest trade, so tomorrow only shows new ones. */
function markTradesReported_(ss) {
  const trades = readTrades_(ss, []);
  const max = trades.reduce((m, t) => Math.max(m, Number(t.seq) || 0), 0);
  if (max > 0) PropertiesService.getScriptProperties().setProperty(LAST_TRADE_PROP, String(max));
}

// ---------- Running and writing ----------

/** Analyses everything, writes the Analysis tab, and (if alerts) emails new stock alerts. */
function runAnalysis_(ss, options) {
  if (!ss.getSheetByName(P5_TAB.ANALYSIS)) return null;
  const advice = buildAdvice_(ss, options);
  writeAnalysisTab_(ss, advice);
  if (advice.tech && typeof writeScannerTab_ === 'function') writeScannerTab_(ss, advice);
  if (typeof writeMarketAuto_ === 'function') writeMarketAuto_(ss, advice);
  if (options && options.alerts) sendStockAlerts_(ss, advice);
  return advice;
}

const niceDate_ = key => (key ? Utilities.formatDate(dateParts_(...key.split('-').map(Number)).date, CAIRO, 'EEE d MMM yyyy') : '—');
const signed_ = n => (n > 0 ? '+' : '') + n;

function marketText_(advice) {
  const m = advice.market;
  const i = m.index;
  const breadth = { en: `Of the ${m.tracked} stocks you track, ${m.up} rose and ${m.down} fell.`,
    ar: `ومن بين الأسهم التي تتابعها (${m.tracked})، ارتفع ${m.up} وانخفض ${m.down}.` };
  if (!i.enough) {
    return { en: `EGX30 analysis is not available yet. ${breadth.en}`, ar: `تحليل مؤشر EGX30 غير متاح بعد. ${breadth.ar}` };
  }
  return {
    en: `EGX30 closed at ${egp_(i.close)} (${sgnPct_(i.dayPct)}) on ${niceDate_(i.date)}; 1 week ${sgnPct_(i.ret1w)}, ` +
      `1 month ${sgnPct_(i.ret1m)}. ${i.trend.en}, RSI ${Math.round(i.rsi)}. ${breadth.en}`,
    ar: `أغلق مؤشر EGX30 عند ${egp_(i.close)} (${sgnPct_(i.dayPct)}) بتاريخ ${i.date}، وتغيّر بنسبة ${sgnPct_(i.ret1w)} خلال أسبوع ` +
      `و${sgnPct_(i.ret1m)} خلال شهر. ${i.trend.ar}، ومؤشر القوة النسبية ${Math.round(i.rsi)}. ${breadth.ar}`,
  };
}

function ideaTexts_(idea, advice) {
  const a = idea.a;
  const s = advice.settings;
  const rr = a.rr === null ? '—' : a.rr.toFixed(1);
  const texts = {
    plan: {
      en: `Plan if you buy: around ${p2_(a.close)}, stop-loss ${p2_(a.stop)}, target ${p2_(a.target)} (risk/reward ${rr}). ` +
        `With your ${Math.round(s.risk * 100)}% risk rule: up to ${idea.size.shares} shares (≈ ${egp_(idea.size.cost)} EGP); ` +
        `if the stop-loss is hit you would lose about ${egp_(idea.size.loss)} EGP.`,
      ar: `خطة الشراء المقترحة: قرب ${p2_(a.close)}، وحد إيقاف الخسارة ${p2_(a.stop)}، والسعر المستهدف ${p2_(a.target)} ` +
        `(نسبة العائد إلى المخاطرة ${rr}). ووفق قاعدة المخاطرة لديك (${Math.round(s.risk * 100)}%): حتى ${idea.size.shares} سهم ` +
        `(نحو ${egp_(idea.size.cost)} جنيه)؛ وإذا بلغ السعر حد إيقاف الخسارة فستخسر نحو ${egp_(idea.size.loss)} جنيه.`,
    },
    money: advice.invest > 0 ? {
      en: `Money you could invest now: ${egp_(advice.invest)} EGP → about ${idea.byCash} shares (after dues and this month's spending).`,
      ar: `المبلغ المتاح للاستثمار الآن: ${egp_(advice.invest)} جنيه، أي نحو ${idea.byCash} سهم (بعد الالتزامات ومصروفات هذا الشهر).`,
    } : {
      en: 'You have no free money now (after dues and this month\'s spending) — the only way is switching from a stock you own (see below).',
      ar: 'لا يتوفر لديك مبلغ حر الآن (بعد الالتزامات ومصروفات هذا الشهر)؛ لذا فالطريق الوحيد هو التحويل من أحد أسهمك الحالية (انظر أدناه).',
    },
  };
  return texts;
}

/** Plain-language plan for a quick win: entry, stop, target, size, loss/gain after fees and the "give up by" date. */
function quickTexts_(q, advice) {
  const s = advice.settings;
  const riskPct = Math.round(s.quickRisk * 100);
  const ideaNo = advice.ideas.findIndex(idea => idea.a.code === q.code) + 1;
  const also = ideaNo ? {
    en: ` It is also longer-term idea #${ideaNo}: the quick-win plan is the short trade; the longer-term plan is a different, slower plan — pick one.`,
    ar: ` وهو أيضًا الفرصة طويلة المدى رقم ${ideaNo}: خطة الفرصة السريعة صفقة قصيرة، والخطة طويلة المدى خطة مختلفة وأبطأ؛ فاختر واحدة.`,
  } : { en: '', ar: '' };
  return {
    plan: {
      en: `Plan: buy around ${p2_(q.entry)}, stop-loss ${p2_(q.stop)} (${sgnPct_(q.stop / q.entry - 1)}), target ${p2_(q.target)} ` +
        `(${sgnPct_(q.up)}), risk/reward ${q.rr.toFixed(1)}. With your ${riskPct}% quick-win risk: up to ${q.size.shares} shares ` +
        `(≈ ${egp_(q.size.cost)} EGP). If the stop-loss is hit you lose about ${egp_(q.size.loss)} EGP; at the target you gain about ` +
        `${egp_(q.size.gain)} EGP (fees included). If neither happens by ${niceDate_(q.giveUpKey)}, exit and free the money.` + also.en,
      ar: `الخطة: الشراء قرب ${p2_(q.entry)}، وحد إيقاف الخسارة ${p2_(q.stop)} (${sgnPct_(q.stop / q.entry - 1)})، والهدف ${p2_(q.target)} ` +
        `(${sgnPct_(q.up)})، ونسبة العائد إلى المخاطرة ${q.rr.toFixed(1)}. وفق مخاطرة الفرص السريعة لديك (${riskPct}%): حتى ${q.size.shares} سهم ` +
        `(نحو ${egp_(q.size.cost)} جنيه). إذا بلغ السعر حد الإيقاف تخسر نحو ${egp_(q.size.loss)} جنيه، وعند الهدف تربح نحو ` +
        `${egp_(q.size.gain)} جنيه (شاملة الرسوم). وإذا لم يحدث أيٌّ منهما حتى ${niceDate_(q.giveUpKey)} فاخرج وحرّر المبلغ.` + also.ar,
    },
    money: advice.invest > 0 ? {
      en: `With your free money (${egp_(advice.invest)} EGP after dues and this month's spending): about ${q.byCash} shares.`,
      ar: `بالمبلغ الحر لديك (${egp_(advice.invest)} جنيه بعد الالتزامات ومصروفات الشهر): نحو ${q.byCash} سهم.`,
    } : {
      en: 'No free money now (after dues and this month\'s spending) — only a switch from a stock you own is possible.',
      ar: 'لا يتوفر مبلغ حر الآن (بعد الالتزامات ومصروفات الشهر)؛ والممكن فقط هو التحويل من سهم تملكه.',
    },
    confidence: {
      en: `Confidence ${q.confidence}: ${q.agree} of 4 supporting points — ` +
        q.factors.map(f => `${f.ok ? '✓' : '✗'} ${f.en}`).join(', ') + '.',
      ar: `درجة الثقة ${CONF_AR[q.confidence]}: ${q.agree} من 4 عوامل داعمة — ` +
        q.factors.map(f => `${f.ok ? '✓' : '✗'} ${f.ar}`).join('، ') + '.',
    },
  };
}

const QUICK_CAUTION = {
  en: 'Quick wins are short trades (days to 4 weeks). They fail often — that is why every one has a stop-loss and a "give up by" date. ' +
    'Never use money needed for the credit card, Valu or this month\'s budget.',
  ar: 'الفرص السريعة صفقات قصيرة (من أيام حتى 4 أسابيع) وكثيرًا ما تفشل؛ لذلك لكل منها حد لإيقاف الخسارة وتاريخ للخروج. ' +
    'لا تستخدم أبدًا أموال البطاقة الائتمانية أو ڤاليو أو ميزانية هذا الشهر.',
};
const NO_QUICK = {
  en: 'No quick-win setups today that pass the checks — that is normal; no trade is better than a weak trade.',
  ar: 'لا توجد اليوم فرص سريعة تجتاز الفحوص، وهذا طبيعي؛ فعدم التداول أفضل من صفقة ضعيفة.',
};

function riskCaution_(settings) {
  if (settings.quickRisk <= 0.02) return null;
  const r = Math.round(settings.quickRisk * 100);
  const five = Math.round((1 - Math.pow(1 - settings.quickRisk, 5)) * 100);
  return { en: `⚠️ Your quick-win risk is ${r}% per trade (guideline 1–2%). Five stop-losses in a row would cost about ${five}% of your Thndr money. ` +
      'You can lower it on the Analysis tab (yellow cell).',
  ar: `⚠️ نسبة المخاطرة لديك في الفرص السريعة ${r}% لكل صفقة (والمعتاد 1–2%). خمس خسائر متتالية تكلّف نحو ${five}% من أموالك في ثاندر. ` +
      'يمكنك خفضها من تبويب Analysis (الخلية الصفراء).' };
}

const SUNK_COST = {
  en: 'What you paid for a stock does not decide this — only what each stock may do from here.',
  ar: 'سعر شرائك للسهم لا يحدد هذا القرار؛ المهم هو ما قد يفعله كل سهم من الآن فصاعدًا.',
};
const NO_IDEAS = {
  en: 'No strong new ideas today — that is normal; waiting is also a decision.',
  ar: 'لا توجد فرص جديدة قوية اليوم، وهذا أمر طبيعي؛ فالانتظار قرار أيضًا.',
};

function writeAnalysisTab_(ss, advice) {
  const sheet = ss.getSheetByName(P5_TAB.ANALYSIS);
  const fee = (advice.settings.fee * 100).toFixed(2);
  const purif = code => (typeof purificationText_ === 'function' ? purificationText_(code, advice.marketList, advice.dividends) : null);
  const purShort = code => {
    const p = purif(code);
    return p ? ` · purification ${p.short}` : '';
  };
  const T = advice.tech || null;
  const scanNote = !T ? '' : T.scan.mode === 'live' ? ` · PROVISIONAL live scan at ${T.scan.at} (final after 18:00)` :
    T.scan.mode === 'close' ? ` · scan after the close at ${T.scan.at}` : '';
  sheet.getRange(AN.status).setValue(`Updated ${Utilities.formatDate(new Date(), CAIRO, 'EEE d MMM HH:mm')} · ` +
    `based on ${T && T.scan.mode === 'live' ? 'live prices' : 'closing prices'} of ${niceDate_(advice.dataDate)}${scanNote} · fee estimate ${fee}% per buy or sell (${advice.settings.feeSource})`)
    .setFontColor('#5f6368');

  // Summary block (the Dashboard reads these cells).
  const market = marketText_(advice);
  const summary = [];
  summary.push([T ? `${market.en} ${T.mood.en}` : market.en, '', '']);
  summary.push([T ? `${market.ar} ${T.mood.ar}` : market.ar, '', '']);
  const holdRows = AN.holdLast - AN.holdFirst + 1;
  for (let i = 0; i < holdRows; i++) {
    const h = advice.holdings[i];
    const grades = h && h.tech && h.tech.enough ? `short ${h.tech.short.grade} / long ${h.tech.long.grade}` :
      `confidence ${h && h.a.enough ? h.a.confidence : '—'}`;
    summary.push(h ? [`${h.label}: ${h.decision.action.en} (${h.decision.action.ar}) · ${grades}${purShort(h.code)}`,
      h.stop, h.target] : ['', '', '']);
  }
  const ideaRows = AN.ideaLast - AN.ideaFirst + 1;
  let ideaLines;
  if (T) {
    const line = x => {
      const A = x.A;
      if (x.kind === 'long') {
        return [`🌱 Long-term ${A.label}: grade ${A.long.grade} (${A.long.score}) · strength rank ${A.rsPct} · confidence ${A.longConf}` +
          `${x.cmp.better ? ' · better than ' + T.weakest.code : ''}${purShort(A.code)}`, x.plan.stop, x.plan.t1];
      }
      return [`${x.kind === 'turn' ? '🔄 Turnaround' : '⚡ Short-term'} ${A.label}: ${TA_SETUP[A.setup].en} · grade ${A.short.grade} (${A.short.score}) · ` +
        `confidence ${A.conf} · Target 1 ${sgnPct_(A.trade.t1 / A.trade.entry - 1)}, give up by ${niceDate_(addDaysKey_(A.date, TA.holdDays))}` +
        `${x.cmp.better ? ' · better than ' + T.weakest.code : ''}${purShort(A.code)}`, A.trade.stop, A.trade.t1];
    };
    ideaLines = [];
    for (let k = 0; k < 3; k++) [T.short[k], T.long[k], T.turn[k]].forEach(x => { if (x) ideaLines.push(line(x)); });
  } else {
    ideaLines = advice.quickWins.map(q => [`⚡ Quick win ${q.label}: ${q.setup.en} · confidence ${q.confidence} · ` +
      `${sgnPct_(q.up)} to target, give up by ${niceDate_(q.giveUpKey)}${q.vsWeakest.better ? ' · better than ' + q.vsWeakest.code : ''}${purShort(q.code)}`,
    q.stop, q.target])
      .concat(advice.ideas.map(idea => {
        const a = idea.a;
        const how = idea.best ? `switch idea: from ${idea.best.code}` : (idea.byCash > 0 ? `up to ${idea.byCash} shares with free money` : 'not better than what you own');
        return [`🌱 Longer-term ${a.label}: score ${signed_(a.score)}/${a.available} · confidence ${a.confidence} · ${how}${purShort(a.code)}`, a.stop, a.target];
      }));
  }
  for (let i = 0; i < ideaRows; i++) {
    if (ideaLines[i]) summary.push(ideaLines[i]);
    else summary.push([i === 0 ? `💡 ${NO_IDEAS.en} / ${NO_IDEAS.ar}` : '', '', '']);
  }
  const alerts = advice.holdings.reduce((list, h) => list.concat(h.alerts.map(x => x.en)), []);
  summary.push([alerts.length ? '🔔 ' + alerts.join('  ·  ') : 'No stock alerts today ✓', '', '']);
  summary.push([advice.tips.length ? '📋 ' + advice.tips[0].en : '', '', '']);
  sheet.getRange(AN.market, 1, summary.length, 3).setValues(summary);

  // Detailed report.
  const rows = [];
  const styles = { h1: [], h2: [], ar: [], muted: [], good: [], bad: [], th: [] };
  const push = (style, cells) => {
    const row = cells.slice(0, REPORT_COLS);
    while (row.length < REPORT_COLS) row.push('');
    rows.push(row);
    const r = AN.reportFirst + rows.length - 1;
    (style ? style.split(' ') : []).forEach(st => styles[st].push(st === 'h1' || st === 'th' ? `A${r}:L${r}` : `A${r}`));
  };
  const pair = (text, extra) => {
    push(extra || '', [text.en]);
    push('ar' + (extra ? ' ' + extra : ''), [text.ar]);
  };
  const blocks = list => list.forEach(b => {
    if (b.items) b.items.forEach(it => pair(it, b.style));
    else if (b.head) push('h2' + (b.style ? ' ' + b.style : ''), [`${b.en} — ${b.ar}`]);
    else pair(b, b.style);
  });

  push('h1', ['1. MARKET TODAY — السوق اليوم']);
  pair(market);
  if (T) blocks(techBlocks_(advice, 'market'));
  if (advice.market.index.enough) advice.market.index.signals.forEach(s => pair(s));
  push('', ['']);

  push('h1', ['2. MY STOCKS — أسهمي']);
  push('th', ['Stock', 'Shares', 'Price', 'Day %', 'Value', 'Share of stocks', T ? 'Grades (short / long)' : 'Trend', 'RSI', 'Stop-loss', 'Target', 'Risk/reward',
    T ? 'Action' : 'Confidence']);
  advice.holdings.forEach(h => {
    const a = h.a;
    const A = h.tech && h.tech.enough ? h.tech : null;
    const rr = a.enough && h.stop && h.target && a.close > h.stop ? ((h.target - a.close) / (a.close - h.stop)).toFixed(1) : '—';
    push('', [h.label, h.shares, round2_(h.price), a.enough ? sgnPct_(a.dayPct) : '—', egp_(h.value), sgnPct_(h.weight).replace('+', ''),
      A ? `${A.short.grade} (${A.short.score}) / ${A.long.grade} (${A.long.score})` : a.enough ? a.trend.en : '—', a.enough ? Math.round(a.rsi) : '—',
      h.stop === '' ? '—' : p2_(h.stop) + (h.ownStop ? ' (mine)' : ''),
      h.target === '' ? '—' : p2_(h.target) + (h.ownTarget ? ' (mine)' : ''), rr,
      T ? h.decision.action.en : a.enough ? `${a.confidence} (${CONF_AR[a.confidence]})` : '—']);
  });
  advice.holdings.forEach(h => {
    push('', ['']);
    if (T && h.tech) {
      blocks(techBlocks_(advice, 'hold', h.code));
      return;
    }
    const mood = h.decision.action === ACTION.REDUCE || h.decision.action === ACTION.STOP ? 'bad' :
      h.decision.action === ACTION.ADD ? 'good' : '';
    push('h2' + (mood ? ' ' + mood : ''), [`${h.label}: ${h.decision.action.en} — ${h.decision.action.ar}`]);
    pair(h.decision);
    if (purif(h.code)) pair(purif(h.code), 'muted');
    if (h.a.enough) {
      h.a.signals.forEach(s => pair(s));
      pair({
        en: `Support ≈ ${p2_(h.a.support)}, resistance ≈ ${p2_(h.a.resistance)}. Stop-loss ${p2_(h.stop)}${h.ownStop ? ' (yours)' : ' (suggested)'}, ` +
          `target ${p2_(h.target)}${h.ownTarget ? ' (yours)' : ' (suggested)'}. 52-week range ${p2_(h.a.low52)}–${p2_(h.a.high52)}.`,
        ar: `الدعم نحو ${p2_(h.a.support)}، والمقاومة نحو ${p2_(h.a.resistance)}. حد إيقاف الخسارة ${p2_(h.stop)}${h.ownStop ? ' (حددته أنت)' : ' (مقترح)'}، ` +
          `والسعر المستهدف ${p2_(h.target)}${h.ownTarget ? ' (حددته أنت)' : ' (مقترح)'}. نطاق 52 أسبوعًا: ${p2_(h.a.low52)}–${p2_(h.a.high52)}.`,
      }, 'muted');
    }
  });
  push('', ['']);

  if (T) {
    push('h1', ['3. ⚡ SHORT-TERM IDEAS (days to 4 weeks) — فرص قصيرة الأجل']);
    pair(QUICK_CAUTION, 'muted');
    if (riskCaution_(advice.settings)) pair(riskCaution_(advice.settings), 'bad');
    blocks(techBlocks_(advice, 'short'));
    push('', ['']);
    push('h2', ['🔄 Possible turnarounds (early, half size) — تحولات محتملة (مبكرة، بنصف الحجم)']);
    blocks(techBlocks_(advice, 'turn'));
    push('', ['']);
    push('h1', ['4. 🌱 LONG-TERM IDEAS (months) — فرص طويلة الأجل']);
    pair({ en: 'Ideas come from all EGX30 and EGX70 stocks on the Market tab (conventional banks and Eastern Company are left out; Islamic banks stay in) plus your Stocks tab.',
      ar: 'تُختار الفرص من جميع أسهم EGX30 وEGX70 في تبويب Market (مع استبعاد البنوك التقليدية والشرقية للدخان، والإبقاء على البنوك الإسلامية) إضافةً إلى تبويب Stocks.' }, 'muted');
    blocks(techBlocks_(advice, 'long'));
    push('h2', ['How the analyst decides — كيف يقرر المحلل']);
    blocks(techBlocks_(advice, 'how'));
    pair(SUNK_COST, 'muted');
    push('', ['']);
  } else {
  push('h1', ['3. ⚡ QUICK WINS (days to 4 weeks) — فرص سريعة']);
  pair(QUICK_CAUTION, 'muted');
  if (riskCaution_(advice.settings)) pair(riskCaution_(advice.settings), 'bad');
  if (!advice.quickWins.length) pair(NO_QUICK);
  advice.quickWins.forEach((q, n) => {
    const t = quickTexts_(q, advice);
    push('', ['']);
    push('h2 good', [`${n + 1}. ${q.label} — ${q.setup.en} (${q.setup.ar}) · confidence ${q.confidence} (${CONF_AR[q.confidence]})` +
      (q.date !== advice.dataDate ? ` · prices of ${niceDate_(q.date)}` : '')]);
    if (purif(q.code)) pair(purif(q.code), 'muted');
    pair(q.what);
    pair({ en: q.setup.how, ar: q.setup.howAr }, 'muted');
    pair(q.stopWhy);
    pair(t.confidence);
    pair(t.plan);
    pair(t.money);
    pair(q.vsWeakest, q.vsWeakest.better ? 'good' : '');
  });
  push('', ['']);

  push('h1', ['4. 🌱 LONGER-TERM IDEAS (1–12 months, up to 3) — فرص طويلة المدى']);
  pair({ en: 'Shown even without free money: you can also switch money from a stock you own. Ideas come from all EGX30 and EGX70 stocks on the Market tab ' +
    '(conventional banks and Eastern Company are left out; Islamic banks stay in) plus your Stocks tab.',
  ar: 'تظهر الفرص حتى إن لم يتوفر لديك مبلغ حر؛ إذ يمكنك التحويل من سهم تملكه. وتُختار الفرص من جميع أسهم EGX30 وEGX70 في تبويب Market ' +
    '(مع استبعاد البنوك التقليدية والشرقية للدخان، والإبقاء على البنوك الإسلامية) إضافةً إلى تبويب Stocks.' }, 'muted');
  if (!advice.ideas.length) pair(NO_IDEAS);
  advice.ideas.forEach((idea, n) => {
    const a = idea.a;
    push('', ['']);
    push('h2 good', [`${n + 1}. ${a.label} — score ${signed_(a.score)}/${a.available}, confidence ${a.confidence} (${CONF_AR[a.confidence]})` +
      (a.date !== advice.dataDate ? ` · prices of ${niceDate_(a.date)}` : '')]);
    if (purif(a.code)) pair(purif(a.code), 'muted');
    a.signals.forEach(s => pair(s));
    push('h2', ['Why longer-term — لماذا على المدى الأطول']);
    longTermWhy_(a).forEach(s => pair(s, 'muted'));
    const t = ideaTexts_(idea, advice);
    pair(t.plan);
    pair(t.money);
    if (idea.switches.length) {
      push('h2', ['Compared with what you own — مقارنة بأسهمك']);
      idea.switches.forEach(s => pair(s, s.better ? 'good' : ''));
      pair(SUNK_COST, 'muted');
    }
  });
  push('', ['']);
  }

  push('h1', ['5. PERFORMANCE REVIEW — مراجعة الأداء']);
  const pf = ss.getSheetByName(P4_TAB.PORTFOLIO);
  const unrealized = pf.getRange(`B${PF.unrealized}`).getValue();
  const realized = pf.getRange(`B${PF.realized}`).getValue();
  pair({ en: `Stocks value ${egp_(advice.stocksValue)} EGP · profit/loss not sold yet ${egp_(unrealized)} · profit/loss from sales ${egp_(realized)}.`,
    ar: `قيمة الأسهم ${egp_(advice.stocksValue)} جنيه · الربح أو الخسارة غير المحققة ${egp_(unrealized)} · الربح أو الخسارة من المبيعات ${egp_(realized)}.` });
  const divText = typeof dividendSummaryText_ === 'function' ? dividendSummaryText_(advice) : null;
  if (divText) pair(divText);
  advice.starts.forEach(({ s, j }) => pair({
    en: `Start holding: ${s.openShares} ${s.code} at average ${p2_(s.openPrice)} → now ${p2_(advice.analyses[s.code].close)}: ${j.en}`,
    ar: `الرصيد الافتتاحي: ${s.openShares} سهم من ${s.code} بمتوسط ${p2_(s.openPrice)}، والسعر الآن ${p2_(advice.analyses[s.code].close)}: ${j.ar}`,
  }, j.good === true ? 'good' : j.good === false ? 'bad' : ''));
  advice.decisions.forEach(d => pair({
    en: `${d.t.side} ${d.t.shares} ${d.t.code} on ${d.t.key} at ${p2_(d.t.price)} → now ${p2_(advice.analyses[d.t.code].close)}: ${d.en}`,
    ar: `${d.t.side === SIDE.BUY ? 'شراء' : 'بيع'} ${d.t.shares} سهم من ${d.t.code} بتاريخ ${d.t.key} بسعر ${p2_(d.t.price)}، والسعر الآن ` +
      `${p2_(advice.analyses[d.t.code].close)}: ${d.ar}`,
  }, d.good === true ? 'good' : d.good === false ? 'bad' : ''));
  if (!advice.decisions.length) {
    pair({ en: 'No buys or sells logged yet — your decisions will be judged here after your first stock trade.',
      ar: 'لم تُسجَّل عمليات شراء أو بيع بعد؛ وستُقيَّم قراراتك هنا بعد أول صفقة.' }, 'muted');
  }
  push('h2', ['How to improve — كيف تتحسن']);
  advice.tips.forEach(t => pair(t));
  push('', ['']);

  push('h1', ['WHAT THE TERMS MEAN — معاني المصطلحات']);
  GLOSSARY.forEach(([en, ar]) => pair({ en, ar }));
  if (T) TA_GLOSSARY.forEach(([en, ar]) => pair({ en, ar }));
  push('', ['']);
  pair(DISCLAIMER, 'muted');

  const last = Math.max(sheet.getLastRow(), AN.reportFirst);
  sheet.getRange(AN.reportFirst, 1, last - AN.reportFirst + 1, REPORT_COLS).clear();
  sheet.getRange(AN.reportFirst, 1, rows.length, REPORT_COLS).setValues(rows);
  sheet.getRange(AN.reportFirst, 1, rows.length, 1).setWrap(true).setVerticalAlignment('top');
  const apply = (list, fn) => {
    if (list.length) fn(sheet.getRangeList(list));
  };
  apply(styles.h1, r => r.setFontWeight('bold').setBackground(HEADING_COLOR));
  apply(styles.th, r => r.setFontWeight('bold').setBackground('#f1f3f4'));
  apply(styles.h2, r => r.setFontWeight('bold'));
  apply(styles.ar, r => r.setHorizontalAlignment('right'));
  apply(styles.muted, r => r.setFontColor('#5f6368'));
  apply(styles.good, r => r.setFontColor('#188038'));
  apply(styles.bad, r => r.setFontColor('#c5221f'));
}

function addAdviceToDashboard_(ss) {
  const sheet = ss.getSheetByName(P2_TAB.DASH);
  const top = DASH_INSERT_AT + DASH_INSERTED_ROWS + P4_DASH_ROWS;
  if (sheet.getRange(top, 1).getValue() !== P5_DASH_HEADING) sheet.insertRowsBefore(top, P5_DASH_ROWS);
  sheet.getRange(top, 1, P5_DASH_ROWS, 3).clear();
  const an = (col, row) => `'${P5_TAB.ANALYSIS}'!${col}${row}`;
  const ref = (col, row) => `=IF(${an(col, row)}="","",${an(col, row)})`;
  const rows = [
    [P5_DASH_HEADING, '', ''],
    [ref('A', AN.market), '', ''],
    [ref('A', AN.marketAr), '', ''],
    ['MY STOCKS — advice', 'Stop-loss', 'Target'],
  ];
  for (let r = AN.holdFirst; r <= AN.holdLast; r++) rows.push([ref('A', r), ref('B', r), ref('C', r)]);
  rows.push(['IDEAS — ⚡ quick wins & 🌱 longer-term (analysis, not a guarantee)', 'Stop-loss', 'Target']);
  for (let r = AN.ideaFirst; r <= AN.ideaLast; r++) rows.push([ref('A', r), ref('B', r), ref('C', r)]);
  rows.push([ref('A', AN.alerts), '', '']);
  rows.push([`='${P5_TAB.ANALYSIS}'!${AN.status}`, '', '']);
  const statusIndex = rows.length - 1;
  while (rows.length < P5_DASH_ROWS) rows.push(['', '', '']);
  sheet.getRange(top, 1, P5_DASH_ROWS, 3).setValues(rows);
  sheet.getRange(top, 1, 1, 3).setBackground(HEADING_COLOR).setFontWeight('bold');
  [3, 4 + (AN.holdLast - AN.holdFirst + 1)].forEach(i => sheet.getRange(top + i, 1, 1, 3).setFontWeight('bold'));
  sheet.getRange(top + 1, 1, P5_DASH_ROWS - 1, 1).setWrap(true);
  sheet.getRange(top + 2, 1).setHorizontalAlignment('right');
  sheet.getRange(top + 1, 2, P5_DASH_ROWS - 1, 2).setNumberFormat('#,##0.00').setHorizontalAlignment('right');
  sheet.getRange(top + statusIndex, 1).setFontColor('#5f6368').setFontSize(9);
}

// ---------- Emails ----------

function sendStockAlerts_(ss, advice) {
  const props = PropertiesService.getScriptProperties();
  let sent = [];
  try {
    sent = JSON.parse(props.getProperty(ALERTS_PROP) || '[]');
  } catch (e) {
    sent = [];
  }
  const fresh = [];
  advice.holdings.forEach(h => h.alerts.forEach(a => {
    const key = `${h.code}:${a.type}:${advice.dataDate}`;
    if (sent.indexOf(key) === -1) {
      fresh.push({ h, a });
      sent.push(key);
    }
  }));
  if (!fresh.length) return 0;
  props.setProperty(ALERTS_PROP, JSON.stringify(sent.slice(-60)));
  const analysis = ss.getSheetByName(P5_TAB.ANALYSIS);
  const body = fresh.map(({ h, a }) =>
    `<p><b>${esc_(a.en)}</b><br>${esc_(h.decision.action.en)}: ${esc_(h.decision.en)}<br>` +
    `<span dir="rtl">${esc_(h.decision.action.ar)}: ${esc_(h.decision.ar)}</span></p>`).join('');
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: `📈 Stock alert — ${fresh.map(f => f.h.code).filter((c, i, all) => all.indexOf(c) === i).join(', ')}`,
    name: 'My Finance',
    htmlBody: '<div style="font-family:Arial,sans-serif;font-size:14px;max-width:640px">' + body +
      `<p><a href="${ss.getUrl()}#gid=${analysis.getSheetId()}">Open the Analysis tab</a></p>` +
      `<p style="color:#888;font-size:12px">${esc_(DISCLAIMER.en)}<br><span dir="rtl">${esc_(DISCLAIMER.ar)}</span></p></div>`,
  });
  return fresh.length;
}

/**
 * HTML for the 23:00 daily report and the Saturday weekly outlook: data date, market, what happened, each stock you own
 * with its full reasoning, ⚡ quick wins, 🌱 longer-term ideas, the performance review and the meaning of the terms.
 * opts.daily = true adds "what happened since the last report".
 */
function analysisEmailSection_(ss, advice, opts) {
  advice = advice || buildAdvice_(ss);
  opts = opts || {};
  const esc = esc_;
  const en = (text, style) => `<p style="margin:2px 0;${style || ''}">${esc(text)}</p>`;
  const ar = (text, style) => `<p dir="rtl" style="margin:2px 0 8px;color:#333;${style || ''}">${esc(text)}</p>`;
  const pair = (t, style) => en(t.en, style) + ar(t.ar, style);
  const list = items => '<ul style="margin:2px 0 6px;padding-left:18px">' +
    items.map(s => `<li>${esc(s.en)}<br><span dir="rtl" style="color:#333">${esc(s.ar)}</span></li>`).join('') + '</ul>';
  const head = text => `<p style="margin:14px 0 4px;font-size:15px"><b>${esc(text)}</b></p>`;
  const muted = 'color:#5f6368;font-size:12px';
  const parts = [];
  const T = advice.tech || null;
  const tone = { muted, good: 'color:#188038', bad: 'color:#c5221f', '': '' };
  const techHtml = blocks => blocks.map(b => {
    if (b.items) return `<div style="${tone[b.style] || ''}">${list(b.items)}</div>`;
    if (b.head) return `<p style="margin:12px 0 2px;${tone[b.style] || ''}"><b>${esc(b.en)}</b></p>` + ar(b.ar, 'font-weight:bold');
    return pair(b, tone[b.style] || '');
  }).join('');

  const note = dataDateNote_(advice);
  parts.push(`<div style="background:${note.fresh ? '#e6f4ea' : '#fef7e0'};padding:6px 8px;border-radius:6px">` +
    `${en(note.en, 'font-weight:bold')}${ar(note.ar, 'margin:2px 0')}</div>`);

  // 1. Market.
  parts.push(head('1. Market — السوق'));
  parts.push(pair(marketText_(advice)));
  if (T) parts.push(techHtml(techBlocks_(advice, 'market')));
  if (advice.market.index.enough) parts.push(list(advice.market.index.signals));

  // 2. What happened.
  if (opts.daily) {
    parts.push(head('2. What happened since the last report — ما حدث منذ آخر تقرير'));
    const done = tradesSinceReport_(advice);
    if (!done.length) {
      parts.push(pair({ en: 'No buys or sells logged since the last report.', ar: 'لم تُسجَّل عمليات شراء أو بيع منذ آخر تقرير.' }));
    } else {
      parts.push(list(done.map(t => ({
        en: `${niceDate_(t.key)}: ${t.side} ${t.shares} ${t.code} at ${p2_(t.price)} (total ${egp_(t.amount)} EGP, fees ${egp_(t.fees)})` +
          (t.sale ? ` → realized ${t.sale.profit >= 0 ? 'profit' : 'loss'} ${egp_(t.sale.profit)} EGP (${sgnPct_(t.sale.pct)}) after ${t.sale.days} days` : ''),
        ar: `${niceDate_(t.key)}: ${t.side === SIDE.BUY ? 'شراء' : 'بيع'} ${t.shares} سهم من ${t.code} بسعر ${p2_(t.price)} (الإجمالي ${egp_(t.amount)} جنيه، والرسوم ${egp_(t.fees)})` +
          (t.sale ? ` ← ${t.sale.profit >= 0 ? 'ربح' : 'خسارة'} محققة ${egp_(t.sale.profit)} جنيه (${sgnPct_(t.sale.pct)}) بعد ${t.sale.days} يومًا` : ''),
      }))));
    }
  }

  // 3. My stocks.
  parts.push(head(`${opts.daily ? 3 : 2}. My stocks — what to do and why · أسهمي`));
  const alerts = advice.holdings.reduce((all, h) => all.concat(h.alerts.map(x => x.en)), []);
  if (alerts.length) parts.push('<p><b>🔔 ' + alerts.map(esc).join('<br>🔔 ') + '</b></p>');
  if (!advice.holdings.length) parts.push(pair({ en: 'You hold no stocks right now.', ar: 'لا تملك أسهمًا حاليًا.' }));
  parts.push(table_(['My stock', 'Advice', T ? 'Grades (short / long)' : 'Confidence', 'Stop-loss', 'Target'], advice.holdings.map(h => [
    esc(h.label), `${esc(h.decision.action.en)}<br><small dir="rtl">${esc(h.decision.action.ar)}</small>`,
    esc(h.tech && h.tech.enough ? `${h.tech.short.grade} / ${h.tech.long.grade}` : h.a.enough ? h.a.confidence : '—'), esc(p2_(h.stop)), esc(p2_(h.target))]), [3, 4]));
  advice.holdings.forEach(h => {
    if (T && h.tech) {
      parts.push(techHtml(techBlocks_(advice, 'hold', h.code)));
      return;
    }
    parts.push(`<p style="margin:10px 0 2px"><b>${esc(h.label)} — ${esc(h.decision.action.en)}</b>` +
      (h.a.enough ? ` · close ${p2_(h.a.close)} (${sgnPct_(h.a.dayPct)}) · confidence ${esc(h.a.confidence)}` : '') + '</p>');
    parts.push(ar(`${h.decision.action.ar}${h.a.enough ? ' · درجة الثقة ' + CONF_AR[h.a.confidence] : ''}`, 'font-weight:bold'));
    parts.push(pair(h.decision));
    if (h.a.enough) {
      parts.push(list(h.a.signals));
      parts.push(pair({
        en: `Levels: support ≈ ${p2_(h.a.support)}, resistance ≈ ${p2_(h.a.resistance)}; stop-loss ${p2_(h.stop)}${h.ownStop ? ' (yours)' : ' (suggested)'}, ` +
          `target ${p2_(h.target)}${h.ownTarget ? ' (yours)' : ' (suggested)'}.`,
        ar: `المستويات: الدعم نحو ${p2_(h.a.support)}، والمقاومة نحو ${p2_(h.a.resistance)}؛ وحد إيقاف الخسارة ${p2_(h.stop)}${h.ownStop ? ' (حددته أنت)' : ' (مقترح)'}، ` +
          `والهدف ${p2_(h.target)}${h.ownTarget ? ' (حددته أنت)' : ' (مقترح)'}.`,
      }, muted));
    }
  });

  // 4. Quick wins.
  if (T) {
    parts.push(head(`${opts.daily ? 4 : 3}. ⚡ Short-term ideas (days to 4 weeks) — فرص قصيرة الأجل`));
    parts.push(pair(QUICK_CAUTION, muted));
    const caution = riskCaution_(advice.settings);
    if (caution) parts.push(pair(caution, 'color:#c5221f'));
    parts.push(techHtml(techBlocks_(advice, 'short')));
    parts.push(en('🔄 Possible turnarounds (early, half size):', 'font-weight:bold;margin-top:10px') + ar('🔄 تحولات محتملة (مبكرة، بنصف الحجم):', 'font-weight:bold'));
    parts.push(techHtml(techBlocks_(advice, 'turn')));
    parts.push(head(`${opts.daily ? 5 : 4}. 🌱 Long-term ideas (months) — فرص طويلة الأجل`));
    parts.push(techHtml(techBlocks_(advice, 'long')));
    parts.push(en('How the analyst decides:', 'font-weight:bold') + ar('كيف يقرر المحلل:', 'font-weight:bold'));
    parts.push(techHtml(techBlocks_(advice, 'how')));
    parts.push(pair(SUNK_COST, muted));
  } else {
  parts.push(head(`${opts.daily ? 4 : 3}. ⚡ Quick wins (days to 4 weeks) — فرص سريعة`));
  parts.push(pair(QUICK_CAUTION, muted));
  const caution = riskCaution_(advice.settings);
  if (caution) parts.push(pair(caution, 'color:#c5221f'));
  if (!advice.quickWins.length) parts.push(pair(NO_QUICK));
  advice.quickWins.forEach((q, n) => {
    const t = quickTexts_(q, advice);
    parts.push(`<p style="margin:10px 0 2px"><b>${n + 1}. ${esc(q.label)} — ${esc(q.setup.en)}</b> · confidence ${esc(q.confidence)}` +
      (q.date !== advice.dataDate ? ` · prices of ${esc(niceDate_(q.date))}` : '') + '</p>');
    parts.push(ar(`${q.setup.ar} · درجة الثقة ${CONF_AR[q.confidence]}`, 'font-weight:bold'));
    parts.push(pair(q.what));
    parts.push(pair({ en: q.setup.how, ar: q.setup.howAr }, muted));
    parts.push(pair(q.stopWhy));
    parts.push(pair(t.confidence));
    parts.push(pair(t.plan));
    parts.push(pair(t.money));
    parts.push(pair(q.vsWeakest, q.vsWeakest.better ? 'color:#188038' : ''));
  });

  // 5. Longer-term ideas.
  parts.push(head(`${opts.daily ? 5 : 4}. 🌱 Longer-term ideas (1–12 months) — فرص طويلة المدى`));
  if (!advice.ideas.length) parts.push(pair(NO_IDEAS));
  advice.ideas.forEach((idea, n) => {
    const a = idea.a;
    const t = ideaTexts_(idea, advice);
    parts.push(`<p style="margin:10px 0 2px"><b>${n + 1}. ${esc(a.label)}</b> — score ${signed_(a.score)}/${a.available}, ` +
      `confidence ${esc(a.confidence)}${a.date !== advice.dataDate ? ` · prices of ${esc(niceDate_(a.date))}` : ''}</p>`);
    parts.push(ar(`التقييم ${signed_(a.score)}/${a.available} · درجة الثقة ${CONF_AR[a.confidence]}`, 'font-weight:bold'));
    parts.push(list(a.signals));
    parts.push(en('Why longer-term:', 'font-weight:bold') + ar('لماذا على المدى الأطول:', 'font-weight:bold'));
    parts.push(list(longTermWhy_(a)));
    parts.push(pair(t.plan));
    parts.push(pair(t.money));
    if (idea.switches.length) {
      parts.push(en('Compared with what you own:', 'font-weight:bold') + ar('مقارنة بأسهمك:', 'font-weight:bold'));
      parts.push(list(idea.switches));
    }
  });
  if (advice.ideas.some(i => i.switches.length) || advice.quickWins.length) parts.push(pair(SUNK_COST, muted));
  }

  // 6. Review.
  parts.push(head(`${opts.daily ? 6 : 5}. Performance review — مراجعة الأداء`));
  const pf = ss.getSheetByName(P4_TAB.PORTFOLIO);
  const unrealized = pf.getRange(`B${PF.unrealized}`).getValue();
  const realized = pf.getRange(`B${PF.realized}`).getValue();
  parts.push(pair({ en: `Stocks value ${egp_(advice.stocksValue)} EGP · not sold yet ${egp_(unrealized)} · from sales ${egp_(realized)}.`,
    ar: `قيمة الأسهم ${egp_(advice.stocksValue)} جنيه · غير محقق ${egp_(unrealized)} · من المبيعات ${egp_(realized)}.` }));
  if (advice.decisions.length) {
    parts.push(list(advice.decisions.slice(0, 5).map(d => ({
      en: `${d.t.side} ${d.t.shares} ${d.t.code} on ${d.t.key} at ${p2_(d.t.price)} → now ${p2_(advice.analyses[d.t.code].close)}: ${d.en}`,
      ar: `${d.t.side === SIDE.BUY ? 'شراء' : 'بيع'} ${d.t.shares} سهم من ${d.t.code} بتاريخ ${d.t.key} بسعر ${p2_(d.t.price)}، والآن ` +
        `${p2_(advice.analyses[d.t.code].close)}: ${d.ar}`,
    }))));
  }
  parts.push(list(advice.tips.slice(0, 4)));

  // 7. Terms.
  parts.push(head('What the terms mean — معاني المصطلحات'));
  parts.push(`<div style="${muted}">` + list(GLOSSARY.concat(T ? TA_GLOSSARY : []).map(([e, a]) => ({ en: e, ar: a }))) + '</div>');
  parts.push(`<p style="${muted}">${esc(DISCLAIMER.en)}</p><p dir="rtl" style="${muted}">${esc(DISCLAIMER.ar)}</p>`);
  return parts.join('');
}

/** Saturday 10:00: the week in numbers plus the full advice, before the market opens on Sunday. */
function weeklyOutlook() {
  const ss = openFinance_();
  const advice = runAnalysis_(ss, { alerts: false });
  if (!advice) return;
  const history = ss.getSheetByName(P4_TAB.HISTORY);
  let week = '';
  if (history.getLastRow() > 2) {
    const rows = history.getRange(2, 1, history.getLastRow() - 1, 7).getValues().filter(r => r[0] instanceof Date);
    const last = rows[rows.length - 1];
    const weekAgo = dayKey_(new Date(last[0].getTime() - 7 * 86400000));
    const start = rows.filter(r => dayKey_(r[0]) <= weekAgo).pop();
    if (start) {
      const mine = last[4] / start[4] - 1;
      const index = last[6] && start[6] ? last[6] / start[6] - 1 : null;
      week = `<p><b>This week:</b> my stocks ${sgnPct_(mine)} · EGX30 ${sgnPct_(index)}</p>` +
        `<p dir="rtl">هذا الأسبوع: أسهمي ${sgnPct_(mine)} · مؤشر EGX30 ${sgnPct_(index)}</p>`;
    }
  }
  const analysis = ss.getSheetByName(P5_TAB.ANALYSIS);
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: `🧭 Weekly market outlook — ${Utilities.formatDate(new Date(), CAIRO, 'd MMM yyyy')}`,
    name: 'My Finance',
    htmlBody: '<div style="font-family:Arial,sans-serif;font-size:14px;max-width:640px">' +
      '<h2 style="margin:0 0 4px">🧭 Weekly outlook — التوقعات الأسبوعية</h2>' + week +
      analysisEmailSection_(ss, advice) +
      '<p>The market opens again on Sunday at 10:00 Cairo time. Use the weekend to decide calmly — set or adjust your ' +
      'stop-loss and target on the Stocks tab (columns O and P).</p>' +
      '<p dir="rtl">تفتح السوق مجددًا يوم الأحد في الساعة العاشرة صباحًا بتوقيت القاهرة. استغل عطلة نهاية الأسبوع لاتخاذ قراراتك بهدوء، ' +
      'وحدد حد إيقاف الخسارة والسعر المستهدف أو عدّلهما في تبويب Stocks (العمودان O وP).</p>' +
      `<p><a href="${ss.getUrl()}#gid=${analysis.getSheetId()}">Open the Analysis tab</a></p></div>`,
  });
}

// ---------- Self-test (Investments > Run the analysis self-test) ----------

function testAdvisorMath() {
  const results = [];
  const check = (name, ok, detail) => results.push(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ' — ' + detail}`);
  const makeBars = (count, step) => {
    const bars = [];
    let close = 100;
    for (let i = 0; i < count; i++) {
      close += i % 2 === 0 ? step : -step * 0.6; // Zig-zag, so RSI stays near 62 (up) or 38 (down).
      bars.push({ date: addDaysKey_('2025-01-01', i), close, high: close + 0.5, low: close - 0.5, volume: 1000 });
    }
    return bars;
  };

  check('moving average', smaAt_([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5, 9) === 8, smaAt_([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5, 9));
  check('RSI of steady rises = 100', rsi_([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], 14) === 100, 'not 100');

  const up = analyseStock_(makeBars(250, 1), null);
  check('up-trend: score +5 of 6 (volume neutral), High confidence', up.score === 5 && up.available === 6 && up.confidence === 'High',
    `score ${up.score}/${up.available} ${up.confidence}`);
  check('up-trend: stop below price, target above', up.stop < up.close && up.target > up.close, `${up.stop} ${up.close} ${up.target}`);
  const down = analyseStock_(makeBars(250, -1), null);
  check('down-trend: score −5', down.score === -5, `score ${down.score}`);
  check('too little data is not analysed', analyseStock_(makeBars(30, 1), null).enough === false, 'analysed');

  const ctx = { invest: 1000, maxShare: 0.8 };
  check('strong + free money → Consider adding', decideHolding_(up, { weight: 0.5 }, {}, ctx).action === ACTION.ADD,
    decideHolding_(up, { weight: 0.5 }, {}, ctx).action.en);
  check('strong but no free money → Hold', decideHolding_(up, { weight: 0.5 }, {}, { invest: 0, maxShare: 0.8 }).action === ACTION.HOLD, 'not Hold');
  check('above max share → Hold', decideHolding_(up, { weight: 0.85 }, {}, ctx).action === ACTION.HOLD, 'not Hold');
  check('weak → Consider reducing', decideHolding_(down, { weight: 0.2 }, {}, ctx).action === ACTION.REDUCE, 'not Reduce');
  check('close below stop-loss → Review', decideHolding_(up, { weight: 0.2 }, { stop: up.close + 1 }, ctx).action === ACTION.STOP, 'no stop alert');
  check('close above target → Review', decideHolding_(up, { weight: 0.2 }, { target: up.close - 1 }, ctx).action === ACTION.TARGET, 'no target alert');

  const size = sizeIdea_({ close: 100, stop: 90 }, 100000, { risk: 0.03, maxShare: 0.8 });
  check('3% risk rule: 300 shares, 3,000 EGP at risk', size.shares === 300 && size.loss === 3000, JSON.stringify(size));

  const idea = { code: 'NEW', score: 5, confidence: 'High', close: 100, target: 120 };
  const sw = compareSwitch_(idea, { enough: true, score: 0, close: 100, target: 105 }, { code: 'OLD', shares: 300, price: 100 }, 0.005);
  check('clearly better idea → partial switch (sell 100, buy 99)', sw.better && sw.sell === 100 && sw.buy === 99, JSON.stringify(sw));
  const keep = compareSwitch_(idea, { enough: true, score: 3, close: 100, target: 105 }, { code: 'OLD', shares: 300, price: 100 }, 0.005);
  check('not clearly better → keep', !keep.better, JSON.stringify(keep));

  const ev = (key, seq, side, shares, amount) => ({ key, seq, code: 'T', side, shares, amount: Math.round(amount * 100) });
  const sells = sellResults_([ev('2025-01-01', 1, SIDE.BUY, 100, 1000), ev('2025-01-31', 2, SIDE.SELL, 100, 1200)]);
  check('sale result: +200 EGP, +20%, 30 days', sells.length === 1 && sells[0].profit === 200 && Math.abs(sells[0].pct - 0.2) < 1e-9 && sells[0].days === 30,
    JSON.stringify(sells));
  check('judging a sale and a buy', judgeDecision_(SIDE.SELL, 10, 9, 0.005).good === true && judgeDecision_(SIDE.BUY, 10, 9, 0.005).good === false, 'wrong');

  const plan = planWithdrawal_(500, 0, [{ code: 'BIG', shares: 100, price: 100, score: 4 }, { code: 'WEAK', shares: 100, price: 10, score: -3 }]);
  check('withdrawal sells the weakest trend first', plan[0].indexOf('WEAK') !== -1, plan[0]);

  // Quick wins: a quiet month, then a jump above the 20-session high on double volume = breakout.
  const flat = [];
  for (let i = 0; i < 80; i++) {
    const c = 100 + (i % 2 === 0 ? 1 : -1);
    flat.push({ date: addDaysKey_('2025-01-01', i), close: c, high: c + 0.5, low: c - 0.5, volume: 1000 });
  }
  const jump = flat.concat([{ date: addDaysKey_('2025-01-01', 80), close: 104, high: 104.5, low: 101, volume: 2000 }]);
  const qa = analyseStock_(jump, null);
  const qw = quickWin_(jump, qa, true);
  check('breakout found: stop ≥ 1 ATR below, target = 2× risk, risk ≤ 10%', qw && qw.type === 'breakout' &&
    qw.stop <= 104 - qa.atr + 1e-9 && Math.abs(qw.target - round2_(104 + 2 * qw.risk)) < 0.011 && qw.risk / 104 <= 0.1,
    JSON.stringify(qw && { type: qw.type, stop: qw.stop, target: qw.target, atr: qa.atr }));
  check('no setup on a quiet stock', quickWin_(flat, analyseStock_(flat, null), true) === null, 'setup found');
  const qSize = sizeQuick_({ entry: 100, stop: 95, target: 110, risk: 5 }, 100000, { quickRisk: 0.05, maxShare: 0.8, fee: 0 });
  check('5% quick-win risk: 1,000 shares, 5,000 at risk, capped by max share → 800', qSize.shares === 800 && qSize.loss === 4000,
    JSON.stringify(qSize));
  const weak = { code: 'OLD', target: 125, a: { enough: true, score: -2, close: 100 } };
  const strong = { code: 'OLD', target: 102, a: { enough: true, score: 2, close: 100 } };
  const q = { up: 0.1, confidence: 'Medium' };
  check('quick win vs falling holding (far target ignored) → better; vs positive holding → keep', compareQuick_(q, weak, 0.005).better &&
    !compareQuick_(q, strong, 0.005).better && !compareQuick_(q, null, 0.005).better, 'wrong');
  check('5% risk shows a caution, 2% does not', riskCaution_({ quickRisk: 0.05 }) !== null && riskCaution_({ quickRisk: 0.02 }) === null, 'wrong');

  const failed = results.filter(line => line.charAt(0) === '✗').length;
  console.log(results.join('\n'));
  notify_(failed ? `Analysis self-test: ${failed} failed` : 'Analysis self-test passed ✓', results.join('\n'));
  return failed;
}

/**
 * Phase 9 — Prices during the trading day (live, about 15 minutes delayed) with a careful EODHD call budget.
 *
 * How the 20 free EODHD calls work: every stock costs 1 call per request (even when several stocks are asked
 * in one request). There is no "all stocks for 1 call" on the free plan. The counter resets at 02:00 Cairo.
 *
 * Plan on trading days (Sunday–Thursday, not holidays):
 *   - Every 30 minutes from 10:30 to 14:00, plus a closing snapshot at 14:45, the stocks you hold get a live price.
 *     The free backup source (Yahoo) is tried first, but it has no same-day prices for Egyptian stocks (checked
 *     2026-12-27: its "current price" for EGX stocks is from 2024),  so in practice EODHD supplies them
  *     on a schedule that always keeps enough calls for the 18:00 closing prices and one "Update prices now" press
  *     (see livePlan_). Market-list stocks you don't own never use EODHD before your closing prices are loaded.
 *   - 18:00: closing prices for everything (Phase 4, unchanged). Indicators and advice always use closing prices.
 * Friday, Saturday and holidays: catch-up runs at 11:00 and 17:00 use the calls left to load stocks that are behind,
 *   then refresh the analysis ("what next").
 *
 * Install: run setupPhase9 once (it adds one 15-minute trigger that does nothing outside the times above).
 */

const LIVE_P9 = {
  first: 10 * 60 + 30, // 10:30 — the first price that is at least 15 minutes after the 10:00 opening.
  close: 14 * 60 + 45, // 14:45 — closing snapshot (the market closes 14:30; prices are ~15 minutes delayed).
  catchUp: [11 * 60, 17 * 60], // Weekend / holiday catch-up runs.
  wakeFrom: 10 * 60, // The 15-minute trigger exits at once outside 10:00–18:00.
  wakeTo: 18 * 60,
  props: { prices: 'LIVE_PRICES', state: 'LIVE_STATE', installed: 'LIVE_INSTALLED' },
};

function setupPhase9() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'livePriceTick')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('livePriceTick').timeBased().everyMinutes(15).create();
  PropertiesService.getScriptProperties().setProperty(LIVE_P9.props.installed, '1');
  const failures = testLiveMath(true);
  notify_('Phase 9 ready', 'Prices now update during the trading day (every 30 minutes, 10:30–14:00, and 14:45), ' +
    'with weekend catch-ups at 11:00 and 17:00. Self-test failures: ' + failures + '.');
}

// ---------- Schedule math (pure functions) ----------

/** Update times (minutes after midnight) for one step size; always ends with the closing snapshot. */
function liveGrid_(step) {
  const out = [];
  for (let t = LIVE_P9.first; t <= LIVE_P9.close - 30; t += step) out.push(t);
  out.push(LIVE_P9.close);
  return out;
}

/**
 * EODHD schedule for the rest of today: the calls left are shared equally between the stocks, and each stock's
 * updates are spread evenly over the trading day (always ending with the 14:45 closing snapshot).
 *   n        stocks that need a price (each costs 1 call per update)
 *   used     EODHD calls already used today, limit = 20
 *   afterMin the last EODHD update time today (-1 = none yet)
 * Kept aside: the 18:00 closing prices (EGX30 + your stocks) and one manual press (your stocks).
 * Example: 2 stocks → keep 5 → 15 left → 7 updates (10:30, 11:00, 12:00, 12:30, 13:00, 14:00, 14:45) = 14 calls.
 * Returns { slots, left } — slots empty means no EODHD live updates today.
 */
function livePlan_(n, used, limit, afterMin) {
  const left = limit - used - (1 + 2 * n);
  if (n <= 0) return { slots: [], left };
  const free = liveGrid_(30).filter(m => m > afterMin);
  const k = Math.min(free.length, Math.floor(Math.max(left, 0) / n));
  if (k <= 0) return { slots: [], left };
  if (k === 1) return { slots: [free[free.length - 1]], left };
  const slots = [];
  for (let i = 0; i < k; i++) slots.push(free[Math.round(i * (free.length - 1) / (k - 1))]);
  return { slots, left };
}

/** Is an update time due? (a time after the last run and not later than now) */
function liveDue_(slots, lastMin, nowMin) {
  return slots.some(s => s > lastMin && s <= nowMin);
}

const liveClock_ = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

/**
 * "Next automatic update" text.
 *   trading   today is a trading day; min = Cairo minutes now; closed = today's closing prices are loaded
 *   slots     the live update times still possible today
 */
function liveNextText_(trading, min, closed, slots) {
  if (trading && !closed) {
    const next = slots.filter(s => s > min)[0];
    if (next !== undefined) return 'about ' + liveClock_(next);
    if (min < 18 * 60) return 'about 18:00 (closing prices)';
    return 'retry about ' + liveClock_(Math.min(22 * 60, (Math.floor(min / 120) + 1) * 120)) + ' (closing prices)';
  }
  if (!trading) {
    const next = LIVE_P9.catchUp.filter(s => s > min)[0];
    if (next !== undefined) return 'about ' + liveClock_(next) + ' (weekend catch-up)';
  }
  return 'next trading day about ' + liveClock_(LIVE_P9.first);
}

/** Yahoo chart answer → { price, prev, ms } (pure). */
function parseYahooLive_(data) {
  const r = data && data.chart && data.chart.result && data.chart.result[0];
  const m = r && r.meta;
  if (!m || !(Number(m.regularMarketPrice) > 0) || !m.regularMarketTime) return null;
  return { price: Number(m.regularMarketPrice), prev: Number(m.previousClose || m.chartPreviousClose) || 0,
    ms: Number(m.regularMarketTime) * 1000 };
}

/** EODHD real-time answer (one object or a list) → { CODE: { price, prev, ms } } (pure). Missing prices are 'NA'. */
function parseEodhdLive_(data) {
  const out = {};
  (Array.isArray(data) ? data : [data]).forEach(d => {
    if (!d || !d.code) return;
    const price = Number(d.close);
    const ms = Number(d.timestamp) * 1000;
    if (!(price > 0) || !(ms > 0)) return;
    out[String(d.code).replace(/\.EGX$/i, '').toUpperCase()] = { price, prev: Number(d.previousClose) || 0, ms };
  });
  return out;
}

/** Saved state with the day-specific parts reset on a new day (pure). */
function liveStateFor_(raw, today) {
  let s = {};
  try {
    s = JSON.parse(raw || '{}') || {};
  } catch (e) {
    s = {};
  }
  if (s.day !== today) Object.assign(s, { day: today, tryMin: -1, eodhdMin: -1, yahooOk: null, eodhdOff: false });
  return s;
}

// ---------- Saved data ----------

const liveMinutes_ = date => Number(Utilities.formatDate(date, CAIRO, 'H')) * 60 + Number(Utilities.formatDate(date, CAIRO, 'm'));

function liveState_(today) {
  return liveStateFor_(PropertiesService.getScriptProperties().getProperty(LIVE_P9.props.state), today);
}

function saveLiveState_(state) {
  PropertiesService.getScriptProperties().setProperty(LIVE_P9.props.state, JSON.stringify(state));
}

/** Today's live prices: { CODE: { price, prev, key, ms, src } }. Older days are ignored. */
function liveQuotes_(today) {
  let all = {};
  try {
    all = JSON.parse(PropertiesService.getScriptProperties().getProperty(LIVE_P9.props.prices) || '{}') || {};
  } catch (e) {
    all = {};
  }
  const out = {};
  Object.keys(all).forEach(code => {
    if (all[code] && all[code].key === today) out[code] = all[code];
  });
  return out;
}

/** Stocks you hold now (Portfolio tab) and the day of the price they use. */
function liveHeldCodes_(ss) {
  const pf = ss.getSheetByName(P4_TAB.PORTFOLIO);
  if (!pf) return [];
  return pf.getRange(PF.posFirst, 1, PF.posLast - PF.posFirst + 1, POSITION_HEADERS.length).getValues()
    .filter(r => String(r[0]).trim() !== '' && Number(r[3]) > 0)
    .map(r => ({ code: String(r[0]).trim().toUpperCase(), priceKey: r[14] instanceof Date ? dayKey_(r[14]) : '' }));
}

// ---------- Fetching ----------

function liveFromYahoo_(codes) {
  const requests = codes.map(c => ({ url: `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(c + '.CA')}?range=1d&interval=1d`,
    muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } }));
  const out = {};
  UrlFetchApp.fetchAll(requests).forEach((response, i) => {
    if (response.getResponseCode() !== 200) return;
    try {
      const q = parseYahooLive_(JSON.parse(response.getContentText()));
      if (q) out[codes[i]] = q;
    } catch (e) {
      // One bad answer must not stop the others.
    }
  });
  return out;
}

/** Costs codes.length calls. Throws { kind: 'off' } when EODHD will not give live EGX prices on this plan. */
function liveFromEodhd_(key, codes) {
  const props = PropertiesService.getScriptProperties();
  const utcDay = Utilities.formatDate(new Date(), 'GMT', 'yyyy-MM-dd');
  const limit = PRICE_PROVIDERS.eodhd.dailyCallLimit;
  props.setProperty(PROP.calls, `${utcDay}:${callsUsedToday_() + codes.length}`);
  const symbols = codes.map(c => c + '.EGX');
  const url = `https://eodhd.com/api/real-time/${encodeURIComponent(symbols[0])}?api_token=${encodeURIComponent(key)}&fmt=json` +
    (symbols.length > 1 ? '&s=' + symbols.slice(1).map(encodeURIComponent).join(',') : '');
  const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  const status = response.getResponseCode();
  if (status === 401) throw priceError_('key', 'the EODHD key was not accepted');
  if (status === 402 || status === 429) {
    props.setProperty(PROP.calls, `${utcDay}:${limit}`);
    throw priceError_('limit', 'the EODHD free daily limit was reached');
  }
  if (status !== 200) throw priceError_('off', `EODHD live prices are not available on this plan (code ${status})`);
  try {
    return parseEodhdLive_(JSON.parse(response.getContentText()));
  } catch (e) {
    throw priceError_('off', 'EODHD gave an unexpected live answer');
  }
}

/**
 * Gets live prices for the stocks you hold whose closing price for today is not loaded yet.
 * Free backup first; EODHD only for the rest and only when the budget allows (manual presses may use the
 * manual reserve; automatic runs follow livePlan_). Returns { got, total, message }.
 */
function liveRefresh_(ss, options) {
  const manual = Boolean(options && options.manual);
  const now = new Date();
  const today = dayKey_(now);
  const min = liveMinutes_(now);
  const props = PropertiesService.getScriptProperties();
  const state = liveState_(today);
  state.tryMin = min;
  const codes = liveHeldCodes_(ss).filter(h => h.priceKey !== today).map(h => h.code);
  if (!codes.length) {
    saveLiveState_(state);
    return { got: 0, total: 0, message: 'Today\'s closing prices are already loaded.' };
  }
  const got = {};
  const sources = {};
  const notes = [];
  const keep = (map, src) => Object.keys(map).forEach(code => {
    if (codes.indexOf(code) !== -1 && !got[code] && dayKey_(new Date(map[code].ms)) === today) {
      got[code] = map[code];
      sources[code] = src;
    }
  });
  if (props.getProperty(PROP.backup) !== 'none') {
    try {
      keep(liveFromYahoo_(codes), 'Yahoo');
    } catch (e) {
      notes.push('backup source: ' + e.message);
    }
    state.yahooOk = Object.keys(got).length > 0;
  }
  const missing = codes.filter(c => !got[c]);
  const key = props.getProperty(PRICE_PROVIDERS.eodhd.keyProperty);
  if (missing.length && key && !state.eodhdOff) {
    const used = callsUsedToday_();
    const limit = PRICE_PROVIDERS.eodhd.dailyCallLimit;
    const allowed = manual ? used + missing.length + 1 + codes.length <= limit :
      liveDue_(livePlan_(codes.length, used, limit, state.eodhdMin).slots, state.eodhdMin, min);
    if (allowed) {
      state.eodhdMin = min;
      try {
        keep(liveFromEodhd_(key, missing), 'EODHD');
      } catch (e) {
        if (e.kind === 'off') state.eodhdOff = true;
        notes.push(e.message);
      }
    } else if (manual) {
      notes.push(used >= limit ? `all ${limit} free EODHD calls for today are used (they reset at 02:00 Cairo time)` :
        'EODHD calls are kept for the 18:00 closing prices');
    }
  }
  const n = Object.keys(got).length;
  if (n) {
    let all = {};
    try {
      all = JSON.parse(props.getProperty(LIVE_P9.props.prices) || '{}') || {};
    } catch (e) {
      all = {};
    }
    Object.keys(all).forEach(code => {
      if (!all[code] || all[code].key !== today) delete all[code];
    });
    Object.keys(got).forEach(code => {
      all[code] = { price: got[code].price, prev: got[code].prev, key: today, ms: got[code].ms, src: sources[code] };
    });
    props.setProperty(LIVE_P9.props.prices, JSON.stringify(all));
    state.at = now.getTime();
    state.src = Array.from(new Set(Object.keys(sources).map(c => sources[c]))).join(' + ');
  }
  saveLiveState_(state);
  // Yahoo gives no same-day prices for Egyptian stocks (its "current price" for EGX is years old), so only EODHD can.
  const message = n ? `Live prices (about 15 minutes delayed) for ${n} of ${codes.length} stocks you hold.` :
    `No same-day prices right now: the free Yahoo source has no same-day prices for Egyptian stocks${missing.length && key ? ', and no EODHD call could be used' : ''}. ` +
    'Until today\'s closing prices load (from about 18:00) you see the last closing price.';
  return { got: n, total: codes.length, message: message + (notes.length ? ' Note: ' + notes.join('; ') + '.' : '') };
}

/** Weekend / holiday: use the calls left to load stocks that are behind, then refresh the analysis. */
function liveCatchUp_(ss) {
  const result = loadPrices_(ss, { probe: false, deadline: Date.now() + PRICE_TIME_BUDGET_MS });
  refreshPortfolio_(ss);
  if (typeof runAnalysis_ === 'function') {
    try {
      runAnalysis_(ss, { alerts: false });
    } catch (e) {
      console.log('Analysis failed: ' + e.message);
    }
  }
  return result;
}

// ---------- Triggers and buttons ----------

/** Every 15 minutes; does nothing unless an update time is due. */
function livePriceTick() {
  const now = new Date();
  const min = liveMinutes_(now);
  if (min < LIVE_P9.wakeFrom || min > LIVE_P9.wakeTo) return;
  const today = dayKey_(now);
  const ss = openFinance_();
  const trading = isTradingDay_(today, readHolidays_(ss));
  const state = liveState_(today);
  if (!liveDue_(trading ? liveGrid_(30) : LIVE_P9.catchUp, state.tryMin, min)) return;
  if (trading) {
    withLock_(() => {
      liveRefresh_(ss, { manual: false });
      refreshPortfolio_(ss);
    });
  } else {
    state.tryMin = min;
    saveLiveState_(state);
    withLock_(() => liveCatchUp_(ss));
  }
}

/** Live refresh for "Update prices now" — only on a trading day after 10:15, before the closing prices load. */
function liveRefreshIfOpen_(ss) {
  const now = new Date();
  const today = dayKey_(now);
  if (!isTradingDay_(today, readHolidays_(ss)) || liveMinutes_(now) < 10 * 60 + 15) return '';
  return liveRefresh_(ss, { manual: true }).message;
}

function updateLivePricesNow() {
  const ss = openFinance_();
  const message = liveRefreshIfOpen_(ss) || 'The market has not opened today, so there are no live prices. Closing prices load at about 18:00.';
  refreshPortfolio_(ss);
  notify_('Live prices', message);
}

/** For the app: last update, source, next automatic update, calls used. */
function liveInfo_(ss) {
  const now = new Date();
  const today = dayKey_(now);
  const min = liveMinutes_(now);
  const props = PropertiesService.getScriptProperties();
  const trading = isTradingDay_(today, readHolidays_(ss));
  const state = liveState_(today);
  const held = liveHeldCodes_(ss);
  const closed = held.length > 0 && held.every(h => h.priceKey === today);
  const used = callsUsedToday_();
  const limit = PRICE_PROVIDERS.eodhd.dailyCallLimit;
  const needed = held.filter(h => h.priceKey !== today).length;
  const slots = state.yahooOk === false ?
    (state.eodhdOff ? [] : livePlan_(needed, used, limit, Math.max(state.eodhdMin, min)).slots) : liveGrid_(30);
  const open = trading && min >= 10 * 60 && min < 14 * 60 + 30;
  return {
    installed: props.getProperty(LIVE_P9.props.installed) === '1',
    last: state.at ? Utilities.formatDate(new Date(state.at), CAIRO, dayKey_(new Date(state.at)) === today ? 'HH:mm' : 'EEE d MMM HH:mm') : '',
    lastToday: Boolean(state.at) && dayKey_(new Date(state.at)) === today,
    source: state.src || '',
    next: liveNextText_(trading, min, closed, slots.filter(s => s > min)),
    used: Math.min(used, limit),
    limit,
    market: open ? 'open now (10:00–14:30)' : trading ? (min < 600 ? 'opens at 10:00 today' : 'closed for today') :
      'closed today (' + (weekdayOfKey_(today) >= 5 ? 'weekend' : 'holiday') + ')',
  };
}

// ---------- Self-test ----------

function testLiveMath(quiet) {
  const failures = [];
  const eq = (name, got, want) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(`${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  };
  eq('grid 30', liveGrid_(30), [630, 660, 690, 720, 750, 780, 810, 840, 885]);
  eq('grid 240', liveGrid_(240), [630, 885]);
  // 3 stocks, nothing used: keep 7 (18:00 needs 4, one manual press 3) → 13 left → 4 updates each (12 calls).
  eq('plan 3 slots', livePlan_(3, 0, 20, -1).slots, [630, 720, 780, 885]);
  eq('plan 2 slots', livePlan_(2, 0, 20, -1).slots, [630, 660, 720, 750, 780, 840, 885]);
  eq('plan 1 all', livePlan_(1, 0, 20, -1).slots, liveGrid_(30));
  eq('plan 4', livePlan_(4, 0, 20, -1).slots, [630, 885]);
  eq('plan 5 closing only', livePlan_(5, 0, 20, -1), { slots: [885], left: 9 });
  eq('plan no budget', livePlan_(5, 12, 20, -1).slots, []);
  eq('plan later in day', livePlan_(3, 3, 20, 630).slots, [660, 780, 885]);
  eq('due', liveDue_([630, 720], 630, 725), true);
  eq('not due', liveDue_([630, 720], 630, 715), false);
  eq('late trigger still due', liveDue_([630, 660], -1, 640), true);
  eq('next in market', liveNextText_(true, 640, false, liveGrid_(30)), 'about 11:00');
  eq('next after close', liveNextText_(true, 900, false, []), 'about 18:00 (closing prices)');
  eq('next when closed', liveNextText_(true, 1100, true, []), 'next trading day about 10:30');
  eq('next weekend', liveNextText_(false, 700, false, []), 'about 17:00 (weekend catch-up)');
  eq('yahoo parse', parseYahooLive_({ chart: { result: [{ meta: { regularMarketPrice: 83.1, previousClose: 81.6, regularMarketTime: 1000 } }] } }),
    { price: 83.1, prev: 81.6, ms: 1000000 });
  eq('yahoo empty', parseYahooLive_({ chart: { result: [] } }), null);
  eq('eodhd parse', parseEodhdLive_([{ code: 'SCEM.EGX', close: 83.1, previousClose: 81.6, timestamp: 1000 },
    { code: 'ABUK.EGX', close: 'NA', timestamp: 1000 }]), { SCEM: { price: 83.1, prev: 81.6, ms: 1000000 } });
  eq('eodhd single', Object.keys(parseEodhdLive_({ code: 'COMI.EGX', close: 90, timestamp: 5 })), ['COMI']);
  eq('state new day', liveStateFor_('{"day":"2026-12-26","tryMin":700,"at":5,"src":"Yahoo"}', '2026-12-27'),
    { day: '2026-12-27', tryMin: -1, at: 5, src: 'Yahoo', eodhdMin: -1, yahooOk: null, eodhdOff: false });
  eq('state same day', liveStateFor_('{"day":"2026-12-27","tryMin":700}', '2026-12-27').tryMin, 700);
  if (!quiet) notify_('Live price self-test', failures.length ? failures.join('\n') : 'All live price checks passed ✓');
  return failures.length;
}

/**
 * PHASE 10 — The technical analyst.
 *
 * Every stock in your list and the Market list (EGX30 + EGX70) is scanned with the standard tools that
 * technical analysts use: moving averages, MACD, RSI, Stochastic, ADX, Bollinger Bands, OBV, Money Flow,
 * support/resistance (pivots), divergences, candles, relative strength vs EGX30 and the market mood.
 *
 * Each stock gets two grades (A best … F worst):
 *   • Short-term grade (days to ~4 weeks): momentum checklist.
 *   • Long-term grade (months): trend checklist.
 * A stock becomes a short-term idea only when a known "setup" fires today (breakout, squeeze, pullback,
 * bounce, MACD cross or turnaround), with an entry, stop-loss, two targets and risk/reward.
 * Each setup is also checked on the stock's own last year ("past signals") — for information and
 * confidence only; a weak past year never hides a stock.
 *
 * Scans: 12:30 and 15:00 Cairo on trading days (free Yahoo data, no daily limit), plus the final
 * analysis after the 18:00 price update. Nothing here writes to the Prices tab.
 *
 * Install: paste this file as "Phase10", run setupPhase10 once, then deploy a new web app version.
 * Educational analysis — not licensed financial advice.
 */

const TA = {
  tab: 'Scanner', headRow: 5, firstRow: 6, cols: 23,
  minBars: 60, longBars: 200, minValue: 1000000, maxRiskPct: 0.1,
  holdBars: 20, holdDays: 28, maxShort: 3, maxLong: 3, maxTurn: 2,
  chartBars: 170, batch: 25, prop: 'TECH_LAST_SCAN', trigger: 'techScan',
  scans: [[12, 30], [15, 0]], liveUntil: 14 * 60 + 45, open: 10 * 60, close: 14 * 60 + 30, delay: 15,
  candleMinVol: 1, longCap: 64, outlookBars: 250,
};

const TA_HEADERS = ['Code', 'Name', 'Index', 'Mine / idea', 'Price', 'Day %', 'Short grade', 'Short score',
  'Long grade', 'Long score', 'Strength rank', 'Setup', 'Entry', 'Stop-loss', 'Target 1', 'Target 2',
  'Risk/reward', 'Confidence', 'Avg traded/day (EGP)', 'Purification', 'Why (short)', 'Price date', 'Details (for the app)'];

// ---------- Series indicators (arrays the same length as the bars; null = not available yet) ----------

const taR2_ = x => (x === null || x === undefined || isNaN(x) ? null : Math.round(x * 100) / 100);

function taSma_(v, p) {
  const out = new Array(v.length).fill(null);
  let sum = 0;
  let nulls = 0;
  for (let i = 0; i < v.length; i++) {
    if (v[i] === null || v[i] === undefined) nulls++; else sum += v[i];
    if (i >= p) {
      if (v[i - p] === null || v[i - p] === undefined) nulls--; else sum -= v[i - p];
    }
    if (i >= p - 1 && nulls === 0) out[i] = sum / p;
  }
  return out;
}

function taEma_(v, p) {
  const out = new Array(v.length).fill(null);
  const k = 2 / (p + 1);
  let seed = [];
  let prev = null;
  for (let i = 0; i < v.length; i++) {
    const x = v[i];
    if (x === null || x === undefined) { seed = []; prev = null; continue; }
    if (prev === null) {
      seed.push(x);
      if (seed.length === p) { prev = seed.reduce((s, y) => s + y, 0) / p; out[i] = prev; }
    } else {
      prev = x * k + prev * (1 - k);
      out[i] = prev;
    }
  }
  return out;
}

/** Wilder RSI as a series (same numbers as rsi_ in Phase 5). */
function taRsi_(c, n) {
  const out = new Array(c.length).fill(null);
  if (c.length < n + 1) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = c[i] - c[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= n;
  loss /= n;
  const val = () => (loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss));
  out[n] = val();
  for (let i = n + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = val();
  }
  return out;
}

function taTr_(bars, i) {
  return Math.max(bars[i].high - bars[i].low, Math.abs(bars[i].high - bars[i - 1].close), Math.abs(bars[i].low - bars[i - 1].close));
}

/** Wilder ATR as a series (same numbers as atr_ in Phase 5). */
function taAtr_(bars, n) {
  const out = new Array(bars.length).fill(null);
  if (bars.length < n + 1) return out;
  let atr = 0;
  for (let i = 1; i <= n; i++) atr += taTr_(bars, i);
  atr /= n;
  out[n] = atr;
  for (let i = n + 1; i < bars.length; i++) { atr = (atr * (n - 1) + taTr_(bars, i)) / n; out[i] = atr; }
  return out;
}

function taMacd_(c) {
  const e12 = taEma_(c, 12);
  const e26 = taEma_(c, 26);
  const line = c.map((x, i) => (e12[i] === null || e26[i] === null ? null : e12[i] - e26[i]));
  const signal = taEma_(line, 9);
  const hist = line.map((x, i) => (x === null || signal[i] === null ? null : x - signal[i]));
  return { line, signal, hist };
}

/** ADX with +DI / −DI (Wilder, 14). */
function taAdx_(bars, n) {
  const len = bars.length;
  const pdi = new Array(len).fill(null);
  const mdi = new Array(len).fill(null);
  const adx = new Array(len).fill(null);
  if (len < 2 * n + 1) return { pdi, mdi, adx };
  let tr = 0;
  let pdm = 0;
  let mdm = 0;
  const dm = i => {
    const up = bars[i].high - bars[i - 1].high;
    const down = bars[i - 1].low - bars[i].low;
    return { p: up > down && up > 0 ? up : 0, m: down > up && down > 0 ? down : 0 };
  };
  const dx = [];
  for (let i = 1; i < len; i++) {
    const d = dm(i);
    if (i <= n) {
      tr += taTr_(bars, i); pdm += d.p; mdm += d.m;
      if (i < n) continue;
    } else {
      tr = tr - tr / n + taTr_(bars, i);
      pdm = pdm - pdm / n + d.p;
      mdm = mdm - mdm / n + d.m;
    }
    pdi[i] = tr > 0 ? 100 * pdm / tr : 0;
    mdi[i] = tr > 0 ? 100 * mdm / tr : 0;
    const s = pdi[i] + mdi[i];
    dx.push(s > 0 ? 100 * Math.abs(pdi[i] - mdi[i]) / s : 0);
    if (dx.length === n) adx[i] = dx.reduce((a, b) => a + b, 0) / n;
    else if (dx.length > n) adx[i] = (adx[i - 1] * (n - 1) + dx[dx.length - 1]) / n;
  }
  return { pdi, mdi, adx };
}

/** Stochastic 14,3,3 (slow): %K and %D. A flat range counts as 50. */
function taStoch_(bars) {
  const raw = bars.map((b, i) => {
    if (i < 13) return null;
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - 13; j <= i; j++) { hi = Math.max(hi, bars[j].high); lo = Math.min(lo, bars[j].low); }
    return hi > lo ? 100 * (b.close - lo) / (hi - lo) : 50;
  });
  const k = taSma_(raw, 3);
  return { k, d: taSma_(k, 3) };
}

function taBoll_(c) {
  const mid = taSma_(c, 20);
  const up = [];
  const low = [];
  const width = [];
  c.forEach((x, i) => {
    if (mid[i] === null) { up.push(null); low.push(null); width.push(null); return; }
    let s = 0;
    for (let j = i - 19; j <= i; j++) s += Math.pow(c[j] - mid[i], 2);
    const sd = Math.sqrt(s / 20);
    up.push(mid[i] + 2 * sd);
    low.push(mid[i] - 2 * sd);
    width.push(mid[i] > 0 ? 4 * sd / mid[i] : null);
  });
  return { mid, up, low, width };
}

function taObv_(bars) {
  const out = [0];
  for (let i = 1; i < bars.length; i++) {
    const d = bars[i].close - bars[i - 1].close;
    out.push(out[i - 1] + (d > 0 ? bars[i].volume || 0 : d < 0 ? -(bars[i].volume || 0) : 0));
  }
  return out;
}

/** Chaikin Money Flow (20): above 0 = buyers in control of the closes. */
function taCmf_(bars) {
  const mfv = bars.map(b => (b.high > b.low ? ((b.close - b.low) - (b.high - b.close)) / (b.high - b.low) * (b.volume || 0) : 0));
  return bars.map((b, i) => {
    if (i < 19) return null;
    let a = 0;
    let v = 0;
    for (let j = i - 19; j <= i; j++) { a += mfv[j]; v += bars[j].volume || 0; }
    return v > 0 ? a / v : null;
  });
}

/** Swing highs and lows (pivots, 3 bars each side). A pivot at i is only known at i + 3. */
function taPivots_(bars) {
  const k = 3;
  const highs = [];
  const lows = [];
  for (let i = k; i < bars.length - k; i++) {
    let hi = true;
    let lo = true;
    for (let j = 1; j <= k; j++) {
      if (!(bars[i].high > bars[i - j].high && bars[i].high >= bars[i + j].high)) hi = false;
      if (!(bars[i].low < bars[i - j].low && bars[i].low <= bars[i + j].low)) lo = false;
    }
    if (hi) highs.push({ i, price: bars[i].high });
    if (lo) lows.push({ i, price: bars[i].low });
  }
  return { highs, lows };
}

function taMax_(v, from, to) {
  let m = null;
  for (let i = Math.max(0, from); i <= to && i < v.length; i++) if (v[i] !== null && v[i] !== undefined && (m === null || v[i] > m)) m = v[i];
  return m;
}

function taMin_(v, from, to) {
  let m = null;
  for (let i = Math.max(0, from); i <= to && i < v.length; i++) if (v[i] !== null && v[i] !== undefined && (m === null || v[i] < m)) m = v[i];
  return m;
}

/** All indicator series for one stock. */
function taSeries_(bars) {
  const close = bars.map(b => b.close);
  const high = bars.map(b => b.high);
  const low = bars.map(b => b.low);
  const vol = bars.map(b => b.volume || 0);
  return {
    bars, close, high, low, vol, dates: bars.map(b => b.date),
    sma20: taSma_(close, 20), sma50: taSma_(close, 50), sma200: taSma_(close, 200), ema20: taEma_(close, 20),
    ema5: taEma_(close, 5), ema10: taEma_(close, 10),
    rsi: taRsi_(close, 14), atr: taAtr_(bars, 14), macd: taMacd_(close), adx: taAdx_(bars, 14),
    stoch: taStoch_(bars), boll: taBoll_(close), obv: taObv_(bars), cmf: taCmf_(bars), piv: taPivots_(bars),
  };
}

/** Today's volume ÷ the average of the previous 20 days that had volume (null when there is no volume data). */
function taVolRatio_(S, i) {
  let s = 0;
  let n = 0;
  for (let j = Math.max(0, i - 20); j < i; j++) if (S.vol[j] > 0) { s += S.vol[j]; n++; }
  return n && S.vol[i] > 0 ? S.vol[i] / (s / n) : null;
}

/** Pivots already confirmed at bar i (a pivot needs 3 bars after it). */
function taPivotsBefore_(list, i) {
  return list.filter(p => p.i + 3 <= i);
}

/** Bullish divergence: price made a lower low but RSI made a higher low (sellers getting weaker). */
function taBullDiv_(S, i) {
  const lows = taPivotsBefore_(S.piv.lows, i).filter(p => p.i >= i - 60);
  if (lows.length < 2) return false;
  const a = lows[lows.length - 2];
  const b = lows[lows.length - 1];
  return b.i >= i - 15 && b.price < a.price && S.rsi[a.i] !== null && S.rsi[b.i] !== null && S.rsi[b.i] > S.rsi[a.i] + 2;
}

/** Bearish divergence: price made a higher high but RSI made a lower high (buyers getting weaker). */
function taBearDiv_(S, i) {
  const highs = taPivotsBefore_(S.piv.highs, i).filter(p => p.i >= i - 60);
  if (highs.length < 2) return false;
  const a = highs[highs.length - 2];
  const b = highs[highs.length - 1];
  return b.i >= i - 15 && b.price > a.price && S.rsi[a.i] !== null && S.rsi[b.i] !== null && S.rsi[b.i] < S.rsi[a.i] - 2;
}

/** Simple candle patterns on the last two bars. Null when the data has no real opening prices. */
function taCandle_(S, i) {
  const b = S.bars[i];
  const p = S.bars[i - 1];
  if (!b || !p || (b.open === b.close && p.open === p.close)) return null;
  const body = Math.abs(b.close - b.open);
  const range = b.high - b.low;
  if (!(range > 0)) return null;
  const lowerWick = Math.min(b.open, b.close) - b.low;
  const upperWick = b.high - Math.max(b.open, b.close);
  if (p.close < p.open && b.close > b.open && b.close >= p.open && b.open <= p.close) {
    return { good: true, en: 'Bullish engulfing candle (today\'s rise swallowed yesterday\'s fall)', ar: 'شمعة ابتلاعية صاعدة (ارتفاع اليوم غطّى هبوط الأمس)' };
  }
  if (p.close > p.open && b.close < b.open && b.open >= p.close && b.close <= p.open) {
    return { good: false, en: 'Bearish engulfing candle (today\'s fall swallowed yesterday\'s rise)', ar: 'شمعة ابتلاعية هابطة (هبوط اليوم غطّى ارتفاع الأمس)' };
  }
  if (lowerWick >= 2 * body && upperWick <= body && body / range < 0.35) {
    return { good: true, en: 'Hammer candle (sellers pushed it down, buyers pushed it back up)', ar: 'شمعة المطرقة (دفع البائعون السعر للأسفل ثم أعاده المشترون)' };
  }
  if (upperWick >= 2 * body && lowerWick <= body && body / range < 0.35) {
    return { good: false, en: 'Shooting-star candle (buyers pushed it up, sellers pushed it back down)', ar: 'شمعة الشهاب (دفع المشترون السعر للأعلى ثم أعاده البائعون)' };
  }
  return null;
}

// ---------- Setups: the known chart patterns a short-term trade can start from ----------

const TA_SETUP = {
  breakout: { en: 'Breakout', ar: 'اختراق',
    how: 'The price closed above its highest level of the last 20 days on strong volume — buyers broke a ceiling.',
    howAr: 'أغلق السعر أعلى أعلى مستوى له في آخر 20 جلسة مع حجم تداول قوي؛ أي أن المشترين كسروا سقفًا سعريًا.' },
  squeeze: { en: 'Squeeze breakout', ar: 'انطلاق بعد انضغاط',
    how: 'The price was very quiet (Bollinger Bands very narrow) and has now jumped above the upper band — quiet periods are often followed by big moves.',
    howAr: 'كان السعر هادئًا جدًا (نطاقات بولينجر ضيقة جدًا)، ثم قفز الآن فوق النطاق العلوي؛ وغالبًا ما تعقب فترات الهدوء تحركات كبيرة.' },
  pullback: { en: 'Pullback in an uptrend', ar: 'تصحيح داخل اتجاه صاعد',
    how: 'The stock is in an uptrend, dipped to its 20-day average and is bouncing up again — buying a dip inside a rising trend.',
    howAr: 'السهم في اتجاه صاعد، وتراجع إلى متوسطه لعشرين جلسة ثم بدأ يرتد صعودًا؛ أي شراء انخفاض مؤقت داخل اتجاه صاعد.' },
  bounce: { en: 'Bounce from support', ar: 'ارتداد من الدعم',
    how: 'The price is near its 20-day low (a support floor) and selling pressure is fading (RSI turning up or a bullish divergence).',
    howAr: 'السعر قريب من أدنى مستوى له في 20 جلسة (أرضية دعم)، وضغط البيع يضعف (ارتفاع RSI أو انفراج إيجابي).' },
  macd: { en: 'MACD buy cross', ar: 'تقاطع شراء في MACD',
    how: 'The MACD line crossed above its signal line while the price is above its 20-day average — momentum turned up.',
    howAr: 'عبر خط MACD فوق خط الإشارة بينما السعر أعلى متوسطه لعشرين جلسة؛ أي أن الزخم تحول إلى الصعود.' },
  turnaround: { en: 'Possible turnaround', ar: 'تحول محتمل',
    how: 'A weak stock is showing several early signs that the fall may be ending. Early and riskier — half position size.',
    howAr: 'سهم ضعيف تظهر عليه عدة علامات مبكرة على احتمال انتهاء الهبوط. إشارة مبكرة وأعلى مخاطرة؛ لذا يُستخدم نصف حجم المركز.' },
};

const TA_TURN = {
  macd: { en: 'MACD crossed above its signal line in the last 5 days', ar: 'عبر MACD فوق خط الإشارة خلال آخر 5 جلسات' },
  rsi: { en: 'RSI climbed back above 50', ar: 'عاد RSI إلى ما فوق 50' },
  sma50: { en: 'The price climbed back above its 50-day average', ar: 'عاد السعر إلى ما فوق متوسطه لخمسين جلسة' },
  base: { en: 'The price closed above its highest level of the last 40 days (left its base)', ar: 'أغلق السعر أعلى أعلى مستوى في آخر 40 جلسة (خرج من منطقة التجميع)' },
  obv: { en: 'Volume flow (OBV) is rising while the price is still flat — quiet buying', ar: 'تدفق الأحجام (OBV) يرتفع بينما السعر شبه ثابت؛ أي شراء هادئ' },
  div: { en: 'Bullish divergence: lower price low but higher RSI low', ar: 'انفراج إيجابي: قاع سعري أدنى مع قاع أعلى في RSI' },
  hl: { en: 'The latest swing low is higher than the one before (higher low)', ar: 'آخر قاع أعلى من القاع السابق (قاع أعلى)' },
};

/** Turnaround check: only for weak stocks; counts the early signs of a change. */
function taTurn_(S, i) {
  const c = S.close[i];
  const weak = (S.sma200[i] !== null && c < S.sma200[i]) || (i >= 250 && c < S.close[i - 250]) ||
    (() => { const hi = taMax_(S.high, i - 249, i); const lo = taMin_(S.low, i - 249, i); return hi > lo && c < lo + (hi - lo) / 2; })();
  if (!weak) return null;
  const hits = [];
  const m = S.macd;
  let cross = false;
  for (let j = Math.max(1, i - 4); j <= i; j++) {
    if (m.line[j] !== null && m.signal[j] !== null && m.line[j - 1] !== null && m.signal[j - 1] !== null &&
      m.line[j] > m.signal[j] && m.line[j - 1] <= m.signal[j - 1]) cross = true;
  }
  if (cross && m.hist[i] > 0) hits.push('macd');
  let rsiUp = false;
  for (let j = Math.max(1, i - 9); j <= i; j++) if (S.rsi[j] !== null && S.rsi[j - 1] !== null && S.rsi[j] >= 50 && S.rsi[j - 1] < 50) rsiUp = true;
  if (rsiUp && S.rsi[i] >= 50) hits.push('rsi');
  let reclaim = false;
  for (let j = Math.max(1, i - 9); j <= i; j++) if (S.sma50[j] !== null && S.sma50[j - 1] !== null && S.close[j] > S.sma50[j] && S.close[j - 1] <= S.sma50[j - 1]) reclaim = true;
  if (reclaim && S.sma50[i] !== null && c > S.sma50[i]) hits.push('sma50');
  const hi40 = taMax_(S.high, i - 40, i - 1);
  if (hi40 !== null && c > hi40) hits.push('base');
  if (i >= 20 && S.obv[i] > S.obv[i - 20] && c <= S.close[i - 20] * 1.03 && S.vol[i] > 0) hits.push('obv');
  if (taBullDiv_(S, i)) hits.push('div');
  const lows = taPivotsBefore_(S.piv.lows, i);
  if (lows.length >= 2 && lows[lows.length - 1].price > lows[lows.length - 2].price && lows[lows.length - 1].i >= i - 30) hits.push('hl');
  return { weak: true, hits };
}

/** Which setup (if any) fires on bar i. */
function taFires_(S, i) {
  if (i < TA.minBars) return null;
  const c = S.close[i];
  const prev = S.close[i - 1];
  const turn = taTurn_(S, i);
  if (turn && turn.hits.length >= 3 && c >= prev) return 'turnaround';
  if (!(c > prev)) return null;
  const vr = taVolRatio_(S, i);
  const hi20 = taMax_(S.high, i - 20, i - 1);
  if (hi20 !== null && c > hi20 && vr !== null && vr >= 1.5 && S.rsi[i] < 78) return 'breakout';
  const w = S.boll.width;
  if (w[i - 1] !== null && S.boll.up[i] !== null) {
    const wMin = taMin_(w, i - 100, i - 1);
    const wMax = taMax_(w, i - 100, i - 1);
    if (wMin !== null && wMax > wMin && w[i - 1] <= wMin + 0.2 * (wMax - wMin) && c > S.boll.up[i] && vr !== null && vr >= 1.2) return 'squeeze';
  }
  const s50 = S.sma50[i];
  if (s50 !== null && S.sma50[i - 10] !== null && S.ema20[i] !== null && c > s50 && s50 > S.sma50[i - 10] &&
    (S.sma200[i] === null || s50 > S.sma200[i]) && taMin_(S.low, i - 2, i) <= S.ema20[i] * 1.01 && c > S.ema20[i] &&
    S.rsi[i] >= 40 && S.rsi[i] <= 62) return 'pullback';
  const lo20 = taMin_(S.low, i - 19, i);
  if (S.atr[i] !== null && lo20 !== null && c - lo20 <= S.atr[i] &&
    (taBullDiv_(S, i) || (S.rsi[i - 3] !== null && S.rsi[i - 3] < 35 && S.rsi[i] >= S.rsi[i - 3] + 3))) return 'bounce';
  const m = S.macd;
  if (m.line[i] !== null && m.signal[i] !== null && m.line[i - 1] !== null && m.signal[i - 1] !== null &&
    m.line[i] > m.signal[i] && m.line[i - 1] <= m.signal[i - 1] && S.ema20[i] !== null && c > S.ema20[i]) return 'macd';
  return null;
}

/** Resistances (swing highs above the price) and supports (swing lows below), known at bar i, within ~1 year. */
function taLevelsAt_(S, i) {
  const c = S.close[i];
  const res = taPivotsBefore_(S.piv.highs, i).filter(p => p.i >= i - 250 && p.price > c).map(p => p.price).sort((a, b) => a - b);
  const sup = taPivotsBefore_(S.piv.lows, i).filter(p => p.i >= i - 250 && p.price < c).map(p => p.price).sort((a, b) => b - a);
  const uniq = list => list.filter((x, k) => k === 0 || Math.abs(x / list[k - 1] - 1) > 0.01);
  return { res: uniq(res), sup: uniq(sup) };
}

/**
 * Every "ceiling" above the price, nearest first: swing-high resistances, the moving averages (they often act as
 * ceilings in a downtrend) and the recent 10-day high. Levels less than 0.5% apart are merged.
 */
function taCeilings_(S, i, levels) {
  const c = S.close[i];
  const list = levels.res.slice(0, 3).map(p => ({ price: p, what: 'resistance' }));
  [[S.ema20[i], '20-day average'], [S.sma50[i], '50-day average'], [S.sma200[i], '200-day average'],
    [taMax_(S.high, i - 10, i - 1), '10-day high']].forEach(([p, what]) => { if (p !== null && p > c) list.push({ price: p, what }); });
  list.sort((a, b) => a.price - b.price);
  const out = [];
  list.forEach(x => {
    const last = out[out.length - 1];
    if (last && x.price / last.price - 1 <= 0.005) { if (last.what.indexOf(x.what) === -1) last.what += ' + ' + x.what; } else out.push(Object.assign({}, x));
  });
  return out;
}

/** Floors below the price: swing-low supports, the averages below and the recent 10-day low, nearest first. */
function taFloors_(S, i, levels) {
  const c = S.close[i];
  const list = levels.sup.slice(0, 3).map(p => ({ price: p, what: 'support' }));
  [[S.ema20[i], '20-day average'], [S.sma50[i], '50-day average'], [S.sma200[i], '200-day average'],
    [taMin_(S.low, i - 10, i - 1), '10-day low']].forEach(([p, what]) => { if (p !== null && p < c) list.push({ price: p, what }); });
  list.sort((a, b) => b.price - a.price);
  const out = [];
  list.forEach(x => {
    const last = out[out.length - 1];
    if (last && 1 - x.price / last.price <= 0.005) { if (last.what.indexOf(x.what) === -1) last.what += ' + ' + x.what; } else out.push(Object.assign({}, x));
  });
  return out;
}

/** Very short term signals on bar j → +1 each when bullish: close > EMA5, EMA5 > EMA10, Stochastic up, MACD bars growing, 3-day change up. */
function taNearScore_(S, j) {
  if (j < 3 || S.ema5[j] === null || S.ema10[j] === null) return null;
  let s = 0;
  if (S.close[j] > S.ema5[j]) s++;
  if (S.ema5[j] > S.ema10[j]) s++;
  if (S.stoch.k[j] !== null && S.stoch.d[j] !== null && S.stoch.k[j] > S.stoch.d[j]) s++;
  if (S.macd.hist[j] !== null && S.macd.hist[j - 1] !== null && S.macd.hist[j] > S.macd.hist[j - 1]) s++;
  if (S.close[j] > S.close[j - 3]) s++;
  return s;
}

const taNearBias_ = s => (s === null ? null : s >= 4 ? 'up' : s <= 1 ? 'down' : 'flat');

/**
 * 🔭 The next sessions (1 day to 2 weeks): the lean of the very-short signals, the usual price range (from ATR),
 * tomorrow's pivot levels, what to watch either way, and how often the same lean was right on this stock in the last year.
 * A range of likely prices — not a forecast of one price.
 */
function taOutlook_(A) {
  const S = A.S;
  const i = A.i;
  const c = A.close;
  const atr = S.atr[i];
  const score = taNearScore_(S, i);
  const bias = taNearBias_(score);
  if (bias === null || !(atr > 0)) return null;
  const b = S.bars[i];
  const P = (b.high + b.low + b.close) / 3;
  const span = b.high - b.low;
  const range = n => ({ lo: taR2_(Math.max(0.01, c - atr * Math.sqrt(n))), hi: taR2_(c + atr * Math.sqrt(n)) });
  // How the same lean played out on this stock: price 5 sessions later, compared with all days (the base rate).
  let n = 0;
  let right = 0;
  let sum = 0;
  let all = 0;
  let allRight = 0;
  const hit = (move, k) => (bias === 'up' ? move > 0 : bias === 'down' ? move < 0 : Math.abs(move) <= (S.atr[k] / S.close[k]) * Math.sqrt(5));
  for (let j = Math.max(30, i - TA.outlookBars); j <= i - 5; j++) {
    if (!(S.atr[j] > 0)) continue;
    const move = S.close[j + 5] / S.close[j] - 1;
    all++;
    if (hit(move, j)) allRight++;
    if (taNearBias_(taNearScore_(S, j)) !== bias) continue;
    n++;
    sum += move;
    if (hit(move, j)) right++;
  }
  const up = A.ceilings || [];
  const down = A.floors || [];
  const lean = { up: '🟢 Leaning up', down: '🔴 Leaning down', flat: '🟡 Sideways / undecided' }[bias];
  const signs = [
    `price ${c > S.ema5[i] ? 'above' : 'below'} its 5-day average`, `5-day average ${S.ema5[i] > S.ema10[i] ? 'above' : 'below'} the 10-day`,
    `Stochastic ${S.stoch.k[i] > S.stoch.d[i] ? 'turning up' : 'turning down'}`, `MACD bars ${S.macd.hist[i] > S.macd.hist[i - 1] ? 'growing' : 'shrinking'}`,
    `${taPct_(c / S.close[i - 3] - 1)} over the last 3 sessions`];
  return {
    bias, lean, score, signs: signs.join(' · '),
    next: range(1), week: range(5), twoWeeks: range(10),
    pivots: { p: taR2_(P), r1: taR2_(2 * P - b.low), r2: taR2_(P + span), s1: taR2_(2 * P - b.high), s2: taR2_(P - span) },
    ifUp: up.length ? `A close above ${p2_(up[0].price)} (${up[0].what}) opens the way to ${up[1] ? `${p2_(up[1].price)} (${up[1].what})` : 'higher prices'}.` : 'No ceiling above within a year.',
    ifDown: down.length ? `A close below ${p2_(down[0].price)} (${down[0].what}) opens the way to ${down[1] ? `${p2_(down[1].price)} (${down[1].what})` : 'lower prices'}.` : 'No floor below within a year.',
    history: n >= 5 ? `In the last year this stock showed the same lean ${n} times; ${bias === 'flat' ? 'it stayed inside its usual 1-week range' : `it was ${bias === 'up' ? 'higher' : 'lower'}`} 5 sessions later ${right} times (${Math.round(100 * right / n)}%, vs ${Math.round(100 * allRight / all)}% on all days), average move ${taPct_(sum / n)}. ` +
      (Math.round(100 * right / n) - Math.round(100 * allRight / all) >= 10 ? 'So this lean has been a useful hint on this stock.' : 'So this lean has NOT been much better than chance on this stock — treat it lightly.') :
      'Too few similar days in the last year to measure how reliable this lean is.',
  };
}

/** Entry, stop-loss, two targets and risk/reward for a setup on bar i (null if the risk is too big). */
function taTrade_(S, i, setup) {
  const c = S.close[i];
  const atr = S.atr[i];
  if (!(atr > 0)) return null;
  const floors = {
    breakout: taMax_(S.high, i - 20, i - 1), squeeze: S.boll.mid[i], pullback: taMin_(S.low, i - 4, i),
    bounce: taMin_(S.low, i - 19, i), macd: taMin_(S.low, i - 9, i), turnaround: taMin_(S.low, i - 19, i),
  };
  const floor = floors[setup] !== null && floors[setup] !== undefined ? floors[setup] : c - atr;
  const stop = taR2_(Math.max(0.01, Math.min(floor - 0.5 * atr, c - atr)));
  const risk = c - stop;
  if (!(risk > 0) || risk > TA.maxRiskPct * c) return null;
  const res = taLevelsAt_(S, i).res;
  const r1 = res.filter(x => x >= c + risk)[0];
  const t1Res = r1 !== undefined && r1 <= c + 4 * risk;
  const t1 = taR2_(t1Res ? r1 : c + 2 * risk);
  const r2 = res.filter(x => x > t1 && x >= c + 2 * risk)[0];
  const t2Res = r2 !== undefined && r2 <= c + 6 * risk;
  const t2 = taR2_(t2Res ? r2 : Math.max(t1 + risk, c + 3 * risk));
  const ceiling = res.filter(x => x < c + risk)[0];
  return { setup, entry: taR2_(c), stop, t1, t2, risk, t1Res, t2Res, ceiling: ceiling === undefined ? null : ceiling, floor,
    rr1: (t1 - c) / risk, rr2: (t2 - c) / risk };
}

/**
 * Past signals: every time this same setup fired on this stock in the last year, what happened next?
 * Win = Target 1 reached first; loss = stop-loss first; time = neither within 20 trading days.
 */
function taBacktest_(S, setup) {
  const last = S.close.length - 1;
  const out = { count: 0, wins: 0, losses: 0, timeouts: 0, rate: null };
  for (let j = Math.max(TA.minBars, last - 250); j < last; j++) {
    if (taFires_(S, j) !== setup) continue;
    const t = taTrade_(S, j, setup);
    if (!t) continue;
    let result = null;
    let k = j + 1;
    for (; k <= Math.min(last, j + TA.holdBars); k++) {
      if (S.low[k] <= t.stop) { result = 'loss'; break; }
      if (S.high[k] >= t.t1) { result = 'win'; break; }
    }
    if (!result) {
      if (j + TA.holdBars > last) continue;
      result = 'time';
      k = j + TA.holdBars;
    }
    out.count++;
    if (result === 'win') out.wins++; else if (result === 'loss') out.losses++; else out.timeouts++;
    j = k;
  }
  out.rate = out.count ? out.wins / out.count : null;
  return out;
}

/** Past signals change the confidence by one step at most (never hide the stock). */
function taBtAdjust_(bt) {
  if (!bt || bt.count < 3) return 0;
  if (bt.rate >= 0.55) return 1;
  if (bt.rate <= 0.30) return -1;
  return 0;
}

/** Everything the analyst knows about one stock on its latest bar. */
function taAnalyse_(bars) {
  const n = bars ? bars.length : 0;
  if (n < TA.minBars) return { enough: false, bars: n, close: n ? bars[n - 1].close : null, date: n ? bars[n - 1].date : '' };
  const S = taSeries_(bars);
  const i = n - 1;
  const date = bars[i].date;
  const yearAgo = addDaysKey_(date, -365);
  let hi52 = null;
  let lo52 = null;
  bars.forEach(b => {
    if (b.date < yearAgo) return;
    if (hi52 === null || b.high > hi52) hi52 = b.high;
    if (lo52 === null || b.low < lo52) lo52 = b.low;
  });
  let vs = 0;
  let vn = 0;
  for (let j = Math.max(0, i - 19); j <= i; j++) if (S.vol[j] > 0) { vs += S.close[j] * S.vol[j]; vn++; }
  const setup = taFires_(S, i);
  const trade = setup ? taTrade_(S, i, setup) : null;
  const levels = taLevelsAt_(S, i);
  return {
    enough: true, bars: n, S, i, date, close: S.close[i], prev: S.close[i - 1], dayPct: S.close[i] / S.close[i - 1] - 1,
    hi52, lo52, ret: { m1: changeSince_(bars, 30), m3: changeSince_(bars, 91), m6: changeSince_(bars, 182), y1: changeSince_(bars, 365) },
    value: vn ? vs / vn : null, setup: trade ? setup : null, trade, bt: trade ? taBacktest_(S, setup) : null,
    turn: taTurn_(S, i), levels, ceilings: taCeilings_(S, i, levels), floors: taFloors_(S, i, levels),
    candle: taCandle_(S, i), bull: taBullDiv_(S, i), bear: taBearDiv_(S, i),
    vr: taVolRatio_(S, i),
  };
}

// ---------- Whole-market helpers ----------

const taMedian_ = list => {
  const v = list.filter(x => x !== null && x !== undefined && !isNaN(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
};

/** The yardstick for "stronger than the market": EGX30 when its history is loaded, else the median stock. */
function taBench_(indexBars, list) {
  const useIndex = indexBars && indexBars.length >= TA.minBars;
  const days = { m1: 30, m3: 91, m6: 182 };
  const bench = {};
  Object.keys(days).forEach(k => {
    const v = useIndex ? changeSince_(indexBars, days[k]) : null;
    bench[k] = v !== null && v !== undefined ? { v, en: 'EGX30', ar: 'مؤشر EGX30' } :
      { v: taMedian_(list.filter(A => A.enough).map(A => A.ret[k])), en: 'the median stock', ar: 'السهم المتوسط في القائمة' };
  });
  return bench;
}

/** Strength rank 0–100: how this stock's 1/3/6-month performance compares with every other stock scanned. */
function taRank_(list) {
  const ok = list.filter(A => A.enough && A.ret.m3 !== null && A.ret.m3 !== undefined);
  ok.forEach(A => { A.composite = 0.4 * A.ret.m3 + 0.4 * (A.ret.m6 !== null && A.ret.m6 !== undefined ? A.ret.m6 : A.ret.m3) + 0.2 * (A.ret.m1 || 0); });
  ok.forEach(A => {
    const below = ok.filter(B => B.composite < A.composite).length;
    A.rsPct = ok.length > 1 ? Math.round(100 * below / (ok.length - 1)) : 50;
  });
  list.forEach(A => { if (A.enough && A.rsPct === undefined) A.rsPct = null; });
}

/** Market mood from the index trend and breadth (share of stocks above their 50-day average). */
function taMood_(list, indexBars) {
  const ok = list.filter(A => A.enough && A.S.sma50[A.i] !== null);
  const breadth = ok.length ? ok.filter(A => A.close > A.S.sma50[A.i]).length / ok.length : null;
  let index = 'none';
  if (indexBars && indexBars.length >= 61) {
    const closes = indexBars.map(b => b.close);
    const now = smaAt_(closes, 50, closes.length - 1);
    const before = smaAt_(closes, 50, closes.length - 11);
    index = now > before * 1.002 ? 'up' : now < before * 0.998 ? 'down' : 'flat';
  }
  const b = breadth === null ? 0.5 : breadth;
  const good = (index === 'up' || index === 'none') && b >= 0.55;
  const bad = ((index === 'down' || index === 'none') && b < 0.4) || (index === 'down' && b < 0.5);
  const key = good ? 'good' : bad ? 'bad' : 'mixed';
  const pctTxt = breadth === null ? '—' : Math.round(breadth * 100) + '%';
  const idxEn = { up: 'EGX30\'s 50-day average is rising', down: 'EGX30\'s 50-day average is falling', flat: 'EGX30\'s 50-day average is flat', none: 'EGX30 history is not loaded' }[index];
  const idxAr = { up: 'متوسط EGX30 لخمسين جلسة في صعود', down: 'متوسط EGX30 لخمسين جلسة في هبوط', flat: 'متوسط EGX30 لخمسين جلسة ثابت', none: 'تاريخ مؤشر EGX30 غير محمّل' }[index];
  const word = { good: { en: '🟢 Market mood: GOOD', ar: '🟢 مزاج السوق: جيد' }, mixed: { en: '🟡 Market mood: MIXED', ar: '🟡 مزاج السوق: متباين' },
    bad: { en: '🔴 Market mood: BAD', ar: '🔴 مزاج السوق: سيئ' } }[key];
  const tail = { good: { en: 'Normal position sizes are fine.', ar: 'لا مانع من أحجام المراكز المعتادة.' },
    mixed: { en: 'Be selective: prefer A/B grades.', ar: 'كن انتقائيًا وفضّل الدرجات A وB.' },
    bad: { en: 'Most stocks are falling: new short-term trades only with grade A, at half size.', ar: 'معظم الأسهم في هبوط: لا صفقات قصيرة جديدة إلا بدرجة A وبنصف الحجم.' } }[key];
  return { key, breadth, index,
    en: `${word.en} — ${pctTxt} of stocks are above their 50-day average; ${idxEn}. ${tail.en}`,
    ar: `${word.ar} — ${pctTxt} من الأسهم أعلى من متوسطها لخمسين جلسة، و${idxAr}. ${tail.ar}` };
}

// ---------- Grade checklists ----------

const taItem_ = (ok, w, tag, en, ar) => ({ ok, w, tag, en, ar });
const taPct_ = f => sgnPct_(f);

function taShortItems_(A, ctx) {
  const S = A.S;
  const i = A.i;
  const c = A.close;
  const items = [];
  const e20 = S.ema20[i];
  items.push(taItem_(e20 === null ? null : c > e20, 2, 'EMA20',
    `Price ${p2_(c)} is ${c > e20 ? 'above' : 'below'} its 20-day average (EMA20 ${p2_(e20)})`,
    `السعر ${p2_(c)} ${c > e20 ? 'أعلى من' : 'أدنى من'} متوسطه الأسي لعشرين جلسة (${p2_(e20)})`));
  const m = S.macd;
  const ml = m.line[i];
  const ms = m.signal[i];
  items.push(taItem_(ml === null || ms === null ? null : ml > ms, 2, 'MACD',
    ml === null || ms === null ? 'MACD not available yet' : `MACD (${ml.toFixed(2)}) is ${ml > ms ? 'above' : 'below'} its signal line (${ms.toFixed(2)}) — momentum is ${ml > ms ? 'up' : 'down'}`,
    ml === null || ms === null ? 'MACD غير متاح بعد' : `MACD (${ml.toFixed(2)}) ${ml > ms ? 'أعلى من' : 'أدنى من'} خط الإشارة (${ms.toFixed(2)})؛ أي أن الزخم ${ml > ms ? 'صاعد' : 'هابط'}`));
  const h0 = m.hist[i];
  const h1 = m.hist[i - 1];
  items.push(taItem_(h0 === null || h1 === null ? null : h0 > h1, 1, 'MACD-H',
    `MACD bars are ${h0 > h1 ? 'growing (momentum improving)' : 'shrinking (momentum fading)'}`,
    `أعمدة MACD ${h0 > h1 ? 'تتزايد (الزخم يتحسن)' : 'تتناقص (الزخم يضعف)'}`));
  const r = S.rsi[i];
  const rOk = r === null ? null : r > 70 ? false : r >= 50 ? true : r >= 30 ? false : null;
  const rEn = r === null ? 'RSI not available' : r > 70 ? `RSI ${Math.round(r)}: above 70 — stretched, may pause` :
    r >= 50 ? `RSI ${Math.round(r)}: healthy buying strength (50–70)` : r >= 30 ? `RSI ${Math.round(r)}: below 50 — sellers stronger` :
      `RSI ${Math.round(r)}: below 30 — oversold, could bounce but still weak`;
  const rAr = r === null ? 'RSI غير متاح' : r > 70 ? `RSI عند ${Math.round(r)}: أعلى من 70؛ مرتفع أكثر من اللازم وقد يتوقف` :
    r >= 50 ? `RSI عند ${Math.round(r)}: قوة شرائية صحية (50–70)` : r >= 30 ? `RSI عند ${Math.round(r)}: أدنى من 50؛ البائعون أقوى` :
      `RSI عند ${Math.round(r)}: أدنى من 30؛ تشبع بيعي قد يعقبه ارتداد مع استمرار الضعف`;
  items.push(taItem_(rOk, 2, 'RSI', rEn, rAr));
  const k = S.stoch.k[i];
  const d = S.stoch.d[i];
  items.push(taItem_(k === null || d === null ? null : k > d && k < 80, 1, 'Stoch',
    k === null || d === null ? 'Stochastic not available' : `Stochastic ${Math.round(k)} vs ${Math.round(d)}: ${k > d && k < 80 ? 'turning up with room to rise' : k >= 80 ? 'already very high (80+)' : 'turning down'}`,
    k === null || d === null ? 'مؤشر الاستوكاستك غير متاح' : `الاستوكاستك ${Math.round(k)} مقابل ${Math.round(d)}: ${k > d && k < 80 ? 'يتجه صعودًا وما زال لديه مجال' : k >= 80 ? 'مرتفع جدًا بالفعل (80+)' : 'يتجه هبوطًا'}`));
  const adx = S.adx.adx[i];
  const pdi = S.adx.pdi[i];
  const mdi = S.adx.mdi[i];
  items.push(taItem_(adx === null ? null : adx < 20 ? null : pdi > mdi, 2, 'ADX',
    adx === null ? 'ADX not available' : adx < 20 ? `ADX ${Math.round(adx)}: no clear trend (below 20)` :
      `ADX ${Math.round(adx)}: a real trend, and it is ${pdi > mdi ? 'UP (+DI above −DI)' : 'DOWN (−DI above +DI)'}`,
    adx === null ? 'ADX غير متاح' : adx < 20 ? `ADX عند ${Math.round(adx)}: لا يوجد اتجاه واضح (أقل من 20)` :
      `ADX عند ${Math.round(adx)}: اتجاه حقيقي، وهو ${pdi > mdi ? 'صاعد (+DI أعلى من −DI)' : 'هابط (−DI أعلى من +DI)'}`));
  const cmf = S.cmf[i];
  items.push(taItem_(cmf === null ? null : cmf > 0, 1, 'CMF',
    cmf === null ? 'Money flow not available (no volume data)' : `Money flow (CMF ${cmf.toFixed(2)}): ${cmf > 0 ? 'money is flowing in' : 'money is flowing out'}`,
    cmf === null ? 'تدفق الأموال غير متاح (لا توجد بيانات أحجام)' : `تدفق الأموال (CMF ${cmf.toFixed(2)}): ${cmf > 0 ? 'الأموال تدخل السهم' : 'الأموال تخرج من السهم'}`));
  const hasVol = S.vol[i] > 0 && i >= 20;
  const obvUp = hasVol ? S.obv[i] > S.obv[i - 20] : null;
  items.push(taItem_(obvUp, 1, 'OBV', hasVol ? `Volume flow (OBV) ${obvUp ? 'rose' : 'fell'} over the last month` : 'Volume flow not available',
    hasVol ? `تدفق الأحجام (OBV) ${obvUp ? 'ارتفع' : 'انخفض'} خلال الشهر الأخير` : 'تدفق الأحجام غير متاح'));
  const ceil = A.ceilings && A.ceilings.length ? A.ceilings[0] : null;
  const atr = S.atr[i];
  const room = !ceil || !(atr > 0) ? true : ceil.price - c >= 2 * atr;
  const then = A.ceilings && A.ceilings.length > 1 ? `; next ${A.ceilings.slice(1, 3).map(x => `${p2_(x.price)} (${x.what})`).join(', ')}` : '';
  items.push(taItem_(room, 1, 'Room', !ceil ? 'No ceiling overhead within a year (no resistance or average line above) — open sky' :
    `Nearest ceiling ${p2_(ceil.price)} (${ceil.what}) is ${taPct_(ceil.price / c - 1)} away (${room ? 'enough room' : 'close — may stall there'})${then}`,
  !ceil ? 'لا توجد مقاومة أعلى السعر خلال عام' : `أقرب سقف ${p2_(ceil.price)} على بعد ${taPct_(ceil.price / c - 1)} (${room ? 'مساحة كافية للصعود' : 'قريب وقد يتوقف السعر عنده'})`));
  const b1 = ctx.bench.m1;
  const m1 = A.ret.m1;
  items.push(taItem_(m1 === null || b1.v === null ? null : m1 > b1.v, 1, 'RS1M',
    `1 month: ${taPct_(m1)} vs ${b1.en} ${taPct_(b1.v)}`, `شهر واحد: ${taPct_(m1)} مقابل ${b1.ar} ${taPct_(b1.v)}`));
  items.push(taItem_(ctx.mood.key === 'good' ? true : ctx.mood.key === 'bad' ? false : null, 1, 'Mood',
    `Market mood is ${ctx.mood.key.toUpperCase()}`, `مزاج السوق ${({ good: 'جيد', mixed: 'متباين', bad: 'سيئ' })[ctx.mood.key]}`));
  if (A.bull || A.bear || A.candle) {
    let good = A.bull || (A.candle && A.candle.good && !A.bear);
    const parts = [];
    const partsAr = [];
    if (A.bull) { parts.push('bullish RSI divergence (sellers tiring)'); partsAr.push('انفراج إيجابي في RSI (البائعون يتعبون)'); }
    if (A.bear) { parts.push('bearish RSI divergence (buyers tiring)'); partsAr.push('انفراج سلبي في RSI (المشترون يتعبون)'); }
    if (A.candle) { parts.push(A.candle.en); partsAr.push(A.candle.ar); }
    // A candle signal only counts when volume backs it (a candle on thin volume is often noise).
    if (A.candle && !A.bull && !A.bear && A.vr !== null && A.vr < TA.candleMinVol) {
      good = null;
      parts.push(`weak: volume only ${A.vr.toFixed(1)}× usual — needs a follow-up day to confirm`);
      partsAr.push(`ضعيفة: الحجم ${A.vr.toFixed(1)}× المعتاد فقط وتحتاج تأكيدًا`);
    }
    items.push(taItem_(good === null ? null : !!good, 1, 'Pattern', parts.join('; '), partsAr.join('؛ ')));
  }
  return items;
}

function taLongItems_(A, ctx) {
  const S = A.S;
  const i = A.i;
  const c = A.close;
  const items = [];
  const s200 = S.sma200[i];
  const s50 = S.sma50[i];
  items.push(taItem_(s200 === null ? null : c > s200, 2, 'SMA200', s200 === null ? 'Less than 200 days of prices — no 200-day average yet' :
    `Price is ${c > s200 ? 'above' : 'below'} its 200-day average (${p2_(s200)}) — the long-term trend line`,
  s200 === null ? 'أقل من 200 جلسة من الأسعار؛ لا يتوفر متوسط 200 جلسة بعد' : `السعر ${c > s200 ? 'أعلى من' : 'أدنى من'} متوسطه لمئتي جلسة (${p2_(s200)})، وهو خط الاتجاه طويل الأجل`));
  const s50b = i >= 10 ? S.sma50[i - 10] : null;
  const fading = s200 !== null && s50 !== null && s50b !== null && s50 > s200 && s50 < s50b;
  const gap = s200 ? taPct_(s50 / s200 - 1) : '';
  items.push(taItem_(s200 === null || s50 === null ? null : fading ? null : s50 > s200, 2, 'Cross',
    s200 === null ? '50/200-day comparison not available yet' : fading ?
      `50-day average is above the 200-day (${gap}) but falling — the uptrend is fading` :
      `50-day average ${s50 > s200 ? 'above' : 'below'} the 200-day (${gap}; ${s50 > s200 ? 'healthy uptrend structure' : 'downtrend structure'})`,
    s200 === null ? 'مقارنة متوسطي 50 و200 غير متاحة بعد' : fading ? `متوسط 50 جلسة أعلى من متوسط 200 (${gap}) لكنه يهبط؛ الاتجاه الصاعد يضعف` :
      `متوسط 50 جلسة ${s50 > s200 ? 'أعلى من' : 'أدنى من'} متوسط 200 جلسة (${s50 > s200 ? 'بنية اتجاه صاعد سليمة' : 'بنية اتجاه هابط'})`));
  const s200b = i >= 20 ? S.sma200[i - 20] : null;
  items.push(taItem_(s200 === null || s200b === null ? null : s200 > s200b, 2, 'Slope',
    s200 === null || s200b === null ? '200-day slope not available yet' : `The 200-day average is ${s200 > s200b ? 'rising' : 'falling'} over the last month`,
    s200 === null || s200b === null ? 'ميل متوسط 200 جلسة غير متاح بعد' : `متوسط 200 جلسة ${s200 > s200b ? 'يرتفع' : 'ينخفض'} خلال الشهر الأخير`));
  items.push(taItem_(A.hi52 ? c >= 0.75 * A.hi52 : null, 1, 'High', `Price is ${taPct_(c / A.hi52 - 1)} from its 1-year high (${p2_(A.hi52)})`,
    `السعر على بعد ${taPct_(c / A.hi52 - 1)} من أعلى مستوى له خلال عام (${p2_(A.hi52)})`));
  items.push(taItem_(A.lo52 ? c >= 1.25 * A.lo52 : null, 1, 'Low', `Price is ${taPct_(c / A.lo52 - 1)} above its 1-year low (${p2_(A.lo52)})`,
    `السعر أعلى بنسبة ${taPct_(c / A.lo52 - 1)} من أدنى مستوى له خلال عام (${p2_(A.lo52)})`));
  const use6 = A.ret.m6 !== null && A.ret.m6 !== undefined;
  const mine = use6 ? A.ret.m6 : A.ret.m3;
  const bb = use6 ? ctx.bench.m6 : ctx.bench.m3;
  items.push(taItem_(mine === null || mine === undefined || bb.v === null ? null : mine > bb.v, 2, 'RS6M',
    `${use6 ? '6 months' : '3 months'}: ${taPct_(mine)} vs ${bb.en} ${taPct_(bb.v)}`, `${use6 ? 'ستة أشهر' : 'ثلاثة أشهر'}: ${taPct_(mine)} مقابل ${bb.ar} ${taPct_(bb.v)}`));
  const rs = A.rsPct;
  items.push(taItem_(rs === null || rs === undefined ? null : rs >= 70 ? true : rs < 40 ? false : null, 2, 'Rank',
    `Strength rank ${rs === null || rs === undefined ? '—' : rs}/100 (stronger than ${rs === null || rs === undefined ? '—' : rs}% of scanned stocks)`,
    `ترتيب القوة ${rs === null || rs === undefined ? '—' : rs}/100 (أقوى من ${rs === null || rs === undefined ? '—' : rs}% من الأسهم الممسوحة)`));
  const hs = taPivotsBefore_(S.piv.highs, i);
  const ls = taPivotsBefore_(S.piv.lows, i);
  let pv = null;
  if (hs.length >= 2 && ls.length >= 2) {
    const hh = hs[hs.length - 1].price > hs[hs.length - 2].price;
    const hl = ls[ls.length - 1].price > ls[ls.length - 2].price;
    pv = hh && hl ? true : !hh && !hl ? false : null;
  }
  items.push(taItem_(pv, 1, 'Swings', pv === true ? 'Higher highs and higher lows (staircase up)' : pv === false ? 'Lower highs and lower lows (staircase down)' : 'Swings are mixed',
    pv === true ? 'قمم أعلى وقيعان أعلى (سلم صاعد)' : pv === false ? 'قمم أدنى وقيعان أدنى (سلم هابط)' : 'القمم والقيعان متباينة'));
  const hasVol = S.vol[i] > 0 && i >= 63;
  const obvUp3 = hasVol ? S.obv[i] > S.obv[i - 63] : null;
  // Rising volume flow while the price fell is an unconfirmed divergence, not accumulation.
  const obvDiv = obvUp3 === true && A.ret.m3 !== null && A.ret.m3 !== undefined && A.ret.m3 < -0.05;
  items.push(taItem_(obvDiv ? null : obvUp3, 1, 'OBV3M', !hasVol ? 'Volume flow over 3 months not available' : obvDiv ?
    `Volume flow over 3 months is rising while the price fell ${taPct_(A.ret.m3)} — possible accumulation, not confirmed` :
    `Volume flow over 3 months is ${obvUp3 ? 'rising (accumulation)' : 'falling (distribution)'}`,
  !hasVol ? 'تدفق الأحجام لثلاثة أشهر غير متاح' : obvDiv ? `تدفق الأحجام يرتفع بينما السعر هبط ${taPct_(A.ret.m3)}؛ تجميع محتمل غير مؤكد` :
    `تدفق الأحجام خلال ثلاثة أشهر ${obvUp3 ? 'صاعد (تجميع)' : 'هابط (تصريف)'}`));
  items.push(taItem_(A.value === null ? null : A.value >= TA.minValue, 1, 'Liquidity',
    A.value === null ? 'Traded value not available' : `About ${egp_(Math.round(A.value))} EGP traded per day (${A.value >= TA.minValue ? 'easy to buy and sell' : 'thin — harder to sell quickly'})`,
    A.value === null ? 'قيمة التداول غير متاحة' : `نحو ${egp_(Math.round(A.value))} جنيه تداول يوميًا (${A.value >= TA.minValue ? 'سهل البيع والشراء' : 'سيولة ضعيفة؛ يصعب البيع سريعًا'})`));
  return items;
}

function taScore_(items) {
  let total = 0;
  let got = 0;
  items.forEach(x => { total += x.w; if (x.ok === true) got += x.w; else if (x.ok === null) got += x.w / 2; });
  return total ? Math.round(100 * got / total) : 0;
}

const taGrade_ = s => (s >= 80 ? 'A' : s >= 65 ? 'B' : s >= 50 ? 'C' : s >= 35 ? 'D' : 'F');
const TA_CONF = ['Low', 'Medium', 'High'];

/** Confidence of a short-term trade: grade, market mood, nearby ceiling, turnaround risk and past signals. */
function taConfidence_(A, mood) {
  const s = A.short.score;
  const base = s >= 70 ? 2 : s >= 55 ? 1 : 0;
  let f = base;
  const why = [];
  why.push({ en: `Short-term grade ${A.short.grade} (${s}/100)`, ar: `الدرجة قصيرة الأجل ${A.short.grade} (${s}/100)` });
  if (mood.key === 'bad') { f--; why.push({ en: 'Market mood is bad (−1)', ar: 'مزاج السوق سيئ (−1)' }); }
  if (A.trade.ceiling !== null) { f--; why.push({ en: `Resistance ${p2_(A.trade.ceiling)} is close above (−1)`, ar: `مقاومة ${p2_(A.trade.ceiling)} قريبة فوق السعر (−1)` }); }
  if (A.setup === 'turnaround' && f > 1) { f = 1; why.push({ en: 'Turnarounds are early signals: Medium at most', ar: 'التحولات إشارات مبكرة: متوسطة كحد أقصى' }); }
  const adj = taBtAdjust_(A.bt);
  if (adj > 0) why.push({ en: `This setup worked often on this stock in the past year (+1)`, ar: 'نجح هذا النمط كثيرًا على هذا السهم خلال العام الماضي (+1)' });
  if (adj < 0) why.push({ en: `This setup often failed on this stock in the past year (−1, shown anyway)`, ar: 'فشل هذا النمط كثيرًا على هذا السهم خلال العام الماضي (−1، ويُعرض مع ذلك)' });
  f = Math.max(0, Math.min(2, f + adj));
  return { conf: TA_CONF[f], confRank: f, confWhy: why, show: Math.max(base, f) >= 1 };
}

function taStage2_(A) {
  const S = A.S;
  const i = A.i;
  const c = A.close;
  if (A.bars >= 220 && S.sma200[i] !== null && S.sma200[i - 20] !== null) {
    return c > S.sma50[i] && S.sma50[i] > S.sma200[i] && S.sma200[i] > S.sma200[i - 20];
  }
  return S.sma50[i] !== null && S.sma50[i - 10] !== null && c > S.sma50[i] && S.sma50[i] > S.sma50[i - 10];
}

/** Below the 200-day average AND stepping down = a downtrend, so the long grade cannot be "good" (B or better). */
function taLongCap_(long) {
  const below200 = long.items.some(x => x.tag === 'SMA200' && x.ok === false);
  const stairsDown = long.items.some(x => x.tag === 'Swings' && x.ok === false);
  if (below200 && stairsDown && long.score > TA.longCap) {
    long.score = TA.longCap;
    long.items.push(taItem_(false, 0, 'Cap', 'Grade capped at C: price is below its 200-day average AND making lower highs and lower lows (a downtrend)',
      'الدرجة محدودة عند C: السعر أدنى من متوسط 200 جلسة ويصنع قممًا وقيعانًا أدنى (اتجاه هابط)'));
  }
  return long;
}

/** Grades, confidence and flags once the whole universe is known. */
function taFinish_(A, ctx) {
  if (!A.enough) return A;
  const si = taShortItems_(A, ctx);
  const li = taLongItems_(A, ctx);
  A.short = { items: si, score: taScore_(si) };
  A.short.grade = taGrade_(A.short.score);
  A.long = taLongCap_({ items: li, score: taScore_(li) });
  A.long.grade = taGrade_(A.long.score);
  A.avgScore = Math.round((A.short.score + A.long.score) / 2);
  A.liquid = A.value === null ? null : A.value >= TA.minValue;
  A.stage2 = taStage2_(A);
  if (A.trade) Object.assign(A, taConfidence_(A, ctx.mood));
  A.longConf = A.long.score >= 80 && A.bars >= 250 ? 'High' : A.long.score >= 65 ? 'Medium' : 'Low';
  return A;
}

// ---------- Ideas and your holdings ----------

const TA_ACTION = {
  EXIT: { key: 'EXIT', en: 'Sell / exit', ar: 'بيع / خروج', mood: 'bad' },
  PROFIT: { key: 'PROFIT', en: 'Take some profit', ar: 'جني جزء من الأرباح', mood: 'good' },
  REDUCE: { key: 'REDUCE', en: 'Reduce (sell about half)', ar: 'تخفيف (بيع نحو النصف)', mood: 'bad' },
  ADD: { key: 'ADD', en: 'Buy more', ar: 'شراء المزيد', mood: 'good' },
  RAISE: { key: 'RAISE', en: 'Hold — raise your stop-loss', ar: 'احتفاظ مع رفع حد إيقاف الخسارة', mood: 'good' },
  HOLD: { key: 'HOLD', en: 'Hold', ar: 'احتفاظ', mood: '' },
  NODATA: { key: 'NODATA', en: 'Not enough price data yet', ar: 'لا تتوفر بيانات أسعار كافية بعد', mood: 'muted' },
};

/** Size of a short-term trade: your quick-win risk (halved in a bad market, halved again for turnarounds). */
function taSizeTrade_(A, adv, mood) {
  const s = adv.settings;
  const quickRisk = s.quickRisk * (mood.key === 'bad' ? 0.5 : 1) * (A.setup === 'turnaround' ? 0.5 : 1);
  const t = A.trade;
  const size = sizeQuick_({ entry: t.entry, stop: t.stop, target: t.t1, risk: t.entry - t.stop }, adv.total, Object.assign({}, s, { quickRisk }));
  const byCash = adv.invest > 0 ? Math.min(size.shares, Math.floor(adv.invest / (t.entry * (1 + s.fee)))) : 0;
  return { size, byCash, quickRisk };
}

/** Long-term plan: a wider stop under the recent base, the 1-year high as first target. */
function taLongPlan_(A, adv) {
  const S = A.S;
  const i = A.i;
  const c = A.close;
  const atr = S.atr[i] || c * 0.03;
  const lo60 = taMin_(S.low, i - 59, i);
  const stop = taR2_(Math.max(0.01, Math.min(Math.max(0.85 * c, lo60 - 0.5 * atr), c - 2 * atr)));
  const R = c - stop;
  const t1 = taR2_(A.hi52 > c + R ? A.hi52 : c + 2 * R);
  const t2 = taR2_(Math.max(c + 4 * R, t1 + R));
  const size = sizeIdea_({ close: c, stop }, adv.total, adv.settings);
  const byCash = adv.invest > 0 ? Math.min(size.shares, Math.floor(adv.invest / (c * (1 + adv.settings.fee)))) : 0;
  return { entry: taR2_(c), stop, t1, t2, rr1: (t1 - c) / R, rr2: (t2 - c) / R, size, byCash };
}

/** Is it worth moving part of your weakest stock into this idea? */
function taCompare_(A, kind, weakest, fee) {
  if (!weakest || !weakest.tech || !weakest.tech.enough) {
    return { better: false, en: 'Use free money only (there is no analysed stock of yours to switch from).',
      ar: 'استخدم المال الحر فقط (لا يوجد سهم محلَّل لديك للتحويل منه).' };
  }
  const W = weakest.tech;
  const reasons = [];
  if (kind === 'short') {
    const gain = A.trade.t1 / A.trade.entry - 1;
    if (W.short.score >= 50) reasons.push({ en: `${weakest.code} still has a decent short-term grade (${W.short.grade})`, ar: `ما زال ${weakest.code} بدرجة قصيرة الأجل مقبولة (${W.short.grade})` });
    if (A.short.score < W.short.score + 20) reasons.push({ en: `${A.code} is not clearly stronger short-term (${A.short.score} vs ${W.short.score})`, ar: `${A.code} ليس أقوى بوضوح على المدى القصير (${A.short.score} مقابل ${W.short.score})` });
    if (gain <= 2 * fee) reasons.push({ en: 'the gain to Target 1 does not cover the fees', ar: 'الربح حتى الهدف الأول لا يغطي الرسوم' });
  } else {
    if (A.long.score < W.long.score + 25) reasons.push({ en: `${A.code} is not clearly stronger long-term (${A.long.score} vs ${W.long.score})`, ar: `${A.code} ليس أقوى بوضوح على المدى الطويل (${A.long.score} مقابل ${W.long.score})` });
    if (W.short.score >= 50) reasons.push({ en: `${weakest.code} is not weak right now (short grade ${W.short.grade})`, ar: `${weakest.code} ليس ضعيفًا حاليًا (درجته قصيرة الأجل ${W.short.grade})` });
  }
  if (reasons.length) {
    return { better: false, en: `Keep ${weakest.code} (your weakest stock): ${reasons.map(r => r.en).join('; ')}. Use free money if you want this idea.`,
      ar: `احتفظ بـ ${weakest.code} (أضعف أسهمك): ${reasons.map(r => r.ar).join('؛ ')}. استخدم المال الحر إذا رغبت في هذه الفكرة.` };
  }
  const sell = Math.max(1, Math.ceil(weakest.shares / 3));
  const money = sell * weakest.price * (1 - fee);
  const buy = Math.floor(money / (A.close * (1 + fee)));
  return { better: true, sell, buy,
    en: `${A.code} looks clearly better than ${weakest.code}. Partial switch: sell about ${sell} ${weakest.code} (≈ ${egp_(Math.round(sell * weakest.price))} EGP) and buy about ${buy} ${A.code}. ` +
      'Sale money arrives after 2 trading days (T+2) unless you pay for Instant Settlement.',
    ar: `يبدو ${A.code} أفضل بوضوح من ${weakest.code}. تحويل جزئي مقترح: بيع نحو ${sell} سهم من ${weakest.code} (نحو ${egp_(Math.round(sell * weakest.price))} جنيه) وشراء نحو ${buy} سهم من ${A.code}. ` +
      'تصل حصيلة البيع بعد جلستي تداول (T+2) ما لم تدفع مقابل التسوية الفورية.' };
}

/** Stop-loss and target for a stock you own: under the recent low, or a trailing (chandelier) stop once it rises. */
function taHoldLevels_(S, i) {
  const c = S.close[i];
  const atr = S.atr[i] || c * 0.03;
  let base = Math.max(taMin_(S.low, i - 19, i) - 0.5 * atr, c - 3 * atr);
  if (base >= c - 0.5 * atr) base = c - 1.5 * atr;
  const ch = taMax_(S.high, i - 21, i) - 3 * atr;
  const chand = ch < c - 0.5 * atr && ch > base;
  const stop = taR2_(Math.max(0.01, chand ? ch : base));
  const res = taLevelsAt_(S, i).res.filter(x => x >= c + atr)[0];
  return { stop, target: taR2_(res !== undefined ? res : c + 2 * (c - stop)), chand, fromRes: res !== undefined };
}

function taHoldingDecision_(A, h, now, levels, ctx) {
  const S = A.S;
  const i = A.i;
  const c = A.close;
  const avg = h.shares > 0 ? h.cost / h.shares : c;
  const profit = avg > 0 ? c / avg - 1 : 0;
  const ss = A.short.score;
  const ls = A.long.score;
  const word = ctx.live ? 'is trading at' : 'closed at';
  const wordAr = ctx.live ? 'يتداول عند' : 'أغلق عند';
  const third = Math.max(1, Math.ceil(h.shares / 3));
  const half = Math.max(1, Math.ceil(h.shares / 2));
  const d = (action, en, ar, extra) => Object.assign({ action, mood: action.mood, en, ar }, extra || {});
  if (levels.stop && c <= levels.stop) {
    return d(TA_ACTION.EXIT, `The price ${word} ${p2_(c)}, at or below your stop-loss ${p2_(levels.stop)}. The plan says exit to protect your money; re-buy later only if a new setup appears.`,
      `السعر ${wordAr} ${p2_(c)}، عند حد إيقاف الخسارة ${p2_(levels.stop)} أو دونه. تقضي الخطة بالخروج لحماية أموالك، وإعادة الشراء لاحقًا فقط عند ظهور نمط جديد.`, { alert: 'stop', sell: h.shares });
  }
  if (ss < 35 && ls < 35) {
    return d(TA_ACTION.EXIT, `Both grades are weak (short ${A.short.grade}, long ${A.long.grade}): the trend and the momentum are down. Consider selling and using the money in a stronger stock.`,
      `الدرجتان ضعيفتان (قصيرة الأجل ${A.short.grade}، طويلة الأجل ${A.long.grade}): الاتجاه والزخم هابطان. فكّر في البيع واستخدام المال في سهم أقوى.`, { sell: h.shares });
  }
  if (levels.target && c >= levels.target) {
    return d(TA_ACTION.PROFIT, `The price ${word} ${p2_(c)}, at or above the target ${p2_(levels.target)}. Consider selling about a third (${third} shares) and raising the stop-loss for the rest.`,
      `السعر ${wordAr} ${p2_(c)}، عند السعر المستهدف ${p2_(levels.target)} أو أعلى. فكّر في بيع نحو الثلث (${third} سهم) ورفع حد إيقاف الخسارة للباقي.`, { alert: 'target', sell: third });
  }
  if (S.rsi[i] >= 78 && profit > 0.10 && S.sma20[i] !== null && c > S.sma20[i] * 1.1) {
    return d(TA_ACTION.PROFIT, `RSI is ${Math.round(S.rsi[i])} (very stretched) and the price is more than 10% above its 20-day average while you are ${taPct_(profit)} in profit. Consider locking in a third (${third} shares).`,
      `RSI عند ${Math.round(S.rsi[i])} (مرتفع جدًا) والسعر أعلى من متوسطه لعشرين جلسة بأكثر من 10% بينما ربحك ${taPct_(profit)}. فكّر في تثبيت ربح الثلث (${third} سهم).`, { sell: third });
  }
  if (ss < 50 && ls < 50) {
    return d(TA_ACTION.REDUCE, `Both grades are below average (short ${A.short.grade}, long ${A.long.grade}). Consider selling about half (${half} shares) and keeping the stop-loss on the rest.`,
      `الدرجتان أقل من المتوسط (قصيرة الأجل ${A.short.grade}، طويلة الأجل ${A.long.grade}). فكّر في بيع نحو النصف (${half} سهم) مع الإبقاء على حد إيقاف الخسارة للباقي.`, { sell: half });
  }
  if (ls >= 70 && ss >= 65 && S.rsi[i] < 70) {
    const blockers = [];
    if (!(ctx.invest > 0)) blockers.push({ en: 'you have no free money now', ar: 'لا يتوفر لديك مبلغ حر الآن' });
    if (h.weight >= ctx.maxShare) blockers.push({ en: `it is already ${Math.round(h.weight * 100)}% of your stocks (your max is ${Math.round(ctx.maxShare * 100)}%)`, ar: `يمثل بالفعل ${Math.round(h.weight * 100)}% من أسهمك (والحد الأقصى ${Math.round(ctx.maxShare * 100)}%)` });
    else if (h.weight > CAREFUL_SHARE && ls < 80) blockers.push({ en: `it is already ${Math.round(h.weight * 100)}% of your stocks and the long grade is not A`, ar: `يمثل بالفعل ${Math.round(h.weight * 100)}% من أسهمك والدرجة طويلة الأجل ليست A` });
    if (!blockers.length) {
      return d(TA_ACTION.ADD, `Strong on both time frames (short ${A.short.grade}, long ${A.long.grade}) and not stretched (RSI ${Math.round(S.rsi[i])}). Adding is reasonable within your risk rule.`,
        `قوي على المديين (قصير ${A.short.grade}، طويل ${A.long.grade}) وغير مرتفع أكثر من اللازم (RSI ${Math.round(S.rsi[i])}). الزيادة معقولة ضمن قاعدة المخاطرة لديك.`);
    }
    return d(TA_ACTION.HOLD, `Strong (short ${A.short.grade}, long ${A.long.grade}), but no adding because ${blockers.map(b => b.en).join(' and ')}.`,
      `قوي (قصير ${A.short.grade}، طويل ${A.long.grade})، لكن لا يُنصح بالزيادة لأنه ${blockers.map(b => b.ar).join('، و')}.`);
  }
  if (now.chand && now.stop > (levels.stop || 0) && profit > 0.05) {
    return d(TA_ACTION.RAISE, `You are ${taPct_(profit)} in profit and the trend is up. Move your stop-loss up to ${p2_(now.stop)} (trailing stop) to protect the gain.`,
      `أنت في ربح ${taPct_(profit)} والاتجاه صاعد. ارفع حد إيقاف الخسارة إلى ${p2_(now.stop)} (وقف متحرك) لحماية المكسب.`);
  }
  return d(TA_ACTION.HOLD, `No strong reason to act: short ${A.short.grade} (${ss}), long ${A.long.grade} (${ls}). Keep the stop-loss in place.`,
    `لا يوجد سبب قوي للتحرك: قصير الأجل ${A.short.grade} (${ss})، طويل الأجل ${A.long.grade} (${ls}). أبقِ حد إيقاف الخسارة كما هو.`);
}

function taApplyHolding_(h, A, adv, ctx, pool) {
  h.tech = A || null;
  if (!A || !A.enough || A.i < 22) return;
  const now = taHoldLevels_(A.S, A.i);
  const before = taHoldLevels_(A.S, A.i - 1);
  h.levels = { stop: h.ownStop || before.stop, target: h.ownTarget || before.target };
  h.stop = h.ownStop || now.stop;
  h.target = h.ownTarget || now.target;
  h.hold = now;
  h.decision = taHoldingDecision_(A, h, now, h.levels, { invest: adv.invest, maxShare: adv.settings.maxShare, live: ctx.live });
  const best = pool.filter(B => B.liquid !== false).sort((x, y) => y.long.score - x.long.score)[0];
  if (best && best.long.score >= A.long.score + 25 && A.short.score < 50) {
    h.opportunity = { code: best.code,
      en: `Opportunity cost: ${best.code} has a much stronger long-term grade (${best.long.grade}, ${best.long.score}) than ${h.code} (${A.long.grade}, ${A.long.score}).`,
      ar: `تكلفة الفرصة البديلة: ${best.code} أقوى بكثير على المدى الطويل (${best.long.grade}، ${best.long.score}) من ${h.code} (${A.long.grade}، ${A.long.score}).` };
  }
  const word = ctx.live ? 'is trading at' : 'closed at';
  h.alerts = (h.alerts || []).filter(x => x.type === 'move');
  if (A.date === adv.dataDate) {
    if (h.decision.alert === 'stop') h.alerts.push({ type: 'stop', en: `${h.code} ${word} ${p2_(A.close)}, at or below the stop-loss ${p2_(h.levels.stop)}.` });
    if (h.decision.alert === 'target') h.alerts.push({ type: 'target', en: `${h.code} ${word} ${p2_(A.close)}, at or above the target ${p2_(h.levels.target)}.` });
  }
}

/** The rules a stock must pass to be suggested (shared by the daily ideas and "Analyse a stock"). */
const taShortOk_ = (A, mood) => Boolean(A.enough && A.trade && A.show && A.short.score >= (mood.key === 'bad' ? 80 : 50) && A.liquid !== false);
const taLongOk_ = A => Boolean(A.enough && A.long.score >= 70 && A.stage2 && A.close >= 0.75 * A.hi52 && A.rsPct !== null && A.rsPct >= 80 && A.liquid !== false);

/** The whole technical analyst run on top of the Phase 5 advice. */
function techAdvice_(adv, prices, extra) {
  const indexBars = prices[INDEX_CODE] || [];
  const list = Object.keys(adv.analyses).filter(code => code !== INDEX_CODE)
    .map(code => Object.assign(taAnalyse_(prices[code] || []), { code, label: adv.analyses[code].label }));
  const bench = taBench_(indexBars, list);
  taRank_(list);
  const mood = taMood_(list, indexBars);
  const scan = (extra && extra.scan) || { mode: 'final', at: Utilities.formatDate(new Date(), CAIRO, 'HH:mm') };
  const ctx = { bench, mood, live: scan.mode === 'live' };
  list.forEach(A => taFinish_(A, ctx));
  const byCode = {};
  list.forEach(A => (byCode[A.code] = A));
  const held = adv.holdings.map(h => h.code);
  const excluded = code => (typeof isExcludedStock_ === 'function' ? isExcludedStock_(code, adv.marketList) : false);
  const pool = list.filter(A => A.enough && held.indexOf(A.code) === -1 && !excluded(A.code) &&
    daysBetween_(A.date, adv.dataDate) <= IDEA_MAX_AGE_DAYS);
  adv.holdings.forEach(h => taApplyHolding_(h, byCode[h.code], adv, ctx, pool));
  const weakest = adv.holdings.filter(h => h.tech && h.tech.enough).sort((x, y) => x.tech.avgScore - y.tech.avgScore)[0] || null;
  const fee = adv.settings.fee;
  const shortOk = A => taShortOk_(A, mood);
  const short = pool.filter(A => shortOk(A) && A.setup !== 'turnaround')
    .sort((x, y) => (y.confRank - x.confRank) || (y.short.score - x.short.score) || (y.trade.rr2 - x.trade.rr2))
    .slice(0, TA.maxShort)
    .map(A => Object.assign({ A, kind: 'short' }, taSizeTrade_(A, adv, mood), { cmp: taCompare_(A, 'short', weakest, fee) }));
  const turn = pool.filter(A => shortOk(A) && A.setup === 'turnaround')
    .sort((x, y) => (y.turn.hits.length - x.turn.hits.length) || (y.short.score - x.short.score))
    .slice(0, TA.maxTurn)
    .map(A => Object.assign({ A, kind: 'turn' }, taSizeTrade_(A, adv, mood), { cmp: taCompare_(A, 'short', weakest, fee) }));
  const long = pool.filter(taLongOk_)
    .sort((x, y) => (y.long.score - x.long.score) || (y.rsPct - x.rsPct))
    .slice(0, TA.maxLong)
    .map(A => ({ A, kind: 'long', plan: taLongPlan_(A, adv), cmp: taCompare_(A, 'long', weakest, fee) }));
  return { scan, mood, bench, list, byCode, short, turn, long, weakest, dataDate: adv.dataDate };
}

// ---------- Plain-language text blocks (used by the Analysis tab, the email and the app) ----------

const taMark_ = ok => (ok === true ? '✅' : ok === false ? '❌' : '➖');
const taChecklist_ = items => items.map(x => ({ en: `${taMark_(x.ok)} ${x.en}`, ar: `${taMark_(x.ok)} ${x.ar}` }));
const taPctFrom_ = (x, c) => taPct_(x / c - 1);

/** "What happened today" with the real numbers behind the setup. */
function taWhat_(A) {
  const S = A.S;
  const i = A.i;
  const c = A.close;
  const vr = A.vr ? `${A.vr.toFixed(1)}×` : '—';
  switch (A.setup) {
    case 'breakout': {
      const hi = taMax_(S.high, i - 20, i - 1);
      return { en: `Closed at ${p2_(c)}, above the 20-day high of ${p2_(hi)}, on ${vr} the usual volume.`,
        ar: `أغلق عند ${p2_(c)} أعلى قمة 20 جلسة البالغة ${p2_(hi)}، بحجم تداول ${vr} المعتاد.` };
    }
    case 'squeeze':
      return { en: `Bands were at their narrowest; the price closed at ${p2_(c)}, above the upper band ${p2_(S.boll.up[i])}, on ${vr} the usual volume.`,
        ar: `كانت النطاقات في أضيق حالاتها، ثم أغلق السعر عند ${p2_(c)} أعلى النطاق العلوي ${p2_(S.boll.up[i])} بحجم ${vr} المعتاد.` };
    case 'pullback':
      return { en: `Uptrend (above the 50-day average ${p2_(S.sma50[i])}); dipped to the 20-day average ${p2_(S.ema20[i])} and closed back up at ${p2_(c)}; RSI ${Math.round(S.rsi[i])}.`,
        ar: `اتجاه صاعد (أعلى متوسط 50 جلسة ${p2_(S.sma50[i])})؛ تراجع إلى متوسط 20 جلسة ${p2_(S.ema20[i])} ثم أغلق مرتفعًا عند ${p2_(c)}؛ RSI عند ${Math.round(S.rsi[i])}.` };
    case 'bounce':
      return { en: `Near the 20-day low ${p2_(taMin_(S.low, i - 19, i))}; RSI turned up from ${Math.round(S.rsi[i - 3])} to ${Math.round(S.rsi[i])}${A.bull ? ', with a bullish divergence' : ''}.`,
        ar: `قريب من أدنى مستوى في 20 جلسة ${p2_(taMin_(S.low, i - 19, i))}؛ وارتفع RSI من ${Math.round(S.rsi[i - 3])} إلى ${Math.round(S.rsi[i])}${A.bull ? ' مع انفراج إيجابي' : ''}.` };
    case 'macd':
      return { en: `MACD (${S.macd.line[i].toFixed(2)}) crossed above its signal (${S.macd.signal[i].toFixed(2)}); price ${p2_(c)} is above the 20-day average ${p2_(S.ema20[i])}.`,
        ar: `عبر MACD (${S.macd.line[i].toFixed(2)}) فوق خط الإشارة (${S.macd.signal[i].toFixed(2)})؛ والسعر ${p2_(c)} أعلى من متوسط 20 جلسة ${p2_(S.ema20[i])}.` };
    case 'turnaround':
      return { en: `${A.turn.hits.length} of 7 turnaround signs: ${A.turn.hits.map(k => TA_TURN[k].en).join('; ')}.`,
        ar: `${A.turn.hits.length} من 7 علامات تحول: ${A.turn.hits.map(k => TA_TURN[k].ar).join('؛ ')}.` };
    default:
      return { en: '', ar: '' };
  }
}

function taBtText_(bt) {
  if (!bt || !bt.count) {
    return { en: 'Past signals: this setup did not appear on this stock in the last year (no history to judge).',
      ar: 'الإشارات السابقة: لم يظهر هذا النمط على هذا السهم خلال العام الماضي (لا يوجد تاريخ للحكم).' };
  }
  return { en: `Past signals (last year, this stock): ${bt.count} times — ${bt.wins} reached Target 1, ${bt.losses} hit the stop, ${bt.timeouts} ran out of time` +
      `${bt.count >= 3 ? ` (${Math.round(bt.rate * 100)}% wins)` : ' (too few to judge)'}. Information only — a weak past never hides a stock.`,
    ar: `الإشارات السابقة (آخر عام، هذا السهم): ${bt.count} مرات؛ بلغ ${bt.wins} الهدف الأول، وضرب ${bt.losses} حد الإيقاف، وانتهت مدة ${bt.timeouts}` +
      `${bt.count >= 3 ? ` (نسبة النجاح ${Math.round(bt.rate * 100)}%)` : ' (عدد قليل لا يكفي للحكم)'}. للمعلومية فقط؛ الأداء الضعيف السابق لا يُخفي السهم.` };
}

function taPlanText_(p, giveUp) {
  const c = p.entry;
  return {
    en: `Plan: buy near ${p2_(c)}. Stop-loss ${p2_(p.stop)} (${taPctFrom_(p.stop, c)}). Target 1 ${p2_(p.t1)} (${taPctFrom_(p.t1, c)})${p.t1Res ? ', a past resistance' : ''}; ` +
      `Target 2 ${p2_(p.t2)} (${taPctFrom_(p.t2, c)}). Risk/reward ${p.rr1.toFixed(1)} / ${p.rr2.toFixed(1)}.` +
      (giveUp ? ` If neither the stop nor Target 1 is reached by ${niceDate_(giveUp)}, re-check or exit.` : ''),
    ar: `الخطة: الشراء قرب ${p2_(c)}. حد إيقاف الخسارة ${p2_(p.stop)} (${taPctFrom_(p.stop, c)}). الهدف الأول ${p2_(p.t1)} (${taPctFrom_(p.t1, c)})${p.t1Res ? '، وهو مقاومة سابقة' : ''}؛ ` +
      `الهدف الثاني ${p2_(p.t2)} (${taPctFrom_(p.t2, c)}). العائد إلى المخاطرة ${p.rr1.toFixed(1)} / ${p.rr2.toFixed(1)}.` +
      (giveUp ? ` إذا لم يُبلغ حد الإيقاف ولا الهدف الأول حتى ${niceDate_(giveUp)}، أعد التقييم أو اخرج.` : ''),
  };
}

function taSizeText_(size, byCash, half) {
  return { en: `Size by your risk rule${half ? ' (half size)' : ''}: ${size.shares} shares ≈ ${egp_(Math.round(size.cost))} EGP; loss if stopped ≈ ${egp_(Math.round(size.loss))} EGP` +
      `${size.gain !== undefined ? `, gain at Target 1 ≈ ${egp_(Math.round(size.gain))} EGP` : ''}. With your free money now: ${byCash} shares.`,
  ar: `الحجم حسب قاعدة المخاطرة${half ? ' (نصف الحجم)' : ''}: ${size.shares} سهم بنحو ${egp_(Math.round(size.cost))} جنيه؛ الخسارة عند الإيقاف نحو ${egp_(Math.round(size.loss))} جنيه` +
      `${size.gain !== undefined ? `، والربح عند الهدف الأول نحو ${egp_(Math.round(size.gain))} جنيه` : ''}. بالمال الحر المتاح الآن: ${byCash} سهم.` };
}

function taPurBlock_(adv, code) {
  if (typeof purificationText_ !== 'function') return null;
  const p = purificationText_(code, adv.marketList, adv.dividends);
  return p && p.en ? { en: p.en, ar: p.ar, style: 'muted' } : null;
}

function taGradesLine_(A) {
  return { en: `Short-term grade ${A.short.grade} (${A.short.score}/100) · Long-term grade ${A.long.grade} (${A.long.score}/100) · Strength rank ${A.rsPct === null ? '—' : A.rsPct}/100`,
    ar: `الدرجة قصيرة الأجل ${A.short.grade} (${A.short.score}/100) · الدرجة طويلة الأجل ${A.long.grade} (${A.long.score}/100) · ترتيب القوة ${A.rsPct === null ? '—' : A.rsPct}/100` };
}

function taHoldBlocks_(adv, h) {
  const A = h.tech;
  const out = [{ head: true, en: `${h.label}: ${h.decision.action.en}`, ar: `${h.code}: ${h.decision.action.ar}`, style: h.decision.mood || (h.decision.action.mood || '') }];
  out.push({ en: h.decision.en, ar: h.decision.ar, style: '' });
  if (!A || !A.enough) return out;
  out.push(Object.assign({ style: 'muted' }, taGradesLine_(A)));
  out.push({ en: 'Short-term checklist (days to weeks):', ar: 'قائمة الفحص قصيرة الأجل (أيام إلى أسابيع):', style: 'muted' });
  out.push({ items: taChecklist_(A.short.items), style: '' });
  out.push({ en: 'Long-term checklist (months):', ar: 'قائمة الفحص طويلة الأجل (أشهر):', style: 'muted' });
  out.push({ items: taChecklist_(A.long.items), style: '' });
  if (h.hold) {
    const how = h.ownStop ? { en: 'your own stop-loss', ar: 'حدك الشخصي' } : h.hold.chand ?
      { en: 'trailing stop: 3 daily moves (ATR) under the 22-day high — it only moves up', ar: 'وقف متحرك: ثلاثة أضعاف متوسط الحركة اليومية (ATR) أسفل قمة 22 جلسة، ولا يتحرك إلا صعودًا' } :
      { en: 'under the 20-day low, at least 1.5 daily moves (ATR) away', ar: 'أسفل أدنى مستوى في 20 جلسة، وعلى بعد 1.5 ضعف متوسط الحركة اليومية على الأقل' };
    out.push({ en: `Stop-loss ${p2_(h.stop)} (${taPctFrom_(h.stop, A.close)}; ${how.en}). Target ${p2_(h.target)} (${taPctFrom_(h.target, A.close)}${h.hold.fromRes && !h.ownTarget ? ', the next resistance' : ''}).`,
      ar: `حد إيقاف الخسارة ${p2_(h.stop)} (${taPctFrom_(h.stop, A.close)}؛ ${how.ar}). السعر المستهدف ${p2_(h.target)} (${taPctFrom_(h.target, A.close)}${h.hold.fromRes && !h.ownTarget ? '، وهو المقاومة التالية' : ''}).`, style: 'muted' });
  }
  if (A.setup) {
    const w = taWhat_(A);
    out.push({ en: `Today's setup: ${TA_SETUP[A.setup].en} — ${w.en}`, ar: `نمط اليوم: ${TA_SETUP[A.setup].ar} — ${w.ar}`, style: 'good' });
  }
  if (h.opportunity) out.push({ en: h.opportunity.en, ar: h.opportunity.ar, style: 'muted' });
  const pur = taPurBlock_(adv, h.code);
  if (pur) out.push(pur);
  return out;
}

function taIdeaBlocks_(adv, x) {
  const A = x.A;
  const out = [];
  if (x.kind === 'long') {
    out.push({ head: true, en: `📈 ${A.label} — long-term grade ${A.long.grade} (${A.long.score}/100), confidence ${A.longConf}`,
      ar: `📈 ${A.code} — الدرجة طويلة الأجل ${A.long.grade} (${A.long.score}/100)، الثقة ${CONF_AR[A.longConf]}`, style: 'good' });
    out.push({ en: `Why: a healthy uptrend (price above a rising 50-day average${A.S.sma200[A.i] !== null ? ' and 200-day average' : ''}), stronger than ${A.rsPct}% of stocks, ` +
        `${taPct_(A.close / A.hi52 - 1)} from its 1-year high. Strong stocks tend to stay strong for months.`,
      ar: `السبب: اتجاه صاعد سليم (السعر أعلى من متوسط 50 جلسة الصاعد${A.S.sma200[A.i] !== null ? ' ومتوسط 200 جلسة' : ''})، وأقوى من ${A.rsPct}% من الأسهم، ` +
        `وعلى بعد ${taPct_(A.close / A.hi52 - 1)} من أعلى مستوى خلال عام. الأسهم القوية تميل إلى البقاء قوية لأشهر.`, style: '' });
    const p = x.plan;
    out.push(Object.assign({ style: '' }, taPlanText_(p, '')));
    out.push(Object.assign({ style: 'muted' }, taSizeText_(p.size, p.byCash, false)));
    out.push({ en: 'Long-term checklist:', ar: 'قائمة الفحص طويلة الأجل:', style: 'muted' });
    out.push({ items: taChecklist_(A.long.items), style: '' });
  } else {
    const st = TA_SETUP[A.setup];
    const icon = x.kind === 'turn' ? '🔄' : '⚡';
    out.push({ head: true, en: `${icon} ${A.label} — ${st.en}, short-term grade ${A.short.grade} (${A.short.score}/100), confidence ${A.conf}`,
      ar: `${icon} ${A.code} — ${st.ar}، الدرجة قصيرة الأجل ${A.short.grade} (${A.short.score}/100)، الثقة ${CONF_AR[A.conf]}`, style: 'good' });
    const w = taWhat_(A);
    out.push({ en: `What happened: ${w.en}`, ar: `ما حدث: ${w.ar}`, style: '' });
    out.push({ en: `What it means: ${st.how}`, ar: `المعنى: ${st.howAr}`, style: 'muted' });
    out.push(Object.assign({ style: '' }, taPlanText_(A.trade, addDaysKey_(A.date, TA.holdDays))));
    out.push(Object.assign({ style: 'muted' }, taSizeText_(x.size, x.byCash, x.kind === 'turn')));
    out.push(Object.assign({ style: 'muted' }, taBtText_(A.bt)));
    out.push({ en: `Confidence ${A.conf} because: ${A.confWhy.map(r => r.en).join('; ')}.`, ar: `الثقة ${CONF_AR[A.conf]} لأن: ${A.confWhy.map(r => r.ar).join('؛ ')}.`, style: 'muted' });
    out.push({ en: 'Short-term checklist:', ar: 'قائمة الفحص قصيرة الأجل:', style: 'muted' });
    out.push({ items: taChecklist_(A.short.items), style: '' });
  }
  if (A.value !== null) out.push({ en: `Liquidity: about ${egp_(Math.round(A.value))} EGP traded per day.`, ar: `السيولة: نحو ${egp_(Math.round(A.value))} جنيه تداول يوميًا.`, style: 'muted' });
  out.push({ en: x.cmp.en, ar: x.cmp.ar, style: x.cmp.better ? 'good' : 'muted' });
  const pur = taPurBlock_(adv, A.code);
  if (pur) out.push(pur);
  return out;
}

/** Blocks for one part of the report: 'market', 'hold' (with code), 'short', 'turn', 'long' or 'how'. */
function techBlocks_(adv, part, code) {
  const T = adv.tech;
  if (!T) return [];
  if (part === 'market') {
    const s = T.scan;
    const when = s.mode === 'live' ? `PROVISIONAL live scan at ${s.at} (prices ~15 min delayed; final after 18:00)` :
      s.mode === 'close' ? `Scan after the close at ${s.at}` : `Final analysis at ${s.at}`;
    const whenAr = s.mode === 'live' ? `مسح مؤقت أثناء الجلسة في ${s.at} (الأسعار متأخرة نحو 15 دقيقة؛ النهائي بعد 18:00)` :
      s.mode === 'close' ? `مسح بعد الإغلاق في ${s.at}` : `التحليل النهائي في ${s.at}`;
    const scanned = T.list.filter(A => A.enough).length;
    return [
      { en: T.mood.en, ar: T.mood.ar, style: T.mood.key === 'good' ? 'good' : T.mood.key === 'bad' ? 'bad' : '' },
      { en: `🔍 ${when}. ${scanned} stocks analysed; ${T.short.length} short-term idea(s), ${T.long.length} long-term idea(s), ${T.turn.length} turnaround(s).`,
        ar: `🔍 ${whenAr}. حُلِّل ${scanned} سهمًا؛ ${T.short.length} فكرة قصيرة الأجل، و${T.long.length} فكرة طويلة الأجل، و${T.turn.length} تحول محتمل.`, style: 'muted' },
    ];
  }
  if (part === 'hold') {
    const h = adv.holdings.filter(x => x.code === code)[0];
    return h ? taHoldBlocks_(adv, h) : [];
  }
  if (part === 'how') {
    return [{ items: [
      { en: 'Every stock gets two grades from checklists of standard indicators: short-term (days–weeks) and long-term (months). A = 80+, B = 65+, C = 50+, D = 35+, F = below 35.',
        ar: 'يحصل كل سهم على درجتين من قوائم فحص لمؤشرات معروفة: قصيرة الأجل (أيام إلى أسابيع) وطويلة الأجل (أشهر). A = 80+، B = 65+، C = 50+، D = 35+، F = أقل من 35.' },
      { en: 'A short-term idea needs a setup firing today (breakout, squeeze, pullback, bounce, MACD cross or turnaround), a stop-loss at most 10% away, and grade C or better (A in a bad market).',
        ar: 'تحتاج الفكرة قصيرة الأجل إلى نمط يظهر اليوم (اختراق، انضغاط، تصحيح، ارتداد، تقاطع MACD أو تحول)، وحد إيقاف خسارة لا يبعد أكثر من 10%، ودرجة C أو أفضل (A في السوق السيئ).' },
      { en: 'A long-term idea needs grade B+ (70+), a healthy uptrend, a price within 25% of its 1-year high, and a strength rank in the top 20%.',
        ar: 'تحتاج الفكرة طويلة الأجل إلى درجة 70+، واتجاه صاعد سليم، وسعر في حدود 25% من أعلى مستوى خلال عام، وترتيب قوة ضمن أعلى 20%.' },
      { en: 'Stocks trading less than about 1,000,000 EGP a day are not suggested (hard to sell). Stocks whose prices stopped updating for over 7 days are not suggested either.',
        ar: 'لا تُقترح الأسهم التي يقل تداولها عن نحو مليون جنيه يوميًا (يصعب بيعها)، ولا الأسهم التي توقفت أسعارها عن التحديث لأكثر من 7 أيام.' },
    ], style: 'muted' }];
  }
  const map = { short: T.short, turn: T.turn, long: T.long };
  const list = map[part] || [];
  if (!list.length) {
    const none = {
      short: { en: 'No short-term setup passed all the checks today. That is normal — not trading is also a decision.', ar: 'لم يجتز أي نمط قصير الأجل جميع الفحوص اليوم، وهذا طبيعي؛ فعدم التداول قرار أيضًا.' },
      turn: { en: 'No turnaround candidate today.', ar: 'لا يوجد سهم مرشح للتحول اليوم.' },
      long: { en: 'No stock passed all the long-term checks today.', ar: 'لم يجتز أي سهم جميع فحوص المدى الطويل اليوم.' },
    }[part];
    return [{ en: none.en, ar: none.ar, style: 'muted' }];
  }
  return list.reduce((all, x) => all.concat(taIdeaBlocks_(adv, x)), []);
}

const TA_GLOSSARY = [
  ['Grades (A–F) — the share of checklist items that pass, weighted by importance. ✅ pass, ❌ fail, ➖ neutral (counts half).', 'الدرجات (A–F): نسبة بنود قائمة الفحص التي تنجح، موزونة حسب الأهمية. ✅ نجاح، ❌ فشل، ➖ محايد (يُحسب نصفه).'],
  ['EMA20 — a 20-day average that reacts faster to recent prices. Price above it = short-term strength.', 'EMA20: متوسط 20 جلسة يتفاعل أسرع مع الأسعار الأخيرة. وجود السعر فوقه يدل على قوة قصيرة الأجل.'],
  ['MACD — the gap between a fast and a slow average. Above its signal line = momentum up; the bars (histogram) show if momentum is growing.', 'MACD: الفرق بين متوسط سريع وآخر بطيء. فوق خط الإشارة = زخم صاعد، والأعمدة توضح هل الزخم يتزايد.'],
  ['Stochastic (0–100) — where today\'s close sits in the last 14 days\' range. Turning up below 80 = room to rise.', 'الاستوكاستك (0–100): موقع إغلاق اليوم داخل نطاق آخر 14 جلسة. الاتجاه صعودًا تحت 80 = مجال للارتفاع.'],
  ['ADX — trend strength. Below 20 = no real trend; above 20 the +DI/−DI lines show if the trend is up or down.', 'ADX: قوة الاتجاه. أقل من 20 = لا يوجد اتجاه حقيقي، وفوق 20 يوضح خطا +DI و−DI هل الاتجاه صاعد أم هابط.'],
  ['Bollinger Bands — a channel around the 20-day average. Very narrow = quiet (a squeeze), often before a big move.', 'نطاقات بولينجر: قناة حول متوسط 20 جلسة. الضيق الشديد = هدوء (انضغاط)، وغالبًا يسبق حركة كبيرة.'],
  ['OBV (On-Balance Volume) — adds volume on up days and subtracts it on down days. Rising = buyers accumulating.', 'OBV: يضيف حجم التداول في أيام الصعود ويطرحه في أيام الهبوط. ارتفاعه = تجميع من المشترين.'],
  ['CMF (Chaikin Money Flow) — above 0 means most volume happened near the day\'s highs (money flowing in).', 'CMF (تدفق أموال تشايكن): فوق الصفر يعني أن معظم التداول تم قرب أعلى أسعار اليوم (أموال تدخل).'],
  ['Support / resistance — past turning points (swing lows / highs). Prices often pause or turn there.', 'الدعم والمقاومة: نقاط تحول سابقة (قيعان وقمم). غالبًا ما يتوقف السعر أو ينعكس عندها.'],
  ['Strength rank (0–100) — how the stock\'s 1/3/6-month performance compares with all scanned stocks. 80 = stronger than 80% of them.', 'ترتيب القوة (0–100): مقارنة أداء السهم خلال 1 و3 و6 أشهر بكل الأسهم الممسوحة. 80 = أقوى من 80% منها.'],
  ['Market mood — good, mixed or bad, from the EGX30 trend and the share of stocks above their 50-day average. In a bad mood, ideas are stricter and smaller.', 'مزاج السوق: جيد أو متباين أو سيئ، حسب اتجاه EGX30 ونسبة الأسهم فوق متوسط 50 جلسة. في المزاج السيئ تكون الأفكار أكثر صرامة وأصغر حجمًا.'],
  ['Target 1 / Target 2 — the first is often the next resistance (sell part there), the second is a stretch goal for the rest.', 'الهدف الأول والثاني: الأول غالبًا المقاومة التالية (بيع جزء عندها)، والثاني هدف أبعد للباقي.'],
  ['Trailing stop — a stop-loss that moves up as the price rises (3 daily moves under the recent high) and never moves down.', 'الوقف المتحرك: حد إيقاف خسارة يرتفع مع ارتفاع السعر (ثلاثة أضعاف الحركة اليومية تحت القمة الأخيرة) ولا ينخفض أبدًا.'],
  ['Past signals — how the same setup worked on the same stock in the last year. Information only.', 'الإشارات السابقة: كيف نجح النمط نفسه على السهم نفسه خلال العام الماضي. للمعلومية فقط.'],
  ['Liquidity — money traded per day. Thin stocks can be hard to sell at a fair price.', 'السيولة: قيمة التداول اليومية. الأسهم ضعيفة السيولة قد يصعب بيعها بسعر عادل.'],
  ['Divergence — price and RSI disagree. Lower price low with higher RSI low = sellers tiring (bullish).', 'الانفراج: اختلاف السعر عن RSI. قاع سعري أدنى مع قاع أعلى في RSI = البائعون يتعبون (إيجابي).'],
];

// ---------- Scanner tab ----------

function taDetails_(adv, A, kind, h, idea) {
  const S = A.S;
  const from = Math.max(0, A.i - TA.chartBars + 1);
  const cut = arr => arr.slice(from, A.i + 1).map(taR2_);
  const indicators = [
    ['RSI (14)', taR2_(S.rsi[A.i]), 'Above 70 stretched, below 30 oversold, 50–70 healthy'],
    ['MACD / signal', S.macd.line[A.i] === null ? '—' : `${S.macd.line[A.i].toFixed(2)} / ${S.macd.signal[A.i] === null ? '—' : S.macd.signal[A.i].toFixed(2)}`, 'Line above signal = momentum up'],
    ['ADX (+DI / −DI)', S.adx.adx[A.i] === null ? '—' : `${Math.round(S.adx.adx[A.i])} (${Math.round(S.adx.pdi[A.i])} / ${Math.round(S.adx.mdi[A.i])})`, 'Above 20 = a real trend; +DI above −DI = up'],
    ['Stochastic %K / %D', S.stoch.k[A.i] === null ? '—' : `${Math.round(S.stoch.k[A.i])} / ${Math.round(S.stoch.d[A.i])}`, 'Turning up below 80 = room to rise'],
    ['ATR (usual daily move)', taR2_(S.atr[A.i]), 'Used to place the stop-loss away from normal noise'],
    ['20 / 50 / 200-day averages', `${p2_(S.sma20[A.i])} / ${p2_(S.sma50[A.i])} / ${p2_(S.sma200[A.i])}`, 'Price above them = strength'],
    ['Bollinger width', S.boll.width[A.i] === null ? '—' : (S.boll.width[A.i] * 100).toFixed(1) + '%', 'Very narrow = quiet, often before a big move'],
    ['Money flow (CMF)', S.cmf[A.i] === null ? '—' : S.cmf[A.i].toFixed(2), 'Above 0 = money flowing in'],
    ['Volume today vs usual', A.vr ? A.vr.toFixed(1) + '×' : '—', 'Big moves on high volume are more reliable'],
    ['1-year high / low', `${p2_(A.hi52)} / ${p2_(A.lo52)}`, 'Strong stocks trade near their highs'],
  ];
  const d = {
    code: A.code, name: A.label.indexOf(NAME_SEP) > -1 ? A.label.split(NAME_SEP).slice(1).join(NAME_SEP) : '', date: A.date, close: taR2_(A.close), dayPct: A.dayPct, mood: adv.tech.mood.en, kind,
    chart: { dates: S.dates.slice(from, A.i + 1), close: cut(S.close), sma20: cut(S.sma20), sma50: cut(S.sma50) },
    short: { score: A.short.score, grade: A.short.grade, items: A.short.items.map(x => ({ ok: x.ok, en: x.en })) },
    long: { score: A.long.score, grade: A.long.grade, items: A.long.items.map(x => ({ ok: x.ok, en: x.en })) },
    rank: A.rsPct, value: A.value === null ? null : Math.round(A.value),
    levels: { res: A.levels.res.slice(0, 3).map(taR2_), sup: A.levels.sup.slice(0, 3).map(taR2_) },
    ceilings: (A.ceilings || []).slice(0, 4).map(x => ({ price: taR2_(x.price), what: x.what })),
    floors: (A.floors || []).slice(0, 4).map(x => ({ price: taR2_(x.price), what: x.what })),
    outlook: taOutlook_(A),
    indicators, ret: A.ret,
  };
  if (A.setup) d.setup = { name: TA_SETUP[A.setup].en, how: TA_SETUP[A.setup].how, what: taWhat_(A).en };
  if (A.turn && A.turn.hits.length) d.turn = A.turn.hits.map(k => TA_TURN[k].en);
  if (A.trade) d.bt = taBtText_(A.bt).en;
  if (idea && idea.kind !== 'long') {
    const t = A.trade;
    d.plan = { kind: idea.kind, entry: t.entry, stop: t.stop, t1: t.t1, t2: t.t2, rr1: taR2_(t.rr1), rr2: taR2_(t.rr2), conf: A.conf,
      confWhy: A.confWhy.map(r => r.en), giveUp: addDaysKey_(A.date, TA.holdDays), size: idea.size, byCash: idea.byCash, compare: idea.cmp.en };
  } else if (idea) {
    const p = idea.plan;
    d.plan = { kind: 'long', entry: p.entry, stop: p.stop, t1: p.t1, t2: p.t2, rr1: taR2_(p.rr1), rr2: taR2_(p.rr2), conf: A.longConf,
      confWhy: [], size: p.size, byCash: p.byCash, compare: idea.cmp.en };
  }
  if (h) {
    d.action = { name: h.decision.action.en, text: h.decision.en, mood: h.decision.mood || '' };
    d.plan = { kind: 'mine', stop: h.stop, t1: h.target, trailing: !!(h.hold && h.hold.chand), opportunity: h.opportunity ? h.opportunity.en : '' };
  }
  if (typeof purificationText_ === 'function') {
    const p = purificationText_(A.code, adv.marketList, adv.dividends);
    d.purification = p ? p.en : '';
  }
  return d;
}

function writeScannerTab_(ss, adv) {
  const T = adv.tech;
  let sheet = ss.getSheetByName(TA.tab);
  if (!sheet) sheet = ss.insertSheet(TA.tab);
  const rows = [];
  const seen = {};
  const name = A => (A.label.indexOf(NAME_SEP) > -1 ? A.label.split(NAME_SEP).slice(1).join(NAME_SEP) : '');
  const index = code => (adv.marketList[code] && adv.marketList[code].index) || '';
  const pur = code => {
    if (typeof purificationText_ !== 'function') return '';
    const p = purificationText_(code, adv.marketList, adv.dividends);
    return p ? p.short || '' : '';
  };
  const add = (A, tag, cells, h, idea) => {
    if (!A || seen[A.code]) return;
    seen[A.code] = true;
    if (!A.enough) {
      rows.push([A.code, name(A), index(A.code), tag, A.close || '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', pur(A.code),
        `Needs about 3 months of prices (has ${A.bars} days)`, A.date || '', '']);
      return;
    }
    const c = cells || {};
    rows.push([A.code, name(A), index(A.code), tag, taR2_(A.close), A.dayPct, A.short.grade, A.short.score, A.long.grade, A.long.score,
      A.rsPct === null ? '' : A.rsPct, A.setup ? TA_SETUP[A.setup].en : '', c.entry || '', c.stop || '', c.t1 || '', c.t2 || '',
      c.rr ? taR2_(c.rr) : '', c.conf || '', A.value === null ? '' : Math.round(A.value), pur(A.code), c.why || '', A.date,
      JSON.stringify(taDetails_(adv, A, tag, h, idea))]);
  };
  adv.holdings.forEach(h => {
    const A = T.byCode[h.code];
    if (A) add(A, 'Mine', { stop: h.stop, t1: h.target, why: `${h.decision.action.en}: ${h.decision.en}` }, h, null);
  });
  T.short.concat(T.turn).forEach(x => add(x.A, x.kind === 'turn' ? 'Turnaround' : 'Short idea',
    { entry: x.A.trade.entry, stop: x.A.trade.stop, t1: x.A.trade.t1, t2: x.A.trade.t2, rr: x.A.trade.rr2, conf: x.A.conf, why: taWhat_(x.A).en }, null, x));
  T.long.forEach(x => add(x.A, 'Long idea', { entry: x.plan.entry, stop: x.plan.stop, t1: x.plan.t1, t2: x.plan.t2, rr: x.plan.rr2, conf: x.A.longConf,
    why: `Uptrend, stronger than ${x.A.rsPct}% of stocks, ${taPct_(x.A.close / x.A.hi52 - 1)} from the 1-year high` }, null, x));
  T.list.filter(A => A.enough).sort((x, y) => y.avgScore - x.avgScore).forEach(A => {
    const pass = A.short.items.filter(x => x.ok === true).length;
    add(A, '', A.trade ? { entry: A.trade.entry, stop: A.trade.stop, t1: A.trade.t1, t2: A.trade.t2, rr: A.trade.rr2, conf: A.conf,
      why: `${taWhat_(A).en} (not suggested: ${A.liquid === false ? 'low liquidity' : !A.show ? 'low confidence' : 'grade too low or list full'})` } :
      { why: `${pass} of ${A.short.items.length} short-term checks pass` });
  });
  T.list.filter(A => !A.enough).forEach(A => add(A, ''));

  sheet.clear();
  const s = T.scan;
  const when = s.mode === 'live' ? `PROVISIONAL live scan at ${s.at} (Yahoo, ~15 min delayed)` : s.mode === 'close' ? `Scan after the close at ${s.at}` : `Final analysis at ${s.at}`;
  sheet.getRange(1, 1).setValue('🔍 TECHNICAL ANALYST — every stock graded A (best) to F (worst)').setFontSize(14).setFontWeight('bold');
  sheet.getRange(2, 1).setValue(`${when} · prices of ${niceDate_(adv.dataDate)} · ${T.mood.en}`);
  sheet.getRange(3, 1).setValue('How to read: Short grade = days to weeks (momentum); Long grade = months (trend). Strength rank 80 = stronger than 80% of stocks. ' +
    'Mine = your stocks (stop-loss and target are for you). The app shows each stock\'s chart and full checklist.');
  sheet.getRange(4, 1).setValue(DISCLAIMER.en).setFontColor('#666666').setFontStyle('italic');
  sheet.getRange(TA.headRow, 1, 1, TA.cols).setValues([TA_HEADERS]).setFontWeight('bold').setBackground(HEADING_COLOR).setFontColor('#ffffff').setWrap(true);
  if (rows.length) {
    sheet.getRange(TA.firstRow, 1, rows.length, TA.cols).setValues(rows);
    const n = rows.length;
    sheet.getRange(TA.firstRow, 5, n, 1).setNumberFormat('0.00');
    sheet.getRange(TA.firstRow, 6, n, 1).setNumberFormat('+0.0%;-0.0%;0.0%');
    sheet.getRange(TA.firstRow, 13, n, 4).setNumberFormat('0.00');
    sheet.getRange(TA.firstRow, 17, n, 1).setNumberFormat('0.0');
    sheet.getRange(TA.firstRow, 19, n, 1).setNumberFormat('#,##0');
    const color = g => ({ A: '#b7e1cd', B: '#d9ead3', C: '#fff2cc', D: '#f4cccc', F: '#ea9999' })[g] || null;
    sheet.getRange(TA.firstRow, 7, n, 1).setBackgrounds(rows.map(r => [color(r[6])]));
    sheet.getRange(TA.firstRow, 9, n, 1).setBackgrounds(rows.map(r => [color(r[8])]));
    sheet.getRange(TA.firstRow, 4, n, 1).setFontWeight('bold');
  }
  sheet.setFrozenRows(TA.headRow);
  sheet.hideColumns(TA.cols);
  PropertiesService.getScriptProperties().setProperty(TA.prop, JSON.stringify({
    day: adv.todayKey, at: s.at, mode: s.mode, mood: { key: T.mood.key, en: T.mood.en }, date: adv.dataDate,
    got: s.got || null, asked: s.asked || null }));
}

/** The Scanner tab as data for the app (without the big details column). */
function techReadScanner_(ss) {
  const sheet = ss.getSheetByName(TA.tab);
  const raw = PropertiesService.getScriptProperties().getProperty(TA.prop);
  const last = raw ? JSON.parse(raw) : null;
  if (!sheet || sheet.getLastRow() < TA.firstRow) return { rows: [], last };
  const values = sheet.getRange(TA.firstRow, 1, sheet.getLastRow() - TA.firstRow + 1, TA.cols - 1).getValues();
  const num = v => (v === '' || v === null ? null : Number(v));
  const rows = values.filter(r => r[0]).map(r => ({
    code: String(r[0]), name: String(r[1]), index: String(r[2]), tag: String(r[3]), price: num(r[4]), dayPct: num(r[5]),
    sg: String(r[6]), ss: num(r[7]), lg: String(r[8]), ls: num(r[9]), rank: num(r[10]), setup: String(r[11]),
    entry: num(r[12]), stop: num(r[13]), t1: num(r[14]), t2: num(r[15]), rr: num(r[16]), conf: String(r[17]), value: num(r[18]),
    pur: String(r[19]), why: String(r[20]), date: r[21] instanceof Date ? Utilities.formatDate(r[21], CAIRO, 'yyyy-MM-dd') : String(r[21]),
  }));
  return { rows, last };
}

/** One stock's full details (chart, checklists, plan) from the Scanner tab. */
function techDetail_(ss, code) {
  const sheet = ss.getSheetByName(TA.tab);
  if (!sheet || sheet.getLastRow() < TA.firstRow) return null;
  const n = sheet.getLastRow() - TA.firstRow + 1;
  const codes = sheet.getRange(TA.firstRow, 1, n, 1).getValues();
  for (let k = 0; k < n; k++) {
    if (String(codes[k][0]).toUpperCase() === String(code).toUpperCase()) {
      const raw = sheet.getRange(TA.firstRow + k, TA.cols).getValue();
      return raw ? JSON.parse(raw) : null;
    }
  }
  return null;
}

/** Technical score 0–100 (average of the short and long grades) for the withdrawal helper. */
function techScores_(prices, codes) {
  const scores = {};
  try {
    const rows = techReadScanner_(openFinance_()).rows;
    rows.forEach(r => { if (codes.indexOf(r.code) > -1 && r.ss !== null && r.ls !== null) scores[r.code] = Math.round((r.ss + r.ls) / 2); });
  } catch (e) {
    console.log('techScores_: ' + e);
  }
  const missing = codes.filter(code => scores[code] === undefined);
  if (missing.length) {
    const list = missing.map(code => Object.assign(taAnalyse_(prices[code] || []), { code }));
    const ctx = { bench: taBench_(prices[INDEX_CODE] || [], list), mood: taMood_(list, prices[INDEX_CODE] || []), live: false };
    taRank_(list);
    list.forEach(A => { taFinish_(A, ctx); if (A.enough) scores[A.code] = A.avgScore; });
  }
  return scores;
}

// ---------- Scans (free Yahoo data during the day) ----------

function taMergeBars_(old, fresh) {
  const map = {};
  (old || []).forEach(b => (map[b.date] = b));
  (fresh || []).forEach(b => (map[b.date] = b));
  return Object.keys(map).sort().map(k => map[k]);
}

/** The last 5 days of every code from Yahoo, in batches (no daily limit, unofficial). */
function taYahooRecent_(codes) {
  return yahooRecentBars_(codes.map(code => ({ code, symbol: code + '.CA' })).concat([{ code: INDEX_CODE, symbol: '^CASE30' }]), '5d');
}

const taCairoMinutes_ = () => {
  const t = Utilities.formatDate(new Date(), CAIRO, 'HH:mm').split(':').map(Number);
  return t[0] * 60 + t[1];
};

/** Scan now: fresh Yahoo prices on top of the Prices tab history, then the full analysis. Nothing is saved to Prices. */
function techScanNow_(ss, mode) {
  const prices = readPrices_(ss);
  const codes = readStocks_(ss).map(s => s.code);
  (typeof marketCodesForPrices_ === 'function' ? marketCodesForPrices_(ss) : []).forEach(c => { if (codes.indexOf(c) === -1) codes.push(c); });
  const fresh = taYahooRecent_(codes);
  const today = dayKey_(new Date());
  const share = Math.min(1, Math.max(0.1, (taCairoMinutes_() - TA.delay - TA.open) / (TA.close - TA.open)));
  Object.keys(fresh).forEach(code => {
    let bars = fresh[code];
    if (mode === 'live') bars = bars.map(b => (b.date === today && b.volume ? Object.assign({}, b, { volume: Math.round(b.volume / share) }) : b));
    prices[code] = code === INDEX_CODE && (prices[code] || []).length > 1 ?
      taMergeBars_(prices[code], bars.filter(b => b.date === today)) : taMergeBars_(prices[code], bars);
  });
  const at = Utilities.formatDate(new Date(), CAIRO, 'HH:mm');
  return runAnalysis_(ss, { alerts: mode === 'close', prices, scan: { mode, at, got: Object.keys(fresh).length, asked: codes.length + 1 } });
}

/** Time trigger (12:30 and 15:00 Cairo): scans on trading days only. */
function techScan() {
  const ss = openFinance_();
  if (!isTradingDay_(dayKey_(new Date()), readHolidays_(ss))) return;
  const mode = taCairoMinutes_() < TA.liveUntil ? 'live' : 'close';
  withLock_(() => techScanNow_(ss, mode));
}

/** Fresh Yahoo prices on trading days 10:15–18:00, otherwise the saved prices. Returns the advice. */
function techScanAuto_(ss) {
  const m = taCairoMinutes_();
  const trading = isTradingDay_(dayKey_(new Date()), readHolidays_(ss));
  if (trading && m >= TA.open + TA.delay && m < 18 * 60) return withLock_(() => techScanNow_(ss, m < TA.liveUntil ? 'live' : 'close'));
  return withLock_(() => runAnalysis_(ss, { alerts: false }));
}

/** Menu / editor: scan now. */
function scanStocksNow() {
  const advice = techScanAuto_(openFinance_());
  const T = advice && advice.tech;
  const text = T ? `Scan done: ${T.list.filter(A => A.enough).length} stocks graded; ${T.short.length} short-term, ${T.long.length} long-term and ${T.turn.length} turnaround idea(s). See the Scanner tab.` :
    'Scan finished, but the technical analyst did not run — check View → Executions.';
  notify_('Technical analyst', text);
  return text;
}

function setupPhase10() {
  const ss = openFinance_();
  let sheet = ss.getSheetByName(TA.tab);
  if (!sheet) sheet = ss.insertSheet(TA.tab);
  sheet.setFrozenRows(TA.headRow);
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === TA.trigger).forEach(t => ScriptApp.deleteTrigger(t));
  TA.scans.forEach(([h, m]) => ScriptApp.newTrigger(TA.trigger).timeBased().everyDays(1).atHour(h).nearMinute(m).inTimezone(CAIRO).create());
  const failed = testTechMath(true);
  runAnalysis_(ss, { alerts: false });
  const msg = `Phase 10 is ready. Self-test: ${failed} failure(s). Scans run at 12:30 and 15:00 Cairo on trading days; ` +
    'the final analysis runs after the 18:00 price update. Open the Scanner tab to see every stock\'s grades.';
  notify_('Technical analyst ready', msg);
  return msg;
}

// ---------- Analyse any stock ("🔎 Analyse a stock" in the app) ----------

const TA_VERDICT = {
  MINE: { title: '💼 Your stock', mood: '' },
  BUY_SHORT: { title: '⚡ Buy for a short trade (days to 4 weeks)', mood: 'good' },
  BUY_TURN: { title: '🔄 Early turnaround — small buy only (half size)', mood: 'good' },
  BUY_LONG: { title: '🌱 Buy for the long term (months)', mood: 'good' },
  WATCH: { title: '👀 Watch — wait for a better entry', mood: '' },
  WAIT: { title: '⏸️ No clear signal — wait', mood: '' },
  AVOID: { title: '⛔ Avoid for now', mood: 'bad' },
  THIN: { title: '⛔ Avoid — too little trading', mood: 'bad' },
  EXCLUDED: { title: '🚫 Not suggested — excluded by your filter', mood: 'muted' },
  STALE: { title: '⚠️ Prices are old — no buy advice', mood: 'muted' },
  NODATA: { title: 'Not enough price history', mood: 'muted' },
};

/**
 * "What should I do?" for a stock you do not own, with the same rules as the daily ideas.
 *   f = { mood, excluded, stale }
 */
function taVerdict_(A, f) {
  const v = (key, text) => ({ key, title: TA_VERDICT[key].title, mood: TA_VERDICT[key].mood, text });
  if (!A.enough) return v('NODATA', `The analyst needs about 3 months of daily prices; only ${A.bars} day(s) were found.`);
  if (f.excluded) {
    return v('EXCLUDED', 'Your filter leaves this stock out of all suggestions (a conventional bank, Eastern Company, or "Include? = No" on the Market tab). ' +
      'The grades below are for information only.');
  }
  if (f.stale) {
    return v('STALE', `The newest price is from ${A.date}, more than ${IDEA_MAX_AGE_DAYS} days older than the market's newest prices — ` +
      'the stock may be suspended or rarely traded. No buy advice on old prices.');
  }
  if (taShortOk_(A, f.mood)) {
    return v(A.setup === 'turnaround' ? 'BUY_TURN' : 'BUY_SHORT', `${TA_SETUP[A.setup].en} today: ${taWhat_(A).en} ` +
      `Short-term grade ${A.short.grade} (${A.short.score}/100), confidence ${A.conf}. Plan: buy near ${p2_(A.trade.entry)}, ` +
      `sell if it closes below ${p2_(A.trade.stop)}, take profit at ${p2_(A.trade.t1)}.`);
  }
  if (taLongOk_(A)) {
    return v('BUY_LONG', `A healthy uptrend: long-term grade ${A.long.grade} (${A.long.score}/100), stronger than ${A.rsPct}% of stocks, ` +
      `${taPct_(A.close / A.hi52 - 1)} from its 1-year high. Buy in parts and keep the stop-loss in the plan below.`);
  }
  if (A.liquid === false) {
    return v('THIN', `Only about ${egp_(Math.round(A.value))} EGP is traded per day (a suggestion needs about ${egp_(TA.minValue)}). ` +
      'Thin stocks can be hard to sell at a fair price.');
  }
  const S = A.S;
  const i = A.i;
  if (A.short.score >= 65 || A.long.score >= 65) {
    const hi = taMax_(S.high, i - 19, i);
    const dip = S.ema20[i] !== null && S.ema20[i] < A.close ? S.ema20[i] : (A.levels.sup[0] || null);
    const why = A.trade && !A.show ? ' (a setup appeared, but its confidence is low)' :
      A.trade && f.mood.key === 'bad' ? ' (the market mood is bad, so a short trade needs grade A)' : '';
    const good = A.long.score >= 65 && A.short.score >= 65 ? `Both grades are good (short ${A.short.grade} ${A.short.score}/100, long ${A.long.grade} ${A.long.score}/100)` :
      A.long.score >= 65 ? `Long-term ${A.long.grade} (${A.long.score}/100) is good, but short-term is weak (${A.short.grade} ${A.short.score}/100)` :
        `Short-term ${A.short.grade} (${A.short.score}/100) is good, but long-term is weak (${A.long.grade} ${A.long.score}/100)`;
    return v('WATCH', `${good}, and there is no safe entry today${why}. ` +
      `Wait for a close above ${p2_(hi)} (the 20-day high = a breakout)${dip ? ` or a dip to about ${p2_(dip)} that closes back up` : ''}, then analyse it again.`);
  }
  if (A.short.score < 50 && A.long.score < 50) {
    return v('AVOID', `Trend and momentum are weak (short ${A.short.grade} ${A.short.score}/100, long ${A.long.grade} ${A.long.score}/100). ` +
      'Buying a falling stock is a common mistake. Re-check when a turnaround or breakout signal appears.');
  }
  return v('WAIT', `Mixed picture (short ${A.short.grade} ${A.short.score}/100, long ${A.long.grade} ${A.long.score}/100) and no entry signal today. ` +
    'Better-graded stocks are in the Scanner.');
}

/** Verdict for a stock opened from the Scanner (your stock or one of today's ideas). */
function taVerdictFromDetail_(d) {
  if (d.action) return { key: 'MINE', title: '💼 ' + d.action.name, mood: d.action.mood || '', text: d.action.text };
  const key = { 'Short idea': 'BUY_SHORT', Turnaround: 'BUY_TURN', 'Long idea': 'BUY_LONG' }[d.kind];
  return key ? { key, title: TA_VERDICT[key].title, mood: 'good', text: 'It passed every check on the latest scan — follow the plan below.' } : null;
}

/** { CODE: name } from the Market list and your Stocks tab. */
function taStockNames_(ss) {
  const names = {};
  const list = typeof marketInfo_ === 'function' ? marketInfo_(ss) : {};
  Object.keys(list).forEach(code => (names[code] = list[code].en || ''));
  readStocks_(ss).forEach(s => { if (!names[s.code]) names[s.code] = s.en || ''; });
  return names;
}

/** What you typed → a code: an exact code first, then names that contain every word. */
function taFindStock_(query, names) {
  const q = String(query || '').trim().toUpperCase().replace(/\.(CA|EGX)$/, '').split(NAME_SEP)[0].trim();
  if (!q) return { matches: [] };
  if (names[q] !== undefined) return { code: q, matches: [] };
  const words = q.split(/\s+/).filter(Boolean);
  const matches = Object.keys(names).filter(code => {
    const text = (code + ' ' + names[code]).toUpperCase();
    return words.every(w => text.indexOf(w) > -1);
  }).sort();
  if (matches.length === 1) return { code: matches[0], matches: [] };
  if (!matches.length && /^[A-Z0-9]{3,6}$/.test(q)) return { code: q, matches: [], unknown: true };
  return { matches: matches.slice(0, 8).map(code => ({ code, name: names[code] })) };
}

/**
 * The full analysis of one stock, with a clear "What should I do?".
 * Your stocks and today's ideas come from the latest scan; any other stock is analysed now:
 * the Prices tab history plus 2 years of free Yahoo prices (the saved prices win where both exist).
 */
function techAnalyseOne_(ss, query) {
  const names = taStockNames_(ss);
  const found = taFindStock_(query, names);
  if (!found.code) {
    if (!found.matches.length) throw new Error(`Could not find "${query}". Type the EGX code (for example SCEM) or part of the company name.`);
    return { choices: found.matches, query: String(query) };
  }
  const code = found.code;
  const saved = techDetail_(ss, code);
  if (saved) {
    const verdict = taVerdictFromDetail_(saved);
    if (verdict) return Object.assign(saved, { verdict, from: 'scan', notes: taNotes_(ss, saved.date) });
  }

  const prices = readPrices_(ss);
  let fresh = [];
  try {
    fresh = (yahooRecentBars_([{ code, symbol: code + '.CA' }], '2y')[code]) || [];
  } catch (e) {
    console.log('Yahoo ' + code + ': ' + e);
  }
  const today = dayKey_(new Date());
  const m = taCairoMinutes_();
  const live = fresh.some(b => b.date === today) && isTradingDay_(today, readHolidays_(ss)) && m < TA.liveUntil;
  if (live) {
    const share = Math.min(1, Math.max(0.1, (m - TA.delay - TA.open) / (TA.close - TA.open)));
    fresh = fresh.map(b => (b.date === today && b.volume ? Object.assign({}, b, { volume: Math.round(b.volume / share) }) : b));
  }
  const bars = taMergeBars_(fresh, prices[code] || []);
  if (!bars.length) {
    throw new Error(found.unknown ? `No prices found for "${code}". Check the code (the EGX code, for example SCEM).` :
      `No prices found for ${code} — neither saved nor on the free source.`);
  }
  const label = names[code] ? code + NAME_SEP + names[code] : code;
  const A = Object.assign(taAnalyse_(bars), { code, label });

  // The whole market (saved prices) is the yardstick for the strength rank and the comparison with EGX30.
  const list = Object.keys(prices).filter(c => c !== INDEX_CODE && c !== code).map(c => ({
    code: c, enough: prices[c].length >= TA.minBars,
    ret: { m1: changeSince_(prices[c], 30), m3: changeSince_(prices[c], 91), m6: changeSince_(prices[c], 182) } }));
  list.push(A);
  taRank_(list);
  const bench = taBench_(prices[INDEX_CODE] || [], list);
  const raw = PropertiesService.getScriptProperties().getProperty(TA.prop);
  const last = raw ? JSON.parse(raw) : null;
  const mood = last && last.mood ? { key: last.mood.key, en: last.mood.en, ar: '' } :
    { key: 'mixed', en: '🟡 Market mood not known yet (no scan has run) — treated as MIXED.', ar: '' };
  taFinish_(A, { bench, mood, live });

  const marketList = typeof marketInfo_ === 'function' ? marketInfo_(ss) : {};
  const pf = ss.getSheetByName(P4_TAB.PORTFOLIO);
  const cell = ref => (pf ? Number(pf.getRange(ref).getValue()) || 0 : 0);
  const adv = { settings: readAnalysisSettings_(ss, readTrades_(ss, [])), invest: cell(`B${PF.invest}`), total: cell(`B${PF.total}`), marketList,
    dividends: typeof dividendsByCode_ === 'function' ? dividendsByCode_(ss, []) : {}, tech: { mood }, holdings: [] };
  const newest = Object.keys(prices).reduce((max, c) => {
    const b = prices[c];
    return b.length && b[b.length - 1].date > max ? b[b.length - 1].date : max;
  }, A.date || '');
  const excluded = typeof isExcludedStock_ === 'function' ? isExcludedStock_(code, marketList) : false;
  const verdict = taVerdict_(A, { mood, excluded, stale: A.enough && daysBetween_(A.date, newest) > IDEA_MAX_AGE_DAYS });
  const owned = typeof liveHeldCodes_ === 'function' && liveHeldCodes_(ss).some(h => h.code === code);
  if (owned) {
    verdict.text += ' You own this stock: tap "🔍 Scan all stocks now" on the Stocks screen to get advice that uses your own buy price, stop-loss and target.';
  }
  if (!A.enough) {
    return { code, name: names[code] || '', date: A.date, close: taR2_(A.close), dayPct: null, verdict, from: 'now', live, few: true, mood: mood.en,
      notes: taNotes_(ss, A.date) };
  }
  const cmp = { better: false, en: 'Prefer free money. Before moving money from one of your stocks, compare their grades on the Stocks screen.' };
  let idea = null;
  if (verdict.key === 'BUY_SHORT' || verdict.key === 'BUY_TURN') {
    idea = Object.assign({ A, kind: verdict.key === 'BUY_TURN' ? 'turn' : 'short' }, taSizeTrade_(A, adv, mood), { cmp });
  } else if (verdict.key === 'BUY_LONG') {
    idea = { A, kind: 'long', plan: taLongPlan_(A, adv), cmp };
  }
  const kind = idea ? { short: 'Short idea', turn: 'Turnaround', long: 'Long idea' }[idea.kind] : '';
  const d = taDetails_(adv, A, kind, null, idea);
  return Object.assign(d, { verdict, from: 'now', live, notes: taNotes_(ss, A.date),
    sources: (prices[code] || []).length ? 'saved prices + Yahoo' : 'Yahoo (free, unofficial)' });
}

/** Honest limits shown under every analysis: how fresh the prices are and what the analysis does not read. */
function taNotes_(ss, date) {
  const notes = [];
  try {
    const now = new Date();
    const hour = Number(Utilities.formatDate(now, CAIRO, 'H'));
    notes.push(...taNoteList_(date, dayKey_(now), hour, readHolidays_(ss)));
  } catch (e) {
    console.log('taNotes_: ' + e);
    notes.push(...taNoteList_(date, '', 0, []));
  }
  return notes;
}

/** Pure part of taNotes_ (testable): a "prices are behind" note when a newer close should exist, plus the technical-only note. */
function taNoteList_(date, todayKey, cairoHour, holidays) {
  const notes = [];
  if (date && todayKey) {
    const latest = latestTradingDay_(todayKey, cairoHour, holidays);
    if (date < latest) {
      notes.push(`⏳ These prices end on ${date}, but the market has traded since (latest trading day ${latest}). ` +
        'The newest close is not loaded yet — re-check after the 18:00 price update or tap "Update prices now".');
    }
  }
  notes.push('📰 Technical analysis only: it reads prices and volume, not company results, dividends or news. ' +
    'Before buying, check the latest results (for example on Mubasher or the EGX website) — a big drop in profits can outweigh a good chart.');
  return notes;
}

// ---------- Self-test (made-up prices; checks the maths, not the market) ----------

function testTechMath(quiet) {
  const failures = [];
  const ok = (name, cond, info) => { if (!cond) failures.push(`${name}${info !== undefined ? ': ' + JSON.stringify(info) : ''}`); };
  const near = (a, b) => a !== null && b !== null && Math.abs(a - b) < 1e-6;
  const mk = (closes, vols) => closes.map((c, k) => ({ date: addDaysKey_('2024-01-01', k), open: k ? closes[k - 1] : c,
    high: c * 1.01, low: c * 0.99, close: c, volume: vols ? vols[k] : 1000 }));
  const zig = (start, n, up, down) => { const out = [start]; for (let k = 1; k < n; k++) out.push(out[k - 1] + (k % 2 ? up : -down)); return out; };

  // Indicators match the Phase 5 versions.
  const wave = []; for (let k = 0; k < 120; k++) wave.push(100 + 10 * Math.sin(k / 5) + k * 0.1);
  const wb = mk(wave);
  ok('SMA matches', near(taSma_(wave, 20)[119], smaAt_(wave, 20, 119)));
  ok('RSI matches', near(taRsi_(wave, 14)[119], rsi_(wave, 14)));
  ok('ATR matches', near(taAtr_(wb, 14)[119], atr_(wb, 14)));
  ok('EMA of constant', taEma_(new Array(30).fill(5), 10)[29] === 5);
  const rising = []; const falling = [];
  for (let k = 0; k < 60; k++) { rising.push(100 + k); falling.push(200 - k); }
  ok('MACD up', taMacd_(rising).line[59] > 0);
  ok('MACD down', taMacd_(falling).line[59] < 0);
  const adx = taAdx_(mk(rising), 14);
  ok('ADX +DI above -DI in uptrend', adx.pdi[59] > adx.mdi[59] && adx.adx[59] > 20, [adx.pdi[59], adx.mdi[59], adx.adx[59]]);
  ok('Stochastic high in rise', taStoch_(mk(rising)).k[59] > 80);
  ok('Score with neutral', taScore_([{ ok: true, w: 2 }, { ok: null, w: 2 }, { ok: false, w: 1 }]) === 60);
  ok('Grades', taGrade_(80) === 'A' && taGrade_(79) === 'B' && taGrade_(65) === 'B' && taGrade_(50) === 'C' && taGrade_(35) === 'D' && taGrade_(34) === 'F');

  // Long-term grade: a steady uptrend grades well, a steady downtrend grades badly.
  const bench = { m1: { v: 0, en: 'x', ar: 'x' }, m3: { v: 0, en: 'x', ar: 'x' }, m6: { v: 0, en: 'x', ar: 'x' } };
  const mixed = { key: 'mixed', en: '', ar: '' };
  const finish = (closes, vols) => { const A = Object.assign(taAnalyse_(mk(closes, vols)), { code: 'T', label: 'T' }); A.rsPct = 50; return taFinish_(A, { bench, mood: mixed }); };
  const upC = zig(100, 260, 1, 0.6);
  const up = finish(upC, upC.map((c, k) => (k % 2 ? 1500 : 1000)));
  ok('Uptrend long score ≥ 65', up.long.score >= 65, up.long.score);
  const downC = zig(300, 260, -1, -0.6);
  const down = finish(downC, downC.map((c, k) => (k % 2 ? 1500 : 1000)));
  ok('Downtrend long score < 35', down.long.score < 35, down.long.score);

  // Breakout: a flat range, then a jump on double volume.
  const flat = zig(100, 80, 1, 1);
  const bo = flat.concat([flat[79] + 4]);
  const boA = taAnalyse_(mk(bo, bo.map((c, k) => (k === 80 ? 2000 : 1000))));
  ok('Breakout found', boA.setup === 'breakout', boA.setup);
  if (boA.trade) {
    ok('Breakout risk ≤ 10%', boA.trade.risk <= 0.1 * boA.close);
    ok('Breakout stop ≤ close − ATR', boA.trade.stop <= boA.close - boA.S.atr[boA.i] + 1e-9);
    ok('Breakout reward/risk ≥ 2', boA.trade.rr2 >= 1.99, boA.trade.rr2);
  }

  // Turnaround: a long fall, a base, then a rise.
  const tc = [];
  for (let k = 0; k < 150; k++) tc.push(200 - k * 0.67 + (k % 2 ? 0.5 : 0));
  for (let k = 0; k < 40; k++) tc.push(100 + (k % 2 ? 1 : 0));
  for (let k = 1; k <= 8; k++) tc.push(101 + 1.5 * k);
  const tS = taSeries_(mk(tc, tc.map((c, k) => (k >= 190 ? 1500 : 1000))));
  const tt = taTurn_(tS, tc.length - 1);
  ok('Turnaround has ≥ 3 signs', tt && tt.hits.length >= 3, tt);

  // Past signals: a repeating breakout pattern that always works.
  const cyc = [];
  const cv = [];
  let base = 100;
  for (let r = 0; r < 8; r++) {
    for (let k = 0; k < 35; k++) { cyc.push(base + (k % 2)); cv.push(1000); }
    cyc.push(base + 4); cv.push(2000);
    for (let k = 1; k <= 4; k++) { cyc.push(base + 4 + 2 * k); cv.push(1000); }
    base += 10;
  }
  const bt = taBacktest_(taSeries_(mk(cyc, cv)), 'breakout');
  ok('Backtest finds the pattern', bt.count >= 3 && bt.wins === bt.count, bt);

  // A bad past never hides a stock.
  const conf = taConfidence_({ short: { score: 75, grade: 'B' }, trade: { ceiling: null }, setup: 'breakout', bt: { count: 5, rate: 0 } }, { key: 'bad' });
  ok('Bad past still shown', conf.show === true && conf.conf === 'Low', conf);

  // Holding actions.
  const h = { code: 'T', shares: 100, cost: 100 * up.close, weight: 0.1 };
  const ctx = { invest: 1000, maxShare: 0.8, live: false };
  const act = (ss, ls, levels) => { const A = Object.assign({}, up, { short: Object.assign({}, up.short, { score: ss }), long: Object.assign({}, up.long, { score: ls }) });
    return taHoldingDecision_(A, h, { stop: 0, chand: false }, levels, ctx).action.key; };
  ok('EXIT below stop', act(60, 60, { stop: up.close + 1, target: 0 }) === 'EXIT');
  ok('EXIT both weak', act(20, 30, { stop: 0, target: 0 }) === 'EXIT');
  ok('PROFIT at target', act(60, 60, { stop: 0, target: up.close - 1 }) === 'PROFIT');
  ok('REDUCE both below 50', act(40, 45, { stop: 0, target: 0 }) === 'REDUCE');
  ok('ADD when strong', act(80, 85, { stop: 0, target: 0 }) === 'ADD', [up.S.rsi[up.i]]);
  ok('HOLD in between', act(55, 60, { stop: 0, target: 0 }) === 'HOLD');

  // Merging fresh bars and market mood.
  const merged = taMergeBars_([{ date: '2025-01-01', close: 1 }, { date: '2025-01-02', close: 2 }], [{ date: '2025-01-02', close: 3 }, { date: '2025-01-03', close: 4 }]);
  ok('Merge bars', JSON.stringify(merged.map(b => b.close)) === '[1,3,4]');
  const fake = n => { const out = []; for (let k = 0; k < 10; k++) out.push({ enough: true, i: 0, close: k < n ? 2 : 0.5, S: { sma50: [1] } }); return out; };
  ok('Mood good', taMood_(fake(7), []).key === 'good');
  ok('Mood bad', taMood_(fake(3), []).key === 'bad');
  ok('Mood mixed', taMood_(fake(5), []).key === 'mixed');

  // "Analyse a stock": finding the code and the verdict.
  const names = { SCEM: 'Sinai Cement', ARCC: 'Arabian Cement', COMI: 'Commercial International Bank' };
  ok('Find by code', taFindStock_(' scem.ca ', names).code === 'SCEM');
  ok('Find by name', taFindStock_('sinai', names).code === 'SCEM');
  ok('Find several', taFindStock_('cement', names).matches.length === 2);
  ok('Unknown code is tried', taFindStock_('ABCD', names).unknown === true);
  const liquid = closes => finish(closes, closes.map((c, k) => (k % 2 ? 150000 : 100000)));
  const good = { key: 'good' };
  const downL = liquid(downC);
  ok('Verdict: excluded first', taVerdict_(downL, { mood: good, excluded: true }).key === 'EXCLUDED');
  ok('Verdict: old prices', taVerdict_(downL, { mood: good, stale: true }).key === 'STALE');
  ok('Verdict: avoid a downtrend', taVerdict_(downL, { mood: good }).key === 'AVOID', [downL.short.score, downL.long.score]);
  ok('Verdict: thin stock', taVerdict_(down, { mood: good }).key === 'THIN');
  ok('Verdict: too few prices', taVerdict_(taAnalyse_(mk([1, 2, 3])), { mood: good }).key === 'NODATA');
  const upL = liquid(upC);
  upL.rsPct = 90;
  const vUp = taVerdict_(upL, { mood: good }).key;
  ok('Verdict: strong uptrend is a buy or watch', ['BUY_LONG', 'BUY_SHORT', 'WATCH'].indexOf(vUp) > -1, [vUp, upL.long.score, upL.stage2]);
  upL.rsPct = 10;
  ok('Verdict: weak rank is not a long buy', taVerdict_(upL, { mood: good }).key !== 'BUY_LONG');
  ok('Verdict from your stock', taVerdictFromDetail_({ action: { name: 'Hold', text: 'x' } }).key === 'MINE');
  ok('Verdict from an idea', taVerdictFromDetail_({ kind: 'Long idea' }).key === 'BUY_LONG' && taVerdictFromDetail_({ kind: '' }) === null);

  // WATCH names which grade is good and which is weak (never "good grades" with an F).
  const w = Object.assign({}, upL, { rsPct: 10, liquid: true, trade: null, short: { score: 22, grade: 'F' }, long: { score: 67, grade: 'B' } });
  const wv = taVerdict_(w, { mood: good });
  ok('WATCH wording', wv.key === 'WATCH' && wv.text.indexOf('short-term is weak (F 22/100)') > -1 && wv.text.indexOf('Good grades') === -1, wv);

  // Ceilings include the averages above the price, nearest first.
  const ceil = taCeilings_({ high: new Array(12).fill(99), close: new Array(12).fill(100), sma50: new Array(12).fill(103),
    sma200: new Array(12).fill(101), ema20: new Array(12).fill(100.2) }, 11, { res: [110], sup: [] });
  ok('Ceilings nearest first', ceil.length === 4 && ceil[0].what === '20-day average' && ceil[1].price === 101 && ceil[3].price === 110, ceil);
  const fl = taFloors_({ close: new Array(12).fill(100), low: new Array(12).fill(99.8), sma50: new Array(12).fill(null),
    sma200: new Array(12).fill(null), ema20: new Array(12).fill(99.7) }, 11, { res: [], sup: [90] });
  ok('Floors merge close levels', fl.length === 2 && fl[0].what === '10-day low + 20-day average' && fl[1].price === 90, fl);

  // Downtrend cap: below the 200-day and stepping down → long grade at most C.
  const capItems = [taItem_(false, 2, 'SMA200', 'x', 'x'), taItem_(false, 1, 'Swings', 'x', 'x'), taItem_(true, 20, 'Other', 'x', 'x')];
  const capL = taLongCap_({ items: capItems, score: taScore_(capItems) });
  ok('Long grade capped in a downtrend', capL.score === TA.longCap && taGrade_(capL.score) === 'C' && capL.items.some(x => x.tag === 'Cap'), capL);
  const noCap = taLongCap_({ items: [taItem_(false, 2, 'SMA200', 'x', 'x'), taItem_(true, 20, 'Other', 'x', 'x')], score: 91 });
  ok('No cap without lower swings', noCap.score === 91);

  // A candle on thin volume does not count as a pass.
  const thin = Object.assign({}, downL, { candle: { good: true, en: 'Bullish engulfing', ar: 'x' }, bull: false, bear: false, vr: 0.4 });
  const pat = taShortItems_(thin, { bench, mood: mixed }).filter(x => x.tag === 'Pattern')[0];
  ok('Thin-volume candle is ➖', pat && pat.ok === null && pat.en.indexOf('weak: volume only 0.4×') > -1, pat);

  // Outlook: a range that widens with time, pivots in order, and the history check.
  const o = taOutlook_(upL);
  ok('Outlook exists', !!o && ['up', 'down', 'flat'].indexOf(o.bias) > -1, o);
  if (o) {
    ok('Outlook ranges widen', o.next.lo > o.week.lo && o.week.lo > o.twoWeeks.lo && o.next.hi < o.week.hi && o.week.hi < o.twoWeeks.hi, o);
    ok('Pivots in order', o.pivots.s2 <= o.pivots.s1 && o.pivots.s1 <= o.pivots.p && o.pivots.p <= o.pivots.r1 && o.pivots.r1 <= o.pivots.r2, o.pivots);
    ok('Outlook history text', /same lean|Too few/.test(o.history), o.history);
  }
  ok('Rising stock leans up', taNearBias_(taNearScore_(upL.S, upL.i)) !== 'down');
  ok('Falling stock leans down', taNearBias_(taNearScore_(downL.S, downL.i)) !== 'up');

  // Notes: "prices are behind" only when a newer trading day has closed (Thu 24 Dec 2026 vs Sun 27 Dec 2026).
  ok('Note when behind', taNoteList_('2026-12-24', '2026-12-27', 16, [])[0].indexOf('⏳') === 0);
  ok('No note before the close', taNoteList_('2026-12-24', '2026-12-27', 12, []).length === 1);
  ok('Technical-only note always', taNoteList_('2026-12-24', '', 0, []).length === 1);

  if (!quiet) notify_('Technical analyst self-test', failures.length ? failures.join('\n') : 'All technical analyst checks passed ✓');
  return failures.length;
}

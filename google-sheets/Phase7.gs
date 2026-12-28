/**
 * Personal Finance — Phase 7: the whole market (EGX30 + EGX70), Islamic filter, purification and dividends.
 *
 * Add this as a new script file "Phase7" in the same Apps Script project, then run setupPhase7 once.
 *
 * What it adds:
 *   - "Market" tab: every EGX30 and EGX70 stock (plus Al Baraka and Faisal Islamic banks) with its index, sector,
 *     EGX33 Shariah-index membership and purification %. Conventional banks and Eastern Company are left out
 *     ("Include?" = No); change any row yourself.
 *   - New ideas on the Analysis tab are picked from this whole list (not only your Stocks tab).
 *   - Purification % next to every stock shown, and the amount to give from the dividends you logged.
 *   - Dividend tracking: log a dividend as Income, source "Dividend", to Thndr, with the stock code in the note (e.g. SCEM).
 *   - A warning when too much of your money sits in one sector.
 *
 * Prices: EODHD's 20 free calls go first to the EGX30 index and your stocks; the rest of the list refreshes in rotation,
 * and the Yahoo backup (unofficial) fills in everything else daily while it works.
 */

const P7_TAB = { MARKET: 'Market' };
const MK_FIRST_ROW = 5;
const MK_LAST_ROW = 154;
const MK = {
  code: 1, name: 2, index: 3, sector: 4, egx33: 5, include: 6, why: 7, pur: 8, purSrc: 9,
  close: 10, day: 11, month: 12, score: 13, trend: 14, date: 15, status: 16,
};
const MK_HEADERS = ['Code', 'Company', 'Index', 'Sector (editable)', 'In EGX33 Shariah index?', 'Include?', 'Why left out',
  'Purification %', 'Purification source', 'Last close (auto)', 'Day % (auto)', '1 month % (auto)', 'Score (auto)',
  'Trend (auto)', 'Price date (auto)', 'Price status (auto)'];
const PUR_SOURCE = { egx33: 'EGX33 member · EGXBot calc (Dec 2026)', screen: 'EGXBot screen, unofficial (Dec 2026)',
  bank: 'Not published (Islamic bank)', none: 'Not published yet — check egxbot.com/en/shariah-stocks' };
const PUR_SITE = 'egxbot.com/en/shariah-stocks';
const SECTOR_LIMIT = 0.5; // Warn when one sector is above this share of your stocks.

// Left out by default (you asked: no conventional banks, no Eastern Company). Islamic banks stay in.
const EXCLUDE_DEFAULT = {
  COMI: 'Conventional bank', HDBK: 'Conventional bank', EXPA: 'Conventional bank', CIEB: 'Conventional bank',
  EAST: 'Tobacco (Eastern Company)',
};

const SECTOR_AR = {
  'Banks': 'البنوك', 'Basic Resources': 'الموارد الأساسية', 'Building Materials': 'مواد البناء', 'Contracting': 'المقاولات',
  'Education': 'التعليم', 'Energy': 'الطاقة', 'Food & Beverages': 'الأغذية والمشروبات', 'Health Care & Pharma': 'الرعاية الصحية والأدوية',
  'Industrial Goods': 'السلع الصناعية', 'IT, Media & Telecom': 'الاتصالات والإعلام وتكنولوجيا المعلومات',
  'Non-bank Financial': 'الخدمات المالية غير المصرفية', 'Paper & Packaging': 'الورق والتغليف', 'Real Estate': 'العقارات',
  'Shipping & Transport': 'النقل والشحن', 'Textiles & Durables': 'المنسوجات والسلع المعمرة', 'Tobacco': 'التبغ',
  'Trade & Distribution': 'التجارة والتوزيع', 'Travel & Leisure': 'السياحة والترفيه', 'Utilities': 'المرافق', 'Holding / Other': 'قابضة / أخرى',
};

/**
 * Starting list (Dec 2026): EGX30 and EGX70 members from egxbot.com index pages; EGX33 membership and purification %
 * from egxbot.com/en/shariah-stocks (a calculation, not a fatwa). Sectors are approximate — edit them on the tab.
 * The EGX reviews EGX30 twice a year and EGX70 four times a year, so check the list now and then.
 * [code, company, index, sector, in EGX33?, purification % or null]
 */
const MARKET_SEED = [
  ['ORAS', 'Orascom Construction', 'EGX30', 'Contracting', true, null],
  ['CCAP', 'Qalaa Holdings', 'EGX30', 'Non-bank Financial', false, null],
  ['TMGH', 'Talaat Moustafa Group Holding', 'EGX30', 'Real Estate', true, 4.70],
  ['COMI', 'Commercial International Bank (CIB)', 'EGX30', 'Banks', false, null],
  ['HELI', 'Heliopolis Housing', 'EGX30', 'Real Estate', false, null],
  ['ABUK', 'Abou Kir Fertilizers', 'EGX30', 'Basic Resources', false, null],
  ['MFPC', 'Misr Fertilizers Production (MOPCO)', 'EGX30', 'Basic Resources', false, null],
  ['ETEL', 'Telecom Egypt', 'EGX30', 'IT, Media & Telecom', true, 0.58],
  ['BTFH', 'Beltone Holding', 'EGX30', 'Non-bank Financial', false, null],
  ['FWRY', 'Fawry', 'EGX30', 'IT, Media & Telecom', false, null],
  ['AMOC', 'Alexandria Mineral Oils', 'EGX30', 'Energy', true, 0.75],
  ['ORHD', 'Orascom Development Egypt', 'EGX30', 'Real Estate', true, null],
  ['GBCO', 'GB Corp', 'EGX30', 'Industrial Goods', false, null],
  ['HRHO', 'EFG Holding', 'EGX30', 'Non-bank Financial', false, null],
  ['EGAL', 'Egypt Aluminum', 'EGX30', 'Basic Resources', true, 1.45],
  ['PHDC', 'Palm Hills Development', 'EGX30', 'Real Estate', true, 4.09],
  ['EAST', 'Eastern Company', 'EGX30', 'Tobacco', false, 3.27],
  ['RAYA', 'Raya Holding', 'EGX30', 'IT, Media & Telecom', false, null],
  ['VLMR', 'Valmore Holding', 'EGX30', 'Holding / Other', false, 0.14],
  ['VLMRA', 'Valmore Holding (EGP line)', 'EGX30', 'Holding / Other', false, 0.14],
  ['RMDA', 'Rameda Pharmaceuticals', 'EGX30', 'Health Care & Pharma', true, 0.09],
  ['EFID', 'Edita Food Industries', 'EGX30', 'Food & Beverages', true, 3.51],
  ['ADIB', 'Abu Dhabi Islamic Bank – Egypt', 'EGX30', 'Banks', true, null],
  ['SKPC', 'Sidi Kerir Petrochemicals (SIDPEC)', 'EGX30', 'Basic Resources', true, 3.25],
  ['CLHO', 'Cleopatra Hospital', 'EGX30', 'Health Care & Pharma', true, 0.43],
  ['EMFD', 'Emaar Misr for Development', 'EGX30', 'Real Estate', false, null],
  ['EFIH', 'e-finance', 'EGX30', 'IT, Media & Telecom', true, null],
  ['ISPH', 'Ibnsina Pharma', 'EGX30', 'Health Care & Pharma', true, null],
  ['JUFO', 'Juhayna Food Industries', 'EGX30', 'Food & Beverages', true, 0.54],
  ['ALCN', 'Alexandria Containers & Goods', 'EGX30', 'Shipping & Transport', false, null],
  ['MCQE', 'Misr Cement (Qena)', 'EGX30', 'Building Materials', true, 1.59],
  ['ARAB', 'Arab Developers Holding', 'EGX70', 'Real Estate', false, null],
  ['AMER', 'Amer Group Holding', 'EGX70', 'Real Estate', false, 1.46],
  ['COSG', 'Cairo Oils & Soap', 'EGX70', 'Food & Beverages', false, 0.01],
  ['ZMID', 'Zahraa Maadi Investment & Development', 'EGX70', 'Real Estate', false, null],
  ['MPCI', 'Memphis Pharmaceuticals', 'EGX70', 'Health Care & Pharma', false, null],
  ['MPCO', 'Mansourah Poultry', 'EGX70', 'Food & Beverages', true, 0.63],
  ['POUL', 'Cairo Poultry', 'EGX70', 'Food & Beverages', false, 3.91],
  ['MASR', 'Madinet Masr for Housing', 'EGX70', 'Real Estate', true, null],
  ['ARCC', 'Arabian Cement', 'EGX70', 'Building Materials', true, null],
  ['KABO', 'El Nasr Clothes & Textiles (Kabo)', 'EGX70', 'Textiles & Durables', false, null],
  ['SCEM', 'Sinai Cement', 'EGX70', 'Building Materials', false, 2.08],
  ['NIPH', 'El-Nile Pharmaceuticals', 'EGX70', 'Health Care & Pharma', false, 0.27],
  ['ELEC', 'Electro Cable Egypt', 'EGX70', 'Industrial Goods', false, null],
  ['ICFC', 'International Co. for Fertilizers & Chemicals', 'EGX70', 'Trade & Distribution', true, null],
  ['MEPA', 'Medical Packaging Company', 'EGX70', 'Health Care & Pharma', false, null],
  ['ELSH', 'El Shams Housing & Urbanization', 'EGX70', 'Real Estate', false, null],
  ['ZEOT', 'Extracted Oils', 'EGX70', 'Food & Beverages', false, null],
  ['OIH', 'Orascom Investment Holding', 'EGX70', 'IT, Media & Telecom', false, null],
  ['SVCE', 'South Valley Cement', 'EGX70', 'Building Materials', false, 0.99],
  ['LCSW', 'Lecico Egypt', 'EGX70', 'Building Materials', true, null],
  ['MBSC', 'Misr Beni Suef Cement', 'EGX70', 'Building Materials', false, 1.14],
  ['EGTS', 'Egyptian for Tourism Resorts', 'EGX70', 'Travel & Leisure', false, 3.16],
  ['EGCH', 'Egyptian Chemical Industries (Kima)', 'EGX70', 'Basic Resources', false, 4.26],
  ['TAQA', 'Taqa Arabia', 'EGX70', 'Utilities', false, null],
  ['ATQA', 'Misr National Steel (Ataqa)', 'EGX70', 'Basic Resources', true, 2.57],
  ['HDBK', 'Housing & Development Bank', 'EGX70', 'Banks', false, null],
  ['BONY', 'Bonyan for Development and Trade', 'EGX70', 'Real Estate', false, null],
  ['MCRO', 'Macro Group Pharmaceuticals', 'EGX70', 'Health Care & Pharma', false, 2.62],
  ['AIHC', 'Arabia Investments Holding', 'EGX70', 'Holding / Other', false, null],
  ['AIDC', 'Arabia for Investment and Development', 'EGX70', 'Holding / Other', false, null],
  ['OFH', 'OB Financial Holding', 'EGX70', 'Non-bank Financial', false, null],
  ['UEGC', 'Elsaeed Contracting & Real Estate (SCCD)', 'EGX70', 'Contracting', false, null],
  ['IEEC', 'Industrial & Engineering Projects', 'EGX70', 'Contracting', false, null],
  ['AIFI', 'Atlas for Investment and Food Industries', 'EGX70', 'Food & Beverages', false, null],
  ['PRCL', 'Ceramic & Porcelain', 'EGX70', 'Building Materials', false, 0.15],
  ['AMIA', 'Arab Moltaka Investments', 'EGX70', 'Non-bank Financial', false, null],
  ['PHAR', 'EIPICO (Egyptian International Pharmaceuticals)', 'EGX70', 'Health Care & Pharma', false, null],
  ['DSCW', 'Dice Sport & Casual Wear', 'EGX70', 'Textiles & Durables', false, null],
  ['SWDY', 'Elsewedy Electric', 'EGX70', 'Industrial Goods', false, 0.49],
  ['SIPC', 'Sabaa International Pharmaceuticals', 'EGX70', 'Health Care & Pharma', false, null],
  ['GDWA', 'Gadwa for Industrial Development', 'EGX70', 'Holding / Other', false, null],
  ['MPRC', 'Egyptian Media Production City', 'EGX70', 'IT, Media & Telecom', false, null],
  ['ISMQ', 'Iron and Steel for Mines and Quarries', 'EGX70', 'Basic Resources', false, null],
  ['DAPH', 'Development & Engineering Consultants', 'EGX70', 'Contracting', false, null],
  ['MTIE', 'MM Group for Industry and Trade', 'EGX70', 'Trade & Distribution', true, 0.58],
  ['ETRS', 'Egytrans', 'EGX70', 'Shipping & Transport', true, 1.11],
  ['ASCM', 'ASEC Company for Mining (ASCOM)', 'EGX70', 'Basic Resources', false, null],
  ['PRDC', 'Pioneers Properties (PRE Group)', 'EGX70', 'Real Estate', false, 4.17],
  ['EXPA', 'Export Development Bank of Egypt', 'EGX70', 'Banks', false, null],
  ['OCDI', 'SODIC (Six of October Development)', 'EGX70', 'Real Estate', true, null],
  ['MOED', 'Egyptian Modern Education Systems', 'EGX70', 'Education', false, null],
  ['UNIP', 'Universal for Paper and Packaging (Unipack)', 'EGX70', 'Paper & Packaging', false, null],
  ['OBRI', 'El Obour Real Estate Investment', 'EGX70', 'Real Estate', false, 1.11],
  ['ORWE', 'Oriental Weavers', 'EGX70', 'Textiles & Durables', true, 3.13],
  ['GOUR', 'Gourmet Egypt', 'EGX70', 'Trade & Distribution', true, null],
  ['NCCW', 'Nasr Company for Civil Works', 'EGX70', 'Contracting', false, null],
  ['ASPI', 'Aspire Capital Holding', 'EGX70', 'Non-bank Financial', false, null],
  ['ACTF', 'Act Financial', 'EGX70', 'Non-bank Financial', false, null],
  ['ELKA', 'El Kahera Housing', 'EGX70', 'Real Estate', false, 0.34],
  ['EHDR', 'Egyptians Housing Development & Reconstruction', 'EGX70', 'Real Estate', false, 1.64],
  ['CSAG', 'Canal Shipping Agencies', 'EGX70', 'Shipping & Transport', false, null],
  ['SDTI', 'Sharm Dreams for Tourism Investment', 'EGX70', 'Travel & Leisure', false, null],
  ['CIEB', 'Credit Agricole Egypt', 'EGX70', 'Banks', false, null],
  ['GPIM', 'GPI for Urban Growth', 'EGX70', 'Real Estate', false, null],
  ['ATLC', 'Al Tawfeek Leasing (A.T. Lease)', 'EGX70', 'Non-bank Financial', false, null],
  ['CNFN', 'Contact Financial Holding', 'EGX70', 'Non-bank Financial', false, null],
  ['ISMA', 'Ismailia Misr Poultry', 'EGX70', 'Food & Beverages', false, 0.00],
  ['ENGC', 'Engineering Industries (ICON)', 'EGX70', 'Industrial Goods', false, null],
  ['VALU', 'U Consumer Finance (valU)', 'EGX70', 'Non-bank Financial', false, null],
  ['IDRE', 'Ismailia Development and Real Estate', 'EGX70', 'Real Estate', false, null],
  ['SAUD', 'Al Baraka Bank Egypt', 'Other (Islamic bank)', 'Banks', true, null],
  ['FAIT', 'Faisal Islamic Bank of Egypt', 'Other (Islamic bank)', 'Banks', true, null],
];
const ISLAMIC_BANKS = ['ADIB', 'SAUD', 'FAIT', 'FAITA'];

// ---------- Setup ----------

function setupPhase7() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(P4_TAB.STOCKS) || !ss.getSheetByName(P5_TAB.ANALYSIS)) {
    notify_('Run Phase 4 and 5 first', 'The Stocks or Analysis tab is missing. Run setupPhase4 and setupPhase5, then run this again.');
    return;
  }
  const step = (name, fn) => {
    console.log('Phase 7 step: ' + name);
    ss.toast(name + '…', 'Phase 7 setup', 10);
    return fn();
  };
  step('Market tab', () => buildMarketTab_(ss));
  const removed = step('Removing left-out stocks from your watchlist', () => removeExcludedFromWatchlist_(ss));
  let priceNote;
  try {
    const result = step('Loading prices for the Market list (this takes a few minutes the first time)', () =>
      loadPrices_(ss, { probe: false, deadline: Date.now() + 4 * 60 * 1000 }));
    if (result.incomplete) schedulePriceRetry_(1 / 60);
    priceNote = result.message;
  } catch (e) {
    priceNote = 'Prices could not be loaded yet: ' + e.message;
  }
  step('Portfolio and analysis', () => {
    refreshPortfolio_(ss);
    runAnalysis_(ss, { alerts: false });
  });
  console.log('Phase 7 setup finished');
  notify_('Phase 7 ready', 'Open the Market tab and the Analysis tab. ' +
    (removed.length ? `Removed from your watchlist: ${removed.join(', ')}. ` : '') + priceNote);
}

function updateMarketNow() {
  const ss = openFinance_();
  const result = runPriceUpdate_(ss);
  notify_('Market list', result.message);
}

function buildMarketTab_(ss) {
  let sheet = ss.getSheetByName(P7_TAB.MARKET);
  const isNew = !sheet;
  if (isNew) sheet = ss.insertSheet(P7_TAB.MARKET);
  const count = MK_LAST_ROW - MK_FIRST_ROW + 1;
  sheet.getRange('A1').setValue('Market list — EGX30 + EGX70 (where new ideas come from) · قائمة السوق')
    .setFontWeight('bold').setFontSize(14);
  sheet.getRange('A2').setValue('Yellow = you can edit. Include? = No leaves a stock out of ideas and price loading ' +
    '(conventional banks and Eastern Company start as No; Islamic banks stay in). To add a stock, type its code in an empty row. ' +
    'The EGX changes these indexes a few times a year (EGX30: twice, EGX70: four times) — check egx.com.eg and edit the list.');
  sheet.getRange('A3').setValue('Purification % = the share of a company\'s income that is not permissible (AAOIFI method: ' +
    'non-permissible income ÷ total income). It is a calculation by ' + PUR_SITE + ', not a fatwa — ask a scholar you trust. ' +
    'Update a % yourself when new figures appear.');
  sheet.getRange(4, 1, 1, MK_HEADERS.length).setValues([MK_HEADERS]).setFontWeight('bold').setWrap(true).setBackground(HEADING_COLOR);
  if (isNew) {
    const rows = MARKET_SEED.map(([code, name, index, sector, egx33, pur]) => {
      const why = EXCLUDE_DEFAULT[code] || '';
      const src = pur !== null ? (egx33 ? PUR_SOURCE.egx33 : PUR_SOURCE.screen) :
        ISLAMIC_BANKS.indexOf(code) !== -1 ? PUR_SOURCE.bank : PUR_SOURCE.none;
      return [code, name, index, sector, egx33 ? 'Yes' : '', why ? 'No' : 'Yes', why, pur === null ? '' : pur / 100, src];
    });
    sheet.getRange(MK_FIRST_ROW, 1, rows.length, MK.purSrc).setValues(rows);
  }
  sheet.getRange(MK_FIRST_ROW, 1, count, MK.purSrc).setBackground(INPUT_COLOR);
  sheet.getRange(MK_FIRST_ROW, MK.include, count, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Yes', 'No'], true).setAllowInvalid(false).build());
  sheet.getRange(MK_FIRST_ROW, MK.egx33, count, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Yes', ''], true).setAllowInvalid(true).build());
  sheet.getRange(MK_FIRST_ROW, MK.pur, count, 1).setNumberFormat('0.00%');
  sheet.getRange(MK_FIRST_ROW, MK.close, count, 1).setNumberFormat('#,##0.00');
  sheet.getRange(MK_FIRST_ROW, MK.day, count, 2).setNumberFormat('+0.0%;-0.0%;0.0%');
  sheet.getRange(MK_FIRST_ROW, MK.score, count, 1).setNumberFormat('+0;-0;0');
  sheet.setFrozenRows(4);
  sheet.setFrozenColumns(1);
  sheet.setRowHeight(4, 48);
  sheet.setColumnWidth(MK.code, 70);
  sheet.setColumnWidth(MK.name, 260);
  sheet.setColumnWidths(MK.index, 2, 150);
  sheet.setColumnWidths(MK.egx33, 2, 90);
  sheet.setColumnWidth(MK.why, 170);
  sheet.setColumnWidth(MK.pur, 100);
  sheet.setColumnWidth(MK.purSrc, 250);
  sheet.setColumnWidths(MK.close, 6, 100);
  sheet.setColumnWidth(MK.status, 240);
}

/** Clears watchlist rows (Stocks tab) of left-out stocks you don't own. Returns the codes removed. */
function removeExcludedFromWatchlist_(ss) {
  const list = marketInfo_(ss);
  const stocks = readStocks_(ss);
  const owned = ownedCodes_(ss, stocks);
  const sheet = ss.getSheetByName(P4_TAB.STOCKS);
  const removed = [];
  stocks.forEach(s => {
    if (owned.indexOf(s.code) !== -1 || !isExcludedStock_(s.code, list)) return;
    sheet.getRange(s.row, 1, 1, SC.status).clearContent();
    sheet.getRange(s.row, STOCK_STOP_COL, 1, 2).clearContent();
    removed.push(s.code);
  });
  if (removed.length) {
    const form = getExistingForm_();
    if (form) updateStockChoices_(ss, form);
  }
  return removed;
}

// ---------- Reading the Market tab ----------

/** { CODE: { code, en, index, sector, egx33, include, why, pur (fraction or null), purSrc, row } } */
function marketInfo_(ss) {
  const sheet = ss.getSheetByName(P7_TAB.MARKET);
  const list = {};
  if (!sheet) return list;
  sheet.getRange(MK_FIRST_ROW, 1, MK_LAST_ROW - MK_FIRST_ROW + 1, MK.purSrc).getValues().forEach((r, i) => {
    const code = String(r[0]).trim().toUpperCase();
    if (!code || list[code]) return;
    const pur = r[MK.pur - 1];
    list[code] = {
      code, en: String(r[1]).trim(), index: String(r[2]).trim(), sector: String(r[3]).trim() || 'Holding / Other',
      egx33: String(r[4]).trim().toLowerCase() === 'yes', include: String(r[5]).trim().toLowerCase() !== 'no',
      why: String(r[6]).trim(), pur: pur === '' || pur === null || isNaN(Number(pur)) ? null : Number(pur),
      purSrc: String(r[8]).trim(), row: MK_FIRST_ROW + i,
    };
  });
  return list;
}

/** Left out when the Market tab says Include? = No; stocks not on the tab follow the default rule. */
function isExcludedStock_(code, list) {
  if (list && list[code]) return !list[code].include;
  return Boolean(EXCLUDE_DEFAULT[code]);
}

/** Codes whose prices should load (used by Phase 4). */
function marketCodesForPrices_(ss) {
  const list = marketInfo_(ss);
  return Object.keys(list).filter(code => list[code].include);
}

// ---------- Writing the auto columns ----------

function writeMarketStatuses_(ss, statuses) {
  const sheet = ss.getSheetByName(P7_TAB.MARKET);
  if (!sheet) return;
  const list = marketInfo_(ss);
  const range = sheet.getRange(MK_FIRST_ROW, MK.status, MK_LAST_ROW - MK_FIRST_ROW + 1, 1);
  const values = range.getValues();
  Object.keys(list).forEach(code => {
    const at = list[code].row - MK_FIRST_ROW;
    if (statuses[code]) values[at][0] = statuses[code];
    else if (!list[code].include) values[at][0] = '— left out (no prices loaded)';
  });
  range.setValues(values);
}

/** Close, day %, 1 month %, score, trend and price date for every stock on the Market tab. */
function writeMarketAuto_(ss, advice) {
  const sheet = ss.getSheetByName(P7_TAB.MARKET);
  if (!sheet) return;
  const list = marketInfo_(ss);
  const rows = [];
  for (let r = MK_FIRST_ROW; r <= MK_LAST_ROW; r++) rows.push(['', '', '', '', '', '']);
  Object.keys(list).forEach(code => {
    const a = advice.analyses[code];
    if (!a || !a.date) return;
    rows[list[code].row - MK_FIRST_ROW] = a.enough ?
      [a.close, a.dayPct, a.ret1m === null ? '' : a.ret1m, a.score, a.trend.en, a.date] :
      ['', '', '', '', 'Not enough prices yet', a.date];
  });
  sheet.getRange(MK_FIRST_ROW, MK.close, rows.length, 6).setValues(rows);
}

// ---------- Purification and dividends ----------

const pctText_ = f => (Number(f) * 100).toFixed(2) + '%';

/** Amount to give away = amount × purification %, rounded up to the next piaster (whole numbers inside). */
function purificationAmount_(amountEgp, purFraction) {
  if (!(amountEgp > 0) || !(purFraction > 0)) return 0;
  return Math.ceil(Math.round(amountEgp * 100) * purFraction - 1e-9) / 100;
}

/**
 * One line (English + Arabic) about a stock's index, sector, Shariah-index membership and purification.
 * short = a few words for the summary and the Dashboard.
 */
function purificationText_(code, list, dividends) {
  const info = list && list[code];
  if (!info) {
    return { short: 'not on the Market list',
      en: `${code}: not on the Market tab, so no purification figure — add it there (see ${PUR_SITE}).`,
      ar: `${code}: غير مدرج في تبويب Market، لذا لا توجد نسبة تطهير؛ أضفه هناك (راجع ${PUR_SITE}).` };
  }
  const bank = ISLAMIC_BANKS.indexOf(code) !== -1;
  const has = info.pur !== null;
  const short = has ? pctText_(info.pur) : bank ? 'n/a (Islamic bank)' : 'not published';
  const sectorAr = SECTOR_AR[info.sector] || info.sector;
  const d = dividends && dividends.byCode && dividends.byCode[code];
  let en = `${code}: ${info.index} · ${info.sector}` + (info.egx33 ? ' · in the EGX33 Shariah index' : '') + '. ';
  let ar = `${code}: ${info.index} · قطاع ${sectorAr}` + (info.egx33 ? ' · ضمن مؤشر EGX33 الشرعي' : '') + '. ';
  if (has) {
    en += `Purification ${short} (${info.purSrc || 'your figure'}).`;
    ar += `نسبة التطهير ${short} (${info.purSrc || 'رقمك'}).`;
    if (d && d.all > 0) {
      const give = purificationAmount_(d.all, info.pur);
      en += ` On the ${egp_(d.all)} EGP of dividends you logged → give about ${egp_(give)} EGP to charity.`;
      ar += ` على التوزيعات التي سجّلتها (${egp_(d.all)} جنيه) ← تصدّق بنحو ${egp_(give)} جنيه.`;
    }
    en += ' Some scholars also apply it to profit from selling.';
    ar += ' ويرى بعض العلماء تطبيقها أيضًا على أرباح البيع.';
  } else if (bank) {
    en += 'Purification: not published — Islamic banks follow their own Shariah board.';
    ar += 'نسبة التطهير غير منشورة؛ فالبنوك الإسلامية تتبع هيئتها الشرعية.';
  } else {
    en += `Purification: not published yet — check ${PUR_SITE} and type it on the Market tab.`;
    ar += `نسبة التطهير غير منشورة بعد؛ راجع ${PUR_SITE} واكتبها في تبويب Market.`;
  }
  return { short, en, ar };
}

/** First stock code in a note: "SCEM dividend" → "SCEM". */
function codeFromNote_(note, knownCodes) {
  const words = String(note || '').toUpperCase().match(/[A-Z]{3,5}/g) || [];
  return words.find(w => knownCodes.indexOf(w) !== -1) || '';
}

/**
 * Dividends logged as Income with source "Dividend" (stock code in the note).
 * Returns { byCode: { CODE: { all, last12, count } }, all, last12, unknown }.
 */
function dividendsByCode_(ss, problems) {
  const result = { byCode: {}, all: 0, last12: 0, unknown: 0 };
  const values = ss.getSheetByName(TAB.ENTRIES).getDataRange().getValues();
  const headers = values.shift().map(String);
  const at = title => headers.indexOf(title);
  if (at(Q.SOURCE) === -1) return result;
  const known = Object.keys(marketInfo_(ss)).concat(readStocks_(ss).map(s => s.code));
  const yearAgo = addDaysKey_(dayKey_(new Date()), -365);
  values.forEach((r, i) => {
    if (String(r[at(Q.TYPE)]).trim() !== TYPE.INCOME || String(r[at(Q.SOURCE)]).trim().toLowerCase() !== 'dividend') return;
    const amount = Number(r[at(Q.AMOUNT)]);
    if (!(amount > 0)) return;
    const dated = at(Q.DATE) !== -1 ? r[at(Q.DATE)] : '';
    const key = dayKey_(dated instanceof Date ? dated : r[0]);
    const code = codeFromNote_(at(Q.NOTE) !== -1 ? r[at(Q.NOTE)] : '', known);
    if (!code) {
      result.unknown += amount;
      if (problems) problems.push(`Entries row ${i + 2} (${key}): dividend without a stock code — type the code (e.g. SCEM) in the note.`);
      return;
    }
    const d = result.byCode[code] = result.byCode[code] || { all: 0, last12: 0, count: 0 };
    d.all = round2_(d.all + amount);
    d.count++;
    result.all = round2_(result.all + amount);
    if (key >= yearAgo) {
      d.last12 = round2_(d.last12 + amount);
      result.last12 = round2_(result.last12 + amount);
    }
  });
  return result;
}

/** Dividends line for the performance review (or how to start logging them). */
function dividendSummaryText_(advice) {
  const d = advice.dividends;
  if (!d || !(d.all > 0)) {
    return {
      en: 'Dividends: none logged yet. When a dividend reaches Thndr, log it as Type = Income, source = Dividend, to Thndr, ' +
        'and type the stock code in the note (e.g. "SCEM") — then you will see your dividend income and the purification to give.',
      ar: 'التوزيعات النقدية: لم تُسجَّل أي توزيعات بعد. عند وصول توزيع إلى ثاندر سجّله: النوع = دخل، المصدر = Dividend، الحساب = Thndr، ' +
        'واكتب رمز السهم في الملاحظة (مثل SCEM)؛ وستظهر لك أرباح التوزيعات ومبلغ التطهير.',
    };
  }
  const list = advice.marketList || {};
  let give = 0;
  const parts = Object.keys(d.byCode).sort((x, y) => d.byCode[y].all - d.byCode[x].all).map(code => {
    const pur = list[code] && list[code].pur;
    give += pur ? purificationAmount_(d.byCode[code].all, pur) : 0;
    return `${code} ${egp_(d.byCode[code].all)}`;
  });
  const yieldText = advice.stocksValue > 0 ? pctText_(d.last12 / advice.stocksValue) : '—';
  return {
    en: `Dividends received: ${egp_(d.all)} EGP in total (${parts.join(', ')}); last 12 months ${egp_(d.last12)} EGP = ${yieldText} of today's stocks value. ` +
      `Purification to give on these dividends: about ${egp_(round2_(give))} EGP.` + (d.unknown ? ` ${egp_(d.unknown)} EGP has no stock code in the note.` : ''),
    ar: `التوزيعات المستلمة: ${egp_(d.all)} جنيه إجمالًا (${parts.join('، ')})، منها ${egp_(d.last12)} جنيه خلال 12 شهرًا = ${yieldText} من قيمة أسهمك اليوم. ` +
      `مبلغ التطهير على هذه التوزيعات: نحو ${egp_(round2_(give))} جنيه.` + (d.unknown ? ` ويوجد ${egp_(d.unknown)} جنيه بدون رمز سهم في الملاحظة.` : ''),
  };
}

// ---------- Sector concentration ----------

/** { sector: share } of your stocks' value. */
function sectorWeights_(holdings, list) {
  const weights = {};
  holdings.forEach(h => {
    const sector = (list[h.code] && list[h.code].sector) || 'Unknown';
    weights[sector] = (weights[sector] || 0) + (h.weight || 0);
  });
  return weights;
}

/** A tip when one sector holds more than SECTOR_LIMIT of your stocks (null otherwise). */
function sectorTip_(holdings, list) {
  if (!holdings.length) return null;
  const weights = sectorWeights_(holdings, list);
  const top = Object.keys(weights).filter(s => s !== 'Unknown').sort((x, y) => weights[y] - weights[x])[0];
  if (!top || weights[top] <= SECTOR_LIMIT) return null;
  const codes = holdings.filter(h => list[h.code] && list[h.code].sector === top).map(h => h.code).join(', ');
  const share = Math.round(weights[top] * 100);
  const count = Object.keys(weights).length;
  return {
    en: `${share}% of your stocks are in one sector: ${top} (${codes}). One piece of bad news for that sector ` +
      `(for example higher energy costs or weaker demand) can push all of them down together. ` +
      `A healthier mix is 3 or more sectors with none above about 40% — you have ${count}. Use new money or a partial switch to spread out.`,
    ar: `${share}% من أسهمك في قطاع واحد: ${SECTOR_AR[top] || top} (${codes}). أي خبر سيئ لهذا القطاع ` +
      `(مثل ارتفاع تكلفة الطاقة أو ضعف الطلب) قد يهبط بها جميعًا معًا. ` +
      `التوزيع الأفضل 3 قطاعات أو أكثر دون أن يتجاوز أي قطاع نحو 40%، ولديك ${count}. استخدم أموالًا جديدة أو تحويلًا جزئيًا لتنويع استثماراتك.`,
  };
}

// ---------- Self-test (pure functions only) ----------

function testMarketMath() {
  const results = [];
  const check = (name, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    results.push((ok ? '✓ ' : '✗ ') + name + (ok ? '' : ` → got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`));
  };
  const list = {
    SCEM: { code: 'SCEM', sector: 'Building Materials', include: true, pur: 0.0208, index: 'EGX70', purSrc: 'x', egx33: false },
    SVCE: { code: 'SVCE', sector: 'Building Materials', include: true, pur: 0.0099, index: 'EGX70', purSrc: 'x', egx33: false },
    ETEL: { code: 'ETEL', sector: 'IT, Media & Telecom', include: true, pur: 0.0058, index: 'EGX30', purSrc: 'x', egx33: true },
    COMI: { code: 'COMI', sector: 'Banks', include: false, pur: null, index: 'EGX30', purSrc: '', egx33: false },
    ADIB: { code: 'ADIB', sector: 'Banks', include: true, pur: null, index: 'EGX30', purSrc: '', egx33: true },
  };
  check('Purification on 1,000 EGP at 2.08% = 20.80', purificationAmount_(1000, 0.0208), 20.8);
  check('Purification rounds up to the next piaster', purificationAmount_(333, 0.0099), 3.30);
  check('No purification on 0 EGP', purificationAmount_(0, 0.02), 0);
  check('Conventional bank on the list with No is left out', isExcludedStock_('COMI', list), true);
  check('Islamic bank stays in', isExcludedStock_('ADIB', list), false);
  check('Eastern Company left out even if not on the list', isExcludedStock_('EAST', {}), true);
  check('Unknown stock not left out', isExcludedStock_('ABCD', {}), false);
  check('Code found in a note', codeFromNote_('dividend scem 2026', ['SCEM', 'SVCE']), 'SCEM');
  check('No code in a note', codeFromNote_('cash dividend', ['SCEM']), '');
  const cement = [{ code: 'SCEM', weight: 0.7 }, { code: 'SVCE', weight: 0.2 }, { code: 'ETEL', weight: 0.1 }];
  check('Sector weight of cement = 90%', Math.round(sectorWeights_(cement, list)['Building Materials'] * 100), 90);
  check('Sector warning when one sector > 50%', sectorTip_(cement, list) !== null, true);
  const spread = [{ code: 'SCEM', weight: 0.4 }, { code: 'ETEL', weight: 0.6 }];
  check('Warning at 60% telecom', sectorTip_(spread, list) !== null, true);
  check('No warning at 50% or less', sectorTip_([{ code: 'SCEM', weight: 0.5 }, { code: 'ETEL', weight: 0.5 }], list), null);
  check('Short purification text', purificationText_('SCEM', list, { byCode: {} }).short, '2.08%');
  check('Islamic bank purification text', purificationText_('ADIB', list, null).short, 'n/a (Islamic bank)');
  const yahoo = { chart: { result: [{ meta: { gmtoffset: 7200 }, timestamp: [1798012800, 1798099200],
    indicators: { quote: [{ open: [82, 83], high: [83, 84], low: [81, 82], close: [82.19, null], volume: [77084, null] }],
      adjclose: [{ adjclose: [82.19, null] }] } }] } };
  const bars = yahooBars_(yahoo, 'SCEM.CA');
  check('Yahoo: day without a close skipped', bars.length, 1);
  check('Yahoo: Cairo date', bars[0].date, '2026-12-23');
  check('Yahoo: close', bars[0].close, 82.19);
  const failed = results.filter(r => r.startsWith('✗')).length;
  const text = `${results.length - failed} passed, ${failed} failed\n` + results.join('\n');
  console.log(text);
  notify_('Market list self-test', text);
  return failed;
}

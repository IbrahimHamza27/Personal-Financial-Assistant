/**
 * Personal Finance — Phase 2: Dashboard, Credit card, Valu and Planned tabs.
 *
 * Add this as a SECOND file in the same Apps Script project as Setup.gs
 * (it reuses Setup.gs constants and helpers). Then run setupPhase2 once.
 *
 * Safe to run again: what you typed (card inputs, statement amounts, Valu amounts,
 * planned items) is kept; formulas and the Dashboard are rebuilt.
 *
 * Money rules kept from Phase 1:
 *   - Spending = Expense entries only. Income = Income entries only.
 *   - Transfers (e.g. paying the card or Valu) and loans never count as spending or income.
 */

const P2_TAB = { DASH: 'Dashboard', CALC: 'Calc', CARD: 'Credit card', VALU: 'Valu', PLANNED: 'Planned' };

const CARD_ACCOUNT = 'Credit card';
const VALU_ACCOUNT = 'Valu';
const THNDR_ACCOUNT = 'Thndr cash';

const CARD_LIMIT = 97600;
const CARD_STATEMENT_DAY = 15;
const CARD_DUE_DAY = 5;
const CARD_STATEMENT_ROWS = 24;
const CARD_TABLE_FIRST_ROW = 23;

// Valu plan: 20 installments of 7,220 then a final one of 2,800, paid between the 1st and 3rd of each month.
const VALU_FIRST_YEAR = 2027;
const VALU_FIRST_MONTH = 1;
const VALU_DUE_DAY = 3;
const VALU_AMOUNTS = Array(20).fill(7220).concat([2800]);
const VALU_FIRST_ROW = 6;
const VALU_LAST_ROW = VALU_FIRST_ROW + VALU_AMOUNTS.length - 1;

const PLANNED_FIRST_ROW = 5;
const PLANNED_LAST_ROW = 200;

const EGP_FORMAT = '#,##0';
const DATE_FORMAT = 'ddd d mmm yyyy';
const INPUT_COLOR = '#fff2cc';
const HEADING_COLOR = '#e8eaed';

// Columns of the hidden "Calc" tab, which mirrors Entries with one clean date per entry.
const CALC = {
  date: 'Calc!$A$2:$A',
  type: 'Calc!$B$2:$B',
  amount: 'Calc!$C$2:$C',
  paidWith: 'Calc!$E$2:$E',
  to: 'Calc!$G$2:$G',
};

function setupPhase2() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const entries = ss.getSheetByName(TAB.ENTRIES);
  if (!entries) {
    notify_('Run Phase 1 first', 'The Entries tab is missing. Click Finance > Set up / repair, then run this again.');
    return;
  }
  ss.setSpreadsheetTimeZone('Africa/Cairo');
  buildCalcTab_(ss, entries);
  buildCardTab_(ss);
  buildValuTab_(ss);
  buildPlannedTab_(ss);
  buildDashboard_(ss);
  notify_('Phase 2 ready', 'Open the Dashboard tab. Then fill in the yellow cells on the Credit card tab.');
}

// ---------- Calc (hidden helper) ----------

function buildCalcTab_(ss, entries) {
  const sheet = ss.getSheetByName(P2_TAB.CALC) || ss.insertSheet(P2_TAB.CALC);
  sheet.clear();
  const col = phase2EntryColumns_(entries);
  const r = c => `Entries!${c}2:${c}`;
  const whenFilled = value => `=ARRAYFORMULA(IF(${r(col.type)}="",,${value}))`;

  sheet.getRange('A1:H1').setValues([['Date', 'Type', 'Amount', 'Category', 'Paid with', 'From', 'To', 'Income source']]);
  // Empty form date = the day the entry was submitted (column A of Entries is the form timestamp).
  sheet.getRange('A2').setFormula(whenFilled(`IF(ISNUMBER(${r(col.date)}),INT(${r(col.date)}),INT(${r('A')}))`));
  sheet.getRange('B2').setFormula(whenFilled(r(col.type)));
  sheet.getRange('C2').setFormula(whenFilled(`IF(ISNUMBER(${r(col.amount)}),${r(col.amount)},0)`));
  sheet.getRange('D2').setFormula(whenFilled(r(col.category)));
  sheet.getRange('E2').setFormula(whenFilled(r(col.paidWith)));
  sheet.getRange('F2').setFormula(whenFilled(r(col.from)));
  sheet.getRange('G2').setFormula(whenFilled(r(col.to)));
  sheet.getRange('H2').setFormula(whenFilled(r(col.source)));
  sheet.getRange('A2:A').setNumberFormat('yyyy-mm-dd');
  sheet.hideSheet();
}

function phase2EntryColumns_(entries) {
  const headers = entries.getRange(1, 1, 1, entries.getLastColumn()).getValues()[0].map(String);
  const find = title => {
    const index = headers.indexOf(title);
    if (index === -1) throw new Error('Column "' + title + '" is missing from the Entries tab.');
    return columnLetter_(index + 1);
  };
  return {
    amount: find(Q.AMOUNT), type: find(Q.TYPE), date: find(Q.DATE), category: find(Q.CATEGORY),
    paidWith: find(Q.PAID_WITH), from: find(Q.FROM), to: find(Q.TO), source: find(Q.SOURCE),
  };
}

// ---------- Credit card ----------

function buildCardTab_(ss) {
  let sheet = ss.getSheetByName(P2_TAB.CARD);
  if (!sheet) {
    sheet = ss.insertSheet(P2_TAB.CARD);
    sheet.getRange('A1').setValue('Credit card (EGP)').setFontWeight('bold').setFontSize(14);
    sheet.getRange('A2').setValue('Yellow cells are yours to fill. Everything else is calculated.');
    sheet.getRange('A4:B6').setValues([
      ['Credit limit', CARD_LIMIT],
      ['Statement day (each month)', CARD_STATEMENT_DAY],
      ['Payment due day (the month after the statement)', CARD_DUE_DAY],
    ]);
    sheet.getRange('B4:B6').setBackground(INPUT_COLOR);

    const header = CARD_TABLE_FIRST_ROW - 1;
    sheet.getRange(header, 1, 1, 3)
      .setValues([['Statement date', 'Statement amount (copy from bank app)', 'Minimum payment (optional)']])
      .setFontWeight('bold');
    const start = latestStatementMonth_();
    const dates = [];
    for (let i = 0; i < CARD_STATEMENT_ROWS; i++) {
      dates.push([`=DATE(${start.year},${start.month + i},${CARD_STATEMENT_DAY})`]);
    }
    sheet.getRange(CARD_TABLE_FIRST_ROW, 1, CARD_STATEMENT_ROWS, 1).setFormulas(dates).setNumberFormat(DATE_FORMAT);
    sheet.getRange(CARD_TABLE_FIRST_ROW, 2, CARD_STATEMENT_ROWS, 2).setNumberFormat(EGP_FORMAT).setBackground(INPUT_COLOR);
  }

  const t = CARD_TABLE_FIRST_ROW;
  const statementCell = col => `INDEX(${col}${t}:${col},MATCH(B8,A${t}:A,0))`;
  const rows = [
    ['Latest statement date', `=IF(DAY(TODAY())>=B5,DATE(YEAR(TODAY()),MONTH(TODAY()),B5),DATE(YEAR(TODAY()),MONTH(TODAY())-1,B5))`, DATE_FORMAT],
    ['Payment due date for that statement', '=DATE(YEAR(B8),MONTH(B8)+1,B6)', DATE_FORMAT],
    ['Statement amount', `=IFERROR(IF(${statementCell('B')}="","",${statementCell('B')}),"")`, EGP_FORMAT],
    ['Minimum payment', `=IFERROR(IF(${statementCell('C')}="","Pay the full amount",${statementCell('C')}),"Pay the full amount")`, EGP_FORMAT],
    ['Paid since the statement', `=SUMIFS(${CALC.amount},${CALC.type},"${TYPE.TRANSFER}",${CALC.to},"${CARD_ACCOUNT}",${CALC.date},">"&B8)`, EGP_FORMAT],
    ['Still to pay on this statement', '=IF(B10="",0,MAX(0,B10-B12))', EGP_FORMAT],
    ['Status', '=IF(B10="","Enter the "&TEXT(B8,"d mmm")&" statement amount in the table below",IF(B13=0,"Paid in full ✓",IF(TODAY()>B9,"OVERDUE — pay now",(B9-TODAY())&" days left to pay")))', EGP_FORMAT],
    ['Owed now (including new purchases)', `=IFERROR(INDEX(Accounts!$F$5:$F$54,MATCH("${CARD_ACCOUNT}",Accounts!$A$5:$A$54,0)),0)`, EGP_FORMAT],
    ['Available to spend', '=B4-B15', EGP_FORMAT],
    ['Usage (try to stay under 30%)', '=IF(B4>0,B15/B4,0)', '0%'],
    ['Spent since the statement (logged)', `=SUMIFS(${CALC.amount},${CALC.type},"${TYPE.EXPENSE}",${CALC.paidWith},"${CARD_ACCOUNT}",${CALC.date},">"&B8)`, EGP_FORMAT],
  ];
  rows.forEach(([label, formula, format], i) => {
    const row = 8 + i;
    sheet.getRange(row, 1).setValue(label);
    sheet.getRange(row, 2).setFormula(formula).setNumberFormat(format);
  });
  sheet.getRange('A20').setValue('Pay the full statement amount by the due date to avoid interest. ' +
    'A purchase made near the statement day may appear on the next statement.');
  sheet.setColumnWidth(1, 330);
  sheet.setColumnWidths(2, 2, 230);
}

function latestStatementMonth_() {
  const [year, month, day] = Utilities.formatDate(new Date(), 'Africa/Cairo', 'yyyy-M-d').split('-').map(Number);
  if (day >= CARD_STATEMENT_DAY) return { year, month };
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

// ---------- Valu ----------

function buildValuTab_(ss) {
  let sheet = ss.getSheetByName(P2_TAB.VALU);
  if (!sheet) {
    sheet = ss.insertSheet(P2_TAB.VALU);
    sheet.getRange('A1').setValue('Valu installments (EGP)').setFontWeight('bold').setFontSize(14);
    sheet.getRange('A4').setValue('Log each payment as a Transfer to "Valu" in the form. ' +
      'Installments are ticked in order automatically. Pay between the 1st and the 3rd of each month.');
    sheet.getRange(VALU_FIRST_ROW - 1, 1, 1, 5)
      .setValues([['#', 'Due by (pay from the 1st)', 'Amount', 'Running total', 'Status']])
      .setFontWeight('bold');
    const rows = VALU_AMOUNTS.map((amount, i) => [
      i + 1, `=DATE(${VALU_FIRST_YEAR},${VALU_FIRST_MONTH + i},${VALU_DUE_DAY})`, amount,
    ]);
    sheet.getRange(VALU_FIRST_ROW, 1, rows.length, 3).setValues(rows);
    sheet.getRange(VALU_FIRST_ROW, 2, rows.length, 1).setNumberFormat(DATE_FORMAT);
    sheet.getRange(VALU_FIRST_ROW, 3, rows.length, 1).setBackground(INPUT_COLOR);
  }

  sheet.getRange('A2').setValue('Paid so far (all Transfers to Valu)');
  sheet.getRange('B2').setFormula(
    `=SUMIFS(${CALC.amount},${CALC.type},"${TYPE.TRANSFER}",${CALC.to},"${VALU_ACCOUNT}")`);
  sheet.getRange('A3').setValue('Plan total');
  sheet.getRange('B3').setFormula(`=SUM(C${VALU_FIRST_ROW}:C${VALU_LAST_ROW})`);

  const running = [];
  const status = [];
  for (let r = VALU_FIRST_ROW; r <= VALU_LAST_ROW; r++) {
    running.push([`=SUM($C$${VALU_FIRST_ROW}:C${r})`]);
    status.push([`=IF($B$2>=D${r},"Paid ✓",IF($B$2>D${r}-C${r},"Part paid",` +
      `IF(TODAY()>B${r},"OVERDUE",IF(B${r}-TODAY()<=5,"Due soon","Upcoming"))))`]);
  }
  sheet.getRange(VALU_FIRST_ROW, 4, running.length, 1).setFormulas(running);
  sheet.getRange(VALU_FIRST_ROW, 5, status.length, 1).setFormulas(status);
  sheet.getRange('B2:B3').setNumberFormat(EGP_FORMAT);
  sheet.getRange(VALU_FIRST_ROW, 3, VALU_AMOUNTS.length, 2).setNumberFormat(EGP_FORMAT);
  sheet.setColumnWidth(1, 300);
  sheet.setColumnWidths(2, 4, 170);
}

// ---------- Planned purchases ----------

function buildPlannedTab_(ss) {
  let sheet = ss.getSheetByName(P2_TAB.PLANNED);
  const first = PLANNED_FIRST_ROW;
  const last = PLANNED_LAST_ROW;
  const count = last - first + 1;
  if (!sheet) {
    sheet = ss.insertSheet(P2_TAB.PLANNED);
    sheet.getRange('A1').setValue('Planned bills, needs and wants (EGP)').setFontWeight('bold').setFontSize(14);
    sheet.getRange('A2').setValue('Fill columns A–G. Nothing here counts as spending until you pay and log it in the form. ' +
      'Then set Status to Done.');
    sheet.getRange(first - 1, 1, 1, 7).setValues([[
      'Item', 'Estimated price', 'Type (Bill / Need / Want)', 'Priority (1 = most important … 5)',
      'Get by (date)', 'Status (Planned / Done / Dropped)', 'Note',
    ]]).setFontWeight('bold');

    const list = values => SpreadsheetApp.newDataValidation().requireValueInList(values, true).build();
    sheet.getRange(first, 2, count, 1).setNumberFormat(EGP_FORMAT);
    sheet.getRange(first, 3, count, 1).setDataValidation(list(['Bill', 'Need', 'Want']));
    sheet.getRange(first, 4, count, 1).setDataValidation(list(['1', '2', '3', '4', '5']));
    sheet.getRange(first, 5, count, 1).setNumberFormat(DATE_FORMAT)
      .setDataValidation(SpreadsheetApp.newDataValidation().requireDate().build());
    sheet.getRange(first, 6, count, 1).setDataValidation(list(['Planned', 'Done', 'Dropped']));
    sheet.setFrozenRows(first - 1);
    sheet.setColumnWidth(1, 240);
    sheet.setColumnWidths(2, 6, 150);
  }

  sheet.getRange(first - 1, 9, 1, 7).setValues([[
    'Suggested order (auto)', 'Price', 'Type', 'Priority', 'Get by', 'Days left', 'Running total',
  ]]).setFontWeight('bold');
  // Order: Bills first, then Needs, then Wants; inside each, the nearest "get by" date, then the priority.
  const R = c => `${c}${first}:${c}${last}`;
  sheet.getRange(first, 9).setFormula(
    '=IFERROR(ARRAYFORMULA(LET(' +
    `item,${R('A')},price,IF(ISNUMBER(${R('B')}),${R('B')},0),kind,${R('C')},` +
    `prio,IF(ISNUMBER(${R('D')}),${R('D')},IFERROR(VALUE(${R('D')}),5)),` +
    `due,IF(ISNUMBER(${R('E')}),${R('E')},DATE(2100,1,1)),` +
    'rank,IF(kind="Bill",1,IF(kind="Need",2,3)),' +
    `t,SORT(FILTER({item,price,kind,prio,due,rank},item<>"",${R('F')}<>"Done",${R('F')}<>"Dropped"),6,TRUE,5,TRUE,4,TRUE),` +
    'd,INDEX(t,0,5),none,d=DATE(2100,1,1),' +
    '{INDEX(t,0,1),INDEX(t,0,2),INDEX(t,0,3),INDEX(t,0,4),IF(none,"",d),IF(none,"",d-TODAY()),' +
    'MMULT(IF(SEQUENCE(ROWS(t))>=TRANSPOSE(SEQUENCE(ROWS(t))),1,0),INDEX(t,0,2))})),"Nothing planned yet")');
  sheet.getRange(first, 10, count, 1).setNumberFormat(EGP_FORMAT);
  sheet.getRange(first, 13, count, 1).setNumberFormat(DATE_FORMAT);
  sheet.getRange(first, 14, count, 1).setNumberFormat('0');
  sheet.getRange(first, 15, count, 1).setNumberFormat(EGP_FORMAT);
  sheet.setColumnWidth(9, 240);
}

// ---------- Dashboard ----------

function buildDashboard_(ss) {
  let sheet = ss.getSheetByName(P2_TAB.DASH);
  if (sheet) {
    sheet.getCharts().forEach(chart => sheet.removeChart(chart));
    sheet.clear();
  } else {
    sheet = ss.insertSheet(P2_TAB.DASH);
  }
  ss.setActiveSheet(sheet);
  ss.moveActiveSheet(1);

  let row = 1;
  const heading = text => {
    sheet.getRange(row, 1, 1, 2).setBackground(HEADING_COLOR).setFontWeight('bold');
    sheet.getRange(row, 1).setValue(text);
    return row++;
  };
  const line = (label, formula, format) => {
    sheet.getRange(row, 1).setValue(label);
    sheet.getRange(row, 2).setFormula(formula).setNumberFormat(format || EGP_FORMAT);
    return row++;
  };
  // A formula that fills several rows below it; the rows are reserved so sections never overlap.
  const block = (formula, rows) => {
    const start = row;
    sheet.getRange(start, 1).setFormula(formula);
    sheet.getRange(start, 2, rows, 1).setNumberFormat(EGP_FORMAT);
    row += rows;
    return start;
  };
  const spent = (from, to) =>
    `SUMIFS(${CALC.amount},${CALC.type},"${TYPE.EXPENSE}",${CALC.date},">="&${from},${CALC.date},"<="&${to})`;
  const earned = (from, to) =>
    `SUMIFS(${CALC.amount},${CALC.type},"${TYPE.INCOME}",${CALC.date},">="&${from},${CALC.date},"<="&${to})`;
  const weekStart = '(TODAY()-WEEKDAY(TODAY(),1)+1)';
  const monthStart = '(EOMONTH(TODAY(),-1)+1)';
  const monthEnd = 'EOMONTH(TODAY(),0)';
  const groupThisMonth = column =>
    `=IFERROR(QUERY(Calc!A2:H,"select ${column}, sum(C) where B = '${TYPE.EXPENSE}' and A >= date '"&` +
    `TEXT(${monthStart},"yyyy-mm-dd")&"' group by ${column} order by sum(C) desc label sum(C) ''",0),` +
    '"Nothing spent yet this month")';
  const card = cell => `'${P2_TAB.CARD}'!${cell}`;
  const acc = 'Accounts!$A$5:$A$54';
  const kinds = 'Accounts!$B$5:$B$54';
  const bal = 'Accounts!$F$5:$F$54';

  sheet.getRange(row, 1).setValue('My money — dashboard (EGP)').setFontWeight('bold').setFontSize(14);
  sheet.getRange(row, 2).setFormula('=TODAY()').setNumberFormat(DATE_FORMAT);
  row += 2;

  heading('MONEY NOW');
  line('Net position (stocks added in Phase 4)', '=Accounts!B1');
  const cashRow = line('Cash + bank (ready to spend)',
    `=SUMIF(${kinds},"${KIND.HAVE}",${bal})-SUMIF(${acc},"${THNDR_ACCOUNT}",${bal})`);
  block(`=IFERROR(ARRAY_CONSTRAIN(ARRAYFORMULA(FILTER({${acc}&IF(${kinds}="${KIND.OWE}"," (owed)",""),${bal}},${acc}<>"")),12,2),"")`, 12);
  row++;

  heading('SPENDING (transfers and loans not counted)');
  line('This week (Sunday → today)', `=${spent(weekStart, 'TODAY()')}`);
  line('This month', `=${spent(monthStart, monthEnd)}`);
  line('Last month', `=${spent('(EOMONTH(TODAY(),-2)+1)', 'EOMONTH(TODAY(),-1)')}`);
  const incomeRow = line('Income this month', `=${earned(monthStart, monthEnd)}`);
  line('Income minus spending (this month)', `=B${incomeRow}-B${incomeRow - 2}`);
  row++;

  heading('BY CATEGORY (this month)');
  const categoryRow = block(`=ARRAY_CONSTRAIN(${groupThisMonth('D').slice(1)},16,2)`, 16);
  heading('BY PAYMENT METHOD (this month)');
  block(`=ARRAY_CONSTRAIN(${groupThisMonth('E').slice(1)},6,2)`, 6);
  row++;

  heading('CREDIT CARD');
  line('Owed now', `=${card('B15')}`);
  line('Available to spend', `=${card('B16')}`);
  line('Usage (aim under 30%)', `=${card('B17')}`, '0%');
  line('Spent since the statement', `=${card('B18')}`);
  line('Statement amount', `=IF(${card('B10')}="","Not entered",${card('B10')})`);
  line('Still to pay', `=${card('B13')}`);
  line('Due date', `=${card('B9')}`, DATE_FORMAT);
  line('Status', `=${card('B14')}`);
  row++;

  const valuStatus = `Valu!$E$${VALU_FIRST_ROW}:$E$${VALU_LAST_ROW}`;
  const notPaid = column => `FILTER(Valu!$${column}$${VALU_FIRST_ROW}:$${column}$${VALU_LAST_ROW},${valuStatus}<>"Paid ✓")`;
  heading('VALU');
  line('Installments paid', `=COUNTIF(${valuStatus},"Paid ✓")&" of ${VALU_AMOUNTS.length}"`);
  line('Remaining to pay', '=MAX(0,Valu!B3-Valu!B2)');
  line('Months left', `=${VALU_AMOUNTS.length}-COUNTIF(${valuStatus},"Paid ✓")`, '0');
  const valuDueRow = line('Next due by', `=IFERROR(INDEX(${notPaid('B')},1),"All paid ✓")`, DATE_FORMAT);
  const valuAmountRow = line('Next amount', `=IFERROR(INDEX(${notPaid('D')},1)-Valu!B2,0)`);
  line('Next status', `=IFERROR(INDEX(${notPaid('E')},1),"")`);
  row++;

  heading('NEXT 30 DAYS');
  const cardDueRow = line('Credit card payment',
    `=IF(AND(${card('B13')}>0,${card('B9')}-TODAY()<=30),${card('B13')},0)`);
  line('Card statement entered?', `=IF(${card('B10')}="","No — enter it on the Credit card tab","Yes")`);
  line('Valu installment',
    `=IF(AND(ISNUMBER(B${valuDueRow}),B${valuDueRow}-TODAY()<=30),B${valuAmountRow},0)`);
  const totalRow = line('Total dues', `=B${cardDueRow}+B${cardDueRow + 2}`);
  line('Cash + bank now', `=B${cashRow}`);
  line('Dues covered?', `=IF(B${cashRow}>=B${totalRow},"Covered ✓","Short by "&TEXT(B${totalRow}-B${cashRow},"#,##0")&" EGP")`);
  const P = c => `Planned!$${c}$${PLANNED_FIRST_ROW}:$${c}$${PLANNED_LAST_ROW}`;
  const plannedRow = line('Planned items with a "get by" date in 30 days',
    `=ARRAYFORMULA(SUMPRODUCT((${P('A')}<>"")*(${P('F')}<>"Done")*(${P('F')}<>"Dropped")*` +
    `ISNUMBER(${P('E')})*(${P('E')}<=TODAY()+30)*IF(ISNUMBER(${P('B')}),${P('B')},0)))`);
  line('Left after dues and planned items', `=B${cashRow}-B${totalRow}-B${plannedRow}`);
  sheet.getRange(row, 1).setValue('Thndr cash is not counted here because withdrawals take time.');
  row += 2;

  heading('TOP 5 PLANNED (see the Planned tab)');
  block(`=IFERROR(ARRAY_CONSTRAIN({${P('I')},${P('J')}},5,2),"")`, 5);
  row++;

  const chart = sheet.newChart()
    .asBarChart()
    .addRange(sheet.getRange(categoryRow, 1, 16, 2))
    .setPosition(row, 1, 0, 0)
    .setOption('title', 'Spending by category (this month)')
    .setOption('legend', { position: 'none' })
    .build();
  sheet.insertChart(chart);

  sheet.setColumnWidth(1, 250);
  sheet.setColumnWidth(2, 150);
  sheet.getRange(1, 2, row, 1).setHorizontalAlignment('right');
}

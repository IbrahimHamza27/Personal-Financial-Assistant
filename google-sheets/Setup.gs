/**
 * Personal Finance — Phase 1 setup (Google Apps Script, bound to the "Personal Finance" sheet).
 *
 * What it does (safe to run more than once):
 *   1. Creates the tabs: "Start here", "Accounts", "Lists".
 *   2. Creates the private "Log money" Google Form (only the first time) and links it to this sheet.
 *   3. Renames the form's response tab to "Entries".
 *   4. Writes the balance formulas in "Accounts".
 *
 * Money rules:
 *   - Transfers move money between my own accounts; they are never income or spending.
 *   - "Loan received" adds money to an account AND adds the same amount to "Loans I owe".
 *   - For debt accounts (Credit card, Valu, Loans I owe) the balance is the amount I owe.
 */

const TAB = { START: 'Start here', ACCOUNTS: 'Accounts', LISTS: 'Lists', ENTRIES: 'Entries' };

const TYPE = { EXPENSE: 'Expense', INCOME: 'Income', TRANSFER: 'Transfer', LOAN: 'Loan received' };

const KIND = { HAVE: 'Money I have', OWE: 'Money I owe' };

const LOANS_ACCOUNT = 'Loans I owe';

// Form question titles. They become the column headers in "Entries", so formulas look them up by name.
const Q = {
  AMOUNT: 'Amount (EGP)',
  TYPE: 'Type',
  DATE: 'Date (leave empty for today)',
  NOTE: 'Note (optional)',
  CATEGORY: 'Category',
  PAID_WITH: 'Paid with',
  SOURCE: 'Income source',
  INCOME_INTO: 'Income received into',
  FROM: 'Transfer from',
  TO: 'Transfer to',
  LOAN_INTO: 'Loan received into',
  LENDER: 'Lender (who lent you the money)',
};

const DEFAULT_ACCOUNTS = [
  ['Cash', KIND.HAVE],
  ['Bank (debit card)', KIND.HAVE],
  ['Thndr cash', KIND.HAVE],
  ['Credit card', KIND.OWE],
  ['Valu', KIND.OWE],
  [LOANS_ACCOUNT, KIND.OWE],
];

const DEFAULT_CATEGORIES = [
  'Food & groceries', 'Eating out', 'Transport', 'Bills & utilities', 'Phone & internet',
  'Shopping', 'Health', 'Personal care', 'Home', 'Education', 'Entertainment',
  'Gifts & charity', 'Fees & interest', 'Other',
];

// "Loan" is deliberately not here: borrowed money is a debt, so it has its own type.
const DEFAULT_SOURCES = ['Salary', 'Gift from parents', 'Bonus', 'Refund', 'Dividend', 'Other'];

const DEFAULT_PAY_WITH = ['Cash', 'Bank (debit card)', 'Credit card'];

const ACCOUNTS_HEADER_ROW = 4;
const ACCOUNTS_FIRST_ROW = 5;

function onOpen() {
  const menu = SpreadsheetApp.getUi()
    .createMenu('Finance')
    .addItem('Set up / repair', 'setupFinance')
    .addItem('Update form lists', 'updateFormLists')
    .addItem('Show my form link', 'showFormLink')
    .addItem('Check & fix form link', 'fixFormLink');
  if (typeof showAppLink === 'function') menu.addItem('Open my app (link)', 'showAppLink');
  menu.addToUi();
}

function setupFinance() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureStartTab_(ss);
  ensureListsTab_(ss);
  ensureAccountsTab_(ss);

  const form = getOrCreateForm_(ss);
  updateFormLists();

  const entries = findOrLinkEntriesSheet_(ss, form);
  if (!entries) {
    notify_('Almost done', 'Google is still linking the form. Wait 30 seconds, then click Finance > Set up / repair again.');
    return;
  }
  writeAccountFormulas_(ss, entries);
  writeFormLinks_(ss, form);
  ss.setActiveSheet(ss.getSheetByName(TAB.START));
  notify_('Setup complete', 'Your form link is on the "Start here" tab.');
}

function updateFormLists() {
  const ss = financeSpreadsheet_();
  const forms = financeForms_(ss);
  if (!forms.length) {
    notify_('No form yet', 'Run Finance > Set up / repair first.');
    return;
  }
  forms.forEach((form, i) => syncFormLists_(ss, form, i === 0));
}

/**
 * Copies the Lists and Accounts tabs into one form's choices (categories, usual items, sources, accounts).
 * isMain: also refresh the balance formulas and the ⚡ links (only for the form linked to Entries).
 */
function syncFormLists_(ss, form, isMain) {
  const lists = ss.getSheetByName(TAB.LISTS);
  const accounts = readAccounts_(ss);
  const allAccounts = accounts.map(a => a.name);
  const moneyIHave = accounts.filter(a => a.kind === KIND.HAVE).map(a => a.name);

  // Phase 3 adds "usual items" (e.g. "Eating out › Company restaurant") under their category.
  setChoices_(form, Q.CATEGORY, typeof categoryChoices_ === 'function' ? categoryChoices_(ss) : readColumn_(lists, 1));
  setChoices_(form, Q.SOURCE, readColumn_(lists, 2));
  setChoices_(form, Q.PAID_WITH, readColumn_(lists, 3));
  setChoices_(form, Q.FROM, allAccounts);
  setChoices_(form, Q.TO, allAccounts);
  setChoices_(form, Q.INCOME_INTO, moneyIHave);
  setChoices_(form, Q.LOAN_INTO, moneyIHave);
  // Phase 4: the stock list (only if this form already has the Stock trade questions).
  if (typeof P4Q === 'object' && form.getItems().some(i => i.getTitle() === P4Q.STOCK)) updateStockChoices_(ss, form);
  // New accounts added to the Accounts tab need balance formulas too.
  if (isMain === false) return;
  const entries = ss.getSheetByName(TAB.ENTRIES);
  if (entries) writeAccountFormulas_(ss, entries);
  if (typeof refreshQuickLinks_ === 'function') refreshQuickLinks_(ss, form);
}

function showFormLink() {
  const form = getExistingForm_();
  if (!form) {
    notify_('No form yet', 'Run Finance > Set up / repair first.');
    return;
  }
  notify_('Your "Log money" form', form.getPublishedUrl());
}

// ---------- Tabs ----------

function ensureStartTab_(ss) {
  let sheet = ss.getSheetByName(TAB.START);
  if (!sheet) {
    const sheets = ss.getSheets();
    // A brand-new spreadsheet has one empty tab; reuse it instead of leaving it behind.
    if (sheets.length === 1 && sheets[0].getLastRow() === 0) {
      sheet = sheets[0].setName(TAB.START);
    } else {
      sheet = ss.insertSheet(TAB.START, 0);
    }
  }
  sheet.getRange('A1:A12').setValues([
    ['Personal Finance (EGP) — start here'],
    [''],
    ['Phone form link (open this on your phone and add it to your home screen):'],
    [''],
    ['Form editor link (laptop only, to change questions):'],
    [''],
    [''],
    ['Rules:'],
    ['• Transfer = moving your own money (Thndr → Bank, paying the credit card or Valu). It is not income or spending.'],
    ['• Loan received = borrowed money. It adds to the account AND to "Loans I owe". It is not income.'],
    ['• Paying back a loan = Transfer to "Loans I owe".'],
    ['• To add a category, source or account: edit "Lists" or "Accounts", then click Finance > Update form lists.'],
  ]);
  sheet.getRange('A1').setFontWeight('bold').setFontSize(14);
  sheet.getRange('A8').setFontWeight('bold');
  sheet.setColumnWidth(1, 900);
}

function ensureListsTab_(ss) {
  if (ss.getSheetByName(TAB.LISTS)) return;
  const sheet = ss.insertSheet(TAB.LISTS);
  const rows = Math.max(DEFAULT_CATEGORIES.length, DEFAULT_SOURCES.length, DEFAULT_PAY_WITH.length);
  const values = [['Categories', 'Income sources', 'Paid with (must match account names)']];
  for (let i = 0; i < rows; i++) {
    values.push([DEFAULT_CATEGORIES[i] || '', DEFAULT_SOURCES[i] || '', DEFAULT_PAY_WITH[i] || '']);
  }
  sheet.getRange(1, 1, values.length, 3).setValues(values);
  sheet.getRange(1, 1, 1, 3).setFontWeight('bold');
  sheet.setFrozenRows(1);
  sheet.setColumnWidths(1, 3, 260);
}

function ensureAccountsTab_(ss) {
  if (ss.getSheetByName(TAB.ACCOUNTS)) return;
  const sheet = ss.insertSheet(TAB.ACCOUNTS);
  sheet.getRange('A1:A3').setValues([
    ['Net position (EGP, stocks added in Phase 4)'],
    ['Entries to check (should be 0: transfers with a missing or identical from/to, or amounts that are not numbers)'],
    ['Enter each account\'s balance as of the day you start, then log everything from that day on. For debts, enter what you owe.'],
  ]);
  sheet.getRange(ACCOUNTS_HEADER_ROW, 1, 1, 7).setValues([[
    'Account', 'Kind', 'Opening balance', 'Money in', 'Money out', 'Current balance', 'What "in/out" means',
  ]]);
  const rows = DEFAULT_ACCOUNTS.map(([name, kind]) => [
    name, kind, '', '', '', '',
    kind === KIND.OWE ? 'In = payments toward this debt; Out = new spending or borrowing' : 'In = money added; Out = money spent or moved out',
  ]);
  sheet.getRange(ACCOUNTS_FIRST_ROW, 1, rows.length, 7).setValues(rows);

  const kindRule = SpreadsheetApp.newDataValidation().requireValueInList([KIND.HAVE, KIND.OWE], true).build();
  sheet.getRange(ACCOUNTS_FIRST_ROW, 2, 50, 1).setDataValidation(kindRule);
  sheet.getRange(ACCOUNTS_FIRST_ROW, 3, 50, 4).setNumberFormat('#,##0.00');
  sheet.getRange('B1').setNumberFormat('#,##0.00');
  sheet.getRange(ACCOUNTS_HEADER_ROW, 1, 1, 7).setFontWeight('bold');
  sheet.getRange('A1:B2').setFontWeight('bold');
  sheet.setFrozenRows(ACCOUNTS_HEADER_ROW);
  sheet.setColumnWidth(1, 330);
  sheet.setColumnWidths(2, 5, 140);
  sheet.setColumnWidth(7, 430);
}

// ---------- Form ----------

function getExistingForm_() {
  // The form linked to Entries is the one whose answers are counted, so it always wins.
  const linked = linkedForm_(financeSpreadsheet_());
  if (linked) return linked;
  return formFromProperty_();
}

function formFromProperty_() {
  const id = PropertiesService.getDocumentProperties().getProperty('FORM_ID');
  if (!id) return null;
  // Google sometimes fails for a moment; retry before giving up.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return FormApp.openById(id);
    } catch (e) {
      if (attempt < 2) Utilities.sleep(1500);
    }
  }
  return null;
}

/** The Finance spreadsheet, also when the code runs from the web app (no "active" sheet there). */
function financeSpreadsheet_() {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : null;
}

/** The form whose answers land in the Entries tab, or null. */
function linkedForm_(ss) {
  const entries = ss && ss.getSheetByName(TAB.ENTRIES);
  const url = entries && entries.getFormUrl();
  if (!url) return null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return FormApp.openByUrl(url);
    } catch (e) {
      if (attempt < 2) Utilities.sleep(1500);
    }
  }
  return null;
}

/** Every form to keep in step: the one linked to Entries first, then an older saved one if it is different. */
function financeForms_(ss) {
  const forms = [];
  const linked = linkedForm_(ss);
  if (linked) forms.push(linked);
  const saved = formFromProperty_();
  if (saved && !forms.some(f => f.getId() === saved.getId())) forms.push(saved);
  return forms;
}

function getOrCreateForm_(ss) {
  const existing = getExistingForm_();
  if (existing) return existing;

  // Never make a second form by accident: a second form writes to a new "Form Responses" tab that nothing counts.
  const entries = ss.getSheetByName(TAB.ENTRIES);
  const linkedUrl = entries && entries.getFormUrl();
  if (linkedUrl) {
    const linked = FormApp.openByUrl(linkedUrl);
    PropertiesService.getDocumentProperties().setProperty('FORM_ID', linked.getId());
    return linked;
  }
  if (PropertiesService.getDocumentProperties().getProperty('FORM_ID')) {
    throw new Error('Google could not open your form just now. Wait a minute and try again. No new form was created.');
  }

  const form = FormApp.create('Log money');
  form.setDescription('Personal finance quick entry (EGP). Private — do not share this link.')
    .setConfirmationMessage('Saved ✓')
    .setShowLinkToRespondAgain(true)
    .setAllowResponseEdits(false)
    .setPublishingSummary(false)
    .setProgressBar(false);

  form.addTextItem().setTitle(Q.AMOUNT).setHelpText('Numbers only, e.g. 150 or 75.5').setRequired(true)
    .setValidation(FormApp.createTextValidation()
      .setHelpText('Enter a number greater than 0, without commas.')
      .requireNumberGreaterThan(0)
      .build());
  const typeItem = form.addMultipleChoiceItem().setTitle(Q.TYPE).setRequired(true)
    .setHelpText('Transfer = moving your own money, e.g. Thndr → Bank or paying the credit card or Valu.');
  form.addDateItem().setTitle(Q.DATE).setRequired(false);
  form.addTextItem().setTitle(Q.NOTE).setRequired(false);

  const expensePage = form.addPageBreakItem().setTitle('Expense');
  form.addListItem().setTitle(Q.CATEGORY).setRequired(true).setChoiceValues(DEFAULT_CATEGORIES);
  form.addMultipleChoiceItem().setTitle(Q.PAID_WITH).setRequired(true).setChoiceValues(DEFAULT_PAY_WITH);

  const incomePage = form.addPageBreakItem().setTitle('Income')
    .setGoToPage(FormApp.PageNavigationType.SUBMIT); // Expense section ends here.
  form.addListItem().setTitle(Q.SOURCE).setRequired(true).setChoiceValues(DEFAULT_SOURCES);
  form.addMultipleChoiceItem().setTitle(Q.INCOME_INTO).setRequired(true).setChoiceValues(['Cash']);

  const transferPage = form.addPageBreakItem().setTitle('Transfer between my accounts')
    .setGoToPage(FormApp.PageNavigationType.SUBMIT); // Income section ends here.
  form.addListItem().setTitle(Q.FROM).setRequired(true).setChoiceValues(['Cash']);
  form.addListItem().setTitle(Q.TO).setRequired(true).setChoiceValues(['Cash']);

  const loanPage = form.addPageBreakItem().setTitle('Loan received (this is a debt, not income)')
    .setGoToPage(FormApp.PageNavigationType.SUBMIT); // Transfer section ends here.
  form.addMultipleChoiceItem().setTitle(Q.LOAN_INTO).setRequired(true).setChoiceValues(['Cash']);
  form.addTextItem().setTitle(Q.LENDER).setRequired(true);

  typeItem.setChoices([
    typeItem.createChoice(TYPE.EXPENSE, expensePage),
    typeItem.createChoice(TYPE.INCOME, incomePage),
    typeItem.createChoice(TYPE.TRANSFER, transferPage),
    typeItem.createChoice(TYPE.LOAN, loanPage),
  ]);

  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
  PropertiesService.getDocumentProperties().setProperty('FORM_ID', form.getId());
  return form;
}

function setChoices_(form, title, values) {
  if (values.length === 0) return;
  const item = form.getItems().find(i => i.getTitle() === title);
  if (!item) throw new Error('Form question not found: ' + title);
  if (item.getType() === FormApp.ItemType.LIST) {
    item.asListItem().setChoiceValues(values);
  } else if (item.getType() === FormApp.ItemType.MULTIPLE_CHOICE) {
    item.asMultipleChoiceItem().setChoiceValues(values);
  }
}

function findOrLinkEntriesSheet_(ss, form) {
  const named = ss.getSheetByName(TAB.ENTRIES);
  if (named && named.getFormUrl()) return named;

  // Google adds the linked response tab a few seconds after linking.
  for (let attempt = 0; attempt < 10; attempt++) {
    SpreadsheetApp.flush();
    const linked = ss.getSheets().find(s => {
      const url = s.getFormUrl();
      return url && url.indexOf(form.getId()) !== -1;
    });
    if (linked) {
      linked.setName(TAB.ENTRIES);
      linked.setFrozenRows(1);
      return linked;
    }
    Utilities.sleep(2000);
  }
  return null;
}

// ---------- Repair: answers landing in a "Form Responses" tab ----------

/**
 * Finance > Check & fix form link.
 * Keeps the form linked to "Entries", copies answers from any extra "Form Responses" tab into Entries
 * (skipping duplicates), closes the extra form with a message pointing to the right link, and updates all links.
 */
function fixFormLink() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const entries = ss.getSheetByName(TAB.ENTRIES);
  const entriesUrl = entries && entries.getFormUrl();
  if (!entriesUrl) {
    notify_('Cannot fix automatically', 'The "Entries" tab is not linked to a form. Nothing was changed — tell your assistant what you see.');
    return;
  }
  const keep = FormApp.openByUrl(entriesUrl);
  const props = PropertiesService.getDocumentProperties();
  const linksOk = props.getProperty('FORM_ID') === keep.getId();
  const strays = ss.getSheets().filter(s => s.getSheetId() !== entries.getSheetId() && s.getFormUrl());
  if (!strays.length && linksOk) {
    notify_('All good ✓', 'Every answer goes to the Entries tab and is counted.\nYour form link: ' + keep.getPublishedUrl());
    return;
  }

  const found = strays.map(s => `• Tab "${s.getName()}": ${Math.max(0, s.getLastRow() - 1)} answer(s) not counted`);
  if (!linksOk) found.push('• Your links on "Start here" point to a different form than the one linked to Entries.');
  if (!confirm_('Fix the form link?', 'I found:\n' + found.join('\n') +
    '\n\nI will copy those answers into Entries (no duplicates), close the extra form with a message showing ' +
    'the right link, and update your links. Continue?')) return;

  props.setProperty('FORM_ID', keep.getId());
  const widthBefore = entries.getLastColumn();
  // The kept form gets every question the app needs before copying (each adds a column to Entries).
  if (typeof addMustHaveQuestion_ === 'function') addMustHaveQuestion_(ss);
  if (typeof addStockTradeSection_ === 'function') addStockTradeSection_(ss);
  updateFormLists();

  let copied = 0;
  const notes = [];
  strays.forEach(s => {
    const result = copyStrayAnswers_(entries, s);
    if (result.missing.length) {
      notes.push(`"${s.getName()}" was NOT copied: Entries has no column for ${result.missing.join(', ')}.`);
      return;
    }
    copied += result.copied;
    try {
      const stray = FormApp.openByUrl(s.getFormUrl());
      if (stray.getId() !== keep.getId()) {
        stray.setAcceptingResponses(false)
          .setCustomClosedFormMessage('This form has moved. Please use the new link: ' + keep.getPublishedUrl());
        stray.removeDestination();
      }
    } catch (e) {
      notes.push(`Could not close the form behind "${s.getName()}" (${e.message}).`);
    }
    s.setName(uniqueSheetName_(ss, 'Old responses (copied)'));
    s.hideSheet();
  });

  writeFormLinks_(ss, keep);
  if (entries.getLastColumn() !== widthBefore) {
    notes.push('New questions were added to your form: please run Finance tools > Rebuild Phase 2 + 3 tabs once.');
  }
  notify_('Form link fixed ✓', `${copied} answer(s) copied into Entries and now counted.\n` +
    'Use ONLY this link from now on (update your phone home-screen shortcut and ⚡ links):\n' + keep.getPublishedUrl() +
    (notes.length ? '\n\n' + notes.join('\n') : ''));
}

/** Copies rows from a stray response tab into Entries by matching column titles. Skips rows already in Entries. */
function copyStrayAnswers_(entries, stray) {
  const data = stray.getDataRange().getValues();
  const head = data.shift().map(h => String(h).trim());
  const rows = data.filter(r => r.some(v => v !== ''));
  const used = head.filter((h, c) => h && rows.some(r => r[c] !== ''));

  let target = [];
  let missing = used;
  for (let attempt = 0; attempt < 10 && missing.length; attempt++) {
    SpreadsheetApp.flush();
    target = entries.getRange(1, 1, 1, entries.getLastColumn()).getValues()[0].map(h => String(h).trim());
    missing = used.filter(h => target.indexOf(h) === -1);
    if (missing.length) Utilities.sleep(2000);
  }
  if (missing.length) return { copied: 0, missing };

  const key = r => r.map(v => (v instanceof Date ? v.getTime() : String(v).trim())).join('|');
  const width = target.length;
  const existing = new Set();
  if (entries.getLastRow() > 1) {
    entries.getRange(2, 1, entries.getLastRow() - 1, width).getValues().forEach(r => existing.add(key(r)));
  }
  const toAdd = [];
  rows.forEach(r => {
    const out = new Array(width).fill('');
    head.forEach((h, c) => {
      const at = h ? target.indexOf(h) : -1;
      if (at !== -1) out[at] = r[c];
    });
    if (!existing.has(key(out))) {
      existing.add(key(out));
      toAdd.push(out);
    }
  });
  if (toAdd.length) entries.getRange(entries.getLastRow() + 1, 1, toAdd.length, width).setValues(toAdd);
  return { copied: toAdd.length, missing: [] };
}

function uniqueSheetName_(ss, base) {
  let name = base;
  for (let n = 2; ss.getSheetByName(name); n++) name = `${base} ${n}`;
  return name;
}

/** Yes/No question in the sheet. When run from the script editor (no dialog possible) it continues. */
function confirm_(title, text) {
  try {
    const ui = SpreadsheetApp.getUi();
    return ui.alert(title, text, ui.ButtonSet.YES_NO) === ui.Button.YES;
  } catch (e) {
    return true;
  }
}

function writeFormLinks_(ss, form) {
  const sheet = ss.getSheetByName(TAB.START);
  sheet.getRange('A4').setValue(form.getPublishedUrl());
  sheet.getRange('A6').setValue(form.getEditUrl());
}

// ---------- Balances ----------

function writeAccountFormulas_(ss, entries) {
  const sheet = ss.getSheetByName(TAB.ACCOUNTS);
  const col = entriesColumns_(entries);
  const range = c => `Entries!$${c}$2:$${c}`;
  const sumOf = (type, accountCol, row) =>
    `SUMIFS(${range(col.amount)},${range(col.type)},"${type}",${range(accountCol)},$A${row})`;

  const accounts = readAccounts_(ss);
  accounts.forEach(account => {
    const r = account.row;
    const moneyIn = [
      sumOf(TYPE.INCOME, col.incomeInto, r),
      sumOf(TYPE.LOAN, col.loanInto, r),
      sumOf(TYPE.TRANSFER, col.to, r),
    ];
    const moneyOut = [
      sumOf(TYPE.EXPENSE, col.paidWith, r),
      sumOf(TYPE.TRANSFER, col.from, r),
      // Every loan received also becomes money owed in "Loans I owe".
      `IF($A${r}="${LOANS_ACCOUNT}",SUMIFS(${range(col.amount)},${range(col.type)},"${TYPE.LOAN}"),0)`,
    ];
    // Phase 4: buying shares takes money out of "Thndr cash", selling puts it back.
    const stocks = typeof stockCashFlows_ === 'function' ? stockCashFlows_(ss, account, range, col) : null;
    if (stocks) {
      moneyIn.push(stocks.in);
      moneyOut.push(stocks.out);
    }
    sheet.getRange(r, 4).setFormula(`=ROUND(${moneyIn.join('+')},2)`);
    sheet.getRange(r, 5).setFormula(`=ROUND(${moneyOut.join('+')},2)`);
    sheet.getRange(r, 6).setFormula(
      `=ROUND(IF($B${r}="${KIND.OWE}",$C${r}+$E${r}-$D${r},$C${r}+$D${r}-$E${r}),2)`);
  });

  const last = ACCOUNTS_FIRST_ROW + 49;
  sheet.getRange('B1').setFormula(
    `=ROUND(SUMIF($B$${ACCOUNTS_FIRST_ROW}:$B$${last},"${KIND.HAVE}",$F$${ACCOUNTS_FIRST_ROW}:$F$${last})` +
    `-SUMIF($B$${ACCOUNTS_FIRST_ROW}:$B$${last},"${KIND.OWE}",$F$${ACCOUNTS_FIRST_ROW}:$F$${last}),2)`);
  const isTransfer = `(${range(col.type)}="${TYPE.TRANSFER}")`;
  const badPair = `((${range(col.from)}="")+(${range(col.to)}="")+(${range(col.from)}=${range(col.to)})>0)`;
  // Entries with an amount that is not a number would be silently skipped by SUMIFS, so count them too.
  const notNumbers = `(COUNTA(${range(col.type)})-COUNT(${range(col.amount)}))`;
  sheet.getRange('B2').setFormula(`=ARRAYFORMULA(SUMPRODUCT(${isTransfer}*${badPair}))+${notNumbers}`);
}

function entriesColumns_(entries) {
  const headers = entries.getRange(1, 1, 1, entries.getLastColumn()).getValues()[0].map(String);
  const find = title => {
    const index = headers.indexOf(title);
    if (index === -1) throw new Error('Column "' + title + '" is missing from the Entries tab.');
    return columnLetter_(index + 1);
  };
  return {
    amount: find(Q.AMOUNT),
    type: find(Q.TYPE),
    paidWith: find(Q.PAID_WITH),
    incomeInto: find(Q.INCOME_INTO),
    from: find(Q.FROM),
    to: find(Q.TO),
    loanInto: find(Q.LOAN_INTO),
  };
}

// ---------- Helpers ----------

function readAccounts_(ss) {
  const sheet = ss.getSheetByName(TAB.ACCOUNTS);
  const lastRow = sheet.getLastRow();
  if (lastRow < ACCOUNTS_FIRST_ROW) return [];
  return sheet.getRange(ACCOUNTS_FIRST_ROW, 1, lastRow - ACCOUNTS_FIRST_ROW + 1, 2).getValues()
    .map((values, i) => ({ name: String(values[0]).trim(), kind: values[1], row: ACCOUNTS_FIRST_ROW + i }))
    .filter(a => a.name !== '');
}

function readColumn_(sheet, column) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  return sheet.getRange(2, column, lastRow - 1, 1).getValues()
    .map(r => String(r[0]).trim())
    .filter(v => v !== '');
}

function columnLetter_(n) {
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function notify_(title, message) {
  try {
    const ui = SpreadsheetApp.getUi();
    ui.alert(title, message, ui.ButtonSet.OK);
  } catch (e) {
    // Running from the Apps Script editor: no dialog available, so show a toast instead.
    SpreadsheetApp.getActiveSpreadsheet().toast(message, title, 15);
    Logger.log(title + ': ' + message);
  }
}

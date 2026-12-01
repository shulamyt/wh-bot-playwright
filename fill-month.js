// Fill Hilan attendance so every Sun–Thu day reaches at least 9:00.
// Usage:
//   node fill-month.js            -> DRY RUN: reads the calendar and prints the plan, changes nothing
//   node fill-month.js --apply    -> fills each day, checks it, and saves it
// Requires the browser started by start-browser.js and logged in.

const { chromium } = require('playwright');

const APPLY = process.argv.includes('--apply');
const TARGET = 9 * 60;          // 9:00 in minutes
const SPLIT_FIRST = 6 * 60 + 30; // first line of a split day: 08:30-15:00 (6:30)
const TYPE_WFH = '10';          // option value for "עבודה מהבית"
const MONTHS = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];

const toMin = s => { const m = /^(\d{1,2}):(\d{2})$/.exec((s || '').trim()); return m ? (+m[1]) * 60 + (+m[2]) : null; };
const toHM = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const log = (...a) => console.log(new Date().toLocaleTimeString('he-IL'), ...a);

const CALENDAR_URL = 'https://mobileye.net.hilan.co.il/Hilannetv2/Attendance/calendarpage.aspx?isOnSelf=true';

async function getPage() {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
  const ctx = b.contexts()[0];
  let page = ctx.pages().find(p => p.url().includes('mobileye.net.hilan.co.il'));
  if (!page) {
    // No Hilan tab open: open one. If you are not logged in, the login page appears; log in there.
    page = await ctx.newPage();
    await page.goto(CALENDAR_URL, { waitUntil: 'load' }).catch(() => {});
    console.log('Opened Hilan in the browser window. Log in there if asked, then run the script again.');
  }
  return { b, page };
}

async function dialogOpen(page) {
  return page.evaluate(() => { const e = document.getElementById('MPEBehavior_backgroundElement'); return !!e && getComputedStyle(e).display !== 'none'; }).catch(() => false);
}

async function closeDialog(page) {
  if (!(await dialogOpen(page))) return;
  const f = page.frames().find(x => x.url().includes('/Utils/'));
  if (f) await f.locator('text=אישור').first().click({ force: true }).catch(() => {});
  await page.waitForTimeout(2000);
  await page.waitForLoadState('load').catch(() => {});
}

// Read month/year and per-day totals from the calendar grid text.
async function readCalendar(page) {
  const txt = await page.evaluate(() => document.body.innerText);
  // The grid starts at the weekday header; the month name shown just before it is the calendar's month.
  const gridStart = txt.indexOf('ראשון');
  const end = txt.indexOf('נתוני שעון', gridStart);
  if (gridStart < 0 || end < 0) throw new Error('Could not find the calendar grid.');
  const before = txt.slice(0, gridStart);
  const hm = [...before.matchAll(/(ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר)\s+(\d{4})/g)].pop();
  if (!hm) throw new Error('Could not read month header from calendar.');
  const month = MONTHS.indexOf(hm[1]) + 1, year = +hm[2];
  const start = gridStart;
  const tokens = txt.slice(start, end).split(/\s+/).filter(Boolean);
  const totals = {};
  let lastDay = null;
  for (const t of tokens) {
    if (/^\d{1,2}$/.test(t)) { lastDay = +t; totals[lastDay] = 0; }
    else if (/^\d{1,2}:\d{2}$/.test(t) && lastDay) totals[lastDay] = toMin(t);
  }
  return { month, year, totals };
}

// Days currently shown in the editor, read from its "DD/MM יום" headers.
async function editorDays(page) {
  const txt = await page.evaluate(() => document.body.innerText);
  const i = txt.indexOf('פירוט דיווחים');
  const seg = i >= 0 ? txt.slice(i, i + 4000) : '';
  return [...new Set([...seg.matchAll(/(\d{2})\/\d{2}\s+יום/g)].map(m => +m[1]))].sort((a, b) => a - b);
}

// Select only the given day: refresh the editor, toggle off any other shown day, and check what is shown.
async function selectOnly(page, day) {
  // Day cells contain the day number and, when there are hours, the total (e.g. "13 8:10"); match the first number.
  const clickDay = async d => {
    const cells = page.locator('td.dTS');
    const n = await cells.count();
    for (let i = 0; i < n; i++) {
      const first = ((await cells.nth(i).innerText()) || '').trim().split(/\s+/)[0];
      if (first === String(d)) {
        await cells.nth(i).scrollIntoViewIfNeeded();
        await cells.nth(i).click();
        break;
      }
    }
    await page.waitForTimeout(2000); await page.waitForLoadState('load').catch(() => {});
  };
  for (let attempt = 0; attempt < 5; attempt++) {
    await page.locator('input[name*=RefreshSelectedDays]').click({ force: true });
    await page.waitForTimeout(3000); await page.waitForLoadState('load').catch(() => {});
    const shown = await editorDays(page);
    if (shown.length === 1 && shown[0] === day) return shown;
    for (const d of shown) if (d !== day) await clickDay(d);
    if (!shown.includes(day)) await clickDay(day);
  }
  throw new Error(`could not select only day ${day}`);
}

async function readRows(page) {
  return page.evaluate(() => {
    const rows = {};
    document.querySelectorAll('input[name*=ManualEntry],input[name*=ManualExit]').forEach(e => {
      const m = /row_(\d+_\d+)/.exec(e.name);
      if (!m) return;
      const k = m[1];
      rows[k] = rows[k] || { entry: '', exit: '' };
      if (e.name.includes('ManualEntry')) rows[k].entry = e.value; else rows[k].exit = e.value;
    });
    return Object.entries(rows).map(([id, v]) => ({ id, ...v }));
  });
}

async function typeTime(page, kind, id, t) {
  const el = page.locator('input[name*="' + kind + '_EmployeeReports_row_' + id + '"]');
  await el.click({ force: true });
  await page.keyboard.press('Control+A');
  for (const k of t.replace(':', '')) { await page.keyboard.press(k); await page.waitForTimeout(150); }
  await page.keyboard.press('Tab');
  await page.waitForTimeout(900);
}

async function setType(page, id) {
  await page.locator('select[name*="Symbol.SymbolId_EmployeeReports_row_' + id + '"]').selectOption(TYPE_WFH);
  await page.waitForTimeout(600);
}

async function addRow(page) {
  const before = (await readRows(page)).map(r => r.id);
  await page.locator('.fh-plus-b').first().click({ force: true });
  await page.waitForTimeout(1500);
  const added = (await readRows(page)).filter(r => !before.includes(r.id));
  if (added.length !== 1) throw new Error('Could not identify the new row');
  if ((added[0].entry && added[0].entry !== '__:__') || (added[0].exit && added[0].exit !== '__:__')) throw new Error('New row is not empty: ' + JSON.stringify(added[0]));
  return added[0].id;
}

// Decide what to add for one day. Returns a plan or a reason to skip.
function planFor(rows, total) {
  const need = TARGET - total;
  if (need <= 0) return { skip: 'already ' + toHM(total) };
  const filled = rows.filter(r => r.entry && r.exit && r.entry !== '__:__');
  const empty = rows.filter(r => !(r.entry && r.exit && r.entry !== '__:__'));
  const spans = filled.map(r => [toMin(r.entry), toMin(r.exit)]);
  if (spans.some(([a, z]) => a === null || z === null)) return { skip: 'unreadable existing rows' };
  if (rows.length === 1 && empty.length === 1 && total === 0) {
    // Empty day: 08:30-15:00 in the empty row, then 19:30 for the rest.
    const first = Math.min(SPLIT_FIRST, need);
    const rest = need - first;
    const secondStart = 19 * 60 + 30;
    if (rest > 0 && (rest % 30 !== 0 || secondStart + rest >= 24 * 60)) return { skip: 'split not possible' };
    return { mode: 'split', lines: [{ id: empty[0].id, start: 8 * 60 + 30, dur: first, reuse: true }].concat(rest > 0 ? [{ start: secondStart, dur: rest }] : []) };
  }
  if (empty.length > 0) return { skip: 'unexpected empty rows: ' + JSON.stringify(rows) };
  const dur = Math.ceil(need / 30) * 30;
  let start = 19 * 60 + 30;
  const clash = s => spans.some(([a, z]) => a < s + dur && z > s);
  if (clash(start)) start = Math.max(...spans.map(x => x[1]));
  if (clash(start) || start + dur >= 24 * 60) return { skip: 'no safe slot for ' + toHM(dur) };
  return { mode: 'add', lines: [{ start, dur }] };
}

// Enters each planned line in its own row, then checks every new line on the page.
async function fillDay(page, plan) {
  const ids = [];
  for (const line of plan.lines) {
    const id = line.reuse ? line.id : await addRow(page);
    await typeTime(page, 'ManualEntry', id, toHM(line.start));
    await typeTime(page, 'ManualExit', id, toHM(line.start + line.dur));
    await setType(page, id);
    if (await dialogOpen(page)) throw new Error('popup appeared while entering times');
    ids.push({ id, line });
  }
  const now = await readRows(page);
  for (const { id, line } of ids) {
    const r = now.find(x => x.id === id);
    if (!r || r.entry !== toHM(line.start) || r.exit !== toHM(line.start + line.dur)) {
      throw new Error(`row ${id} shows ${JSON.stringify(r)}, expected ${toHM(line.start)}-${toHM(line.start + line.dur)}`);
    }
  }
  return now;
}

async function saveAndCheck(page, day) {
  await page.locator('input[name*="btnSave"]').click({ force: true });
  await page.waitForTimeout(3500); await page.waitForLoadState('load').catch(() => {});
  await closeDialog(page);
  const cal = await readCalendar(page);
  return cal.totals[day];
}

(async () => {
  const { b, page } = await getPage();
  try {
    await closeDialog(page);
    const cal = await readCalendar(page);
    log(`Calendar shows month ${cal.month}/${cal.year}. Mode: ${APPLY ? 'APPLY (will save)' : 'DRY RUN (no changes)'}`);
    if (APPLY) {
      // Safety: you must state the month you expect, so nothing is saved into the wrong month.
      const arg = process.argv.find(a => a.startsWith('--month='));
      const expect = arg ? arg.split('=')[1] : null;
      if (!expect || +expect !== cal.month) {
        log(`Refusing to save: the calendar shows month ${cal.month}, but --month=${expect || '(missing)'} was given. Open the right month, then run again with --month=${cal.month} --apply.`);
        return;
      }
    }
    const days = Object.keys(cal.totals).map(Number).sort((a, b) => a - b);
    const plans = [];
    // Special days you want left alone, e.g. --skip=27 or --skip=27,3
    const skipArg = process.argv.find(a => a.startsWith('--skip='));
    const skipDays = skipArg ? skipArg.split('=')[1].split(',').map(Number) : [];
    for (const d of days) {
      const dow = new Date(cal.year, cal.month - 1, d).getDay(); // 0=Sun .. 5=Fri, 6=Sat
      if (dow === 5 || dow === 6) continue;
      if (skipDays.includes(d)) { log(`day ${d}: skipped (special day, --skip)`); continue; }
      if (cal.totals[d] >= TARGET) { log(`day ${d}: ${toHM(cal.totals[d])} ok`); continue; }
      plans.push(d);
    }
    const testArg = process.argv.find(a => a.startsWith('--select-test='));
    if (testArg) {
      // Read-only check: selects one day and prints what the editor shows. Saves nothing.
      const d = +testArg.split('=')[1];
      const sel = await selectOnly(page, d);
      log(`select-test: editor shows days ${JSON.stringify(sel)}`, JSON.stringify(await readRows(page)));
      return;
    }
    if (!APPLY) {
      log('Days that need hours:', plans.map(d => `${d} (${toHM(cal.totals[d])})`).join(', ') || 'none');
      log('Run again with --apply to fill them. Each day is checked before it is saved.');
      return;
    }
    for (const d of plans) {
      try {
        await closeDialog(page);
        const sel = await selectOnly(page, d);
        if (sel.length !== 1 || sel[0] !== d) { log(`day ${d}: selection mismatch ${JSON.stringify(sel)}, stopped`); continue; }
        const rows = await readRows(page);
        const total = rows.reduce((s, r) => s + ((toMin(r.exit) ?? 0) - (toMin(r.entry) ?? 0)), 0);
        const plan = planFor(rows, total);
        if (plan.skip) { log(`day ${d}: skipped (${plan.skip})`); continue; }
        await fillDay(page, plan);
        const summary = plan.lines.map(l => `${toHM(l.start)}-${toHM(l.start + l.dur)}`).join(' + ');
        log(`day ${d}: added ${summary} to existing ${toHM(total)}; values checked, saving`);
        const newTotal = await saveAndCheck(page, d);
        log(`day ${d}: saved, calendar total ${toHM(newTotal ?? 0)}`);
        if ((newTotal ?? 0) < TARGET) log(`day ${d}: WARNING total still under 9:00, check this day manually`);
      } catch (err) {
        log(`day ${d}: STOPPED - ${err.message}. Nothing more saved for this day.`);
        await closeDialog(page).catch(() => {});
      }
    }
    log('Done.');
  } finally {
    await b.close();
  }
})().catch(e => log('ERROR', e.message));

# Monthly Hilan hours filler

Fills the Hilan attendance calendar so every Sunday–Thursday reaches at least 9:00.
Fridays and Saturdays are skipped. Special days you name are left alone.

## Quick run

1. In Terminal, inside `wh-bot`, run:
   ```
   ./run-month.sh 11 27
   ```
   Change `11` to your month number, and `27` to your special days (or leave it out).
2. The script opens a Chrome window on Hilan. Log in there, switch the calendar to the month you want, then press Enter in Terminal.
3. Type `y` when it asks. Watch progress with `tail -f run.log`.

How it connects: the browser is started with a debugging port (9333), and the script connects to that port. If the browser is already open from an earlier run, the script uses it and skips step 2's opening part.

Details for each step are below.

## Files
- `run-month.sh` – **the one script you run each month.**
- `start-browser.js` – opens the browser window you log in to (called once per month).
- `fill-month.js` – the engine. `run-month.sh` calls it; you don't need to run it yourself.
- `run.log` – written during a run. Shows each day's result.
- `package.json` / `node_modules` – Playwright. Already installed. If the folder moves, run `npm install` once.

## Rules the script follows
- It never edits a row that already has times or a type. It only adds new rows.
- A day with one empty row and no hours gets two lines: 08:30–15:00 and 19:30 onward. Type: "עבודה מהבית".
- A day with existing hours gets one new line for the missing time, starting at 19:30 or after the last existing row, rounded to a half hour. Type: "עבודה מהבית".
- Times are typed digit by digit into the HH:MM field. Each day's values are read back and checked before saving.
- If a popup appears or the rows aren't what it expects, that day is stopped and nothing is saved for it.

## Each month, step by step

**1. Open the browser and log in** (Terminal, inside `wh-bot`):
```
node start-browser.js
```
A Chrome window opens on Hilan. Log in there. Leave the window open. Don't close it during a run.

**2. Switch the Hilan calendar to the month you want**, using the arrows in the browser window.

**3. Run the script**, with the month number and any special days:
```
./run-month.sh 11 27
```
- First argument: the month number (11 for November, 12 for December).
- Second argument (optional): special days to skip, separated by commas, for example `27` or `27,3`.
- The script does a dry run and shows the plan. It stops if the calendar shows a different month than the one you typed.
- Type `y` at the prompt to start filling. It runs in the background.

If you get "permission denied", run this once: `chmod +x run-month.sh`.

**4. Watch progress** in a second Terminal window:
```
tail -f run.log
```
Each day takes about a minute. The log ends with `Done.`. Press Ctrl+C to stop watching; the script keeps running.

**5. Check the calendar in Hilan yourself** when it's done. Any line in `run.log` that says `STOPPED` or `WARNING` needs a manual check.

## Things to know
- **Re-running is safe.** Days already at 9:00 or more are skipped.
- **If the calendar shows the login page**, log in again in the browser window, then run step 3 again.
- **The script fills every Sunday–Thursday under 9:00**, including days that haven't happened yet. Pass those days as special days if you don't want them touched.
- **Don't run two copies at once.**
- `run.log` contains only dates and totals, not your login.

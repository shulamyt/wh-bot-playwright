#!/bin/bash
# One command for the monthly Hilan fill.
# Usage:  ./run-month.sh <month-number> [special-days]
#   ./run-month.sh 11            -> November, no special days
#   ./run-month.sh 11 27         -> November, leave day 27 alone
#   ./run-month.sh 11 27,3      -> leave days 27 and 3 alone
# Before running: start-browser.js must be open and logged in, on the right month.

set -e
cd "$(dirname "$0")"

MONTH="$1"
SKIP="$2"
if [ -z "$MONTH" ]; then
  echo "Usage: ./run-month.sh <month-number> [special-days]"
  exit 1
fi

SKIP_ARG=""
if [ -n "$SKIP" ]; then SKIP_ARG="--skip=$SKIP"; fi

# The script talks to Chrome through its debugging port 9333.
# If Chrome isn't running with that port, open it here (start-browser.js does that).
if ! curl -s -m 5 http://127.0.0.1:9333/json/version > /dev/null; then
  echo "Opening the Hilan browser window..."
  nohup node start-browser.js > browser.log 2>&1 &
  for i in $(seq 1 30); do
    if curl -s -m 2 http://127.0.0.1:9333/json/version > /dev/null; then break; fi
    sleep 2
  done
  if ! curl -s -m 2 http://127.0.0.1:9333/json/version > /dev/null; then
    echo "The browser did not open. Check browser.log."
    exit 1
  fi
fi
read -r -p "In the Hilan window: log in, and make sure the calendar shows month $MONTH. Then press Enter here. " _

echo "== Step 1: dry run (reads only) =="
node fill-month.js
echo
echo "The calendar must show month $MONTH. If the dry run shows a different month, stop (Ctrl+C), switch the calendar, and run again."
read -r -p "Start filling month $MONTH now? [y/N] " ANSWER
if [ "$ANSWER" != "y" ] && [ "$ANSWER" != "Y" ]; then
  echo "Stopped. Nothing was saved."
  exit 0
fi

echo "== Step 2: filling in the background, log in run.log =="
nohup node fill-month.js --apply --month="$MONTH" $SKIP_ARG > run.log 2>&1 &
echo "Started (pid $!). Watch progress with:  tail -f run.log"
echo "When it says 'Done.', check the calendar yourself. Lines with STOPPED or WARNING need a manual check."

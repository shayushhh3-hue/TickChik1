# How the money is checked

## Whose arithmetic is tested

The page's own. `tests/page-src.js` cuts `model()`, `stressRun()` and their helpers out of `page/live.html` by name
and runs them in Node with the page's globals, so a check here fails when the browser would show the wrong number.
The list of names is in `scenarios/financial-calculations/index.mjs` (the same list `tests/page-math.test.js` loads);
when the page gains a helper that `model()` calls, add it there, or the scenario reports itself blocked.

The input is what the server serves the user (`/api/db/docs`), not what the lab wrote: a figure checked here has been
through saving, reading back and the server's per-user view of the shared prices.

## The oracle

Written in the lab from the house definitions, without looking at the page's code:

- a holding = quantity × its latest price × the dollar's rate of now for a dollar holding;
- a holding without a price is not in the value, and is named;
- cash = every account's cash, dollars at the rate of now;
- the portfolio = the holdings + the cash, and nothing else;
- cost = the costs of the holdings that have both a cost and a price; profit = their value less that cost;
- weights, holdings and cash together, come to 100%;
- a scenario moves each holding by its percent; cash keeps its value, except dollar cash in a dollar scenario.

Two numbers agree when they differ by at most one agora or one part in a billion, whichever is larger.

## What is checked for each synthetic portfolio

The total, the cash, every security's value (a security held in two accounts is one row in the page), that nothing is
NaN or infinite, the weights and the groups' weights, the cost, the profit, that the accounts add up to the whole,
that a 10% move of the dollar moves only what is in dollars, and seven scenarios in the calculator. The portfolios
include the awkward ones: empty, cash only, a holding of zero, a security without a price, an unknown cost, a billion
units, fractions to four digits, forty holdings.

Each run keeps a fingerprint per user (`total`, `cash`, `cost`, `pnl`). The inputs are fixed, so a fingerprint that
differs from the run before means the calculation changed, and the report says for how many portfolios. When the
change was intended, check it against the `tikchik` skill's definitions; the next run compares with the new figures.

## The deposit plan and the cash (`scenarios/plan-and-cash`)

Each user gets a small plan from the seed: two to four deposits and up to three purchases, dated on both sides of the
account's statement (thirty days back). It is saved through the API, read back, and given to the page's `cashLedger`,
`planAdj`, `model`, `depTotal` and `realizedOf`, loaded with every helper they call. The lab's own arithmetic:

- an account's cash = the statement's figure + deposits marked after it − purchases marked after it; a mark before the
  statement is already in it;
- a deposit goes to the first shekel account, in shekels; a purchase of a dollar security takes dollars, at the rate
  kept with the purchase; the two sides are compared apart when neither is below zero;
- the cash ledger, the portfolio's cash and the sum of each account's own view are one figure;
- the portfolio = the holdings, with the units bought after the statement, + that cash;
- one more deposit of ₪1,234 raises the value, the cash and the money put in by 1,234 and moves the profit by 0;
- one more purchase lowers the cash by what was paid and moves the value only by the price less what was paid;
- the profit of a sale is first in, first out;
- an opening point later than the statement (six days after it) opens the cash again, and only marks after it count:
  the cash typed by hand (to the minute: of two deposits written on that day, the one before the typing is in the
  figure and the one after it is added), "the cash already includes what I marked", and a reset of the deposits'
  account to ₪0. The units of a purchase wait for a statement whatever the opening point, so the holdings stay;
- two tracks that buy from two accounts (stocks from one house, indices from the other): a track's deposits and
  purchases move its own account's cash and never the other's;
- a one-time deposit into a chosen account goes to that account, and a dollar deposit keeps its own dollars ($200
  stay $200; the record carries no rate, so working them back from the shekels would give another figure);
- a purchase taken off the plan gives its money back, whether it was marked before the statement (the cash already
  held it) or after.

On 15.12.2026 the scenario was shown to bite: with the page changed on purpose (a purchase added to the cash; a
statement covering nothing; the last lot sold first) it failed for 112 to 189 of the 200 users each time. On
16.12.2026 the same was done for the three opening points (the typing's stamp ignored; "already includes" opening
nothing; a reset keeping the old figure): 129 to 200 users failed each time; and for a mark ignoring its track's
account, a deposit ignoring its chosen account, a dollar deposit's own dollars ignored and a cancelled purchase's
money not coming back: 60 to 200 users.

## What is not covered yet

- **A locked month**, and **a deposit read from a statement and marked in the plan being one deposit**: flows of the
  page, not one function. (A sale made through the page is checked in the browser scenario: a unit taken off the
  table, "I sold" answered; the proceeds in the account's cash in the security's currency, the same value, a sale kept
  in the history. For the few users the browser part runs, 1 to 6 by level.)
- **Dividends** (`divNetIls`), and the rate "of its own day" for a recorded sale.
- **A reset of a whole track**, the units side of two separate tracks (`trackOpen`), a one-time deposit dated before
  the day it was written, and a mark the owner said is or is not in the cash (`held`, `add`).
- **Tax estimates.**
- **Israeli mutual funds** priced in agorot and carried by an index.
- **The day's change** (`dayIls`, `dayFx`): the lab's market has a previous close but the check is not written.

These are the places the owner's reported bugs came from, so they are the next scenarios to write. Each needs a
persona whose plan and statement history are built on purpose, with the answer worked out by hand, as
`tests/page-math.test.js` does.

## A disagreement

Before calling it a bug in the site, look for the mistake in the oracle: the house rule may have an exception the
oracle does not know (units moved to a separate savings goal are left out of the value, for one). The finding's
evidence carries both numbers and the user's id; `run --only financial-calculations --users 200` reproduces it in
seconds.

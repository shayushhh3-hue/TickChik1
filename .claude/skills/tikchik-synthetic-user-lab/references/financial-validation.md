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

## What is not covered yet

- **The cash ledger and the deposit plan** (`cashLedger`, `planState`, `depTotal`): the opening point, deposits and
  purchases after it, locked months, a deposit read from a statement and marked in the plan being one deposit.
- **Realised profit and dividends** (`realizedView`, `divNetIls`), and the rate "of its own day" for a recorded sale.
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

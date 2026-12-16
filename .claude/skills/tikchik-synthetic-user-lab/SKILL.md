---
name: tikchik-synthetic-user-lab
description: >-
  TikChik's test lab: 200 synthetic users (70 beginners, 80 intermediate, 50
  advanced) with invented portfolios, run against the site's real server code
  on an isolated local copy. Checks sign-up, portfolio keeping, the money and
  risk calculations, news, alerts, the impact map, the screens in a browser,
  that no user sees another's data, edge cases and load, and writes a Hebrew
  report with findings. Use when the owner asks to test TikChik, run the lab,
  a smoke or regression check, a load test, "200 משתמשים", "משתמשים
  סינתטיים", "מעבדה", "בדיקת רגרסיה", "בדיקת עומס", a report for the court,
  and after a significant change to TikChik's money, tax, data or access code.
argument-hint: "[check | generate | smoke | run [--level 1|2|3] | regression [--full] | load | report [--court] | cleanup <run id> | stop]"
---

# TikChik synthetic user lab

A fixed population of 200 invented users is signed up through the real API of a TikChik server that the lab starts
itself, on this machine only, with its own database file. Every scenario then runs as those users. The code under
test is the repository's own: `server/`, and the money functions taken out of `page/live.html` exactly as the browser
runs them (`tests/page-src.js`).

Everything is one command, run from the repository's root:

```
node --disable-warning=ExperimentalWarning .claude/skills/tikchik-synthetic-user-lab/scripts/run-lab.mjs <command>
```

`npm run lab -- <command>` is the same thing.

## What the argument means

| `/tikchik-synthetic-user-lab …` | Run | Takes |
|---|---|---|
| (nothing) or `check` | `run-lab.mjs check`: is the lab ready (Node, the population, a browser, the safety gate, past runs). Starts nothing. | seconds |
| `generate` | `run-lab.mjs generate`: writes `personas/population.json` and prints the counts (200, 70/80/50) | seconds |
| `smoke` | `run-lab.mjs smoke`: 6 users (2 of each level), every scenario, one user in a browser, load of 1 and 5 | about 1 minute |
| `run` | `run-lab.mjs run --level 2` (40 users) unless the owner said "full", "all 200" or "level 3": then `--level 3` | level 2: minutes; level 3: longer, run it in the background |
| `regression` | `run-lab.mjs regression`: reads what changed in git, runs the unit tests of it and the level it calls for | minutes |
| `load` | `run-lab.mjs load` (the ladder 1, 5, 20, 50, 100, 200) or `--steps 1,5,20` | about a minute |
| `report` | `run-lab.mjs report` prints the latest report; `report --court` prints the brief for the court skill | instant |
| `cleanup <run id>` | `run-lab.mjs cleanup <run id>`: only for a run started with `--keep`; a run cleans up after itself | instant |
| `stop` | `run-lab.mjs stop`: the run in progress ends at its next action and still writes its report | instant |

Useful options of `run`: `--only security,edge-cases` (some scenarios), `--users 20`, `--no-ux` (no browser), `--keep`
(keep the database for a look; clean it with `cleanup`).

Exit code: 0 passed, 1 failed, 2 not tested enough, 3 the lab could not run. The report is in
`reports/history/<run id>/` (`report.md` in Hebrew, `report.json`, `findings.json`, `actions.jsonl`,
`session-plans.json`, `court-brief.md`, `court.json`); `reports/history/LATEST` names the newest run.

## Rules that do not bend

1. **The lab never touches the live site.** It has no option for another address. Do not add one, and do not run
   these scenarios against `tickchik1-production.up.railway.app` by hand "to be sure". A load test on production is
   forbidden.
2. **If the safety gate refuses to start, stop and tell the owner why.** Do not work around it (`config/safety-policy.json`
   lists what it checks and where each rule is enforced).
3. **Level 3 (all 200 users and the whole load ladder) only when the owner asks for it**, or says a change is big
   enough for it. `regression` recommends it and never starts it.
4. **Synthetic data stays in the lab's database.** Never create these users on the live server, and never copy a real
   person's portfolio into a persona.
5. **A finding is a claim about the site, so check it before repeating it.** Read the finding's expected and actual
   values; a check can be wrong (the lab's oracle, or the lab's own seed data). Say which findings you confirmed in
   the code and which you only read from the report.
6. **Do not change the court skill.** The lab hands it files (`references/integration-guide.md`); it stays apart.

## After a change to TikChik (post-change testing)

When a piece of work changed what the site computes, stores or lets a person see (the money functions, tax, the
server's routes and access rules, the documents' shape, the price run), run before pushing:

```
npm run lab -- regression
```

It compares the branch with `origin/main` (and what is not committed), picks level 1 (only tests changed) or level 2
(code changed), runs the unit tests first and then the lab, and says when the full lab is worth asking the owner
about. A design or wording change does not need it; the house rule of few tests per update still holds
(`CLAUDE.md`, the `tikchik` skill). On GitHub the same check can be started by hand: Actions → "synthetic user lab".

## Reading a run and reporting it

Read `report.md` first, then `findings.json` for anything you will mention. Report to the owner in Hebrew, short,
the verdict first: עבר / נכשל / לא נבדק באופן מספק, how many users and checks, each finding at Critical or High in
one line with what was expected and what came back, and what did not run. Keep apart, in so many words: what ran and
passed, what ran and failed, what did not run. "Passed at level 2" is not "the site is fine": say the level.

The verdict fails on a Critical or High finding. Low findings are recorded and do not fail a run.

## What is where

- `config/`: `lab-config.json` (levels, load gate, which unit tests a changed file calls for),
  `population-config.json` (the seed, the counts, the lab's fixed prices), `safety-policy.json`.
- `personas/persona-generator.mjs`: the 200 users from the seed; `persona-schema.json` describes one.
- `engines/lab-server.mjs`: the isolated server, the safety gate, the network guard, the lab's fixed market.
  `test-runner.mjs`: one run. `behavior-simulator.mjs`: visits that follow each persona. `load-testing.mjs`: the
  ladder. `regression-engine.mjs`: comparison with the run before, and the level a change calls for.
- `scenarios/<name>/index.mjs`: ten scenarios. Each exports `{id, title, global(ctx), user(ctx, user, otherUser)}`
  and records results with `ctx.check(scenario, id, ok, {severity, title, expected, actual, fix})`.
- `reports/templates/report.mjs`: findings, the verdict, the files. `scripts/`: the commands.
- `references/testing-standards.md` (what a check must be), `financial-validation.md` (the oracle and its limits),
  `integration-guide.md` (the court, CI, adding a scenario).

## Known limits (say them when they matter)

- Prices, the dollar and the news are the lab's fixed inventions. Price sources, news gathering, AI readings, mail and
  push are off, so nothing about them is tested here; the report lists them under "מה לא נבדק".
- The deposit plan and the cash (`scenarios/plan-and-cash`) cover the cash ledger against the statement and the marks,
  one cash figure on every screen, a deposit not being profit, a purchase, realised profit first in, first out, and the
  three opening points that are not a statement (cash typed by hand, "already includes", a reset to ₪0), two tracks
  buying from two accounts, a deposit into a chosen account, a dollar deposit and a cancelled purchase.
  A sale made through the page is checked in the browser scenario. Not covered: a locked month, a statement read twice, tax estimates, dividends.
- The browser part checks that screens open, fit the width and show no raw values; it does not judge design, wording
  or full accessibility.
- Load times are pessimistic: the load generator shares a process with the server.

# Connecting the lab to other things

## The court (TikChik Master Court of Quality)

The lab stays apart from the court skill and does not change it. After every run two files are ready for it in
`reports/history/<run id>/`:

- `court-brief.md`: the case in words. The claim ("version <commit> of TikChik meets the quality needed"), the lab's
  verdict, each finding in a line (expected, actual, how many cases, new or recurring), performance, the trend of the
  last runs, and what was not tested. Give it to the court as the idea to try:

  ```
  npm run lab -- report --court        prints the brief of the latest run
  /court <paste the brief, or: read .claude/skills/tikchik-synthetic-user-lab/reports/history/<run id>/court-brief.md>
  ```

- `court.json`: the same facts for a program. Schema `tikchik-lab-report/1`:

  | Field | Holds |
  |---|---|
  | `runId`, `at`, `commit`, `level`, `users`, `successRate` | which run of which version |
  | `verdict` | `pass`, `fail` or `insufficient` |
  | `findings[]` | `id`, `severity`, `title`, `component`, `area`, `count`, `expected`, `actual`, `evidence`, `status` |
  | `ux[]`, `calculation[]`, `security[]` | the ids of the findings of each kind |
  | `performance` | the API's response times and each load step |
  | `retests` | `fixed`, `stillFailing`, `newFailures` against the run before |
  | `trend[]` | the last ten runs: verdict, success rate, number of failing checks, p95 |
  | `notTested[]` | what the run did not cover, and why |

A finding's id is stable across runs, so the court can follow one from the hearing where it was raised to the run that
shows it fixed (`retests.fixed`).

The court judges; the lab only measures. A lab verdict of "pass" at level 2 is evidence, not a ruling: the brief
says the level and what was left out.

## GitHub Actions

`.github/workflows/lab.yml` starts the lab by hand (Actions → synthetic user lab → Run workflow, with the level). It
does not start on a push or on a schedule: Railway's "Wait for CI" waits for every run on a pushed commit, and a
nightly run uses minutes nobody asked for. To run it every night, add under `on:` a `schedule` with a cron line, as
the comment in `browser.yml` shows; that is the owner's decision (he switched the browser tests' nightly run off on 31.12.2026).

The run's report is uploaded as an artifact of the workflow run.

## Adding a scenario

1. `scenarios/<name>/index.mjs` exporting `{id, title, global?, user?, concurrency?}`.
   `global(ctx)` runs once; `user(ctx, user, otherUser)` runs for each synthetic user (`otherUser` is the next one, for
   cross-user checks).
2. Add the name to `SCENARIOS` in `engines/test-runner.mjs` and a Hebrew title to `SCEN_HE` in
   `reports/templates/report.mjs`.
3. Use `user.client` (signed in as the user), `user.paths`, `user.docs` (what was saved for the user) and
   `user.persona`. Record with `ctx.check(...)`; put a document back if you changed it.
4. `npm run lab -- run --level smoke --only <name>` until it is right, then a full `smoke`.

## Changing the population

The seed, the counts and the fixed prices are in `config/population-config.json`. Changing any of them changes every
user, so every fingerprint: the next run reports a calculation change for all portfolios, once. Say so in the commit.

## What the lab needs from the site

`createApp({store, siteDir, jobs:false})` and `bootstrap(store)` from `server/index.js`, `Store` from
`server/store.js`, `impactTask` from `server/impact.js`, `buildSite` from `tools/build.js`, and `load` from
`tests/page-src.js`. A change to one of these signatures breaks the lab's start, and the run says which import failed.

# What a check in the lab must be

Read this before adding or changing a scenario.

## A check

- **Says what it expects before it looks.** `expected` is written from the house rules (the `tikchik` skill), the
  server's own comments, or arithmetic done in the lab, never from what the code returned the first time.
- **Runs as a user.** Requests go through `ctx`'s clients, with the user's own session and address. Reading the lab's
  database directly is for seeding and for the safety census, not for deciding that a feature works.
- **Has a stable id.** `scenario|id` is how runs are compared and how a finding keeps its number (`LAB-xxxxxxxx`).
  Renaming an id makes an old finding look fixed and a new one appear.
- **Leaves the user as it found them.** A scenario that changes a document puts it back; the next scenario compares
  with the persona.
- **Is honest about what did not run.** Use `status: 'not_run'` (the lab chose not to, with the reason) or
  `'not_implemented'` (the site has no such thing). Neither counts as a failure, and both are listed in the report.
  Never record a pass for something that was skipped.

## Severity

| Level | Means | Examples |
|---|---|---|
| Critical | money shown wrong, or one person's data reaching another, or nobody can sign in | the portfolio's value differs from the oracle; a 200 on another user's document |
| High | a feature a user relies on fails, or the server errors | a save is lost; a screen does not open; a 5xx |
| Medium | wrong in a way a user can work around | a screen spills past the phone's width; a brake that does not brake |
| Low | robustness and polish | a function that crashes on a document the page never writes |
| Informational | a fact worth keeping, no action | what was blocked, what did not run |

Critical and High fail the run. A finding's severity is the worst of its cases.

## A finding in the report

Its id, a description with how many cases and users, the steps to reproduce (the command and the check), Expected,
Actual, the evidence (up to three cases), the component, the severity, a recommended fix, and its status: new, or
recurring when the run before had it too.

## Reproducibility

The population comes from one seed (`config/population-config.json`); the visits' scripts from the seed and the
user's id. Prices, the dollar and the headlines are fixed. A money figure for a synthetic portfolio must therefore be
the same on every run of the same code, and `regression-engine.mjs` treats a change as a finding. What is not
reproducible: response times, and anything that reads the clock (the dates in the seeded news are relative to now).

## Load

The ladder is 1, 5, 20, 50, 100, 200. A step runs only when the step before passed the gate in
`config/lab-config.json` (errors up to 1%, no 5xx, p95 up to 1500 ms). The gate's numbers are the lab's own working
assumption for one small server; the project has not promised them, and the report says so. A 429 is the server's
rate limit doing its job and is counted apart.

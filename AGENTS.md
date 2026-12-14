# AGENTS.md

Working reference for AI coding agents contributing to this repository.
For environment setup (Node.js, package manager, editor configuration), see
[README.md](./README.md).

## Table of Contents

- [Project Overview](#project-overview)
- [Technical Context](#technical-context)
- [Project Structure](#project-structure)
- [Build And Test Commands](#build-and-test-commands)
- [Contribution Instructions](#contribution-instructions)
- [Code Guidelines](#code-guidelines)
    - [System Design](#system-design)
    - [Architecture](#architecture)
    - [Code Quality](#code-quality)
    - [Testing](#testing)
    - [Dependency Management](#dependency-management)
    - [Configuration & Documentation](#configuration--documentation)
    - [Markdown Formatting](#markdown-formatting)
    - [Other](#other)

## Project Overview

`@adguard/github-stats` is a CLI toolkit that polls activity events from the
GitHub REST API for a given repository, stores them as daily JSONL files with
sidecar metadata, aggregates per-contributor statistics for an arbitrary time
window, and either prints them to the console or publishes them to a Slack
channel as formatted Block Kit messages.

The package ships three executables:

- `github-poll` — collect today's events from the GitHub Events API and
  append them (deduplicated) to the local JSONL collection.
- `github-stats` — compute and print contributor and repository statistics
  for a given time period.
- `github-publish` — compute statistics for a time period and publish them
  to a Slack channel.

The stats commands read commit activity from the GitHub REST commits
endpoint for the reporting window. When that request fails or has no lower
bound, they count the commit list of a stored `PushEvent`, or one commit
per push when the list is absent. The JSONL collection supplies the other
event types.

It is intended to be invoked from CI (e.g. GitHub Actions — see
[examples/](./examples/)) on a regular schedule.

## Technical Context

- **Language/Version**: JavaScript and TypeScript (ES Modules in `src/` and
  `tests/`, transpiled by Babel, bundled to CommonJS in `dist/`). The
  TypeScript migration is incremental: new and migrated modules are `.ts`,
  and the remaining `.js` modules stay untouched until their own migration.
  Targets modern Node.js (Node 22.17.0+, enforced via the `engines` field in
  `package.json`).
- **Primary Dependencies**: `@octokit/core` (GitHub REST), `@slack/web-api`
  (Slack publishing), `date-fns` (date math),
  `lodash` (utilities), `stream-json` / `stream-chain` (streaming JSONL
  parsing), `dotenv` (env loading).
- **Storage**: Local filesystem. Events are written as one JSONL file per day
  (`YYYY-MM-DD.jsonl`) plus a `YYYY-MM-DD-metadata.json` sidecar under the
  directory pointed to by `COLLECTION_PATH` (e.g. [stats-data/](./stats-data/)).
- **Testing**: Jest (with `babel-jest`). Tests live under [tests/](./tests/)
  mirroring the `src/` structure and use fixtures from
  [tests/test-files/](./tests/test-files/).
- **Target Platform**: Node.js CLI, run locally or from CI runners
  (GitHub Actions). No browser support.
- **Project Type**: Single-package CLI tool (multi-binary).
- **Performance Goals**: N/A. Runs are short-lived (seconds to a couple of
  minutes), bounded by the GitHub Events API which returns at most
  `MAX_NUMBER_OF_MOST_RECENT_EVENTS` (300) events per repo and by the
  commits endpoint pagination limit (300 pages of 100 commits per window).
- **Constraints**:
    - GitHub Events API only exposes the 300 most recent events per repo, so
      `github-poll` must be scheduled frequently enough to avoid gaps.
    - Unauthenticated requests are limited to 60/hour; provide
      `GITHUB_TOKEN` in production.
    - Daily JSONL files and their metadata sidecars older than
      `EVENT_EXPIRATION_DAYS` (30) are pruned during `github-poll`.
- **Scale/Scope**: Single repository per invocation, single Slack channel
  per publish run. Designed for the AdGuard filter repositories
  (see `TEAM_MEMBERS` in [src/constants.js](./src/constants.js)) but
  configurable via env vars.

## Project Structure

```text
.
├── dist/                         # Rollup build output (gitignored; generated)
│   ├── github-poll.js            # Entry: poll GitHub events
│   ├── github-publish.js         # Entry: publish stats to Slack
│   └── github-stats.js           # Entry: print stats to console
├── .github/
│   └── workflows/                # Production GitHub Actions (poll, stats, publish)
├── examples/                     # Sample GitHub Actions workflows for downstream users
├── scripts/                      # (reserved; currently empty)
├── src/
│   ├── github-poll.js            # CLI entry: read env, call pollEvents
│   ├── github-publish.js         # CLI entry: prepareStats + publishStats
│   ├── github-stats.js           # CLI entry: prepareStats + printStats
│   ├── constants.js              # Shared constants (team, thresholds, ...)
│   ├── poll-events/              # GitHub polling + JSONL append
│   ├── prepare-stats/            # Aggregation: contributors, repo, activity
│   ├── print-stats/              # Console formatting
│   ├── publish-stats/            # Slack publishing orchestration
│   ├── publish-utils/            # Slack client + Block Kit formatters
│   │   └── format-utils/         # Block Kit builders, pruning
│   ├── types/                    # Ambient declarations for JS modules imported from TS
│   └── tools/                    # Shared helpers (fs, gh, streams, print, errors, env);
│                                 #   `error-utils.ts` and `logger.ts` are already migrated
├── tests/                        # Jest tests mirroring src/ layout
│   ├── publish-utils/            # Tests for Slack block formatters
│   ├── tools/                    # Tests for shared helpers (`.js` and `.ts`)
│   └── test-files/               # Fixtures
├── stats-data/                   # Default COLLECTION_PATH (JSONL + metadata)
├── tsconfig.json                 # TypeScript config (type check only; Babel emits)
├── babel.config.js               # Babel presets (env + TypeScript stripping)
├── rollup.config.js              # Bundle src/* → dist/ as CJS w/ shebang
├── .eslintrc                     # ESLint (airbnb-base + TypeScript override)
├── .eslintignore
├── .markdownlint.json            # markdownlint rules
├── .markdownlintignore
├── .env-example                  # Template for local .env
├── package.json
├── README.md                     # User-facing usage and install docs
└── AGENTS.md                     # This file
```

## Build And Test Commands

This project uses **Yarn** as its package manager (`yarn.lock` is the
committed lockfile and all GitHub Actions workflows under
[.github/workflows/](./.github/workflows/) invoke `yarn`). Use `yarn` for
day-to-day work. Most scripts are plain wrappers that `npm run <script>`
can also run, but `lint` calls `yarn` itself and needs Yarn on `PATH`, so
match the existing tooling unless you have a reason not to.

| Command            | Purpose                                  |
| ------------------ | ---------------------------------------- |
| `yarn install`     | Install dependencies                     |
| `yarn build`       | Build CLI bundles (`src/` → `dist/`)     |
| `yarn test`        | Run unit tests                           |
| `yarn lint`        | Lint code, types, and Markdown           |
| `yarn lint:code`   | Lint JavaScript/TypeScript with ESLint   |
| `yarn lint:types`  | Type-check `.ts` files with `tsc`        |
| `yarn lint:md`     | Lint Markdown with markdownlint          |
| `yarn lint-staged` | Run lint-staged (used by Husky)          |
| `yarn poll`        | Poll events (locally)                    |
| `yarn stats`       | Print stats (locally)                    |
| `yarn run publish` | Publish to Slack (locally)               |

There is no separate formatter. ESLint (`airbnb-base`) checks JavaScript and
TypeScript, `tsc --noEmit` type-checks the TypeScript files, and
`markdownlint` checks Markdown. `yarn build` (Rollup + Babel) strips the
types and produces the CommonJS bundles.

## Contribution Instructions

- You MUST verify your changes with the linters and the build.

    Use the following commands:
    - `yarn lint` to run ESLint over `src/`, `tests/`, and config files,
      `tsc --noEmit` over the TypeScript files, and `markdownlint` over the
      repository's Markdown files
    - `yarn lint:code --fix` or `yarn lint:md --fix` to auto-fix one
      linter
    - `yarn build` to ensure the Rollup bundle still produces valid
      CommonJS output in `dist/`

- You MUST update the unit tests under [tests/](./tests/) for any changed
  code paths, and add new tests for new behavior.

- You MUST run `yarn test` and confirm all Jest suites pass before
  considering a task done.

- You MUST run `yarn build` whenever you change source files that are
  bundled into a CLI entry — it verifies the bundle still produces valid
  CommonJS output. Do NOT commit the regenerated `dist/` artifacts:
  `dist/` is gitignored and every CI workflow rebuilds it before running
  (`yarn install` + `yarn build`), so committed bundles would only go
  stale and cause merge conflicts.

- When making changes to the project structure (adding/removing
  directories, moving modules, renaming entry points), ensure the Project
  Structure section in this `AGENTS.md` is updated and remains valid.

- If a prompt essentially asks you to refactor or improve existing code,
  check whether the underlying rule can be phrased as a code guideline.
  If it can, add it to the relevant Code Guidelines subsection in this
  `AGENTS.md`.

- After completing the task you MUST verify that the code you've written
  follows the [Code Guidelines](#code-guidelines) in this file.

## Code Guidelines

### System Design

Design for a command-line tool:

- The tool runs and exits — no long-lived daemons. Each CLI entry
  (`github-poll`, `github-stats`, `github-publish`) performs the requested
  work and exits with code 0 on success, non-zero on failure.
- Prefer stdout for primary output (stats, results) and stderr for
  diagnostics and errors. Keep the channels separate so that output can be
  piped or captured by CI.
- Fail fast with clear messages — validate required env vars
  (`COLLECTION_PATH`, `REPO`, plus `SLACK_*` for publish) at the very top
  of each entry script, log a human-readable error to stderr, and exit
  with a non-zero status.
- Configuration is via environment variables (loaded via `dotenv`).
  Document every supported variable in [README.md](./README.md) and in
  [.env-example](./.env-example).
- Keep startup time short — avoid heavy top-level work in modules that
  may be imported but not used by every entry point.
- Treat the local filesystem as the only persistent state. Writes to
  `COLLECTION_PATH` MUST be idempotent: re-running `github-poll` on the
  same day MUST deduplicate events, not duplicate them.

### Architecture

Universal principles the codebase follows:

- **Separation of Concerns** — polling, aggregation, console output, and
  Slack publishing each live in their own module directory under `src/`.
- **Single Responsibility Principle** — each file does one thing
  (e.g. `prepare-contributors.js`, `format-repo-stat.js`,
  `publish-message.js`). Less critical for tiny helper modules under
  `src/tools/`, but still followed.
- **Dependency Direction** — CLI entry scripts depend on feature modules,
  feature modules depend on `tools/` and `publish-utils/`; never the
  reverse. Constants flow from `src/constants.js` to everyone.
- **Explicit Boundaries** — every feature module exposes its public API
  through an `index` barrel: `index.js`, or `index.ts` when the module is
  TypeScript. Importers MUST go through that barrel rather than reaching
  into internal files.
- **Data Flow Clarity** — events flow `GitHub API → JSONL files →
  prepare-stats → {print-stats, publish-stats}`. `prepare-stats` also reads
  commits for the reporting window from the GitHub REST commits endpoint;
  this read is not persisted. Issue and PR reconciliation
  (`RECONCILE=true`) additionally reads from the REST API and persists the
  recovered synthetic events.
- **Minimize Coupling, Maximize Cohesion** — Slack-specific logic lives
  entirely under `publish-utils/`; aggregation under `prepare-stats/`
  knows nothing about Slack or the console.
- **Make Invalid States Impossible** — less applicable in untyped
  modules, but enforced through small, focused functions and
  constants in `src/constants.js` (event types, action names, label
  names) instead of magic strings.
- **Observability Built-in** — `github-poll` logs structured progress and
  rate-limit warnings to stdout/stderr. New long-running steps SHOULD
  log similarly through `logger` from
  [src/tools/logger.ts](./src/tools/logger.ts).
- **Keep It Boring** — prefer well-understood Node patterns
  (`async/await`, plain objects) over clever or novel
  solutions.

This project follows a layered architecture. From top (entry) to bottom
(infrastructure):

```text
CLI entries (src/github-{poll,stats,publish}.js, dist/*)
        ↓
Feature modules (src/poll-events, src/prepare-stats,
                 src/print-stats, src/publish-stats)
        ↓
Domain utilities (src/publish-utils, src/publish-utils/format-utils)
        ↓
Shared tools & constants (src/tools, src/constants.js)
        ↓
External services (GitHub REST API, Slack Web API, local filesystem)
```

A higher layer may call any layer below it. No layer may depend on a layer
above it. Sibling feature modules MUST NOT import from each other; if they
need shared logic, lift it into `src/tools/` or `src/publish-utils/`.

`prepare-stats` reaches the GitHub REST API through `src/tools/gh-utils.js`,
so stats-time reads still follow the layer order.

### Style

Follow the [AdGuard JavaScript Code Guidelines][code-guidelines] for
conventions not covered by the linter.

[code-guidelines]: https://github.com/AdguardTeam/CodeGuidelines/blob/master/JavaScript/Javascript.md

### Code Quality

- **Module system**: Source under `src/` and `tests/` is authored as ES
  Modules (`import` / `export`). TypeScript modules are also ES Modules.
  Babel strips their types for Jest and Rollup, and Rollup transpiles the
  result to CommonJS for the `dist/` output.
- **Linter**: ESLint with `eslint-config-airbnb-base` checks JavaScript and
  TypeScript, and `markdownlint` checks Markdown (see
  [Markdown Formatting](#markdown-formatting)). TypeScript files use
  `@typescript-eslint/parser` through an override in
  [.eslintrc](./.eslintrc). Do NOT relax the airbnb rules globally; if a rule
  is genuinely wrong for a single line, use a scoped
  `// eslint-disable-next-line <rule>` with a reason rather than editing
  `.eslintrc`.
- **TypeScript (incremental)**: [tsconfig.json](./tsconfig.json) enables
  `strict` and type-checks `.ts` files with `tsc --noEmit`
  (`yarn lint:types`). It keeps `allowJs` and `checkJs` false: JavaScript
  modules are not type-checked until they are migrated. Babel strips types
  for Jest and Rollup; `tsc` only type-checks. New modules and changed
  modules under `src/` SHOULD be written in TypeScript. A `.js` module stays
  as it is until its own migration. A feature module that becomes TypeScript
  renames its `index.js` barrel to `index.ts`; importers keep using the
  extensionless directory specifier.
- **TypeScript imports JavaScript**: `tsconfig.json` keeps `allowJs` false,
  so a `.ts` file that imports a `.js` module needs a declaration. Prefer a
  `.d.ts` file next to the JavaScript module (`src/tools/some-module.d.ts`):
  `tsc` resolves it for a sibling import (`./some-module`) and for an import
  from another directory (`../tools/some-module`) alike. A declaration in
  [src/types/global.d.ts](./src/types/global.d.ts) is the fallback for a
  module that cannot have a co-located file; its name MUST be a wildcard on
  the trailing path segment (`declare module '*/some-module'`), because an
  exact relative name (`'./some-module'`, `'../tools/some-module'`) is never
  matched while the `.js` file exists. Do NOT add a wildcard
  `declare module '*.js'` block: it types every JavaScript import as `any`
  and hides a wrong specifier. Delete the declaration when the JavaScript
  module moves to TypeScript.
- **date-fns year token in keys and file names**: A day key or a file name
  MUST write the year with `yyyy`, not `yyy`. `yyy` is the three-digit-year
  token: it renders the year 999 as `999` instead of `0999`, so the reader of
  the collection would not find the file that the writer built. A display
  string may use another year token when that format is intentional.
- **Error handling**: Top-level CLI entry scripts SHOULD wrap their main
  IIFE in `try/catch`, log one line through `logger.error`, and
  `process.exit(1)` on failure. Library functions SHOULD throw normal
  `Error` instances; let the caller decide how to recover. An entry MUST
  read every required environment variable through `requireEnvVars` from
  [src/tools/env-utils.js](./src/tools/env-utils.js) before it reads any
  other value, so an absent variable reports one line that names it
  instead of a `TypeError`.
- **Stream errors**: A stream pipeline MUST surface an inner-stream error
  as a rejection of the exported async function, never as a process-level
  unhandled `error` event. `stream-chain` re-emits the error of every inner
  stream on the chain itself, so a `chain()` MUST get its own `error`
  listener in addition to the listeners on the individual streams. A failed
  collection write MUST stay recoverable by the caller: `github-poll`
  records the failed poll and exits non-zero, and a best-effort merge warns
  instead of failing the command.
- **Retries**: GitHub Events API page requests MUST retry transient
  failures (network errors, malformed response bodies, 5xx responses)
  with exponential backoff through `withRetry` from
  [src/tools/retry-utils.js](./src/tools/retry-utils.js). Do NOT retry
  client errors (other 4xx) or rate limit responses
  (`x-ratelimit-remaining: 0`, or `403`/`429` with `retry-after`). The
  issues, pull requests, and commits requests do not retry yet.
  Gap reconciliation MUST stop within `RECONCILE_BUDGET_MS` from
  [src/constants.js](./src/constants.js): both walks share one deadline,
  check it before each page, and cap the request timeout by the remaining
  budget. The budget MUST fit the poll step after the Events API walk
  worst case. A failed backfill MUST NOT advance the gap window; the next
  poll retries it. The gap baseline MUST come from the metadata sidecars of
  the current and the previous day only: a poll after midnight, a gap that
  crosses midnight, and a retry of a backfill recorded before midnight MUST
  still find the last successful poll. Do NOT scan older sidecars: a retry
  stops when the failed poll is two days old, and an outage longer than one
  day is not detected. A poll that finds no successful record MUST warn, so
  the skipped window is visible in the log. A failed walk MUST still store
  and use the events that the other walk recovered: the error MUST NOT
  discard them. Persisting them MUST be best effort: a write failure MUST
  warn, MUST NOT fail the command, and MUST NOT hide the reconciliation
  error. A poll that cannot store the events MUST record the failure as a
  retry reason. A backfill that stops at the time budget MUST also be
  retried, and MUST be recorded separately from a page-limit truncation. A
  page-limit truncation MUST NOT be retried, because the walks always
  restart from the newest page. Because a retried walk can overlap stored
  events, merging synthetic events MUST skip an event whose activity key
  is already stored. The activity key MUST identify one occurrence, not
  only the issue or pull request: an issue that is reopened and closed
  again counts as two closures. A timeout MUST be detected from the request
  error, not from `signal.aborted` alone: a real API error can reject in the
  same turn the timer fires, and it must keep its own message and its own
  status. Only a failure that the abort caused sets `timedOut`, and only a
  `timedOut` failure of a budget-capped request is a budget stop. A timeout
  MUST NOT be detected from one word of a message: a failure that carries a
  response is an HTTP error, not an abort, and the only marker is the exact
  message that `node-fetch` sets on an aborted request. A timestamp read back
  from metadata MUST be validated before a comparison: an unreadable value
  turns the comparison into `NaN`, which is false, so the check would pass
  without a message. Fall back to the other timestamp of the record and warn.
- **Logging**: Use `logger` from
  [src/tools/logger.ts](./src/tools/logger.ts): `logger.log` for progress,
  `logger.warn` for recoverable issues (rate-limit warnings, missing
  optional data), and `logger.error` for fatal errors. The module wraps
  `console` and centralizes the `no-console` ESLint disable. A direct
  `console` call disables the rule inline
  (`// eslint-disable-next-line no-console`) at each call site. An error
  message that reaches a log line
  or a metadata record MUST go through `normalizeErrorMessage` from
  [src/tools/error-utils.ts](./src/tools/error-utils.ts): it collapses
  whitespace to one line and bounds the length. A field that joins several
  reasons MUST bound each reason, not the joined text: a second pass over
  the joined string cuts the reason it holds at the end. A value that a later
  run reads back as a retry reason, `error` and `backfillError` of the poll
  metadata, MUST NOT be empty and MUST use `describeError` from the same
  module: the next poll reads a record without a reason as a success, so an
  empty text would hide the failure and skip every retry. The metadata is
  committed, so a raw multi-line API response would break a log line and
  bloat the record.
- **Naming**: Files and directories use `kebab-case`
  (`prepare-contributors-stat.js`). Exported identifiers use
  `camelCase` for functions/values and `PascalCase` for classes (e.g.
  `Contributor`). Constants are `UPPER_SNAKE_CASE`. Shared constants live
  in [src/constants.js](./src/constants.js). A module may keep a constant
  that only it uses (`REQUEST_TIMEOUT_MS` in
  [src/tools/gh-utils.js](./src/tools/gh-utils.js)) and may export a
  constant of its own public contract (`RETRY_AFTER_HEADER` in
  [src/tools/retry-utils.js](./src/tools/retry-utils.js)).
- **Imports**: Each feature module exposes its public surface through its
  `index` barrel (`index.js`, or `index.ts` when the module is TypeScript).
  Importers from outside the module MUST import from the module's directory
  (e.g. `from './prepare-stats'`), not from internal files.
- **JSDoc**: Document non-trivial functions and exported constants with
  JSDoc, following the style already present in [src/constants.js](./src/constants.js).
  TypeScript modules MAY drop the redundant `{type}` tags, but they MUST keep
  the descriptions and the `@param` / `@returns` text.

### Testing

- **Framework**: Jest with `babel-jest`. Configuration is implicit
  (defaults from `jest`). Tests are discovered under [tests/](./tests/).
  `@babel/preset-typescript` strips types from `.ts` tests.
- **Layout**: Tests mirror the `src/` directory layout under `tests/`
  (e.g. `src/publish-utils/format-utils/format-repo-stat.js` →
  `tests/publish-utils/repo-stat-to-blocks.test.js`).
- **Naming**: Test files end in `.test.js` or `.test.ts`. A test that covers
  a migrated module uses `.test.ts`.
- **Fixtures**: Static input/output fixtures live under
  [tests/test-files/](./tests/test-files/). Reuse existing fixtures when
  possible; add new ones rather than mutating shared ones.
- **What to test**: Focus on pure functions in `prepare-stats/` and
  `publish-utils/format-utils/` — they have well-defined inputs/outputs
  and no I/O. Network and filesystem boundaries (`@octokit/core`,
  `@slack/web-api`) SHOULD be mocked with `jest.mock` rather
  than hit live.
- **Coverage**: No formal threshold is enforced. New behavior MUST come
  with at least one test that exercises the success path and one for any
  meaningful failure path.
- **Verification**: `yarn test` MUST pass with no failing or pending
  suites before a change is considered done.

### Dependency Management

- **Pin all dependency versions explicitly** — replace caret/tilde ranges
  with exact versions in `package.json` for any new or updated
  dependency. Do not allow npm to silently move to an untested release.
- **Prefer vanilla solutions** — Node's standard library
  (`node:fs/promises`, `node:path`, `node:stream`, global `fetch` on
  Node 18+) usually suffices. Only add a dependency when it provides
  meaningful value over a hand-rolled solution.
- **Reputable sources only** — new dependencies MUST come from
  well-established, actively maintained projects (high weekly downloads,
  recent commits, recognized maintainers).
- **Avoid unpopular libraries** — do NOT add niche or obscure packages.
  They are a supply-chain risk and tend to become unmaintained.
- **Minimize dependency count** — every new dependency increases attack
  surface and bundle size. Justify each addition in the PR description.
- **Use the latest stable version** — when adding a dependency, check the
  npm registry for the latest stable release rather than copying a
  version number from another project or from memory.

**Rationale**: Fewer, well-vetted dependencies reduce security
vulnerabilities, supply-chain risks, and long-term maintenance cost.

**Known exclusions** (to be fixed):

- `lodash` is largely replaceable with built-in language features for the
  small set of helpers actually used; consider migrating.

### Configuration & Documentation

- **Runtime configuration**: All configuration is provided via
  environment variables, loaded by `dotenv` at the top of each CLI entry
  in [src/](./src/). An entry MUST put `import 'dotenv/config';` first:
  `gh-utils` reads `GITHUB_TOKEN` and creates its client at import time,
  and a later `dotenv.config()` would not authenticate it. The supported
  variables are:
  `COLLECTION_PATH`, `GITHUB_TOKEN`, `REPO`, `SINCE`, `UNTIL`,
  `SLACK_OAUTH_TOKEN`, `SLACK_CHANNEL_ID`. See
  [README.md#configuration](./README.md#configuration) for semantics.
- **Local overrides**: A `.env` file in the repo root is loaded at
  startup. `.env` is gitignored; commit changes to
  [.env-example](./.env-example) instead so contributors can copy it.
- **No secrets in code**: Tokens (`GITHUB_TOKEN`, `SLACK_OAUTH_TOKEN`)
  MUST come from the environment. Never hardcode them, log them, or
  commit them. Shared public constants (team handles, thresholds,
  excluded usernames) belong in [src/constants.js](./src/constants.js).
  The Naming rule covers constants a module keeps or exports.
- **Documentation to keep in sync**:
    - [README.md](./README.md) — when CLI behavior, env vars, or install
      instructions change.
    - [.env-example](./.env-example) — when a new env var is introduced or
      a name changes.
    - [examples/](./examples/) — when the GitHub Actions integration
      surface changes.
    - This `AGENTS.md` — when project structure, build/test commands,
      conventions, or architecture change.
    - [CHANGELOG.md](./CHANGELOG.md) — for any user-visible change.
      Every merge to `master` is a release: the PR MUST bump the
      `version` in [package.json](./package.json) and record the change
      under its own version section, as
      [DEVELOPMENT.md](./DEVELOPMENT.md#releases-and-versioning) requires.

### Markdown Formatting

All Markdown files MUST comply with the rules defined in
[.markdownlint.json](./.markdownlint.json). The `lint:md` script runs
`markdownlint` over the repository's Markdown files, and `yarn lint` runs
it together with `lint:code` and `lint:types`; CI runs `yarn lint` on
every pull request.
Run `yarn lint:md` to check Markdown only; `yarn lint:md --fix` auto-fixes
most violations. Paths excluded from the check are listed in
[.markdownlintignore](./.markdownlintignore).

### Other

- **Bundled CLI artifacts**: The contents of `dist/` are generated by
  Rollup. Do NOT hand-edit them, and do NOT commit them — `dist/` is
  gitignored because every CI workflow (and the poll-events bot) rebuilds
  it before running. The hashed sibling files (`env-utils-*.js`,
  `prepare-stats-*.js`) are Rollup chunk artifacts; removing or renaming
  them by hand will break the local binaries — re-run `yarn build` to
  regenerate them cleanly.
- **Daily JSONL files**: `stats-data/*.jsonl` and the matching
  `*-metadata.json` sidecars are runtime data, not code. Treat them as
  fixtures only; do not refactor through them.
- **Husky / lint-staged**: A pre-commit hook (configured under
  [.husky/](./.husky/)) runs `lint-staged`, which lints staged
  `{src,tests,scripts}/**/*.{js,ts}` files. Do not bypass it with
  `--no-verify` unless you have a specific reason and note it in the PR.

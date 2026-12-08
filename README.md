# @adguard/github-stats

A command-line toolkit that collects repository activity from the GitHub
Events API, stores it as daily JSONL files, and produces per-contributor
statistics for any time window. Reports can be printed to the console or
published to a Slack channel as formatted messages.

It is designed for teams that want to track and share contributor activity
in a GitHub repository without relying on the GitHub web interface.

## What it does

The toolkit provides three CLI commands:

- **`github-poll`** — fetches the latest events from the GitHub REST API,
  deduplicates them, and appends them to a local JSONL collection (one file
  per day).
- **`github-stats`** — reads the stored events for a given time window,
  aggregates per-contributor activity, and prints the results to the
  console.
- **`github-publish`** — computes the same statistics and posts them to a
  Slack channel using Block Kit formatted messages.

Typical usage is to schedule `github-poll` frequently (e.g. every hour via
GitHub Actions) so that no events are lost, then run `github-stats` or
`github-publish` on demand or on a schedule to generate reports.

## Concepts

### <a id="activity_count"> Activity points

An activity point is counted for each of the following user actions:

- Commit added to the default branch.
- Issue closed (unless closed by a bot).
- Comment added to an Issue or Pull Request.
- Pull request review submitted with a decision (approved, changes
  requested, or commented).
- Pull request merged, credited to the author.

### Daily JSONL storage

Events are stored as one JSONL file per day (`YYYY-MM-DD.jsonl`) under
`COLLECTION_PATH`. A companion metadata file (`YYYY-MM-DD-metadata.json`)
tracks how many events were fetched, how many were written after
deduplication, and rate-limit status.

A day file and its metadata sidecar expire together after 30 days.

### Time window

`github-stats` and `github-publish` operate on a time window defined by
`SINCE` and `UNTIL`. `github-stats` uses all stored events at or before
`UNTIL` when `SINCE` is omitted, and the current time when `UNTIL` is
omitted. `github-publish` defaults both bounds to the previous calendar
day: `SINCE` is the start of that day and `UNTIL` is its end. Day files
and their metadata sidecars older than 30 days are pruned during
`github-poll`.

### Stats accuracy

`github-stats` and `github-publish` read commit activity from the GitHub
REST commits endpoint (`GET /repos/{owner}/{repo}/commits`) for the
requested window. The Events API no longer includes the commits list in
`PushEvent` payloads, so a stored push usually cannot show how many
commits it contains or who authored them. The REST endpoint attributes
each commit to its author and counts one activity point per commit.
Commits without a linked GitHub author or without a committer date are
skipped. When the request fails, the tools emit a warning and count the
stored `PushEvent`s instead: a push counts its own commit list when
GitHub included one, and one commit otherwise. A window without `SINCE`
also skips the commits request, because the request needs a lower bound;
the tools warn and fall back in the same way.

Pull request events can also have a reduced payload: opened and merged
pull requests may omit the author, and a merged pull request arrives as
`action: "merged"` without `merged_at`. The tools count both the
`merged` action and `closed` with `merged_at`, credit the pull request to
`pull_request.user.login` when it is present, and fall back to the event
actor otherwise. GitHub sets the actor of a reduced `merged` event to the
pull request author.

A review adds an activity point only when it is submitted with a decision
(approved, changes requested, or commented). An edit of an existing
review does not add a point.

Both tools also perform a **reconciliation** against the GitHub REST API
for the requested window when `RECONCILE=true`. This recovers issue
closures and PR open/merge events that were missed by the Events-API
poller (the Events API only retains the 300 most recent public events).
The reconciliation stops at a 3-minute budget and emits a warning when it
cannot cover the whole window. When one REST request fails, the tools still
use the events returned by the other request. When the REST API is
unavailable or the reconciliation is truncated and no request returned any
events, the tools emit a warning. If the window is also empty in the local
collection, they exit non-zero instead of producing an under-reported
message.

Per-poll diagnostics are appended to `<date>-metadata.json` (one
record per poll) so polling gaps can be analyzed after the fact.

## <a id="how-to-install"></a> Installation

The package is no longer distributed via npm — install and build from
source:

```bash
git clone https://github.com/AdguardTeam/AdGuardFiltersStats.git
cd AdGuardFiltersStats
yarn install
yarn build
```

The commands are then available through the `yarn` scripts `yarn poll`,
`yarn stats`, and `yarn run publish`.

## Quick start

1. Set the required environment variables:

    ```bash
    export COLLECTION_PATH=./stats-data
    export REPO=AdguardTeam/AdguardFilters
    export GITHUB_TOKEN=ghp_xxx
    ```

2. Poll today's events:

    ```bash
    yarn poll
    ```

3. Print stats for the last week:

    ```bash
    export SINCE=2025-05-01T00:00:00Z
    export UNTIL=2025-05-08T00:00:00Z
    yarn stats
    ```

## Usage

### Poll events

```bash
yarn poll
```

Required variables: `COLLECTION_PATH`, `REPO`.
Recommended variable: `GITHUB_TOKEN` (without it the GitHub API limits
unauthenticated requests to 60 per hour).

Each run fetches the most recent events from the GitHub Events API,
removes duplicates already present in today's JSONL file, and appends
new ones. The metadata sidecar is updated in place. Re-running on the
same day is safe and idempotent. Day files and their metadata sidecars
older than 30 days are removed.

An event whose `created_at` is not a readable timestamp string is skipped
with a warning that counts it. A poll that returns no events still
succeeds: it records its metadata, runs the stale-file cleanup, and exits
with code 0. The record is the gap baseline only when its backfill
succeeded: a record with `backfillError` or `backfillBudgetExceeded` is
skipped, and the next poll retries the gap from the previous successful
poll.

An Events API page request that fails with a transient error is retried
up to three times with exponential backoff before the poll fails. A rate
limit response is not retried and reports when the limit resets or how
long to wait. GitHub API requests time out after 30 seconds by default.
A gap reconciliation request can time out sooner when the remaining
budget is smaller than 30 seconds.

When a poll gap is detected, `github-poll` backfills the gap from the
GitHub REST API within a 3-minute budget. Each page is logged. The
backfill stops with a warning when the budget is spent, and the collected
events are still committed. A slow reconciliation thus does not lose the
poll batch. A failed backfill is retried on the next poll, and a backfill
that stops at the time budget is retried too: the next poll measures the
gap from the previous successful poll. The metadata records
`backfillTruncated: true` for a backfill that stopped at the budget or the
30-page limit, and `backfillBudgetExceeded: true` for the budget case. A
page-limit truncation is not retried, because the REST walks always
restart from the newest page and a retry cannot reach the un-walked tail.
A failed REST walk does not discard the events that the other walk
recovered: the poll stores them and still retries the window. A failure to
store them is a warning: the poll still succeeds, records the failure as the
reason to retry, and the next poll retries the window.

A retried backfill can overlap events that are already stored. Synthetic
events whose activity key is already present in the collection are
skipped, so a retry does not count one closure or pull request twice.

To find the last successful poll, `github-poll` reads the metadata sidecar
of the current day and of the previous day only. A gap that crosses
midnight is therefore detected, and a failed or budget-stopped backfill
from the previous day is retried after midnight. No older sidecar is read,
so a retry stops when the failed poll is two days old, and a poll outage
longer than one day is not detected. `github-poll` warns when neither
sidecar has a successful poll, so a skipped window is visible in the log.

If the last successful record holds an unreadable `newestEventAt`, the poll
measures the gap from the `timestamp` of that record, so the gap is still
checked. An unreadable `timestamp` falls back to the `newestEventAt` of the
record in the same way. The poll warns about each fallback, and warns that the
gap check is skipped when neither value is readable. A backfill still starts
only when the window is actually missing: a batch that overlaps the baseline
needs none.

#### Metadata fields

The `YYYY-MM-DD-metadata.json` sidecar contains a JSON **array** of records, one per
poll run. (Legacy files written as a single object are automatically migrated to an array
on the next poll.)

| Field                    | Description                                                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `timestamp`              | ISO 8601 time when this poll ran                                                                                                 |
| `totalEvents`            | Events fetched from GitHub API                                                                                                   |
| `eventsInFile`           | Unique events in today's file after deduplication, not only the events of this poll                                              |
| `skippedEvents`          | Events dropped from this poll because `created_at` is unreadable; the rest of `totalEvents` is written before deduplication      |
| `pagesCollected`         | Number of API pages processed                                                                                                    |
| `rateLimitReached`       | `true` if the API returned a rate limit error, or if fewer than 5 API requests remained after a page request                     |
| `rateLimitRemaining`     | Remaining API requests at poll time                                                                                              |
| `rateLimitReset`         | ISO 8601 timestamp when the rate limit resets, or `null` when GitHub reports no reset time                                       |
| `oldestEventAt`          | `created_at` of the oldest readable event of this poll, or the poll `timestamp` when none is readable                            |
| `newestEventAt`          | `created_at` of the newest readable event of this poll, or the poll `timestamp` when none is readable                            |
| `gapSuspected`           | `true` if no successful poll for >90 min (a failed or budget-stopped backfill does not count) or an event-window gap is detected |
| `backfillTruncated`      | `true` if a gap backfill stopped early (time budget or page limit)                                                               |
| `backfillBudgetExceeded` | `true` if the time budget, rather than the page limit, stopped a backfill                                                        |
| `backfillError`          | Error message if the backfill failed or a write of the recovered events failed, otherwise `null`                                 |
| `error`                  | Error message if the poll failed, otherwise `null`                                                                               |
| `collectionPath`         | Collection directory this poll wrote to (the `COLLECTION_PATH` value)                                                            |
| `repo`                   | Target repository in `owner/repo_name` form (the `REPO` value)                                                                   |

Sidecars written before 2026-05-13 use the legacy key `eventsWritten` where
current records use `eventsInFile`. A parser that reads older sidecars must
accept both names.

Records written by an earlier version can lack keys that the table lists.
`backfillTruncated`, `backfillBudgetExceeded`, and `backfillError` first
appear in records dated 2026-11-13. `skippedEvents` first appears in records
dated 2026-11-30. A parser must treat a missing key as not recorded, not as
`0` or `false`.

A failed poll's record also lacks `skippedEvents`. It records `0` for
`totalEvents`, `pagesCollected`, and `eventsInFile`, and `null` for
`oldestEventAt`, `newestEventAt`, and `rateLimitRemaining`. `error` holds the
reason. When the API reports a rate limit error, `rateLimitReached` is `true`.
`rateLimitReset` holds the reset time when the response includes one, and
`null` otherwise: a secondary limit reports a `retry-after` time instead.

The `backfillError` and `error` fields hold one line. A message that spans
several lines is collapsed, and a message longer than 300 characters is cut.
`backfillError` can hold more than one reason, separated by a semicolon and a
space. A field is never empty: a failure without readable text is stored with
its HTTP status, so the next poll still sees it as a failure.

### Print stats in console

```bash
yarn stats
```

Required variables: `COLLECTION_PATH`, `REPO`.
Optional variables: `SINCE`, `UNTIL`, `GITHUB_TOKEN`.

Outputs a table of contributors ranked by activity points within the
specified time window, plus a repository summary (new issues, closed
issues, new and merged pull requests, etc.).

### Publish stats to Slack

```bash
yarn run publish
```

Required variables: `COLLECTION_PATH`, `REPO`, `SLACK_OAUTH_TOKEN`,
`SLACK_CHANNEL_ID`.
Optional variables: `SINCE`, `UNTIL`, `GITHUB_TOKEN`.

Posts the same statistics as `github-stats` to the configured Slack
channel. Team members are always included; external contributors only
appear if their activity points are at or above the
`MIN_REQUIRED_ACTIVITY` threshold defined in the source code.

## Configuration

All configuration is provided through environment variables. The CLI
entries load a `.env` file from the working directory if one exists.

### Common variables

| Variable          | Used by                                  | Description                                                                                                                                                                        |
| ----------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `COLLECTION_PATH` | All commands                             | Directory for daily JSONL files and metadata sidecars.                                                                                                                             |
| `REPO`            | All commands                             | Target repository in `owner/repo_name` form.                                                                                                                                       |
| `GITHUB_TOKEN`    | `poll` (recommended), `stats`, `publish` | GitHub Personal Access Token. Raises the API rate limit from 60 to 5000 requests per hour.                                                                                         |
| `SINCE`           | `stats`, `publish`                       | Optional. Lower bound of the time window (ISO 8601). `stats` uses all stored events at or before `UNTIL` if omitted. `publish` defaults to the start of the previous calendar day. |
| `UNTIL`           | `stats`, `publish`                       | Optional. Upper bound of the time window (ISO 8601). `stats` defaults to now if omitted. `publish` defaults to the end of the previous calendar day.                               |
| `RECONCILE`       | `stats`, `publish`                       | Set to `true` to back-fill missing issue and PR events from the GitHub REST API during `stats`/`publish`. Commit activity is read from the REST API. Disabled by default.          |

`RECONCILE` reconciliation needs `SINCE`: without a lower bound it is
ignored with a warning, and the report covers every stored day at or
before `UNTIL`. The reconciliation stops at a 3-minute budget. When the
budget is spent, the tools warn that the report may under-report.

### Publishing variables

| Variable            | Required for | Description                           |
| ------------------- | ------------ | ------------------------------------- |
| `SLACK_OAUTH_TOKEN` | `publish`    | Slack bot token (`xoxb-...`).         |
| `SLACK_CHANNEL_ID`  | `publish`    | Slack channel ID to post messages to. |

## Scheduling with GitHub Actions

Example workflows for polling, printing, and publishing are available in
the [examples](examples) directory. A typical setup runs `github-poll`
every hour to avoid losing events (the GitHub Events API returns at most
300 recent events per repository), and runs `github-publish` once a day
to post a summary.

## Documentation

- [Development guide](DEVELOPMENT.md) — local setup, build, test, and
  contribution workflow.
- [LLM agent rules](AGENTS.md) — coding conventions, architecture, and
  project structure.
- [Changelog](CHANGELOG.md) — release history.

import {
    readFile, readdir, mkdtemp, writeFile,
} from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import { format } from 'date-fns';
import {
    buildSyntheticEvents,
    reconcileWindow,
} from '../../src/tools/reconcile';
import {
    mergeSyntheticEventsIntoCollection,
} from '../../src/tools/fs-utils';
import {
    getClosedIssuesInWindow,
    getPullsInWindow,
} from '../../src/tools/gh-utils';
import { RECONCILE_BUDGET_MS } from '../../src/constants';
import { MAX_ERROR_MESSAGE_LENGTH } from '../../src/tools/error-utils';

jest.mock('../../src/tools/gh-utils', () => ({
    getClosedIssuesInWindow: jest.fn(),
    getPullsInWindow: jest.fn(),
}));

const repo = { id: 1, name: 'AdguardTeam/AdguardFilters' };
const timePeriod = { since: '2026-04-21T00:00:00Z', until: '2026-04-21T23:59:59Z' };

const loadFixture = async (name) => JSON.parse(
    await readFile(path.join(__dirname, '..', 'test-files', 'reconcile', name), 'utf8'),
);

// sortEventsByDate groups events by their local date, so a test must derive
// the day file name with the same rule. A fixed UTC date fails when the local
// zone moves the event to another day.
const dayFileName = (event) => `${format(new Date(event.created_at), 'yyyy-MM-dd')}.jsonl`;

describe('buildSyntheticEvents', () => {
    it('builds a closed IssuesEvent for each non-null closed_by', async () => {
        const issues = await loadFixture('closed-issues.json');
        const events = buildSyntheticEvents({
            closedIssues: issues, pulls: [], repo, timePeriod,
        });
        const issueEvents = events.filter((e) => e.type === 'IssuesEvent');
        expect(issueEvents.map((e) => e.actor.login)).toEqual(['user1', 'user1']);
        // Stale label is preserved on the issue payload so isStale works
        const staleEvent = issueEvents.find((e) => e.payload.issue.number === 229200);
        expect(staleEvent.payload.issue.labels.map((l) => l.name)).toContain('Stale');
        // Null-actor row is dropped
        expect(issueEvents.find((e) => e.payload.issue.number === 229300)).toBeUndefined();
    });

    it('builds opened and merged PullRequestEvents using pull_request.user', async () => {
        const pulls = await loadFixture('pulls.json');
        const events = buildSyntheticEvents({
            closedIssues: [], pulls, repo, timePeriod,
        });
        const prEvents = events.filter((e) => e.type === 'PullRequestEvent');
        // PR 300: opened + merged → 2 events; PR 301: opened only → 1 event
        expect(prEvents).toHaveLength(3);
        const merged = prEvents.find((e) => e.payload.action === 'closed');
        expect(merged.payload.pull_request.merged_at).toBe('2026-04-21T09:00:00Z');
        expect(merged.actor.login).toBe('user1');
    });

    it('produces stable, idempotent ids', async () => {
        const issues = await loadFixture('closed-issues.json');
        const pulls = await loadFixture('pulls.json');
        const a = buildSyntheticEvents({
            closedIssues: issues, pulls, repo, timePeriod,
        });
        const b = buildSyntheticEvents({
            closedIssues: issues, pulls, repo, timePeriod,
        });
        expect(a.map((e) => e.id)).toEqual(b.map((e) => e.id));
        // Synthetic ids are namespaced
        expect(a.every((e) => e.id.startsWith('synthetic-'))).toBe(true);
    });

    it('omits opened event for PRs created before the window', () => {
        const prBeforeWindow = {
            id: 5003,
            number: 302,
            created_at: '2026-04-15T08:00:00Z',
            merged_at: '2026-04-21T10:00:00Z',
            user: { id: 300, login: 'user3' },
        };
        const events = buildSyntheticEvents({
            closedIssues: [],
            pulls: [prBeforeWindow],
            repo,
            timePeriod,
        });
        const prEvents = events.filter((e) => e.type === 'PullRequestEvent');
        // Only merged event; opened is suppressed because created_at is before the window
        expect(prEvents).toHaveLength(1);
        expect(prEvents[0].payload.action).toBe('closed');
    });
});

describe('mergeSyntheticEventsIntoCollection', () => {
    it('writes new synthetic events to the right dated jsonl file and dedupes', async () => {
        const dir = await mkdtemp(path.join(tmpdir(), 'merge-'));
        const synthetic = [
            // New event — should be added
            {
                id: 'synthetic-issue-closed-4001-1745217074000',
                type: 'IssuesEvent',
                created_at: '2026-04-21T06:31:14Z',
                actor: { login: 'zloyden' },
                payload: { action: 'closed', issue: { labels: [] } },
            },
            // Same id repeated — must collapse
            {
                id: 'synthetic-issue-closed-4001-1745217074000',
                type: 'IssuesEvent',
                created_at: '2026-04-21T06:31:14Z',
                actor: { login: 'zloyden' },
                payload: { action: 'closed', issue: { labels: [] } },
            },
        ];

        // The merge writes to the day file of the synthetic event, so the
        // pre-existing live event goes to that same file and must not be
        // duplicated.
        const dayFile = path.join(dir, dayFileName(synthetic[0]));
        const liveEvent = {
            id: 'live-1',
            type: 'IssuesEvent',
            created_at: '2026-04-21T05:00:00Z',
            actor: { login: 'alice' },
            payload: { action: 'closed', issue: { labels: [] } },
        };
        await writeFile(dayFile, `${JSON.stringify(liveEvent)}\n`);

        await mergeSyntheticEventsIntoCollection(dir, synthetic);

        // A different naming rule in the code must not pass unnoticed.
        expect(await readdir(dir)).toEqual([path.basename(dayFile)]);
        const lines = (await readFile(dayFile, 'utf8'))
            .trim().split('\n').map(JSON.parse);
        expect(lines.map((e) => e.id).sort()).toEqual([
            'live-1',
            'synthetic-issue-closed-4001-1745217074000',
        ]);
    });

    it('skips a synthetic event whose activity is already stored as a live event', async () => {
        const dir = await mkdtemp(path.join(tmpdir(), 'merge-activity-'));
        const synthetic = {
            id: 'synthetic-issue-closed-4001-1745217074000',
            type: 'IssuesEvent',
            created_at: '2026-04-21T06:31:14Z',
            actor: { login: 'zloyden' },
            payload: {
                action: 'closed',
                issue: {
                    id: 4001, number: 42, closed_at: '2026-04-21T06:31:14Z', labels: [],
                },
            },
        };
        const liveEvent = {
            id: 'live-close-4001',
            type: 'IssuesEvent',
            created_at: '2026-04-21T06:31:14Z',
            actor: { login: 'zloyden' },
            payload: {
                action: 'closed',
                issue: {
                    id: 4001, number: 42, closed_at: '2026-04-21T06:31:14Z', labels: [],
                },
            },
        };
        const dayFile = path.join(dir, dayFileName(synthetic));
        await writeFile(dayFile, `${JSON.stringify(liveEvent)}\n`);

        await mergeSyntheticEventsIntoCollection(dir, [synthetic]);

        // A different naming rule in the code must not pass unnoticed.
        expect(await readdir(dir)).toEqual([path.basename(dayFile)]);
        const lines = (await readFile(dayFile, 'utf8'))
            .trim().split('\n').map(JSON.parse);
        expect(lines.map((e) => e.id)).toEqual(['live-close-4001']);
    });

    it('keeps the second closure of an issue that was reopened on the same day', async () => {
        const dir = await mkdtemp(path.join(tmpdir(), 'merge-reclose-'));
        // The issue was reopened and closed again, so the backfill returns a
        // second closure of the same issue on the same day.
        const secondClose = {
            id: 'synthetic-issue-closed-4001-1745258400000',
            type: 'IssuesEvent',
            created_at: '2026-04-21T18:00:00Z',
            actor: { login: 'zloyden' },
            payload: {
                action: 'closed',
                issue: {
                    id: 4001, number: 42, closed_at: '2026-04-21T18:00:00Z', labels: [],
                },
            },
        };

        // Both closures go to the day file the merge targets, so the test
        // always exercises the same-file dedupe path.
        const dayFile = path.join(dir, dayFileName(secondClose));
        // First closure, already stored as a live event.
        const liveClose = {
            id: 'live-close-4001',
            type: 'IssuesEvent',
            created_at: '2026-04-21T06:31:14Z',
            actor: { login: 'zloyden' },
            payload: {
                action: 'closed',
                issue: {
                    id: 4001, number: 42, closed_at: '2026-04-21T06:31:14Z', labels: [],
                },
            },
        };
        await writeFile(dayFile, `${JSON.stringify(liveClose)}\n`);

        await mergeSyntheticEventsIntoCollection(dir, [secondClose]);

        // A different naming rule in the code must not pass unnoticed.
        expect(await readdir(dir)).toEqual([path.basename(dayFile)]);
        const lines = (await readFile(dayFile, 'utf8'))
            .trim().split('\n').map(JSON.parse);
        expect(lines.map((e) => e.id)).toEqual([
            'live-close-4001',
            'synthetic-issue-closed-4001-1745258400000',
        ]);
    });
});

describe('reconcileWindow', () => {
    const repoMeta = { id: 1, name: 'o/r' };
    const commonRequestData = { owner: 'o', repo: 'r' };

    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('returns injectedEvents and no error when both requests succeed', async () => {
        getClosedIssuesInWindow.mockResolvedValueOnce([]);
        getPullsInWindow.mockResolvedValueOnce([]);
        const result = await reconcileWindow(commonRequestData, timePeriod, repoMeta);
        expect(result.error).toBeNull();
        expect(result.injectedEvents).toEqual([]);
    });

    it('returns partial events and the error message when one request fails', async () => {
        getClosedIssuesInWindow.mockRejectedValueOnce(new Error('rate limit'));
        getPullsInWindow.mockResolvedValueOnce([]);
        const result = await reconcileWindow(commonRequestData, timePeriod, repoMeta);
        expect(result.error).toContain('rate limit');
        expect(result.injectedEvents).toEqual([]);
    });

    it('returns a combined error when both requests fail', async () => {
        getClosedIssuesInWindow.mockRejectedValueOnce(new Error('issues fail'));
        getPullsInWindow.mockRejectedValueOnce(new Error('pulls fail'));
        const result = await reconcileWindow(commonRequestData, timePeriod, repoMeta);
        expect(result.error).toContain('issues fail');
        expect(result.error).toContain('pulls fail');
    });

    it('keeps the combined error on one line', async () => {
        getClosedIssuesInWindow.mockRejectedValueOnce(new Error('issues\nfail'));
        getPullsInWindow.mockRejectedValueOnce(new Error('pulls\nfail'));
        const result = await reconcileWindow(commonRequestData, timePeriod, repoMeta);
        expect(result.error).toBe('issues fail; pulls fail');
    });

    it('names the status when the rejection carries no readable text', async () => {
        // An empty reason would pass the `!record.backfillError` filter of the
        // next poll, so the failed window would count as a success.
        getClosedIssuesInWindow.mockRejectedValueOnce(
            Object.assign(new Error(' \r\n'), { status: 502 }),
        );
        getPullsInWindow.mockResolvedValueOnce([]);

        const result = await reconcileWindow(commonRequestData, timePeriod, repoMeta);

        expect(result.error).toBe('request failed (502)');
    });

    it('reports a rejection without a message and without a status', async () => {
        getClosedIssuesInWindow.mockRejectedValueOnce(new Error(''));
        getPullsInWindow.mockResolvedValueOnce([]);

        const result = await reconcileWindow(commonRequestData, timePeriod, repoMeta);

        expect(result.error).toBe('request failed (no status)');
    });

    it('bounds each reason when each one is long', async () => {
        getClosedIssuesInWindow.mockRejectedValueOnce(new Error(`issues ${'a'.repeat(400)}`));
        getPullsInWindow.mockRejectedValueOnce(new Error(`pulls ${'b'.repeat(400)}`));

        const result = await reconcileWindow(commonRequestData, timePeriod, repoMeta);

        // Bounding each reason must not cut the reason of the second walk.
        const reasons = result.error.split('; ');
        expect(reasons).toHaveLength(2);
        for (const reason of reasons) {
            expect(reason).toHaveLength(MAX_ERROR_MESSAGE_LENGTH);
            expect(reason.endsWith('...')).toBe(true);
        }
        expect(reasons[0].startsWith('issues aaa')).toBe(true);
        expect(reasons[1].startsWith('pulls bbb')).toBe(true);
    });

    it('gives both walks the same budget and reports no truncation', async () => {
        const budgets = [];
        getClosedIssuesInWindow.mockImplementationOnce(async (c, t, { budget }) => {
            budgets.push(budget);
            return [];
        });
        getPullsInWindow.mockImplementationOnce(async (c, t, { budget }) => {
            budgets.push(budget);
            return [];
        });
        const before = Date.now();

        const result = await reconcileWindow(
            commonRequestData,
            timePeriod,
            repoMeta,
            { budgetMs: 1000, progress: true },
        );

        expect(budgets).toHaveLength(2);
        expect(budgets[0]).toBe(budgets[1]);
        expect(budgets[0].progress).toBe(true);
        expect(budgets[0].deadline).toBeGreaterThanOrEqual(before + 1000);
        expect(budgets[0].deadline).toBeLessThanOrEqual(Date.now() + 1000);
        expect(result.truncated).toBe(false);
        expect(result.budgetExceeded).toBe(false);
    });

    it('reports truncation when a walk stops early', async () => {
        getClosedIssuesInWindow.mockImplementationOnce(async (c, t, { budget }) => {
            // eslint-disable-next-line no-param-reassign -- the real walk marks the shared budget
            budget.truncated = true;
            // eslint-disable-next-line no-param-reassign -- the real walk marks the shared budget
            budget.budgetExceeded = true;
            return [];
        });
        getPullsInWindow.mockResolvedValueOnce([]);

        const result = await reconcileWindow(commonRequestData, timePeriod, repoMeta);

        expect(result.truncated).toBe(true);
        expect(result.budgetExceeded).toBe(true);
        expect(result.error).toBeNull();
    });

    it('uses the 180 s default budget and does not exceed it', async () => {
        expect(RECONCILE_BUDGET_MS).toBe(180 * 1000);
        const budgets = [];
        getClosedIssuesInWindow.mockImplementationOnce(async (c, t, { budget }) => {
            budgets.push(budget);
            return [];
        });
        getPullsInWindow.mockImplementationOnce(async (c, t, { budget }) => {
            budgets.push(budget);
            return [];
        });
        const before = Date.now();

        await reconcileWindow(commonRequestData, timePeriod, repoMeta);

        expect(budgets[0].deadline).toBeGreaterThanOrEqual(before + 180 * 1000);
        expect(budgets[0].deadline).toBeLessThanOrEqual(Date.now() + 180 * 1000);
    });
});

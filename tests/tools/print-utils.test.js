import { format } from 'date-fns';
import { repoStatToString } from '../../src/tools/print-utils';

const formatTime = (iso) => format(new Date(iso), 'yyyy-MM-dd HH-mm-ss');

describe('repoStatToString', () => {
    const repoStat = {
        timePeriod: { until: '2026-11-23T10:00:00Z' },
        newIssues: 1,
        resolvedIssues: 2,
        closedAsStaleIssues: 0,
        newPulls: 3,
        mergedPulls: 4,
        remainingIssues: 5,
    };

    it('names both bounds when the period has a lower bound', () => {
        const text = repoStatToString({
            ...repoStat,
            timePeriod: {
                since: '2026-11-22T10:00:00Z',
                until: '2026-11-23T10:00:00Z',
            },
        });

        expect(text).toContain(
            `from ${formatTime('2026-11-22T10:00:00Z')} to ${formatTime('2026-11-23T10:00:00Z')}`,
        );
    });

    it('names only the upper bound when SINCE is absent', () => {
        const text = repoStatToString(repoStat);

        expect(text).toContain(`Repo statistics for the period up to ${formatTime('2026-11-23T10:00:00Z')}.`);
    });

    it('zero-pads a year below 1000 in the period bound', () => {
        // Local noon keeps the day the same in every time zone. The literal
        // expected value pins the four-digit year token on its own, so a
        // `yyy` token in the source fails this test.
        const until = new Date(999, 5, 15, 12, 0, 0).toISOString();

        const text = repoStatToString({ ...repoStat, timePeriod: { until } });

        expect(text).toContain('up to 0999-06-15');
    });
});

/**
 * Maximum length of an error message that reaches a log line or a metadata record.
 *
 * A GitHub API failure can carry a long response body, and the poll metadata
 * is committed to the repository. The limit keeps one record readable and the
 * commit diff small.
 */
export const MAX_ERROR_MESSAGE_LENGTH = 300;

/**
 * Read the text of an error, an error message, or any thrown value.
 *
 * The helper runs inside `catch` blocks, so it never throws: a failure here
 * would replace the error it describes.
 *
 * @param errorOrMessage Error object, error message, or thrown value.
 *
 * @returns Text of the value, or an empty string when it carries none.
 */
const toText = (errorOrMessage: unknown): string => {
    if (typeof errorOrMessage === 'string') {
        return errorOrMessage;
    }

    try {
        const message = (errorOrMessage as { message?: unknown } | null | undefined)?.message;

        if (typeof message === 'string') {
            return message;
        }

        if (errorOrMessage === null || errorOrMessage === undefined) {
            return '';
        }

        return String(errorOrMessage);
    } catch {
        // An object without a primitive conversion carries no readable text.
        return '';
    }
};

/**
 * Convert an error or an error message into one bounded line.
 *
 * Every whitespace run becomes one space, so an API response body that spans
 * several lines cannot break a log line or a stored metadata record. A message
 * longer than {@link MAX_ERROR_MESSAGE_LENGTH} is cut and ends with `...`. A
 * cut never splits a surrogate pair.
 *
 * @param errorOrMessage Error object, error message, or thrown value.
 *
 * @returns Single-line message of at most {@link MAX_ERROR_MESSAGE_LENGTH} characters.
 */
export const normalizeErrorMessage = (errorOrMessage: unknown): string => {
    const text = toText(errorOrMessage).replace(/\s+/g, ' ').trim();

    if (text.length <= MAX_ERROR_MESSAGE_LENGTH) {
        return text;
    }

    const cut = text.slice(0, MAX_ERROR_MESSAGE_LENGTH - 3)
        .replace(/[\uD800-\uDBFF]$/, '');

    return `${cut}...`;
};

/**
 * Convert an error into one bounded line that is never empty.
 *
 * Use this helper for a value that a later run reads back as a retry reason:
 * `error` and `backfillError` of the poll metadata. The next poll treats a
 * record without a reason as a success, so an empty text would hide the
 * failure and the window would never be walked again. A response body of
 * whitespace only normalizes to an empty string, and a body that is absent
 * carries no text at all, so the status names the failure instead.
 *
 * @param error Error object, error message, or thrown value.
 * @param fallback Text for a failure that carries no readable message.
 *
 * @returns Single-line reason of at most {@link MAX_ERROR_MESSAGE_LENGTH} characters.
 */
export const describeError = (error: unknown, fallback = 'request failed'): string => {
    const message = normalizeErrorMessage(error);

    if (message) {
        return message;
    }

    const status = (error as { status?: unknown } | null | undefined)?.status;

    return `${fallback} (${typeof status === 'number' ? status : 'no status'})`;
};

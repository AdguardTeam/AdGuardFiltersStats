/* eslint-disable no-console */

/**
 * Signature of a logger method.
 */
type LoggerMethod = (...args: unknown[]) => void;

/**
 * Simple logger that wraps console methods.
 *
 * Centralizes the `no-console` ESLint disable to a single file.
 */
const logger: {
    log: LoggerMethod;
    warn: LoggerMethod;
    error: LoggerMethod;
} = {
    /**
     * Log an informational message.
     *
     * @param args Arguments forwarded to `console.log`.
     *
     * @returns Nothing.
     */
    log: (...args) => console.log(...args),

    /**
     * Log a warning message.
     *
     * @param args Arguments forwarded to `console.warn`.
     *
     * @returns Nothing.
     */
    warn: (...args) => console.warn(...args),

    /**
     * Log an error message.
     *
     * @param args Arguments forwarded to `console.error`.
     *
     * @returns Nothing.
     */
    error: (...args) => console.error(...args),
};

export { logger };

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
    log: (...args) => console.log(...args),
    warn: (...args) => console.warn(...args),
    error: (...args) => console.error(...args),
};

export { logger };

/**
 * @param {unknown} error
 * @param {string} accessDeniedHint
 */
function describeError(error, accessDeniedHint) {
    const message = typeof error === 'object' && error !== null && 'message' in error
        ? error.message
        : error;
    const code = typeof error === 'object' && error !== null && 'code' in error
        ? error.code
        : undefined;
    const status = typeof error === 'object' && error !== null && 'status' in error
        ? error.status
        : undefined;
    const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error
        ? error.statusCode
        : undefined;
    const identifiers = [code, status, statusCode, message];
    const deniedCode = identifiers.find(value =>
        value === 403 || value === '403' ||
        value === 'permission-denied' || value === 'functions/permission-denied'
    );
    const text = typeof message === 'string' ? message.trim() : '';

    if (deniedCode !== undefined) {
        const detail = text && text !== String(deniedCode) ? `${text} ` : '';
        return `Access was denied (${deniedCode}). ${detail}${accessDeniedHint}`;
    }

    const identifier = code ?? status ?? statusCode;
    if (text && !/^\d{3}$/.test(text)) {
        const suffix = identifier !== undefined && String(identifier) !== text
            ? ` (${identifier})`
            : '';
        return `${text}${suffix}`;
    }

    const numericCode = identifier ?? (text || (typeof message === 'number' ? message : undefined));
    if (numericCode !== undefined) {
        return `The service returned error ${numericCode}. Please try again.`;
    }

    return 'An unexpected error occurred. Please try again.';
}

export class InitializationError extends Error {
    /**
     * @param {string} step
     * @param {unknown} cause
     * @param {string} accessDeniedHint
     */
    constructor(step, cause, accessDeniedHint) {
        const action = step.charAt(0).toLowerCase() + step.slice(1);
        super(`Initialization failed while ${action}. ${describeError(cause, accessDeniedHint)}`, { cause });
        this.name = 'InitializationError';
        this.step = step;
    }
}

/**
 * @template T
 * @param {string} label
 * @param {() => T | Promise<T>} action
 * @param {(message: string) => void} setStatus
 * @param {string} [accessDeniedHint]
 * @returns {Promise<T>}
 */
export async function runInitializationStep(
    label,
    action,
    setStatus,
    accessDeniedHint = 'Check that this account has permission to use the service, then retry.'
) {
    try {
        setStatus(`${label}\u2026`);
        return await action();
    } catch (cause) {
        throw new InitializationError(label, cause, accessDeniedHint);
    }
}

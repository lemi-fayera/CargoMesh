/**
 * Centralized Express error handler.
 * Prevents leaking stack traces, credentials, or internal infrastructure details.
 */
export function errorHandler(err, req, res, _next) {
  if (res.headersSent) {
    return;
  }

  const safeErr =
    err && typeof err === 'object'
      ? err
      : { message: typeof err === 'string' ? err : 'Unexpected non-error failure.' };

  if (safeErr instanceof SyntaxError && safeErr.status === 400 && 'body' in safeErr) {
    res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body.',
      },
    });
    return;
  }

  if (safeErr.code === 'CORS_ORIGIN_DENIED') {
    res.status(403).json({
      error: {
        code: 'CORS_ORIGIN_DENIED',
        message: 'Origin is not allowed by CORS policy.',
      },
    });
    return;
  }

  const rawStatus = safeErr.statusCode ?? safeErr.status;
  const statusCode =
    Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;

  if (statusCode >= 500) {
    console.error(`[server-error] ${safeErr.message || 'Unknown internal error'}`);
  }

  const errorBody = {
    code:
      statusCode >= 500
        ? 'INTERNAL_SERVER_ERROR'
        : safeErr.code || 'REQUEST_ERROR',
    message:
      statusCode >= 500
        ? 'An unexpected error occurred.'
        : safeErr.message || 'Request could not be processed.',
  };

  if (statusCode < 500 && Array.isArray(safeErr.details) && safeErr.details.length > 0) {
    errorBody.details = safeErr.details;
  }

  res.status(statusCode).json({ error: errorBody });
}

export function notFound(_req, res) {
  res.status(404).json({ error: 'Route not found.' });
}

export function errorHandler(error, _req, res, _next) {
  const databaseStatuses = {
    '22P02': 400,
    '22023': 400,
    '23503': 400,
    '23505': 409,
    '23514': 400,
    '23P01': 409,
    '42501': 403,
    P0002: 404,
  };
  const status = Number(error.status) || databaseStatuses[error.code] || 500;
  if (status >= 500) console.error(error);
  const messages = {
    400: 'The request is invalid or conflicts with a data constraint.',
    403: 'You do not have permission to perform this action.',
    404: 'The requested record was not found.',
    409: 'The request conflicts with an existing record.',
  };
  res.status(status).json({
    error: messages[status] ?? 'An unexpected server error occurred.',
  });
}

function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

function errorHandler(err, req, res, next) {
  const statusCode = err.statusCode || err.status || 500;
  const isProduction = process.env.NODE_ENV === 'production';

  if (statusCode >= 500) {
    console.error('[Server Error]:', err);
  }

  res.status(statusCode).json({
    success: false,
    message:
      statusCode >= 500 && isProduction
        ? 'Internal server error'
        : err.message || 'An unexpected error occurred',
    ...(isProduction ? {} : { stack: err.stack }),
  });
}

module.exports = {
  notFoundHandler,
  errorHandler,
};
function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function requirePositiveInt(value, fieldName = 'id') {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw createHttpError(400, `Invalid ${fieldName}: must be a positive integer`);
  }
  return num;
}

module.exports = {
  isValidEmail,
  createHttpError,
  requirePositiveInt,
};

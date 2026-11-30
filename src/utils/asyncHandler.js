// Wraps async controllers so a thrown error goes to the error middleware (Express 4 does not do this itself)
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = asyncHandler;

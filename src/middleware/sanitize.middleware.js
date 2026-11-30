// Blocks NoSQL injection: removes keys that start with "$" or contain "." from request data.
// Example attack: {"email": {"$gt": ""}} would match every admin. After this runs, the key is gone.
function clean(obj) {
  if (!obj || typeof obj !== "object") return;
  for (const key of Object.keys(obj)) {
    if (key.startsWith("$") || key.includes(".")) delete obj[key];
    else clean(obj[key]);
  }
}

module.exports = (req, res, next) => {
  clean(req.body);
  clean(req.query);
  clean(req.params);
  next();
};

const { config, validateEnv } = require("./src/config/env");

// check settings first, and explain problems in plain words instead of crashing later
const { errors, warnings } = validateEnv();
warnings.forEach((w) => console.warn("Warning:", w));
if (errors.length) {
  console.error("\nThe server cannot start. Fix these settings first:");
  errors.forEach((e) => console.error(" -", e));
  process.exit(1);
}

const mongoose = require("mongoose");
const app = require("./src/app");
const connectDB = require("./src/config/db");

async function start() {
  await connectDB();
  const server = app.listen(config.port, () => console.log(`Server running on port ${config.port} (${config.nodeEnv})`));

  // big video uploads over slow connections need more than Node's default 5 minutes
  server.requestTimeout = 15 * 60 * 1000;
  // slightly longer than the host's proxy (60s) so it never reuses a connection we are closing
  server.keepAliveTimeout = 65 * 1000;
  server.headersTimeout = 66 * 1000;

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down...`);
    server.close(async () => {
      await mongoose.connection.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref(); // do not hang forever
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

process.on("unhandledRejection", (err) => console.error("Unhandled rejection:", err));

start().catch((err) => {
  console.error("Failed to start:", err.message);
  process.exit(1);
});

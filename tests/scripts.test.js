// Runs the real entry points (server.js and the scripts) as separate processes, the way you will run them
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("child_process");
const path = require("path");
const mongoose = require("mongoose");
const mockCloudinary = require("./helpers/mockCloudinary");

const root = path.join(__dirname, "..");
const URI = process.env.TEST_MONGO_URI;
let mock;

const baseEnv = () => ({
  PATH: process.env.PATH,
  NODE_ENV: "test",
  MONGO_URI: URI,
  JWT_SECRET: "test-secret-test-secret-test-secret-123456",
  CLIENT_URLS: "http://localhost:5173",
  CLOUDINARY_URL: `cloudinary://123456:secret@testcloud?upload_prefix=${mock.url}`,
  CLOUDINARY_FOLDER: "half-second/test",
});
const run = (args, env) => spawnSync(process.execPath, args, { cwd: root, env, encoding: "utf8", timeout: 60000 });
// the mock Cloudinary lives in THIS process, so anything that talks to it must not block our event loop
const runAsync = (args, env) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: root, env });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("exit", (status) => resolve({ status, stdout, stderr }));
  });

before(async () => {
  if (!URI || !/test/i.test(URI)) throw new Error('Set TEST_MONGO_URI to a disposable database whose name contains "test".');
  mock = await mockCloudinary.start();
  await mongoose.connect(URI);
  await Promise.all([mongoose.connection.collection("adminauths").deleteMany({}), mongoose.connection.collection("videos").deleteMany({})]);
});
after(async () => {
  await mongoose.connection.collection("adminauths").deleteMany({});
  await mongoose.connection.collection("videos").deleteMany({});
  await mongoose.disconnect();
  await mock.close();
});

describe("server.js startup", () => {
  it("refuses to start with missing settings and says exactly what is wrong", () => {
    const r = run(["server.js"], { PATH: process.env.PATH, NODE_ENV: "production" });
    assert.equal(r.status, 1);
    for (const m of [/MONGO_URI is missing/, /JWT_SECRET is missing/, /CLIENT_URLS is empty/, /Cloudinary is not configured/]) assert.match(r.stderr, m);
  });

  it("refuses a placeholder or short JWT secret in production", () => {
    const r = run(["server.js"], { ...baseEnv(), NODE_ENV: "production", JWT_SECRET: "replace_with_a_long_random_string" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /placeholder/);
  });

  it("refuses a bad COOKIE_SAMESITE value", () => {
    const r = run(["server.js"], { ...baseEnv(), COOKIE_SAMESITE: "sometimes" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /COOKIE_SAMESITE/);
  });

  it("starts, serves /api/health, and shuts down cleanly on SIGTERM", async () => {
    const port = 38000 + Math.floor(Math.random() * 1000);
    const child = spawn(process.execPath, ["server.js"], { cwd: root, env: { ...baseEnv(), PORT: String(port) } });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    const started = Date.now();
    let ok = false;
    while (Date.now() - started < 15000 && !ok) {
      try {
        ok = (await (await fetch(`http://127.0.0.1:${port}/api/health`)).json()).status === "ok";
      } catch {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    assert.ok(ok, "server did not come up:\n" + out);
    assert.match(out, new RegExp(`Server running on port ${port}`));
    const exited = new Promise((r) => child.on("exit", (code) => r(code)));
    child.kill("SIGTERM");
    assert.equal(await exited, 0, "graceful shutdown exits with code 0");
  });
});

describe("npm run seed:admin", () => {
  const env = (over = {}) => ({ ...baseEnv(), ADMIN_NAME: "Owner", ADMIN_EMAIL: "Owner@Half.test", ADMIN_PASSWORD: "first-password-1", ...over });
  const login = async (password) => {
    const port = 39000 + Math.floor(Math.random() * 500);
    const child = spawn(process.execPath, ["server.js"], { cwd: root, env: { ...baseEnv(), PORT: String(port) } });
    try {
      for (let i = 0; i < 60; i++) {
        try { await fetch(`http://127.0.0.1:${port}/api/health`); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
      }
      const res = await fetch(`http://127.0.0.1:${port}/api/admin/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@half.test", password }) });
      return res.status;
    } finally {
      child.kill("SIGTERM");
    }
  };

  it("complains when ADMIN_* values are missing, and when the password is too short", () => {
    assert.equal(run(["scripts/createAdmin.js"], { ...baseEnv() }).status, 1);
    const r = run(["scripts/createAdmin.js"], env({ ADMIN_PASSWORD: "short" }));
    assert.equal(r.status, 1);
    assert.match(r.stderr, /at least 8/);
  });
  it("creates the admin, who can then log in", async () => {
    const r = run(["scripts/createAdmin.js"], env());
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Admin created: owner@half.test/);
    assert.equal(await login("first-password-1"), 200);
  });
  it("running it again does nothing destructive", () => {
    const r = run(["scripts/createAdmin.js"], env({ ADMIN_PASSWORD: "different-pass-2" }));
    assert.match(r.stdout, /already exists/);
  });
  it("--reset sets a new password; the old one stops working", async () => {
    const r = run(["scripts/createAdmin.js", "--reset"], env({ ADMIN_PASSWORD: "second-password-2" }));
    assert.match(r.stdout, /Password reset/);
    assert.equal(await login("first-password-1"), 401);
    assert.equal(await login("second-password-2"), 200);
  });
});

describe("npm run migrate:imagekit", () => {
  it("dry run lists old videos and changes nothing; a real run moves them into Cloudinary", async () => {
    const col = mongoose.connection.collection("videos");
    const now = new Date();
    const { insertedId } = await col.insertOne({ name: "Old ImageKit clip", description: "", status: "published", createdAt: now, updatedAt: now,
      video: { url: "https://ik.imagekit.io/x/old.mp4", fileId: "ik1", thumbnailUrl: "https://ik.imagekit.io/x/old.jpg" } });
    await col.insertOne({ name: "Already on Cloudinary", description: "", status: "published", createdAt: now, updatedAt: now,
      video: { url: "https://res.cloudinary.com/testcloud/video/upload/v1/a.mp4", publicId: "a", provider: "cloudinary" } });

    const dry = run(["scripts/migrateFromImageKit.js", "--dry-run"], baseEnv());
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /1 video\(s\) to migrate/);
    assert.match(dry.stdout, /Old ImageKit clip/);
    assert.equal(mock.state.uploads.length, 0);
    assert.equal((await col.findOne({ _id: insertedId })).video.publicId, undefined);

    const real = await runAsync(["scripts/migrateFromImageKit.js"], baseEnv());
    assert.equal(real.status, 0, real.stderr);
    assert.match(real.stdout, /1 migrated, 0 failed/);
    const moved = await col.findOne({ _id: insertedId });
    assert.match(moved.video.publicId, /^half-second\/test\//);
    assert.equal(moved.video.provider, "cloudinary");
    assert.equal(moved.video.legacyUrl, "https://ik.imagekit.io/x/old.mp4", "the old URL is kept for rollback");
    assert.match(moved.video.url, /res\.cloudinary\.com\/testcloud/);
    assert.equal(mock.state.uploads.length, 1);
  });
});

// Boots the real app against a throwaway database and the fake Cloudinary.
// SAFETY: set TEST_MONGO_URI to a disposable database whose name contains "test". The tests DELETE all data in it.
const mockCloudinary = require("./mockCloudinary");

async function boot(extraEnv = {}) {
  const uri = process.env.TEST_MONGO_URI;
  if (!uri || !/test/i.test(uri)) {
    throw new Error('Set TEST_MONGO_URI to a disposable database whose name contains "test" (all its data is deleted by the tests).');
  }
  const mock = await mockCloudinary.start();

  // everything the app reads is set BEFORE it is loaded; blanks stop a local .env file from leaking into tests
  Object.assign(process.env, {
    NODE_ENV: "test",
    MONGO_URI: uri,
    JWT_SECRET: "test-secret-test-secret-test-secret-123456",
    SESSION_DAYS: "7",
    COOKIE_SAMESITE: "lax",
    CLIENT_URLS: " http://localhost:5173/ , https://site.example ", // spaces and a trailing slash on purpose
    CLOUDINARY_URL: `cloudinary://123456:secret@testcloud?upload_prefix=${mock.url}`,
    CLOUDINARY_CLOUD_NAME: "",
    CLOUDINARY_API_KEY: "",
    CLOUDINARY_API_SECRET: "",
    CLOUDINARY_FOLDER: "half-second/test",
    MAX_VIDEO_SIZE_MB: "10",
    LOGIN_RATE_LIMIT: "1000",
    ENQUIRY_RATE_LIMIT: "1000",
    ADMIN_RATE_LIMIT: "100000",
    SMTP_HOST: "",
    SMTP_USER: "",
    SMTP_PASS: "",
    NOTIFY_EMAIL: "",
    MAIL_FROM: "",
    SEND_VISITOR_CONFIRMATION: "false",
    ...extraEnv,
  });

  const mongoose = require("mongoose");
  await mongoose.connect(uri);
  const models = {
    AdminAuth: require("../../src/models/adminAuth.model"),
    Video: require("../../src/models/video.model"),
    Form: require("../../src/models/form.model"),
  };
  const wipe = () => Promise.all(Object.values(models).map((m) => m.deleteMany({})));
  await wipe();

  const app = require("../../src/app");
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;

  return {
    base,
    mock,
    models,
    wipe,
    config: require("../../src/config/env").config,
    createAdmin: (over = {}) => models.AdminAuth.create({ name: "Aarav Mehta", email: "admin@test.com", password: "password123", ...over }),
    client: () => client(base + "/api"),
    raw: (path, opts) => fetch(base + path, opts),
    close: async () => {
      await new Promise((r) => server.close(r));
      await wipe();
      await mongoose.disconnect();
      await mock.close();
    },
  };
}

// A tiny HTTP client that remembers the login cookie, like a browser tab would
function client(base) {
  let cookie = "";
  async function req(method, path, { json, form, headers = {}, auth = true } = {}) {
    const opts = { method, headers: { ...headers } };
    if (cookie && auth) opts.headers.cookie = cookie;
    if (json !== undefined) {
      opts.headers["content-type"] = "application/json";
      opts.body = JSON.stringify(json);
    }
    if (form) opts.body = form;
    const res = await fetch(base + path, opts);
    const setCookie = res.headers.getSetCookie();
    for (const c of setCookie) {
      const pair = c.split(";")[0];
      if (pair.startsWith("token=")) cookie = pair === "token=" ? "" : pair;
    }
    const raw = await res.text();
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      body = raw;
    }
    return { status: res.status, body, headers: res.headers, setCookie };
  }
  return {
    req,
    get: (p, o) => req("GET", p, o),
    post: (p, o) => req("POST", p, o),
    patch: (p, o) => req("PATCH", p, o),
    del: (p, o) => req("DELETE", p, o),
    get cookie() {
      return cookie;
    },
    set cookie(v) {
      cookie = v;
    },
    login: (email = "admin@test.com", password = "password123") => req("POST", "/admin/auth/login", { json: { email, password } }),
  };
}

// builds the multipart form the dashboard sends (text fields first, the file last)
function videoForm({ name = "Test video", description, status, bytes = 2000, filename = "clip.mp4", type = "video/mp4" } = {}) {
  const f = new FormData();
  if (name !== undefined) f.append("name", name);
  if (description !== undefined) f.append("description", description);
  if (status !== undefined) f.append("status", status);
  f.append("video", new Blob([Buffer.alloc(bytes, 7)], { type }), filename);
  return f;
}

module.exports = { boot, videoForm };

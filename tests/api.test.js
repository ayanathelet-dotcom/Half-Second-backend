const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const http = require("http");
const { boot, videoForm } = require("./helpers/harness");

// plain GET with exactly the headers given (fetch() adds "Cache-Control: no-cache" to conditional requests, browsers do not)
const plainGet = (url, headers) =>
  new Promise((resolve, reject) => {
    http.get(url, { headers }, (res) => {
      res.resume();
      res.on("end", () => resolve({ status: res.statusCode }));
    }).on("error", reject);
  });

let ctx;
const tmpLeftovers = () => fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith("hs-")).length;
const future = (days = 10) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
const enquiry = (over = {}) => ({ name: "Rahul Sharma", email: "Rahul@Example.com", message: "I need a promo video edited.", preferredDate: future(), ...over });

before(async () => {
  ctx = await boot();
});
after(async () => {
  await ctx.close();
});
beforeEach(async () => {
  await ctx.wipe();
  ctx.mock.reset();
  await ctx.createAdmin();
});

async function adminClient() {
  const c = ctx.client();
  const res = await c.login();
  assert.equal(res.status, 200);
  return c;
}

describe("basics and security headers", () => {
  it("answers on / and /api/health", async () => {
    assert.equal((await (await ctx.raw("/")).json()).name, "Half Second API");
    assert.deepEqual(await (await ctx.raw("/api/health")).json(), { success: true, status: "ok" });
  });
  it("returns JSON 404 for unknown routes", async () => {
    const r = await ctx.client().get("/nope");
    assert.equal(r.status, 404);
    assert.equal(r.body.success, false);
  });
  it("sets security headers and hides x-powered-by", async () => {
    const res = await ctx.raw("/api/health");
    assert.ok(res.headers.get("x-content-type-options"));
    assert.equal(res.headers.get("x-powered-by"), null);
  });
  it("CORS: allows configured origins (even with spaces and a trailing slash in the setting) with credentials", async () => {
    for (const origin of ["http://localhost:5173", "https://site.example"]) {
      const res = await ctx.raw("/api/health", { headers: { Origin: origin } });
      assert.equal(res.headers.get("access-control-allow-origin"), origin);
      assert.equal(res.headers.get("access-control-allow-credentials"), "true");
    }
  });
  it("CORS: does not allow other origins", async () => {
    const res = await ctx.raw("/api/health", { headers: { Origin: "https://evil.example" } });
    assert.equal(res.headers.get("access-control-allow-origin"), null);
  });
  it("CORS: answers preflight requests", async () => {
    const res = await ctx.raw("/api/admin/videos", { method: "OPTIONS", headers: { Origin: "http://localhost:5173", "Access-Control-Request-Method": "POST" } });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("access-control-allow-origin"), "http://localhost:5173");
  });
  it("rejects invalid JSON with a 400, not a crash", async () => {
    const res = await ctx.raw("/api/admin/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{bad" });
    assert.equal(res.status, 400);
  });
});

describe("admin auth", () => {
  it("me without a cookie is 401", async () => {
    assert.equal((await ctx.client().get("/admin/auth/me")).status, 401);
  });
  it("login validates input", async () => {
    const c = ctx.client();
    assert.equal((await c.post("/admin/auth/login", { json: {} })).status, 400);
    assert.equal((await c.post("/admin/auth/login", { json: { email: "a@b.co" } })).status, 400);
  });
  it("wrong password and unknown email give the same 401 message", async () => {
    const c = ctx.client();
    const a = await c.login("admin@test.com", "wrong-password");
    const b = await c.login("nobody@test.com", "whatever123");
    assert.equal(a.status, 401);
    assert.equal(b.status, 401);
    assert.equal(a.body.message, b.body.message);
  });
  it("NoSQL injection in login is blocked", async () => {
    const c = ctx.client();
    const r = await c.post("/admin/auth/login", { json: { email: { $gt: "" }, password: { $gt: "" } } });
    assert.ok([400, 401].includes(r.status));
    assert.equal(c.cookie, "");
  });
  it("login sets an httpOnly cookie, /me then works, never leaks the password hash", async () => {
    const c = ctx.client();
    const r = await c.login("ADMIN@test.com ", "password123"); // email is case/space tolerant
    assert.equal(r.status, 200);
    assert.match(r.setCookie[0], /HttpOnly/i);
    assert.match(r.setCookie[0], /SameSite=Lax/i);
    assert.equal(r.body.admin.email, "admin@test.com");
    assert.equal(JSON.stringify(r.body).includes("password"), false);
    const me = await c.get("/admin/auth/me");
    assert.equal(me.status, 200);
    assert.equal(me.body.admin.name, "Aarav Mehta");
    assert.equal(JSON.stringify(me.body).includes("$2"), false);
  });
  it("logout clears the session", async () => {
    const c = await adminClient();
    assert.equal((await c.post("/admin/auth/logout")).status, 200);
    assert.equal((await c.get("/admin/auth/me")).status, 401);
  });
  it("rejects a tampered or garbage token", async () => {
    const c = ctx.client();
    c.cookie = "token=abc.def.ghi";
    assert.equal((await c.get("/admin/auth/me")).status, 401);
  });
  it("rejects a token for an admin that was deleted", async () => {
    const c = await adminClient();
    await ctx.models.AdminAuth.deleteMany({});
    assert.equal((await c.get("/admin/auth/me")).status, 401);
  });
  it("Bearer token works too (Postman)", async () => {
    const c = await adminClient();
    const token = c.cookie.replace("token=", "");
    const other = ctx.client();
    assert.equal((await other.get("/admin/auth/me", { headers: { Authorization: `Bearer ${token}` }, auth: false })).status, 200);
  });

  describe("change password", () => {
    it("validates input and the current password", async () => {
      const c = await adminClient();
      assert.equal((await c.patch("/admin/auth/password", { json: {} })).status, 400);
      assert.equal((await c.patch("/admin/auth/password", { json: { currentPassword: "password123", newPassword: "short" } })).status, 400);
      assert.equal((await c.patch("/admin/auth/password", { json: { currentPassword: "password123", newPassword: "password123" } })).status, 400);
      assert.equal((await c.patch("/admin/auth/password", { json: { currentPassword: "WRONG-one", newPassword: "brand-new-pass" } })).status, 401);
    });
    it("changes the password, keeps this session, logs out older sessions", async () => {
      const c = await adminClient();
      const old = ctx.client();
      await old.login();
      await new Promise((r) => setTimeout(r, 1100)); // tokens carry whole seconds
      const r = await c.patch("/admin/auth/password", { json: { currentPassword: "password123", newPassword: "brand-new-pass" } });
      assert.equal(r.status, 200);
      assert.equal((await c.get("/admin/auth/me")).status, 200, "the browser that changed it stays logged in");
      assert.equal((await old.get("/admin/auth/me")).status, 401, "other sessions are logged out");
      assert.equal((await ctx.client().login("admin@test.com", "password123")).status, 401);
      assert.equal((await ctx.client().login("admin@test.com", "brand-new-pass")).status, 200);
    });
  });
});

describe("every admin route is protected", () => {
  const id = "a".repeat(24);
  const routes = [
    ["GET", "/admin/videos"], ["GET", "/admin/videos/stats"], ["GET", `/admin/videos/${id}`], ["POST", "/admin/videos"],
    ["PATCH", `/admin/videos/${id}`], ["DELETE", `/admin/videos/${id}`],
    ["GET", "/admin/enquiries"], ["GET", "/admin/enquiries/stats"], ["GET", `/admin/enquiries/${id}`],
    ["PATCH", `/admin/enquiries/${id}`], ["DELETE", `/admin/enquiries/${id}`], ["PATCH", "/admin/auth/password"],
  ];
  for (const [method, path] of routes) {
    it(`${method} ${path} -> 401 without login`, async () => {
      assert.equal((await ctx.client().req(method, path)).status, 401);
    });
  }
  it("an upload without login never reaches Cloudinary", async () => {
    const r = await ctx.client().post("/admin/videos", { form: videoForm() });
    assert.equal(r.status, 401);
    assert.equal(ctx.mock.state.uploads.length, 0);
  });
});

describe("videos and Cloudinary", () => {
  it("upload: validates before sending anything to Cloudinary", async () => {
    const c = await adminClient();
    const before = tmpLeftovers();
    assert.equal((await c.post("/admin/videos", { form: videoForm({ name: "" }) })).status, 400);
    assert.equal((await c.post("/admin/videos", { form: videoForm({ name: "ok", status: "bogus" }) })).status, 400);
    const noFile = new FormData();
    noFile.append("name", "No file");
    assert.equal((await c.post("/admin/videos", { form: noFile })).status, 400);
    const pdf = await c.post("/admin/videos", { form: videoForm({ filename: "a.pdf", type: "application/pdf" }) });
    assert.equal(pdf.status, 400);
    assert.match(pdf.body.message, /video/i);
    assert.equal(ctx.mock.state.uploads.length, 0, "nothing was sent to Cloudinary");
    assert.equal(tmpLeftovers(), before, "temp files were cleaned up");
  });

  it("upload: succeeds, uses resource_type video, the folder and an eager async poster", async () => {
    const c = await adminClient();
    const before = tmpLeftovers();
    const r = await c.post("/admin/videos", { form: videoForm({ name: "  Summer promo  ", description: "A cut", bytes: 5000 }) });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const v = r.body.data;
    assert.equal(v.name, "Summer promo");
    assert.equal(v.status, "published");
    assert.equal(v.video.provider, "cloudinary");
    assert.match(v.video.publicId, /^half-second\/test\/[0-9a-f-]{36}$/);
    assert.equal(v.video.url, `https://res.cloudinary.com/testcloud/video/upload/v1/${v.video.publicId}.mp4`);
    assert.match(v.video.thumbnailUrl, /^https:\/\/res\.cloudinary\.com\/testcloud\/video\/upload\/.*so_1.*\/.*\.jpg/);
    assert.equal(v.video.bytes, 5000);
    assert.equal(v.video.duration, 12.5);
    const up = ctx.mock.state.uploads[0];
    assert.equal(up.resourceType, "video");
    assert.match(up.eagerAsync, /^(true|1)$/, "the poster is created in the background");
    assert.match(up.eager, /so_1/);
    assert.equal(tmpLeftovers(), before, "temp file removed");
  });

  it("upload: large files go in several chunks", async () => {
    const c = await adminClient();
    const r = await c.post("/admin/videos", { form: videoForm({ name: "Big", bytes: 7 * 1024 * 1024 }) });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.ok(ctx.mock.state.uploads[0].chunks >= 2, `expected 2+ chunks, got ${ctx.mock.state.uploads[0].chunks}`);
    assert.equal(ctx.mock.state.uploads[0].bytes, 7 * 1024 * 1024);
  });

  it("upload: refuses files over MAX_VIDEO_SIZE_MB with a 413", async () => {
    const c = await adminClient();
    const before = tmpLeftovers();
    const r = await c.post("/admin/videos", { form: videoForm({ bytes: 11 * 1024 * 1024 }) });
    assert.equal(r.status, 413);
    assert.match(r.body.message, /10 MB/);
    assert.equal(ctx.mock.state.uploads.length, 0);
    assert.equal(tmpLeftovers(), before);
  });

  it("upload: explains a Cloudinary plan-size rejection (413) and saves nothing", async () => {
    const c = await adminClient();
    ctx.mock.state.maxBytes = 100;
    const r = await c.post("/admin/videos", { form: videoForm({ bytes: 5000 }) });
    assert.equal(r.status, 413);
    assert.match(r.body.message, /plan/i);
    assert.equal(await ctx.models.Video.countDocuments(), 0);
  });

  it("upload: a Cloudinary outage is a 502 with a readable message and cleans up", async () => {
    const c = await adminClient();
    const before = tmpLeftovers();
    ctx.mock.state.failUploadWith = { status: 500, message: "Service unavailable" };
    const r = await c.post("/admin/videos", { form: videoForm() });
    assert.equal(r.status, 502);
    assert.match(r.body.message, /Cloudinary/);
    assert.equal(tmpLeftovers(), before);
    assert.equal(await ctx.models.Video.countDocuments(), 0);
  });

  it("upload: if the database save fails, the file is removed from Cloudinary (no orphan)", async () => {
    const c = await adminClient();
    const { Video } = ctx.models;
    const real = Video.create;
    Video.create = async () => {
      throw new Error("db down");
    };
    try {
      const r = await c.post("/admin/videos", { form: videoForm() });
      assert.equal(r.status, 500);
    } finally {
      Video.create = real;
    }
    assert.equal(ctx.mock.state.uploads.length, 1);
    assert.equal(ctx.mock.state.destroys.length, 1);
    assert.equal(ctx.mock.state.destroys[0].publicId, ctx.mock.state.uploads[0].publicId);
    assert.equal(ctx.mock.state.destroys[0].resourceType, "video");
  });

  it("upload: a clear 503 when Cloudinary keys are missing", async () => {
    const c = await adminClient();
    ctx.config.cloudinary.configured = false;
    try {
      const r = await c.post("/admin/videos", { form: videoForm() });
      assert.equal(r.status, 503);
      assert.match(r.body.message, /not configured/i);
    } finally {
      ctx.config.cloudinary.configured = true;
    }
  });

  it("public list: only published videos, only safe fields, cache header, pagination", async () => {
    const c = await adminClient();
    for (let i = 1; i <= 3; i++) await c.post("/admin/videos", { form: videoForm({ name: `Pub ${i}`, status: "published" }) });
    await c.post("/admin/videos", { form: videoForm({ name: "Secret draft", status: "draft" }) });

    const pub = ctx.client();
    const r = await pub.get("/videos?limit=2");
    assert.equal(r.status, 200);
    assert.equal(r.body.data.length, 2);
    assert.deepEqual(r.body.pagination, { page: 1, limit: 2, total: 3, pages: 2 });
    assert.equal(r.headers.get("cache-control"), "no-cache", "changes must show up immediately, never stale");
    const etag = r.headers.get("etag");
    assert.ok(etag, "an ETag lets browsers revalidate cheaply");
    const again = await plainGet(`${ctx.base}/api/videos?limit=2`, { "If-None-Match": etag });
    assert.equal(again.status, 304, "unchanged list answers 304 Not Modified");
    await c.patch(`/admin/videos/${r.body.data[0]._id}`, { json: { status: "draft" } });
    const changed = await plainGet(`${ctx.base}/api/videos?limit=2`, { "If-None-Match": etag });
    assert.equal(changed.status, 200, "after unpublishing, the old ETag no longer matches");
    await c.patch(`/admin/videos/${r.body.data[0]._id}`, { json: { status: "published" } });
    assert.equal(r.body.data[0].name, "Pub 3", "newest first");
    const keys = JSON.stringify(r.body);
    for (const secret of ["publicId", "provider", "status", "Secret draft", "bytes"]) assert.equal(keys.includes(secret), false, `${secret} must not be public`);
    assert.ok(r.body.data[0].video.url && r.body.data[0].video.thumbnailUrl);
    assert.equal((await pub.get("/videos?page=2&limit=2")).body.data.length, 1);
  });

  it("public get by id: published only; drafts and bad ids are refused", async () => {
    const c = await adminClient();
    const pub = (await c.post("/admin/videos", { form: videoForm({ name: "P" }) })).body.data;
    const draft = (await c.post("/admin/videos", { form: videoForm({ name: "D", status: "draft" }) })).body.data;
    const anon = ctx.client();
    assert.equal((await anon.get(`/videos/${pub._id}`)).status, 200);
    assert.equal((await anon.get(`/videos/${draft._id}`)).status, 404);
    assert.equal((await anon.get("/videos/not-an-id")).status, 400);
  });

  it("admin list: sees drafts, filters, searches (regex-safe), counts and stats", async () => {
    const c = await adminClient();
    await c.post("/admin/videos", { form: videoForm({ name: "Alpha film" }) });
    await c.post("/admin/videos", { form: videoForm({ name: "Beta (draft) [1]", status: "draft" }) });
    await c.post("/admin/videos", { form: videoForm({ name: "Gamma film" }) });
    assert.equal((await c.get("/admin/videos")).body.pagination.total, 3);
    assert.equal((await c.get("/admin/videos?status=draft")).body.data.length, 1);
    assert.equal((await c.get("/admin/videos?search=film")).body.data.length, 2);
    assert.equal((await c.get("/admin/videos?search=" + encodeURIComponent("(draft) [1]"))).body.data.length, 1, "special characters are matched literally");
    assert.equal((await c.get("/admin/videos?search=" + encodeURIComponent(".*"))).body.data.length, 0, "regex input is not interpreted");
    assert.equal((await c.get("/admin/videos?status[$ne]=draft")).status, 200, "operator injection does not crash or leak");
    assert.deepEqual((await c.get("/admin/videos/stats")).body.data, { total: 3, published: 2, draft: 1 });
  });

  it("admin get by id returns the full record including the Cloudinary id", async () => {
    const c = await adminClient();
    const v = (await c.post("/admin/videos", { form: videoForm({ name: "Full" }) })).body.data;
    const r = await c.get(`/admin/videos/${v._id}`);
    assert.equal(r.status, 200);
    assert.ok(r.body.data.video.publicId);
    assert.equal((await c.get(`/admin/videos/${"f".repeat(24)}`)).status, 404);
  });

  it("update: edits name, description, status; validates; publishing makes it public", async () => {
    const c = await adminClient();
    const v = (await c.post("/admin/videos", { form: videoForm({ name: "Old", status: "draft" }) })).body.data;
    const anon = ctx.client();
    assert.equal((await anon.get(`/videos/${v._id}`)).status, 404);
    const r = await c.patch(`/admin/videos/${v._id}`, { json: { name: " New name ", description: "d", status: "published" } });
    assert.equal(r.status, 200);
    assert.equal(r.body.data.name, "New name");
    assert.equal((await anon.get(`/videos/${v._id}`)).status, 200);
    assert.equal((await c.patch(`/admin/videos/${v._id}`, { json: { status: "weird" } })).status, 400);
    assert.equal((await c.patch(`/admin/videos/${v._id}`, { json: { name: "" } })).status, 400);
    assert.equal((await c.patch(`/admin/videos/${v._id}`, { json: {} })).status, 400);
    assert.equal((await c.patch(`/admin/videos/${v._id}`, { json: { video: { url: "https://evil" }, status: "published" } })).body.data.video.url, v.video.url, "file fields cannot be changed through PATCH");
    assert.equal((await c.patch(`/admin/videos/${"f".repeat(24)}`, { json: { name: "x" } })).status, 404);
    assert.equal((await c.patch("/admin/videos/bad-id", { json: { name: "x" } })).status, 400);
  });

  it("delete: removes the file from Cloudinary and the record, then 404s", async () => {
    const c = await adminClient();
    const v = (await c.post("/admin/videos", { form: videoForm() })).body.data;
    const r = await c.del(`/admin/videos/${v._id}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.storageDeleted, true);
    assert.equal(ctx.mock.state.destroys[0].publicId, v.video.publicId);
    assert.equal(ctx.mock.state.destroys[0].invalidate, "true");
    assert.equal(await ctx.models.Video.countDocuments(), 0);
    assert.equal((await c.del(`/admin/videos/${v._id}`)).status, 404);
  });

  it("delete: still removes the record if Cloudinary is down, and says the file was not deleted", async () => {
    const c = await adminClient();
    const v = (await c.post("/admin/videos", { form: videoForm() })).body.data;
    ctx.mock.state.failDestroy = true;
    const r = await c.del(`/admin/videos/${v._id}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.storageDeleted, false);
    assert.equal(await ctx.models.Video.countDocuments(), 0);
  });

  it("delete: an old ImageKit video (no Cloudinary id) is removed without calling Cloudinary", async () => {
    const c = await adminClient();
    const old = await ctx.models.Video.collection.insertOne({
      name: "Legacy", description: "", status: "published", createdAt: new Date(), updatedAt: new Date(),
      video: { url: "https://ik.imagekit.io/x/old.mp4", fileId: "ik123", thumbnailUrl: "https://ik.imagekit.io/x/old.jpg" },
    });
    const pub = await ctx.client().get("/videos");
    assert.equal(pub.body.data[0].video.url, "https://ik.imagekit.io/x/old.mp4", "legacy videos still play");
    const r = await c.del(`/admin/videos/${old.insertedId}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.storageDeleted, false);
    assert.match(r.body.note, /before the move/);
    assert.equal(ctx.mock.state.destroys.length, 0);
  });
});

describe("enquiries (public form)", () => {
  it("rejects invalid input with a readable message", async () => {
    const c = ctx.client();
    const bad = [
      [{ name: "" }, /name/i], [{ email: "nope" }, /email/i], [{ message: "short" }, /10 characters/],
      [{ preferredDate: "" }, /date/i], [{ preferredDate: "not-a-date" }, /valid date/i],
      [{ preferredDate: "2020-01-01" }, /today or later/], [{ preferredDate: future(900) }, /too far/],
      [{ name: "x".repeat(101) }, /at most 100/], [{ message: "m".repeat(3001) }, /at most 3000/],
      [{ name: { $ne: 1 } }, /must be text/],
    ];
    for (const [over, pattern] of bad) {
      const r = await c.post("/enquiries", { json: enquiry(over) });
      assert.equal(r.status, 400, JSON.stringify(over));
      assert.match(r.body.message, pattern);
    }
    assert.equal(await ctx.models.Form.countDocuments(), 0);
  });

  it("saves a valid enquiry with a computed day, normalised email, and the visitor's IP", async () => {
    const r = await ctx.client().post("/enquiries", { json: enquiry({ preferredDate: "2099-01-05".replace("2099", String(new Date().getUTCFullYear() + 1)) }) });
    assert.equal(r.status, 201);
    assert.match(r.body.message, /received/);
    const doc = await ctx.models.Form.findOne().lean();
    assert.equal(doc.email, "rahul@example.com");
    assert.equal(doc.status, "new");
    assert.equal(doc.preferredDay, ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(doc.preferredDate).getUTCDay()]);
    assert.ok(doc.ip);
  });

  it("accepts today's date and the frontend's date format", async () => {
    const today = new Date().toISOString().slice(0, 10);
    assert.equal((await ctx.client().post("/enquiries", { json: enquiry({ preferredDate: today }) })).status, 201);
  });

  it("visitors cannot set status, notes or any other field (mass assignment)", async () => {
    await ctx.client().post("/enquiries", { json: enquiry({ status: "completed", internalNotes: "hacked", ip: "1.1.1.1", _id: "a".repeat(24), createdAt: "2000-01-01" }) });
    const doc = await ctx.models.Form.findOne().lean();
    assert.equal(doc.status, "new");
    assert.equal(doc.internalNotes, "");
    assert.notEqual(doc.ip, "1.1.1.1");
    assert.notEqual(String(doc._id), "a".repeat(24));
  });

  it("honeypot: bots get a fake success and nothing is saved", async () => {
    const r = await ctx.client().post("/enquiries", { json: enquiry({ website: "http://spam.example" }) });
    assert.equal(r.status, 201);
    assert.equal(await ctx.models.Form.countDocuments(), 0);
  });

  it("stores the optional pricing plan and pack, and validates them", async () => {
    const c = ctx.client();
    assert.equal((await c.post("/enquiries", { json: enquiry({ plan: "Premium-Shoot-Edit", pack: "12" }) })).status, 201);
    const doc = await ctx.models.Form.findOne().lean();
    assert.equal(doc.plan, "premium-shoot-edit");
    assert.equal(doc.pack, 12);
    for (const over of [{ plan: "bad plan!" }, { plan: "<script>" }, { pack: 0 }, { pack: 101 }, { pack: 2.5 }, { pack: "abc" }]) {
      assert.equal((await c.post("/enquiries", { json: enquiry(over) })).status, 400, JSON.stringify(over));
    }
    assert.equal((await c.post("/enquiries", { json: enquiry({ plan: "", pack: "" }) })).status, 201, "empty optional fields are fine");
  });

  it("stores text safely (HTML is kept as text, not executed or stripped silently)", async () => {
    await ctx.client().post("/enquiries", { json: enquiry({ message: "<script>alert(1)</script> hello there" }) });
    assert.match((await ctx.models.Form.findOne().lean()).message, /<script>/);
  });

  it("visitors cannot read enquiries", async () => {
    assert.equal((await ctx.client().get("/enquiries")).status, 404);
    assert.equal((await ctx.client().get("/admin/enquiries")).status, 401);
  });
});

describe("enquiries (dashboard)", () => {
  async function seed() {
    const anon = ctx.client();
    await anon.post("/enquiries", { json: enquiry({ name: "Alice Ray", email: "alice@x.com", message: "Reels editing retainer please" }) });
    await anon.post("/enquiries", { json: enquiry({ name: "Bob Stone", email: "bob@y.com", message: "Brand film with colour grading" }) });
    await anon.post("/enquiries", { json: enquiry({ name: "Cara Lin", email: "cara@z.com", message: "Podcast clips every week" }) });
    const [first] = await ctx.models.Form.find().sort({ createdAt: 1 });
    await ctx.models.Form.updateOne({ _id: first._id }, { status: "contacted" });
  }

  it("lists newest first, filters, searches, paginates", async () => {
    await seed();
    const c = await adminClient();
    const all = await c.get("/admin/enquiries");
    assert.equal(all.body.pagination.total, 3);
    assert.equal(all.body.data[0].name, "Cara Lin");
    assert.equal((await c.get("/admin/enquiries?status=contacted")).body.data.length, 1);
    assert.equal((await c.get("/admin/enquiries?search=alice")).body.data.length, 1, "search by name, case-insensitive");
    assert.equal((await c.get("/admin/enquiries?search=bob@y.com")).body.data.length, 1, "search by email");
    assert.equal((await c.get("/admin/enquiries?search=colour")).body.data.length, 1, "search by message");
    assert.equal((await c.get("/admin/enquiries?search=.*")).body.data.length, 0);
    assert.equal((await c.get("/admin/enquiries?limit=2&page=2")).body.data.length, 1);
    assert.equal((await c.get("/admin/enquiries?status[$ne]=new")).status, 200);
  });

  it("stats count every status", async () => {
    await seed();
    const c = await adminClient();
    assert.deepEqual((await c.get("/admin/enquiries/stats")).body.data, { total: 3, new: 2, contacted: 1, scheduled: 0, completed: 0, rejected: 0 });
  });

  it("get one, update status and private notes, validate", async () => {
    await seed();
    const c = await adminClient();
    const id = (await c.get("/admin/enquiries")).body.data[0]._id;
    assert.equal((await c.get(`/admin/enquiries/${id}`)).status, 200);
    const r = await c.patch(`/admin/enquiries/${id}`, { json: { status: "scheduled", internalNotes: "Call on Friday" } });
    assert.equal(r.status, 200);
    assert.equal(r.body.data.status, "scheduled");
    assert.equal(r.body.data.internalNotes, "Call on Friday");
    assert.equal((await c.patch(`/admin/enquiries/${id}`, { json: { internalNotes: "" } })).body.data.internalNotes, "", "notes can be cleared");
    assert.equal((await c.patch(`/admin/enquiries/${id}`, { json: { status: "weird" } })).status, 400);
    assert.equal((await c.patch(`/admin/enquiries/${id}`, { json: {} })).status, 400);
    assert.equal((await c.patch(`/admin/enquiries/${id}`, { json: { name: "Changed", email: "x@y.com" } })).status, 400, "visitor fields cannot be edited");
    assert.equal((await c.patch(`/admin/enquiries/${"f".repeat(24)}`, { json: { status: "new" } })).status, 404);
    assert.equal((await c.get("/admin/enquiries/bad")).status, 400);
  });

  it("delete removes it", async () => {
    await seed();
    const c = await adminClient();
    const id = (await c.get("/admin/enquiries")).body.data[0]._id;
    assert.equal((await c.del(`/admin/enquiries/${id}`)).status, 200);
    assert.equal((await c.del(`/admin/enquiries/${id}`)).status, 404);
    assert.equal(await ctx.models.Form.countDocuments(), 2);
  });
});

describe("works with data the old backend created", () => {
  it("an admin created the old way can log in, and old enquiries without plan/pack are listed", async () => {
    await ctx.models.AdminAuth.deleteMany({});
    const bcrypt = require("bcryptjs");
    await ctx.models.AdminAuth.collection.insertOne({ name: "Old Admin", email: "old@test.com", password: await bcrypt.hash("oldpassword1", 10), createdAt: new Date(), updatedAt: new Date() });
    await ctx.models.Form.collection.insertOne({ name: "Old", email: "o@o.com", message: "legacy enquiry here", preferredDate: new Date(), status: "new", internalNotes: "", createdAt: new Date(), updatedAt: new Date() });
    const c = ctx.client();
    assert.equal((await c.login("old@test.com", "oldpassword1")).status, 200);
    assert.equal((await c.get("/admin/enquiries")).body.data.length, 1);
    const id = (await c.get("/admin/enquiries")).body.data[0]._id;
    assert.equal((await c.patch(`/admin/enquiries/${id}`, { json: { status: "contacted" } })).status, 200);
    assert.equal((await c.get("/admin/auth/me")).status, 200, "admins without passwordChangedAt are fine");
  });
});

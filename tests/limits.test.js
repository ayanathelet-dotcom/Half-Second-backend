// Rate limits need their own small limits, so they live in a separate file (a separate process)
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./helpers/harness");

let ctx;
before(async () => {
  ctx = await boot({ LOGIN_RATE_LIMIT: "3", ENQUIRY_RATE_LIMIT: "2", ADMIN_RATE_LIMIT: "5" });
  await ctx.createAdmin();
});
after(async () => ctx.close());

describe("rate limits", () => {
  it("login: failed attempts are limited, then the 429 explains why", async () => {
    const c = ctx.client();
    for (let i = 0; i < 3; i++) assert.equal((await c.login("admin@test.com", "wrong-pass-" + i)).status, 401);
    const blocked = await c.login("admin@test.com", "password123");
    assert.equal(blocked.status, 429);
    assert.match(blocked.body.message, /Too many login attempts/);
    assert.equal(blocked.body.success, false);
  });

  it("enquiries: limited per IP", async () => {
    const c = ctx.client();
    const body = { name: "A B", email: "a@b.co", message: "a long enough message", preferredDate: new Date(Date.now() + 864e5 * 5).toISOString().slice(0, 10) };
    assert.equal((await c.post("/enquiries", { json: body })).status, 201);
    assert.equal((await c.post("/enquiries", { json: body })).status, 201);
    const r = await c.post("/enquiries", { json: body });
    assert.equal(r.status, 429);
    assert.match(r.body.message, /several enquiries/);
  });

  it("admin API: a generous cap exists", async () => {
    const c = ctx.client();
    let last;
    for (let i = 0; i < 7; i++) last = await c.get("/admin/videos");
    assert.equal(last.status, 429);
  });
});

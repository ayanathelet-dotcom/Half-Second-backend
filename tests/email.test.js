// Checks the email feature against a real (local, in-memory) SMTP server
const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { SMTPServer } = require("smtp-server");
const { boot } = require("./helpers/harness");

let ctx, smtp, inbox;
const wait = async (cond, ms = 4000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (cond()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
};
const body = (over = {}) => ({ name: "Rahul Sharma", email: "rahul@example.com", message: "I need a promo video edited.", preferredDate: new Date(Date.now() + 864e5 * 9).toISOString().slice(0, 10), ...over });

before(async () => {
  inbox = [];
  smtp = new SMTPServer({
    authOptional: true,
    disabledCommands: ["STARTTLS"],
    onData(stream, session, cb) {
      const chunks = [];
      stream.on("data", (c) => chunks.push(c));
      stream.on("end", () => {
        inbox.push({ to: session.envelope.rcptTo.map((r) => r.address), raw: Buffer.concat(chunks).toString() });
        cb();
      });
    },
  });
  await new Promise((r) => smtp.listen(0, "127.0.0.1", r));
  ctx = await boot({
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(smtp.server.address().port),
    SMTP_SECURE: "false",
    MAIL_FROM: "Half Second <hello@half.test>",
    NOTIFY_EMAIL: "owner@half.test",
    SEND_VISITOR_CONFIRMATION: "true",
  });
});
after(async () => {
  await ctx.close();
  if (smtp) await new Promise((r) => smtp.close(r));
});
beforeEach(async () => {
  inbox.length = 0;
  await ctx.wipe();
});

describe("email notifications", () => {
  it("emails the owner a new-enquiry alert (reply-to is the visitor) and confirms to the visitor", async () => {
    const r = await ctx.client().post("/enquiries", { json: body({ plan: "shoot-edit", pack: 8 }) });
    assert.equal(r.status, 201);
    assert.ok(await wait(() => inbox.length >= 2), `expected 2 emails, got ${inbox.length}`);
    const owner = inbox.find((m) => m.to.includes("owner@half.test"));
    const visitor = inbox.find((m) => m.to.includes("rahul@example.com"));
    assert.ok(owner && visitor);
    assert.match(owner.raw, /Subject: New enquiry from Rahul Sharma/);
    assert.match(owner.raw, /Reply-To: rahul@example.com/i);
    assert.match(owner.raw, /shoot-edit, 8-video pack/);
    assert.match(visitor.raw, /Subject: We got your enquiry/);
  });

  it("escapes HTML in names and messages inside the email", async () => {
    await ctx.client().post("/enquiries", { json: body({ name: "<img src=x onerror=alert(1)>", message: "<script>steal()</script> hello world" }) });
    assert.ok(await wait(() => inbox.length >= 1));
    const owner = inbox.find((m) => m.to.includes("owner@half.test"));
    const decoded = owner.raw.replace(/=\r\n/g, "").replace(/=3D/g, "=");
    const html = decoded.slice(decoded.indexOf("Content-Type: text/html")); // only the HTML part must be escaped
    assert.equal(/<script>steal/.test(html), false);
    assert.equal(/<img src=x/.test(html), false);
    assert.match(html, /&lt;script&gt;/);
  });

  it("never sends mail for bots (honeypot) or invalid enquiries", async () => {
    await ctx.client().post("/enquiries", { json: body({ website: "http://spam" }) });
    await ctx.client().post("/enquiries", { json: body({ email: "bad" }) });
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(inbox.length, 0);
  });

  it("an enquiry still succeeds when the mail server is down", async () => {
    await new Promise((r) => smtp.close(r)); // the mail server really goes away
    smtp = null;
    const r = await ctx.client().post("/enquiries", { json: body() });
    assert.equal(r.status, 201);
    assert.equal(await ctx.models.Form.countDocuments(), 1, "the enquiry is saved even though mail failed");
    await new Promise((res) => setTimeout(res, 400)); // let the background send fail quietly
  });
});

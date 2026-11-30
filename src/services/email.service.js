const nodemailer = require("nodemailer");
const { config } = require("../config/env");
const { escapeHtml } = require("../utils/text");

const s = config.smtp;
let transport;

// Email is optional: with no SMTP_HOST every function here quietly does nothing
const enabled = () => !!s.host;

function getTransport() {
  if (!transport) {
    transport = nodemailer.createTransport({
      host: s.host,
      port: s.port,
      secure: s.secure,
      auth: s.user ? { user: s.user, pass: s.pass } : undefined,
    });
  }
  return transport;
}

const fmtDate = (d) => new Date(d).toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

// Sends a message. Never throws: a mail problem must never break an enquiry.
async function send(message) {
  if (!enabled()) return false;
  try {
    await getTransport().sendMail({ from: s.from, ...message });
    return true;
  } catch (err) {
    console.error("Email failed:", err.message || err);
    return false;
  }
}

async function notifyNewEnquiry(enquiry) {
  if (!enabled() || !s.notifyTo) return false;
  const plan = enquiry.plan ? `${enquiry.plan}${enquiry.pack ? `, ${enquiry.pack}-video pack` : ""}` : "";
  const lines = [
    ["Name", enquiry.name],
    ["Email", enquiry.email],
    ["Wants to talk on", fmtDate(enquiry.preferredDate)],
    ...(plan ? [["Plan", plan]] : []),
  ];
  const text = `${lines.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nMessage:\n${enquiry.message}\n`;
  const html = `<p><strong>New enquiry</strong></p><table>${lines
    .map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#555">${k}</td><td>${escapeHtml(v)}</td></tr>`)
    .join("")}</table><p style="white-space:pre-wrap">${escapeHtml(enquiry.message)}</p>`;
  return send({ to: s.notifyTo, replyTo: enquiry.email, subject: `New enquiry from ${enquiry.name}`, text, html });
}

async function confirmToVisitor(enquiry) {
  if (!enabled() || !s.confirmVisitor) return false;
  const first = escapeHtml(enquiry.name.split(" ")[0]);
  return send({
    to: enquiry.email,
    subject: "We got your enquiry",
    text: `Hi ${enquiry.name.split(" ")[0]},\n\nThanks for reaching out. We have your enquiry and will reply to confirm a time for ${fmtDate(enquiry.preferredDate)}.\n`,
    html: `<p>Hi ${first},</p><p>Thanks for reaching out. We have your enquiry and will reply to confirm a time for ${escapeHtml(fmtDate(enquiry.preferredDate))}.</p>`,
  });
}

module.exports = { notifyNewEnquiry, confirmToVisitor, enabled };

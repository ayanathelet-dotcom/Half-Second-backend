const mongoose = require("mongoose");
const Form = require("../models/form.model");
const AppError = require("../utils/AppError");
const asyncHandler = require("../utils/asyncHandler");
const { getPagination, paginationMeta } = require("../utils/pagination");
const { escapeRegex } = require("../utils/text");
const { text, email, futureDate, oneOf } = require("../utils/validators");
const { ENQUIRY_STATUSES } = require("../utils/constants");
const emailService = require("../services/email.service");

const SUCCESS = "Thanks! We've received your enquiry and will get back to you soon.";

const assertValidId = (id) => {
  if (!mongoose.isValidObjectId(id)) throw new AppError("Invalid enquiry ID.", 400);
};

/* ======================= PUBLIC (website) ======================= */

// POST /api/enquiries
const createEnquiry = asyncHandler(async (req, res) => {
  const body = req.body || {};

  // honeypot: people never see this hidden field, bots fill it in. Pretend it worked and save nothing.
  if (typeof body.website === "string" && body.website.trim()) {
    return res.status(201).json({ success: true, message: SUCCESS });
  }

  const data = {
    name: text(body.name, "Name", { max: 100 }),
    email: email(body.email),
    message: text(body.message, "Message", { min: 10, max: 3000 }),
    preferredDate: futureDate(body.preferredDate),
  };

  // optional: which pricing card the visitor came from
  if (body.plan !== undefined && body.plan !== "") {
    const plan = text(body.plan, "Plan", { max: 60 });
    if (!/^[a-z0-9-]+$/i.test(plan)) throw new AppError("Plan is not valid.", 400);
    data.plan = plan.toLowerCase();
  }
  if (body.pack !== undefined && body.pack !== "") {
    const pack = Number(body.pack);
    if (!Number.isInteger(pack) || pack < 1 || pack > 100) throw new AppError("Pack must be a whole number between 1 and 100.", 400);
    data.pack = pack;
  }

  // only the fields above are saved, so visitors can never set status, notes or anything else
  const enquiry = await Form.create({ ...data, ip: req.ip });

  res.status(201).json({ success: true, message: SUCCESS });

  // email in the background after the response (these functions never throw)
  setImmediate(() => {
    emailService.notifyNewEnquiry(enquiry);
    emailService.confirmToVisitor(enquiry);
  });
});

/* ======================= ADMIN (dashboard) ======================= */

// GET /api/admin/enquiries?status=&search=&page=&limit=
const getEnquiries = asyncHandler(async (req, res) => {
  const pg = getPagination(req.query, 20, 100);
  const filter = {};
  if (ENQUIRY_STATUSES.includes(req.query.status)) filter.status = req.query.status;
  if (typeof req.query.search === "string" && req.query.search.trim()) {
    const rx = { $regex: escapeRegex(req.query.search.trim()), $options: "i" };
    filter.$or = [{ name: rx }, { email: rx }, { message: rx }];
  }
  const [enquiries, total] = await Promise.all([
    Form.find(filter).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean(),
    Form.countDocuments(filter),
  ]);
  res.json({ success: true, data: enquiries, pagination: paginationMeta(pg, total) });
});

// GET /api/admin/enquiries/stats -> { total, new, contacted, scheduled, completed, rejected }
const getEnquiryStats = asyncHandler(async (req, res) => {
  const grouped = await Form.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]);
  const stats = { total: 0 };
  ENQUIRY_STATUSES.forEach((s) => (stats[s] = 0));
  grouped.forEach((g) => {
    if (g._id in stats) stats[g._id] = g.count;
    stats.total += g.count;
  });
  res.json({ success: true, data: stats });
});

// GET /api/admin/enquiries/:id
const getEnquiryById = asyncHandler(async (req, res) => {
  assertValidId(req.params.id);
  const enquiry = await Form.findById(req.params.id).lean();
  if (!enquiry) throw new AppError("Enquiry not found.", 404);
  res.json({ success: true, data: enquiry });
});

// PATCH /api/admin/enquiries/:id  (status, internalNotes)
const updateEnquiry = asyncHandler(async (req, res) => {
  assertValidId(req.params.id);
  const body = req.body || {};
  const updates = {};
  if (body.status !== undefined) updates.status = oneOf(body.status, "Status", ENQUIRY_STATUSES);
  if (body.internalNotes !== undefined) updates.internalNotes = text(body.internalNotes, "Notes", { max: 3000, required: false }) || "";
  if (Object.keys(updates).length === 0) throw new AppError("Nothing to update.", 400);

  const enquiry = await Form.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
  if (!enquiry) throw new AppError("Enquiry not found.", 404);
  res.json({ success: true, data: enquiry });
});

// DELETE /api/admin/enquiries/:id
const deleteEnquiry = asyncHandler(async (req, res) => {
  assertValidId(req.params.id);
  const enquiry = await Form.findByIdAndDelete(req.params.id);
  if (!enquiry) throw new AppError("Enquiry not found.", 404);
  res.json({ success: true, message: "Enquiry deleted" });
});

module.exports = { createEnquiry, getEnquiries, getEnquiryStats, getEnquiryById, updateEnquiry, deleteEnquiry };

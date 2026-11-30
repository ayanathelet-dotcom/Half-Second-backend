// Creates YOUR admin account from the ADMIN_* values in .env.
//   npm run seed:admin              creates the account (does nothing if it already exists)
//   npm run seed:admin -- --reset   sets a new password for an existing account
require("dotenv").config();
const mongoose = require("mongoose");
const AdminAuth = require("../src/models/adminAuth.model");

const reset = process.argv.includes("--reset");

async function run() {
  const { MONGO_URI, ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!MONGO_URI || !ADMIN_NAME || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
    console.error("Set MONGO_URI, ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD in .env first.");
    process.exit(1);
  }
  if (ADMIN_PASSWORD.length < 8) {
    console.error("ADMIN_PASSWORD must be at least 8 characters.");
    process.exit(1);
  }

  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const email = ADMIN_EMAIL.toLowerCase().trim();
  const existing = await AdminAuth.findOne({ email }).select("+password");

  if (existing && !reset) {
    console.log(`Admin already exists: ${email}. Use "npm run seed:admin -- --reset" to set a new password.`);
  } else if (existing) {
    existing.password = ADMIN_PASSWORD; // hashed by the model; every old login session stops working
    existing.name = ADMIN_NAME;
    await existing.save();
    console.log(`Password reset for ${email}. Everyone logged in with the old password is logged out.`);
  } else {
    await AdminAuth.create({ name: ADMIN_NAME, email, password: ADMIN_PASSWORD });
    console.log(`Admin created: ${email}`);
  }
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const adminAuthSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, "Name is required"], trim: true },
    email: { type: String, required: [true, "Email is required"], unique: true, lowercase: true, trim: true },
    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: [8, "Password must be at least 8 characters"],
      select: false, // never returned unless asked with .select("+password")
    },
    // Tokens issued before this moment are rejected, so changing the password logs out every other session
    passwordChangedAt: { type: Date },
  },
  { timestamps: true }
);

adminAuthSchema.pre("save", async function () {
  if (!this.isModified("password")) return;
  this.password = await bcrypt.hash(this.password, 12);
  this.passwordChangedAt = new Date();
});

adminAuthSchema.methods.comparePassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

module.exports = mongoose.model("AdminAuth", adminAuthSchema);

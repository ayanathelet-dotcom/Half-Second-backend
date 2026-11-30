const { v2: cloudinary } = require("cloudinary");
const { config } = require("./env");

const c = config.cloudinary;
if (c.cloudName && c.apiKey && c.apiSecret) {
  cloudinary.config({ cloud_name: c.cloudName, api_key: c.apiKey, api_secret: c.apiSecret, secure: true });
} else if (process.env.CLOUDINARY_URL) {
  cloudinary.config({ secure: true }); // credentials come from CLOUDINARY_URL
}

module.exports = cloudinary;

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const { config } = require("./config/env");
const routes = require("./routes");
const sanitize = require("./middleware/sanitize.middleware");
const { notFound, errorHandler } = require("./middleware/error.middleware");

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", 1); // the host (Render, Railway) sits in front of us, so req.ip is the visitor's real address

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } })); // this API is called from another origin

// only your own frontend may call this API from a browser
const warned = new Set();
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true); // curl, Postman, server-to-server
      if (config.clientUrls.includes(origin.replace(/\/+$/, ""))) return cb(null, true);
      if (!warned.has(origin)) {
        warned.add(origin);
        console.warn(`CORS blocked "${origin}". Allowed: ${config.clientUrls.join(", ") || "(none, set CLIENT_URLS)"}`);
      }
      return cb(null, false);
    },
    credentials: true, // lets the browser send and receive the login cookie
  })
);

app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true, limit: "100kb" }));
app.use(cookieParser());
app.use(sanitize);

app.get("/", (req, res) => res.json({ success: true, name: "Half Second API", status: "ok" }));
app.get("/api/health", (req, res) => res.json({ success: true, status: "ok" }));

app.use("/api", routes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;

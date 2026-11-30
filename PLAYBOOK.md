# Half Second backend: build playbook

This is the plan I follow to rebuild the backend. It is written before the code so the owner (and any other
Claude or developer) can see exactly what is being built, why, and in what order. Update the status table in
`HANDOFF.md` as phases finish. This file describes the intent and should rarely change.

## 1. Goal

Rebuild the Half Second backend from scratch so it matches the new frontend, uses **Cloudinary** (not ImageKit)
for video storage, and is production-ready (secure, tested, deployable on Render). The frontend must keep
working **without changes** (the API contract below is unchanged; new fields are only additions).

Non-goals: payments/checkout, public user accounts, a CMS. The pricing table lives in the frontend config.

## 2. Findings from the existing backend and frontend

- The previous backend is CommonJS (`require`) with models named `AdminAuth`, `Form`, `Video`. The owner's data in
  MongoDB Atlas uses those collections, so **model names and existing field names stay the same** (no data loss,
  the existing admin login keeps working).
- The owner's `.env.example` contains what looks like a real `JWT_SECRET` and is committed to git. The new
  `.env.example` has no secrets, and the README tells the owner to rotate the secret.
- CORS allow-list did not tolerate a trailing slash or spaces in `CLIENT_URLS`. Fix: normalise.
- Frontend facts that drive the API:
  - Uploads are **multipart** from the dashboard with a progress bar, field names `name`, `description`,
    `status`, `video` (file last). So the server receives the file, then sends it to Cloudinary.
  - The player uses `video.url`; cards use `video.video.thumbnailUrl` with a fallback to the first frame.
  - Dashboard needs stats, search, status filters and pagination for videos and enquiries.
  - Contact form posts `name, email, message, preferredDate, website (honeypot)`. Pricing "Get started" links to
    `/contact?plan=<id>&pack=<n>`, so the backend should be able to store an optional `plan` and `pack`.
  - Admin session is a cookie (`token`) checked via `GET /admin/auth/me`.

## 3. Stack and conventions

Node 20+, Express 4, **CommonJS**, Mongoose 8, Cloudinary SDK v2, JWT in an httpOnly cookie, bcryptjs, multer (disk
storage), helmet, express-rate-limit, cors, cookie-parser, dotenv, uuid, nodemailer (optional email).
No TypeScript, no ORM beyond Mongoose, no framework magic. Small files, one responsibility each.
Errors use one shape: `{ "success": false, "message": "..." }`. Success: `{ "success": true, ... }`.

## 4. API contract (what the frontend calls)

Base path `/api`. Cookie auth (`token`, httpOnly). Pagination shape: `{ page, limit, total, pages }`.

| Method and path | Access | Notes |
|---|---|---|
| GET /health | public | `{success, status:"ok"}` |
| GET /videos?page&limit | public | published only; fields: name, description, video.url, video.thumbnailUrl, createdAt |
| GET /videos/:id | public | published only |
| POST /enquiries | public | body: name, email, message, preferredDate, website(honeypot), optional plan, pack. Rate limited |
| POST /admin/auth/login | public | sets cookie. Rate limited |
| POST /admin/auth/logout | public | clears cookie |
| GET /admin/auth/me | admin | `{admin}` |
| PATCH /admin/auth/password | admin | NEW: `{currentPassword,newPassword}` |
| GET /admin/videos | admin | status, search, page, limit |
| GET /admin/videos/stats | admin | `{total, published, draft}` |
| GET /admin/videos/:id | admin | |
| POST /admin/videos | admin | multipart; uploads to Cloudinary |
| PATCH /admin/videos/:id | admin | name, description, status |
| DELETE /admin/videos/:id | admin | deletes from Cloudinary and the database |
| GET /admin/enquiries | admin | status, search, page, limit |
| GET /admin/enquiries/stats | admin | counts per status + total |
| GET /admin/enquiries/:id | admin | |
| PATCH /admin/enquiries/:id | admin | status, internalNotes |
| DELETE /admin/enquiries/:id | admin | |

## 5. Data models (names unchanged)

- **AdminAuth**: name, email (unique, lowercase), password (bcrypt, `select:false`), timestamps.
- **Video**: name, description, status (`draft|published`), `video`: `url`, `thumbnailUrl`, `publicId` (Cloudinary),
  `provider` (`cloudinary` | `imagekit` for legacy), legacy `fileId` (old ImageKit id, optional), `bytes`, `duration`,
  `format`. Indexes on status and createdAt.
- **Form** (enquiry): name, email, message, preferredDate, preferredDay, `plan`, `pack` (both optional), status
  (`new|contacted|scheduled|completed|rejected`), internalNotes, ip. Indexes on status and createdAt.

## 6. Cloudinary design (verified against Cloudinary documentation)

- Server-side upload with `uploader.upload_large(path, { resource_type: "video", chunk_size })`. Videos **must**
  set `resource_type: "video"` (the large-upload helper defaults to `raw`), chunk size minimum is 5 MB, and the
  helper reports through a callback, so it is wrapped in a Promise.
- Folder from `CLOUDINARY_FOLDER` (default `half-second/portfolio`), public id is a uuid.
- **Plan limits** (important): the Free plan caps a video at **100 MB** regardless of chunking; Plus allows 2 GB.
  The Free plan also limits on-the-fly video transformations to 40 MB. So: playback uses the **original**
  `secure_url` (no transformation, always works), and the poster image is created as an **eager asynchronous**
  derived image at upload time instead of on the fly. The frontend falls back to the first video frame while the
  poster is still processing.
- Delete with `uploader.destroy(publicId, { resource_type: "video", invalidate: true })`.
- If the database save fails after a successful upload, delete the Cloudinary asset (no orphans).
- Temp files are always removed (`finally`).
- Credentials: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
- Legacy ImageKit videos keep playing (their URLs still work). `scripts/migrateFromImageKit.js` copies them into
  Cloudinary and updates the records.

## 7. Security plan

helmet; CORS allow-list from `CLIENT_URLS` (trimmed, no trailing slash), credentials on; httpOnly + secure cookies
with configurable SameSite; rate limits (login 10 / 15 min per IP counting only failures, enquiries 5 / hour per
IP, admin API generous); body size limits; strip `$` and `.` keys from request bodies and queries (NoSQL injection);
regex-escape all search input; same error message for wrong email and wrong password; bcrypt cost 12;
fail-fast env validation (JWT secret length, Mongo URI, Cloudinary keys in production); `trust proxy` for Render;
no secrets in git; generic 500 messages in production.

## 8. Email (optional, never blocks a request)

If `SMTP_HOST` is set: send the admin a "new enquiry" email, and optionally a confirmation to the visitor
(`SEND_VISITOR_CONFIRMATION=true`). Failures are logged and ignored.

## 9. Folder structure

```
server.js
src/app.js
src/config/        env.js, db.js, cloudinary.js, mailer.js
src/models/        adminAuth.model.js, video.model.js, form.model.js
src/controllers/   adminAuth.controller.js, video.controller.js, form.controller.js
src/routes/        index.js, adminAuth.routes.js, video.routes.js, form.routes.js
src/middleware/    auth.middleware.js, upload.middleware.js, rateLimit.middleware.js,
                   sanitize.middleware.js, error.middleware.js
src/services/      cloudinary.service.js, email.service.js
src/utils/         AppError.js, asyncHandler.js, pagination.js, text.js, validators.js
scripts/           createAdmin.js, migrateFromImageKit.js
tests/             api.test.js, helpers/
```

## 10. Build phases (each ends with a checkpoint)

1. Scaffold: package.json, env validation, db, app skeleton, error handling, health route.
2. Auth: model, login/logout/me/change password, middleware, seed script, rate limits.
3. Videos and Cloudinary: model, upload service, public and admin routes, stats, delete, rollback.
4. Enquiries: model, public create (honeypot, validation, rate limit), admin routes, stats, email service.
5. Hardening: helmet, sanitize, CORS normalisation, cache headers, graceful shutdown.
6. Tests: real Mongo-compatible database (FerretDB) plus a mock Cloudinary HTTP server. Cover every route,
   auth guard, validation, upload success/failure/rollback, delete, rate limits, legacy data.
7. Docs and deploy: README (Cloudinary setup, env, Render), `render.yaml`, migration script,
   frontend compatibility patches (poster fallback, send plan/pack).
8. Package: zip, final HANDOFF update.

**Checkpoint rule:** at the end of every phase I run `node --check` on every file, run the tests that exist so
far, update `HANDOFF.md` (status table, what is next, known issues) and write a zip to the outputs folder.

## 11. Handoff protocol (daily usage limit)

I cannot see how much of my daily limit remains, so I never wait for a warning. The project is **always
handoff-ready**: after every phase, `HANDOFF.md` is current and a working zip exists. If I am cut off, the most
recent checkpoint is the handover. `HANDOFF.md` ends with a prompt the owner can paste into another Claude together
with the project folder, so the remaining phases can be finished without any other context.

## 12. Definition of done

- All routes in section 4 work and match the frontend's expectations.
- Tests pass against a real database and a mock Cloudinary.
- No ImageKit dependency remains (except the optional migration script, which only reads old URLs).
- README lets a non-expert deploy it. `.env.example` has no secrets.

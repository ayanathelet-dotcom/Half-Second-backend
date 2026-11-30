# Half Second backend: handoff

Read `PLAYBOOK.md` first (the plan and the decisions). This file is the live status.

## Status

| Phase | What | Status |
|---|---|---|
| 0 | Playbook (`PLAYBOOK.md`) | DONE |
| 1 | Scaffold: config + env validation, db, app, errors, health | DONE |
| 2 | Auth: login, logout, me, change password, seed script, rate limit | DONE |
| 3 | Videos + Cloudinary (chunked upload, eager poster, delete, rollback) | DONE |
| 4 | Enquiries (validation, honeypot, plan/pack, admin routes) + optional email | DONE |
| 5 | Hardening: helmet, sanitize, CORS normalisation, no-cache + ETag on the public list, graceful shutdown | DONE |
| 6 | Tests: 76 passing (API, limits, email via a real SMTP server, server start, seed and migration scripts) | DONE |
| 7 | README, `render.yaml`, ImageKit migration script | DONE |
| 7b | End-to-end browser test: real frontend + real backend + database + fake Cloudinary (login, upload, publish, public site, unpublish, contact form with plan/pack, enquiry status + notes, delete incl. Cloudinary destroy, logout). All passed | DONE |
| 7c | Frontend patches (`frontend-patches/`): poster fallback, send plan/pack, show plan in dashboard | DONE |
| 8 | Final package | DONE |

Test environment used while building: FerretDB 1.24 (a MongoDB-compatible server) for the database and a fake
Cloudinary HTTP server (`tests/helpers/mockCloudinary.js`). **Real Cloudinary and real MongoDB Atlas were never
called from the build environment**, so the first real upload with real keys should be tried by the owner.

Things only a real account can confirm: (a) Cloudinary accepts the exact upload options (`resource_type: "video"`,
folder, `eager` poster with `eager_async`) on the owner's plan; (b) the poster URL `.../video/upload/c_limit,so_1,w_1280/<id>.jpg`
resolves once Cloudinary finishes the background job; (c) free-plan limits (100 MB per video, video bandwidth credits).

## Next steps

All planned phases are done. Possible follow-ups, only if the owner asks:

1. Real-account smoke test after adding Cloudinary keys (README section 8, step 6). If the poster image never
   appears, check the Cloudinary dashboard for failed eager transformations, and the site falls back to the first frame.
2. Redis-backed rate limits if the API ever runs on more than one server instance (limits are per process today).
3. Signed direct browser-to-Cloudinary uploads for files over 100 MB on paid plans (today the file passes through
   the API, which also streams it to Cloudinary in chunks).
4. A dashboard screen for changing the password (the API route `PATCH /api/admin/auth/password` exists).
5. Never change the API contract in PLAYBOOK section 4 without updating the frontend.

## How to run

```bash
npm install
cp .env.example .env     # fill in Mongo, JWT secret, Cloudinary keys
npm run seed:admin       # once
npm run dev              # http://localhost:3000
TEST_MONGO_URI=mongodb://127.0.0.1:27017/half_second_test npm test   # needs a disposable database, see README section 5
```

## Paste-ready prompt for another Claude

```
Continue the backend in this folder. Read PLAYBOOK.md fully, then HANDOFF.md. The API contract in PLAYBOOK
section 4 must not change. Finish the phases marked TODO in the status table, in order. After each phase run
node --check on all files and the test suite, then update the status table here. Keep CommonJS, keep the model
names (AdminAuth, Video, Form) and never put secrets in the repository.
```

# Half Second backend

Node.js + Express + MongoDB (Mongoose) + **Cloudinary** for video storage. It powers the Half Second website
(public portfolio and contact form) and the admin dashboard (login, videos, enquiries).

## 1. First-time setup

### a) Cloudinary (video storage)

1. Create a free account at cloudinary.com.
2. Open the dashboard and find your **Cloud name**, **API Key** and **API Secret** (Settings > API Keys).
3. Put them in `.env` as `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.

Good to know about the free plan: a single video can be at most **100 MB**. Keep `MAX_VIDEO_SIZE_MB` (here) and
`maxVideoMB` in the frontend's `src/config/site.js` equal to your plan's limit. Cloudinary also counts the
bandwidth your visitors use to watch videos, so keep an eye on usage in the dashboard as your traffic grows.

### b) Settings

```bash
npm install
cp .env.example .env        # Windows: copy .env.example .env
```

Fill in `.env`: `MONGO_URI` (Atlas string ending in `/video-agency`), `JWT_SECRET`, Cloudinary keys and
`CLIENT_URLS`. Generate a strong secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

**Important:** the old backend's `.env.example` had a real-looking `JWT_SECRET` committed to git. If that value was
ever used in production, treat it as leaked: generate a new secret and change it on your host. (Changing it logs
everyone out, which is fine.)

### c) Create your admin account (once)

Fill `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` in `.env`, then:

```bash
npm run seed:admin
```

Forgot your password? Put a new `ADMIN_PASSWORD` in `.env` and run `npm run seed:admin -- --reset`.
If you can log in, you can also change it from the API: `PATCH /api/admin/auth/password`.

### d) Run

```bash
npm run dev        # development, restarts on changes
npm start          # production
```

Check http://localhost:3000/api/health. The server prints clear messages if a setting is missing.

## 2. Moving your old ImageKit videos to Cloudinary

Old videos keep playing without any action (their ImageKit links still work). To move them:

```bash
npm run migrate:imagekit -- --dry-run     # shows what would be moved
npm run migrate:imagekit                  # moves them
```

The old link is saved in `video.legacyUrl` for rollback. Nothing is deleted from ImageKit.

## 3. Email alerts (optional)

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` and `NOTIFY_EMAIL`. Every new enquiry is emailed
to you (reply goes straight to the visitor). Set `SEND_VISITOR_CONFIRMATION=true` to also confirm to the visitor.
If email is not set up, or fails, enquiries still work. (Gmail: use an App Password. Brevo, Resend and Mailgun
also provide SMTP.)

## 4. Deploy on Render

1. Push this folder to GitHub (`.env` is ignored, never commit it).
2. Render > New > Blueprint (uses `render.yaml`) or New > Web Service: build `npm install`, start `npm start`,
   health check `/api/health`.
3. Add the environment variables from `.env.example` in Render's Environment tab (**not** `PORT`, Render sets it).
   Set `NODE_ENV=production` and `CLIENT_URLS` to your exact frontend address, no trailing slash.
4. Cookies: if the frontend and API are subdomains of one domain (`yourdomain.com` and `api.yourdomain.com`) use
   `COOKIE_SAMESITE=lax`. On unrelated domains (for example `*.pages.dev` + `*.onrender.com`) use `none`; some
   browsers block those cookies, so a custom domain is more reliable.
5. The free Render plan sleeps after 15 minutes of no traffic; the first request then takes about a minute.

## 5. Tests

```bash
npm test
```

The tests need a **disposable** MongoDB, because they delete everything in it. Create an empty database whose
name contains `test` (a free Atlas cluster works, or a local MongoDB) and point to it:

```bash
# Mac / Linux
TEST_MONGO_URI="mongodb://127.0.0.1:27017/half_second_test" npm test
# Windows PowerShell
$env:TEST_MONGO_URI="mongodb://127.0.0.1:27017/half_second_test"; npm test
```

Cloudinary and email are faked inside the tests, so nothing real is called. Needs Node 21 or newer to run the tests.

## 6. API summary

Base path `/api`. Full details in `PLAYBOOK.md`.

| | Public | Admin (login cookie) |
|---|---|---|
| Videos | `GET /videos`, `GET /videos/:id` | `GET/POST /admin/videos`, `GET /admin/videos/stats`, `GET/PATCH/DELETE /admin/videos/:id` |
| Enquiries | `POST /enquiries` | `GET /admin/enquiries`, `GET /admin/enquiries/stats`, `GET/PATCH/DELETE /admin/enquiries/:id` |
| Auth | `POST /admin/auth/login`, `POST /admin/auth/logout` | `GET /admin/auth/me`, `PATCH /admin/auth/password` |

## 7. Troubleshooting

- **Browser says CORS blocked:** `CLIENT_URLS` does not exactly match your frontend address. The server log prints
  the blocked origin and the allowed list.
- **Login works but you are logged out on refresh:** cookie settings, see Deploy step 4.
- **Upload says larger than your plan allows:** Cloudinary free plan limit is 100 MB per video.
- **Upload says storage is not configured:** the three Cloudinary values are missing on the server.
- **Poster image missing for a minute after upload:** Cloudinary creates it in the background; the website falls
  back to the first video frame until it is ready.

## 8. Switching your live Render service from the old backend

1. In Render > your service > Environment: add `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
   (optional `CLOUDINARY_FOLDER`). You can delete the old `IMAGEKIT_*` variables.
2. Replace `JWT_SECRET` with a freshly generated one (see section 1b). Everyone is logged out once, which is fine.
3. Keep `MONGO_URI`, `CLIENT_URLS`, `COOKIE_SAMESITE`, `MAX_VIDEO_SIZE_MB` as they are. `JWT_EXPIRES_IN` is no longer
   used (the login length is `SESSION_DAYS`, default 7).
4. Deploy this code. Your admin account and existing data keep working because the collections and fields are unchanged.
5. Open the service logs: it prints `MongoDB connected` and `Server running`. If a setting is wrong it lists exactly what.
6. Log in to the dashboard, upload a small video, play it on the website, then delete it. That confirms Cloudinary works.
7. Optional: `npm run migrate:imagekit` (see section 2) to move old videos into Cloudinary.
8. Also copy the three files in `frontend-patches/` into your frontend if you changed it yourself (see that folder's README).

# Frontend patches for the new backend

The frontend works with the new backend as it is (same API). These three small changes make the new features
visible. They are already applied in the updated `half-second-frontend.zip`. If you edited your own copy of the
frontend, copy these files over the ones with the same path (or apply the described change by hand).

| File | Change | Why |
|---|---|---|
| `src/components/ui/Thumb.jsx` | If the poster image fails to load, show the first frame of the video instead | Cloudinary creates the poster image in the background, so it can take a short while after an upload |
| `src/pages/site/Contact.jsx` | Sends `plan` and `pack` (from the pricing "Get started" link) together with the enquiry | The backend stores them, so you know which package a visitor wanted |
| `src/components/admin/EnquiryDrawer.jsx` | Shows an "Interested in: Plan name, 8-video pack" line | Dashboard shows what the backend stored |

The by-hand version of the Contact change: inside `submit`, add this to the object sent to `api.post("/enquiries", ...)`:

```js
...(chosen ? { plan: chosen.id, pack: Number(packSize) || undefined } : {}),
```

(`chosen` and `packSize` are already defined near the top of the component from the `?plan=...&pack=...` link.)

Also remember: the frontend's `src/config/site.js` `maxVideoMB` must equal the backend's `MAX_VIDEO_SIZE_MB`
(Cloudinary free plan: 100).

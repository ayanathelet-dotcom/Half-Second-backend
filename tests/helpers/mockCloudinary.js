// A tiny fake of Cloudinary's upload API, so tests never touch the real service.
// It understands chunked uploads (Content-Range) and the destroy call, and records what it received.
const http = require("http");

async function start() {
  const state = { uploads: [], destroys: [], chunkRequests: 0, maxBytes: Infinity, failUploadWith: null, destroyResult: "ok", failDestroy: false };

  const readBody = (req) =>
    new Promise((resolve) => {
      const parts = [];
      req.on("data", (c) => parts.push(c));
      req.on("end", () => resolve(Buffer.concat(parts)));
    });
  const field = (raw, name) => {
    const m = raw.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`));
    return m ? m[1] : undefined;
  };
  const send = (res, code, obj) => {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(obj));
  };

  const server = http.createServer(async (req, res) => {
    const m = req.url.match(/^\/v1_1\/([^/]+)\/(\w+)\/(upload|destroy)/);
    if (!m) return send(res, 404, { error: { message: "unknown route" } });
    const [, cloud, resourceType, action] = m;
    const buf = await readBody(req);
    const raw = buf.toString("latin1");

    if (action === "destroy") {
      state.destroys.push({ publicId: field(raw, "public_id"), resourceType, invalidate: field(raw, "invalidate") });
      if (state.failDestroy) return send(res, 500, { error: { message: "destroy failed" } });
      return send(res, 200, { result: state.destroyResult });
    }

    state.chunkRequests++;
    if (state.failUploadWith) return send(res, state.failUploadWith.status || 500, { error: { message: state.failUploadWith.message } });

    const range = (req.headers["content-range"] || "").match(/bytes (\d+)-(\d+)\/(-?\d+)/);
    const isLast = !range || range[3] !== "-1";
    if (!isLast) return send(res, 200, { done: false });

    const total = range ? Number(range[3]) : buf.length;
    if (total > state.maxBytes) {
      return send(res, 400, { error: { message: `File size too large. Got ${total}. Maximum is ${state.maxBytes}.` } });
    }
    const folder = field(raw, "folder");
    const id = field(raw, "public_id");
    const publicId = folder ? `${folder}/${id}` : id;
    state.uploads.push({ publicId, bytes: total, resourceType, folder, eager: field(raw, "eager"), eagerAsync: field(raw, "eager_async"), chunks: state.chunkRequests });
    state.chunkRequests = 0;
    send(res, 200, {
      public_id: publicId,
      secure_url: `https://res.cloudinary.com/${cloud}/video/upload/v1/${publicId}.mp4`,
      bytes: total,
      duration: 12.5,
      format: "mp4",
      resource_type: "video",
    });
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const reset = () => {
    state.uploads.length = 0;
    state.destroys.length = 0;
    state.chunkRequests = 0;
    state.maxBytes = Infinity;
    state.failUploadWith = null;
    state.destroyResult = "ok";
    state.failDestroy = false;
  };
  return { url, state, reset, close: () => new Promise((r) => server.close(r)) };
}

module.exports = { start };

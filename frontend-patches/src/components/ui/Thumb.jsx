import { useState } from "react";
import { Film } from "lucide-react";

// Shows the poster image. If it is not ready yet (Cloudinary creates it in the background) or fails to load,
// falls back to the first frame of the video itself.
export default function Thumb({ video, className = "" }) {
  const [failed, setFailed] = useState(null); // the poster URL that failed to load
  const url = video?.video?.url;
  const thumb = video?.video?.thumbnailUrl;
  const showPoster = thumb && failed !== thumb;
  return (
    <div className={`relative overflow-hidden bg-line ${className}`}>
      {showPoster ? (
        <img src={thumb} alt="" loading="lazy" onError={() => setFailed(thumb)} className="size-full object-cover" />
      ) : url ? (
        <video src={`${url}#t=0.5`} preload="metadata" muted playsInline className="size-full object-cover" />
      ) : (
        <div className="grid size-full place-items-center text-mute">
          <Film className="size-6" />
        </div>
      )}
    </div>
  );
}

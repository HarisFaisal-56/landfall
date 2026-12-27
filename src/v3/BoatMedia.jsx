import { useEffect, useRef, useState } from "react";
import { useMediaQuery } from "./primitives";
import desktopVideo from "./assets/hero-desktop-loop.mp4";
import desktopPoster from "./assets/poster-desktop.jpg";
import mobileVideo from "./assets/hero-mobile-loop.mp4";
import mobilePoster from "./assets/poster-mobile.jpg";

function Clip({ src, poster, paused, onToggle }) {
  const ref = useRef(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.defaultMuted = true;
    video.src = src;
    return () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [src, failed]);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let active = true;
    function sync() {
      video.autoplay = !paused && !document.hidden;
      if (paused || document.hidden) {
        video.pause();
        return;
      }
      video.play().catch((error) => {
        // A pause or source change can interrupt an outstanding play request.
        if (active && !document.hidden && error.name !== "AbortError") setFailed(true);
      });
    }
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", sync);
    };
  }, [paused, failed]);

  if (failed) return <Poster src={poster} />;

  return (
    <>
      <div className="media" aria-hidden="true">
        <video
          ref={ref}
          poster={poster}
          muted
          autoPlay={!paused}
          playsInline
          loop
          disablePictureInPicture
          onError={() => setFailed(true)}
        />
      </div>
      <button
        type="button"
        className="motion-toggle"
        aria-label={paused ? "Play background video" : "Pause background video"}
        onClick={onToggle}
      >
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
          <path d={paused ? "M4 2 14 8 4 14Z" : "M4 3h3v10H4zM9 3h3v10H9z"} />
        </svg>
      </button>
    </>
  );
}

function Poster({ src }) {
  return <div className="media" aria-hidden="true"><img src={src} alt="" /></div>;
}

export default function BoatMedia() {
  const mobile = useMediaQuery("(width < 700px)");
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [paused, setPaused] = useState(false);
  const poster = mobile ? mobilePoster : desktopPoster;
  const src = mobile ? mobileVideo : desktopVideo;

  return reduceMotion ? <Poster src={poster} /> : (
    <Clip key={src} src={src} poster={poster} paused={paused} onToggle={() => setPaused((value) => !value)} />
  );
}

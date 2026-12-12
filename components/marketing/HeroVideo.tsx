"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./HeroVideo.module.css";

/* A real Friday render in a phone frame. Plays muted and on loop like a feed;
   the person can turn the sound on or pause it. Reduced motion: it waits on
   the poster until someone presses play. Off screen: it pauses. */
export function HeroVideo({
  src,
  poster,
  label,
  transcript,
}: {
  src: string;
  poster: string;
  label: string;
  transcript: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  // Set once someone presses pause, so scrolling back doesn't restart it.
  const held = useRef(false);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) held.current = true;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && !held.current) v.play().catch(() => setPlaying(false));
        else if (!e.isIntersecting) v.pause();
      },
      { threshold: 0.35 },
    );
    io.observe(v);
    return () => io.disconnect();
  }, []);

  const togglePlay = () => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) {
      held.current = false;
      v.play().catch(() => setPlaying(false));
    } else {
      held.current = true;
      v.pause();
    }
  };

  const toggleSound = () => {
    const v = ref.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
    if (!v.muted && v.paused) {
      held.current = false;
      v.play().catch(() => setPlaying(false));
    }
  };

  return (
    <figure className={styles.phone} aria-label={label}>
      <div className={styles.screen}>
        <video
          ref={ref}
          className={styles.video}
          src={src}
          poster={poster}
          muted
          loop
          playsInline
          preload="metadata"
          aria-describedby="hero-video-words"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
        <div className={styles.controls}>
          <button
            type="button"
            className={styles.ctrl}
            onClick={togglePlay}
            aria-label={playing ? "Pause the video" : "Play the video"}
          >
            {playing ? (
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="6" y="5" width="4" height="14" rx="1" />
                <rect x="14" y="5" width="4" height="14" rx="1" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className={styles.ctrl}
            onClick={toggleSound}
            aria-pressed={!muted}
            aria-label={muted ? "Turn the sound on" : "Turn the sound off"}
          >
            {muted ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" />
                <path d="m22 9-6 6M16 9l6 6" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" />
                <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
              </svg>
            )}
          </button>
        </div>
      </div>
      <figcaption id="hero-video-words" className="sr-only">
        {transcript}
      </figcaption>
    </figure>
  );
}

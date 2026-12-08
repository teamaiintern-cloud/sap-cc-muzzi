"use client";

import { useEffect, useRef, type ReactNode } from "react";

// Home pages (global and every country site): the inline demo video. Tabs,
// accordions and the contact panel are handled for all pages in
// CapturedRuntimeEnhancer.
export default function AnimatedHome({ children }: { children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const cleanups: Array<() => void> = [];

    // Inline demo videos (<udex-media-player> in a VideoBlock): sap.com builds
    // the player when the block scrolls into view and plays it muted on a
    // loop, with its round play/pause button underneath. The captured markup
    // only holds a frozen copy of that player (hidden by CSS), so build a real
    // one from the element's own source.
    root.querySelectorAll<HTMLElement>(".VideoBlock__root--Fb5fx").forEach((block) => {
      const frozen = block.querySelector<HTMLElement>("udex-media-player[source]");
      const button = block.querySelector<HTMLButtonElement>(".InlinePlayButton__root--GlfFs");
      const source = frozen?.getAttribute("source");
      if (!frozen || !source) return;

      const host = document.createElement("udex-media-player");
      for (const name of ["source", "type", "aspect-ratio", "class", "aria-describedby"]) {
        const value = frozen.getAttribute(name);
        if (value != null) host.setAttribute(name, value);
      }
      host.dataset.cloneReady = "true";
      const shadow = host.attachShadow({ mode: "open" });
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = "/captured/styles/live/video-js.min.css";
      const hostStyle = document.createElement("style");
      hostStyle.textContent =
        ":host{display:block;width:100%}.video-js{width:100%;background:transparent}" +
        ".vjs-loading-spinner,.vjs-big-play-button,.vjs-control-bar{display:none!important}";
      const video = document.createElement("video");
      video.className = "udex-media-player__video video-js vjs-16-9 vjs-fluid";
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.setAttribute("muted", "");
      video.setAttribute("playsinline", "");
      video.crossOrigin = "anonymous";
      shadow.append(css, hostStyle, video);
      frozen.replaceWith(host);

      let player: { play: () => Promise<void> | undefined; pause: () => void; paused: () => boolean; dispose: () => void } | null = null;
      let userPaused = false;
      const setButton = (playing: boolean) => {
        if (!button) return;
        button.classList.toggle("sapcom__buttonPlay--piu9s", !playing);
        button.classList.toggle("sapcom__buttonPause--fg_Xc", playing);
        const label = playing ? "Pause" : "Play";
        button.setAttribute("aria-label", label);
        button.title = label;
      };
      const play = () => void player?.play()?.catch?.(() => undefined);
      const start = async () => {
        if (player) return;
        try {
          const videoModule = await import("video.js");
          const videojs = (videoModule.default ?? videoModule) as unknown as (
            el: HTMLVideoElement,
            options: Record<string, unknown>
          ) => typeof player;
          if (!video.isConnected) return;
          player = videojs(video, {
            controls: false,
            muted: true,
            loop: true,
            fluid: true,
            aspectRatio: "16:9",
            preload: "auto",
            sources: [{ src: source, type: frozen.getAttribute("type") ?? "application/x-mpegURL" }],
            // Full-quality stream from the start, not the smallest rendition.
            html5: { vhs: { limitRenditionByPlayerDimensions: false, enableLowInitialPlaylist: false } },
          });
          video.addEventListener("play", () => setButton(true));
          video.addEventListener("pause", () => setButton(false));
          if (!userPaused) play();
        } catch (error) {
          // Leave the block as a still if the player can't start.
          console.warn("Inline video could not start", error);
        }
      };
      const observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) {
          player?.pause();
          return;
        }
        if (!player) void start();
        else if (!userPaused) play();
      }, { threshold: 0.25 });
      observer.observe(block);
      const onButton = () => {
        if (!player || player.paused()) {
          userPaused = false;
          if (player) play();
          else void start();
        } else {
          userPaused = true;
          player.pause();
        }
      };
      button?.addEventListener("click", onButton);
      cleanups.push(() => {
        observer.disconnect();
        button?.removeEventListener("click", onButton);
        player?.dispose();
      });
    });

    return () => cleanups.forEach((cleanup) => cleanup());
  }, []);

  return <div ref={rootRef} className="captured-page home-page">{children}</div>;
}

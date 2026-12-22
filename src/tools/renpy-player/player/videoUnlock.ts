// Safari only lets a video start by itself if that very element was touched by code during a tap.
// The game creates its videos seconds after the tap on Play, so they would all be refused and the
// engine would cover the game with "Click to play the video". We prepare a few elements during the
// tap instead, and the game page (host-page.js) hands them to the engine.
//
// They have to stay in this document: WebKit locks an element again when it moves to another one.

declare global {
  interface Window {
    /** Read by host-page.js in the game iframe. */
    __renpyVideos?: HTMLVideoElement[];
  }
}

const COUNT = 4;
let prepared: HTMLVideoElement[] = [];

function dispose(videos: HTMLVideoElement[]): void {
  for (const v of videos) {
    v.pause();
    v.removeAttribute('src');
    v.load();
    v.remove();
  }
}

/** Call directly in the click handler that starts a game. */
export function unlockVideos(): void {
  dispose(prepared);
  prepared = Array.from({ length: COUNT }, () => {
    const v = document.createElement('video');
    v.playsInline = true;
    v.style.display = 'none';
    v.load(); // this is what unlocks it
    document.body.append(v);
    return v;
  });
}

/** Gives the prepared videos to the next game page; returns the cleanup for when it closes. */
export function lendVideos(): () => void {
  const mine = prepared;
  prepared = [];
  window.__renpyVideos = [...mine];
  return () => dispose(mine);
}

// ==UserScript==
// @name         KinoPub Safari seek fix
// @description  Use MediaSource to avoid Safari ManagedMediaSource seeking stalls.
// @version      1.0.0
// @match        https://YOUR-MIRROR.example/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// @noframes
// ==/UserScript==

(() => {
  if (typeof window.MediaSource !== "function") return;
  if (typeof window.ManagedMediaSource !== "function") return;

  // HLS.js falls back to MediaSource when this API is unavailable at startup.
  Object.defineProperty(window, "ManagedMediaSource", {
    value: undefined,
    configurable: true,
    writable: true,
  });
})();

// OS MediaSession metadata, portrait-safe square cover cropper & position sync.

let mediaSessionHandlersBound = false;
let lastMediaMetaSig = "";
let lastMediaPosSyncAt = 0;
const mediaSquareArtCache = new Map();

function getActiveMediaCoverImg() {
  if (el.sceneFinaleStage && !el.sceneFinaleStage.hidden && window.__solisFinaleCoverImg?.complete && window.__solisFinaleCoverImg.naturalWidth > 0) {
    return window.__solisFinaleCoverImg;
  }
  if (el.sceneDiptychWrap && !el.sceneDiptychWrap.hidden && el.diptychLeftImg?.complete && el.diptychLeftImg.naturalWidth > 0) {
    return el.diptychLeftImg;
  }
  const front = el.sceneImgA?.classList.contains("is-front") ? el.sceneImgA : el.sceneImgB;
  if (front && front.complete && front.naturalWidth > 0) return front;
  const alt = front === el.sceneImgA ? el.sceneImgB : el.sceneImgA;
  if (alt && alt.complete && alt.naturalWidth > 0) return alt;
  return null;
}

function getSquareMediaArtwork(artId) {
  const img = getActiveMediaCoverImg();
  if (img && img.src) {
    const coverId = state.customArtFile ? `custom:${state.customArtFile}` : artId;
    const key = `${coverId}|${img.src.length}|${img.src.slice(-32)}|${img.naturalWidth}x${img.naturalHeight}`;
    if (mediaSquareArtCache.has(key)) return mediaSquareArtCache.get(key);
    try {
      const nw = img.naturalWidth;
      const nh = img.naturalHeight;
      const side = Math.min(nw, nh);
      if (side >= 64) {
        const sx = Math.round((nw - side) / 2);
        // Portrait-safe upper-third bias so character eyes/faces stay framed inside square Notch / Now Playing covers
        const sy = nh > nw ? Math.round((nh - side) * 0.22) : Math.round((nh - side) / 2);
        const cv = document.createElement("canvas");
        cv.width = 256;
        cv.height = 256;
        const ctx = cv.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, sx, sy, side, side, 0, 0, 256, 256);
          const dataUri = cv.toDataURL("image/jpeg", 0.88);
          if (mediaSquareArtCache.size > 24) mediaSquareArtCache.clear();
          const entry = { src: dataUri, sizes: "256x256", type: "image/jpeg", key };
          mediaSquareArtCache.set(key, entry);
          return entry;
        }
      }
    } catch {}
  }
  const thumbUri = typeof getThumbUri === "function" ? getThumbUri(artId) : "";
  return thumbUri ? { src: thumbUri, sizes: "120x160", type: "image/jpeg", key: `thumb:${artId}` } : null;
}

function syncMediaSessionPosition(force = false) {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  const ms = navigator.mediaSession;
  if (typeof ms.setPositionState !== "function") return;
  const hasLocal = playback.activeMessageId !== null && !playback.finished && playback.chunks.length > 0;
  if (!hasLocal) return;
  const now = Date.now();
  if (!force && now - lastMediaPosSyncAt < 2000) return;
  const dur = typeof getTotalDuration === "function" ? getTotalDuration() : 0;
  const pos = typeof getGlobalElapsed === "function" ? getGlobalElapsed() : 0;
  if (!Number.isFinite(dur) || dur <= 0.2) return;
  lastMediaPosSyncAt = now;
  try {
    ms.setPositionState({
      duration: dur,
      playbackRate: Number(el.audioEl.playbackRate || 1.0),
      position: Math.max(0, Math.min(dur, pos)),
    });
  } catch {}
}

let mediaMetaDeferredTimer = null;

function syncMediaSession() {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  try {
    const ms = navigator.mediaSession;
    if (!mediaSessionHandlersBound) {
      mediaSessionHandlersBound = true;
      const safeSet = (act, fn) => { try { ms.setActionHandler(act, fn); } catch {} };
      safeSet("play", () => { if (!isRemoteVoiceLive() && !sessionClosed() && el.audioEl.paused) handlePrimaryPlay(); });
      safeSet("pause", () => {
        if (isRemoteVoiceLive()) return pauseRemoteVoice();
        if (playback.activeMessageId !== null && !el.audioEl.paused) togglePlayPause();
      });
      safeSet("stop", () => {
        if (isRemoteVoiceLive()) return pauseRemoteVoice();
        if (playback.activeMessageId !== null && !playback.finished) stopAllPlayback();
      });
      safeSet("nexttrack", () => handleStepAction(+1));
      safeSet("previoustrack", () => handleStepAction(-1));
      safeSet("seekbackward", (d) => seekGlobalTo(getGlobalElapsed() - Number(d?.seekOffset || 15)));
      safeSet("seekforward", (d) => seekGlobalTo(getGlobalElapsed() + Number(d?.seekOffset || 15)));
      safeSet("seekto", (d) => {
        if (Number.isFinite(Number(d?.seekTime))) {
          seekGlobalTo(Number(d.seekTime));
        }
      });
    }
    const hasLocal = playback.activeMessageId !== null && !playback.finished && playback.chunks.length > 0;
    const playing = hasLocal && !el.audioEl.paused && !playback.synthesizing;
    ms.playbackState = playing ? "playing" : (hasLocal ? "paused" : "none");
    if (!hasLocal) {
      if (mediaMetaDeferredTimer) clearTimeout(mediaMetaDeferredTimer);
      mediaMetaDeferredTimer = null;
      lastMediaMetaSig = "";
      ms.metadata = null;
    } else if (typeof MediaMetadata !== "undefined") {
      const idx = getCurrentReplyIndex();
      const total = Math.max(state.messages.length, state.messagesTotal || 0);
      const msg = state.messages[idx];
      const chrono = msg?.chronoIndex || Math.max(1, total - idx);
      const convTitle = "Solis Reader";
      const artId = state.customArtFile ? "" : effectiveArtworkId();
      const voiceBadge = getEngineBadgeText(state.config || {});
      const isStory = !state.customArtFile && isStoryMessageId(playback.activeMessageId) && state.activeStoryPlayback?.title;
      const titleStr = isStory
        ? (isEn() ? state.activeStoryPlayback.title : `《${state.activeStoryPlayback.title}》`)
        : (state.pasteMode ? t("mediaPasteTitle") : convTitle);
      const artistStr = isStory
        ? t("mediaStorySub", { voice: voiceBadge })
        : (!state.pasteMode && total > 1
          ? t("mediaReplySub", { chrono, total, voice: voiceBadge })
          : `Solis Reader · ${voiceBadge}`);
      const roomLabel = (!state.customArtFile && state.currentScene ? getSceneLabel(state.currentScene) : "") || t("defaultCollectionName");
      const albumStr = t("mediaAlbumSuffix", { scene: roomLabel });
      const quickSig = `${titleStr}|${artistStr}|${albumStr}|${artId}`;
      if (quickSig !== lastMediaMetaSig) {
        if (mediaMetaDeferredTimer) clearTimeout(mediaMetaDeferredTimer);
        mediaMetaDeferredTimer = setTimeout(() => {
          mediaMetaDeferredTimer = null;
          try {
            const artEntry = state.customArtFile ? null : getSquareMediaArtwork(artId);
            lastMediaMetaSig = quickSig;
            const meta = { title: titleStr, artist: artistStr, album: albumStr };
            if (artEntry) {
              meta.artwork = [{ src: artEntry.src, sizes: artEntry.sizes, type: artEntry.type }];
            }
            ms.metadata = new MediaMetadata(meta);
          } catch {}
        }, 90);
      }
    }
    syncMediaSessionPosition(true);
  } catch {}
}

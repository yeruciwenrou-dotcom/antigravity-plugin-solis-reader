// Scenic Caption Bar, Spring-Blooming Miniature Scene-Tree Popover & Museum Art Plaque.

function formatDiptychPairTitle(leftArt, rightArt) {
  let lTitle = String(leftArt?.title || "");
  const rTitle = String(rightArt?.title || "");
  if (rTitle && lTitle.startsWith(`${rTitle} · `)) {
    lTitle = lTitle.slice(rTitle.length + 3);
  }
  return [lTitle, rTitle].filter(Boolean).join(" · ");
}

function syncScenicCaptionUI() {
  if (!el.scenicCaptionRow) return;
  const isCustom = Boolean(state.customArtFile);
  const useDiptych = isWideDiptychActive();
  const art = getLocalizedArtwork(effectiveArtworkId());
  const room = getLocalizedRoom(art.roomId);

  if (isCustom) {
    const items = state.localArt?.artworks || [];
    const idx = items.findIndex((a) => a.name === state.customArtFile);
    const cur = idx >= 0 ? items[idx] : getCustomItemMeta(state.customArtFile);
    const manifest = getCustomManifest();
    const pairs = getCustomPairs();
    const customPair = isCustomDiptychActive() ? getCustomPairForFile(state.customArtFile) : null;
    const hasStory = Boolean(manifest?.story);
    const hasPlaque = Boolean(hasStory || cur?.story || customPair?.caption);

    if (customPair) {
      const leftMeta = getCustomItemMeta(customPair.left);
      const rightMeta = getCustomItemMeta(customPair.right);
      const pIdx = Math.max(0, pairs.indexOf(customPair));
      el.scenicArtTitle.textContent = `${leftMeta.title} · ${rightMeta.title}`;
      if (el.scenicSeriesBadge) {
        el.scenicSeriesBadge.hidden = pairs.length <= 1;
        el.scenicSeriesBadge.textContent = `${pIdx + 1}/${pairs.length}`;
      }
      if (el.scenicArtTitleBtn) {
        el.scenicArtTitleBtn.classList.toggle("is-static", items.length <= 1);
        el.scenicArtTitleBtn.title = t("scenicArtTitleTreeHint");
      }
    } else {
      const title = cur?.title || state.customArtFile.replace(/\.[^.]+$/, "");
      el.scenicArtTitle.textContent = cur?.artistRole ? `${title} · ${cur.artistRole}` : title;
      if (el.scenicSeriesBadge) {
        el.scenicSeriesBadge.hidden = items.length <= 1;
        el.scenicSeriesBadge.textContent = `${Math.max(1, idx + 1)}/${items.length}`;
      }
      if (el.scenicArtTitleBtn) {
        el.scenicArtTitleBtn.classList.toggle("is-static", items.length <= 1);
        el.scenicArtTitleBtn.title = items.length > 1 ? t("scenicArtTitleTreeHint") : title;
      }
    }
    el.scenicStoryBtn.hidden = !hasStory;
    if (hasStory) el.scenicStoryBtn.textContent = t("readStory");
    if (el.scenicVariantSeg) el.scenicVariantSeg.hidden = true;

    if (el.scenicDiptychBtn) {
      const canCustomDiptych = window.innerWidth >= 820 && Boolean(getCustomPairForFile(state.customArtFile));
      el.scenicDiptychBtn.hidden = !canCustomDiptych;
      if (canCustomDiptych) {
        const isDiptychNow = Boolean(customPair);
        el.scenicDiptychBtn.textContent = isDiptychNow ? t("singleChip") : t("diptychChip");
        el.scenicDiptychBtn.title = isDiptychNow ? t("diptychSwitchToSingle") : t("diptychSwitchToPair");
      }
    }
    el.scenicPlaqueBtn.hidden = !hasPlaque;
    if (!hasPlaque) closeArtPlaque();
    else if (state.plaqueOpen) renderArtPlaque();
    if (state.sceneTreeRoom === "__custom__" && el.sceneTreePop && !el.sceneTreePop.hidden) {
      renderSceneTree("__custom__");
    }
    return;
  }

  el.scenicPlaqueBtn.hidden = false;

  if (useDiptych) {
    const leftArt = getLocalizedArtwork(state.diptychLeft);
    const rightArt = getLocalizedArtwork(state.diptychRight);
    const pairIdx = Math.max(0, DIPTYCH_PAIRS.findIndex((p) => p.left === state.diptychLeft && p.right === state.diptychRight));
    el.scenicArtTitle.textContent = formatDiptychPairTitle(leftArt, rightArt);
    if (el.scenicSeriesBadge) {
      el.scenicSeriesBadge.hidden = false;
      el.scenicSeriesBadge.textContent = `${pairIdx + 1}/${DIPTYCH_PAIRS.length}`;
    }
    if (el.scenicArtTitleBtn) {
      el.scenicArtTitleBtn.classList.remove("is-static");
      el.scenicArtTitleBtn.title = t("scenicArtTitleTreeHint");
    }
    el.scenicStoryBtn.hidden = false;
    el.scenicStoryBtn.textContent = t("readStory");
  } else if (art.roomId === "gemini") {
    const idx = Math.max(0, ROOMS.gemini.artworks.indexOf(art.id));
    el.scenicArtTitle.textContent = `${art.title} · ${art.artistRole || room.soundLabel}`;
    if (el.scenicSeriesBadge) {
      el.scenicSeriesBadge.hidden = false;
      el.scenicSeriesBadge.textContent = `${idx + 1}/${ROOMS.gemini.artworks.length}`;
    }
    if (el.scenicArtTitleBtn) {
      el.scenicArtTitleBtn.classList.remove("is-static");
      el.scenicArtTitleBtn.title = t("scenicArtTitleTreeHint");
    }
    el.scenicStoryBtn.hidden = false;
    el.scenicStoryBtn.textContent = t("readStory");
  } else {
    el.scenicArtTitle.textContent = isEn() ? art.title : `${art.title} · ${art.medium}`;
    const hasBranch = room.artworks.length > 1;
    if (el.scenicSeriesBadge) {
      el.scenicSeriesBadge.hidden = !hasBranch;
      if (hasBranch) {
        const idx = Math.max(0, room.artworks.indexOf(art.id));
        el.scenicSeriesBadge.textContent = `${idx + 1}/${room.artworks.length}`;
      }
    }
    if (el.scenicArtTitleBtn) {
      el.scenicArtTitleBtn.classList.toggle("is-static", !hasBranch);
      el.scenicArtTitleBtn.title = hasBranch ? t("treeRoomHint", { name: room.label }) : art.title;
    }
    el.scenicStoryBtn.hidden = !art.storyKey;
    if (art.storyKey) {
      el.scenicStoryBtn.textContent = t("readStory");
    }
  }

  if (el.scenicVariantSeg) {
    const showStudyVar = Boolean(
      !isCustom &&
      ((useDiptych && state.diptychRight === "study_gemini") || (!useDiptych && art.id === "study_gemini"))
    );
    el.scenicVariantSeg.hidden = !showStudyVar;
    if (showStudyVar) {
      el.scenicVariantSeg.title = t("studyVariantHint");
      el.scenicVariantSeg.querySelectorAll(".scenic-var-btn[data-variant]").forEach((btn) => {
        const vk = btn.dataset.variant || "game";
        const vm = typeof getStudyGeminiVariantMeta === "function" ? getStudyGeminiVariantMeta(vk) : null;
        if (vm && vm.chipLabel) btn.textContent = vm.chipLabel;
        btn.classList.toggle("is-on", (state.studyGeminiVariant || "game") === vk);
      });
    }
  }

  if (el.scenicDiptychBtn) {
    const canDiptych = window.innerWidth >= 820 && art.roomId === "gemini";
    el.scenicDiptychBtn.hidden = !canDiptych;
    if (canDiptych) {
      el.scenicDiptychBtn.textContent = useDiptych ? t("singleChip") : t("diptychChip");
      el.scenicDiptychBtn.title = useDiptych ? t("diptychSwitchToSingle") : t("diptychSwitchToPair");
    }
  }

  if (state.plaqueOpen) renderArtPlaque();
  if (state.sceneTreeRoom && el.sceneTreePop && !el.sceneTreePop.hidden) {
    renderSceneTree(state.sceneTreeRoom);
  }
}

// ── Spring-Blooming Miniature Scene-Tree Controller (Zero-Jump In-Place Sync + Auto-Fade) ──

const customThumbFetchPromises = new Map();
let sceneTreeAutoCloseTimer = null;
let sceneTreeCloseAnimTimer = null;
let sceneTreeEnterTimer = null;
let sceneTreeHovering = false;
let scenicDockHovering = false;

function isScenicDockOrTreeHovered() {
  if (el.scenicDock?.hasAttribute("data-touch")) return false;
  if (sceneTreeHovering || scenicDockHovering) return true;
  try {
    return Boolean(
      (el.sceneTreePop && !el.sceneTreePop.hidden && el.sceneTreePop.matches(":hover")) ||
      (el.scenicDock && el.scenicDock.matches(":hover"))
    );
  } catch {
    return false;
  }
}

function cancelSceneTreeAutoClose() {
  if (sceneTreeAutoCloseTimer) {
    clearTimeout(sceneTreeAutoCloseTimer);
    sceneTreeAutoCloseTimer = null;
  }
}

function scheduleSceneTreeAutoClose(delayMs = 2800, { force = false, afterPick = false } = {}) {
  cancelSceneTreeAutoClose();
  if (!state.sceneTreeRoom) return;
  if (!force && isScenicDockOrTreeHovered()) return;
  // Touch has no hover to pause dismissal: give touch users generous time to browse the 8-art tree.
  const effectiveMs = (!force && !afterPick && el.scenicDock?.hasAttribute("data-touch"))
    ? Math.max(delayMs, 5500)
    : delayMs;
  sceneTreeAutoCloseTimer = setTimeout(() => {
    sceneTreeAutoCloseTimer = null;
    if (!state.sceneTreeRoom) return;
    if (!force && isScenicDockOrTreeHovered()) return;
    closeSceneTree({ immediate: false, markDismissed: false, afterPick });
  }, Math.max(80, effectiveMs));
}

async function fetchCustomThumbUri(filename) {
  if (state.customThumbCache.has(filename)) return state.customThumbCache.get(filename);
  if (state.customArtCache.has(filename)) return state.customArtCache.get(filename);
  if (customThumbFetchPromises.has(filename)) return customThumbFetchPromises.get(filename);
  const p = readGalleryImage(filename, true).then((res) => {
    if (customThumbFetchPromises.get(filename) !== p) return "";
    if (res?.imageDataUri) {
      state.customThumbCache.set(filename, res.imageDataUri);
      return res.imageDataUri;
    }
    return "";
  }).finally(() => {
    if (customThumbFetchPromises.get(filename) === p) customThumbFetchPromises.delete(filename);
  });
  customThumbFetchPromises.set(filename, p);
  return p;
}

function alignSceneTreeStem(roomId) {
  if (!el.sceneTreePop || el.sceneTreePop.hidden || !el.scenicStrip) return;
  const pill = el.scenicStrip.querySelector(`.scenic-pill[data-room="${roomId}"]`);
  if (!pill) return;
  // Use unscaled layout offsets (offsetWidth / offsetLeft) so CSS bloom scale() never distorts stem math!
  const popW = el.sceneTreePop.offsetWidth;
  const stripW = el.scenicStrip.offsetWidth;
  const pillCenterInStrip = pill.offsetLeft + pill.offsetWidth / 2;
  if (!popW || !stripW) return;
  const rawX = (popW - stripW) / 2 + pillCenterInStrip;
  const clamped = Math.max(22, Math.min(popW - 22, rawX));
  el.sceneTreePop.style.setProperty("--tree-stem-x", `${clamped.toFixed(1)}px`);
  el.sceneTreePop.style.setProperty("--tree-origin-x", `${clamped.toFixed(1)}px`);
}

function closeSceneTree({ immediate = false, markDismissed = false, afterPick = false } = {}) {
  cancelSceneTreeAutoClose();
  if (sceneTreeEnterTimer) { clearTimeout(sceneTreeEnterTimer); sceneTreeEnterTimer = null; }
  if (sceneTreeCloseAnimTimer) { clearTimeout(sceneTreeCloseAnimTimer); sceneTreeCloseAnimTimer = null; }
  const wasOpen = Boolean(state.sceneTreeRoom || (el.sceneTreePop && !el.sceneTreePop.hidden));
  if (markDismissed && wasOpen) state.sceneTreeDismissedAt = Date.now();
  state.sceneTreeRoom = "";
  sceneTreeHovering = false;
  if (el.scenicStrip) {
    el.scenicStrip.querySelectorAll(".scenic-pill.is-tree-open").forEach((b) => b.classList.remove("is-tree-open"));
  }
  updateScenicSubtitle();
  if (!el.sceneTreePop) {
    if (el.scenicDock) el.scenicDock.classList.remove("is-tree-open", "is-tree-closing");
    return;
  }
  el.sceneTreePop.classList.remove("is-entering");
  if (immediate || el.sceneTreePop.hidden) {
    el.sceneTreePop.classList.remove("is-closing");
    el.sceneTreePop.hidden = true;
    if (el.scenicDock) el.scenicDock.classList.remove("is-tree-open", "is-tree-closing");
    if (wasOpen && typeof onSceneTreeClosed === "function") onSceneTreeClosed({ afterPick });
    return;
  }
  // Keep caption hidden during closing transition so it never flashes behind the fading tree
  if (el.scenicDock) {
    el.scenicDock.classList.remove("is-tree-open");
    el.scenicDock.classList.add("is-tree-closing");
  }
  el.sceneTreePop.classList.add("is-closing");
  sceneTreeCloseAnimTimer = setTimeout(() => {
    sceneTreeCloseAnimTimer = null;
    if (!state.sceneTreeRoom && el.sceneTreePop) {
      el.sceneTreePop.hidden = true;
      el.sceneTreePop.classList.remove("is-closing");
      if (el.scenicDock) el.scenicDock.classList.remove("is-tree-closing");
      if (typeof onSceneTreeClosed === "function") onSceneTreeClosed({ afterPick });
    }
  }, 190);
}

function getSceneTreeStructKey(roomId) {
  const langKey = getUiLang();
  if (roomId === "__custom__") {
    const items = state.localArt?.artworks || [];
    const pairs = getCustomPairs();
    const pairKey = pairs.map((p) => `${p.id}:${p.left}+${p.right}`).join(";");
    return `${langKey}|__custom__|${window.innerWidth >= 820 ? "W" : "N"}|${pairKey}|${items.slice(0, 18).map((x) => x.name).join(",")}`;
  }
  if (roomId === "gemini") {
    return `${langKey}|gemini|${window.innerWidth >= 820 ? "W" : "N"}`;
  }
  const room = ROOMS[roomId];
  return room ? `${langKey}|${roomId}|${room.artworks.join(",")}` : "";
}

function syncSceneTreeState(roomId) {
  if (!el.sceneTreePop || !el.sceneTreeHead || !el.sceneTreeGrid) return;
  const curId = effectiveArtworkId();
  const isCustomActive = Boolean(state.customArtFile);

  if (roomId === "__custom__") {
    const pairs = getCustomPairs();
    if (pairs.length > 0) {
      const isWide = window.innerWidth >= 820;
      const widePair = isWide && !state.customDiptychSolo;
      const activePair = isCustomActive ? getCustomPairForFile(state.customArtFile) : null;
      const manifest = getCustomManifest();
      const colName = manifest?.collection || t("customGalleryName");
      const titleEl = el.sceneTreeHead.querySelector(".scene-tree-title");
      if (titleEl) titleEl.textContent = `${colName} ${widePair ? t("treePairsSub", { n: pairs.length }) : t("treeTapSub")}`;
      el.sceneTreeHead.querySelectorAll(".tree-seg-btn[data-solo]").forEach((b) => {
        const isSoloOpt = b.dataset.solo === "1";
        b.classList.toggle("is-on", Boolean(state.customDiptychSolo) === isSoloOpt);
      });
      el.sceneTreeGrid.querySelectorAll(".tree-pair-card[data-custom-pair]").forEach((card) => {
        const leftName = card.dataset.leftFile || "";
        const rightName = card.dataset.rightFile || "";
        const pairSelected = Boolean(
          isCustomActive &&
          (widePair
            ? (activePair && activePair.left === leftName && activePair.right === rightName)
            : (state.customArtFile === leftName || state.customArtFile === rightName))
        );
        card.classList.toggle("is-pair-active", pairSelected);
        card.querySelectorAll(".tree-half-btn[data-custom-name]").forEach((btn) => {
          const fname = btn.dataset.customName || "";
          const isHalfActive = Boolean(
            isCustomActive &&
            (widePair
              ? (activePair && (activePair.left === fname || activePair.right === fname))
              : state.customArtFile === fname)
          );
          btn.classList.toggle("is-active", isHalfActive);
        });
      });
    }
    el.sceneTreeGrid.querySelectorAll(".tree-card[data-custom-name]").forEach((card) => {
      const active = isCustomActive && state.customArtFile === card.dataset.customName;
      card.classList.toggle("is-active", active);
      const dot = card.querySelector(".tree-card-dot");
      if (dot) dot.hidden = !active;
    });
    return;
  }

  if (roomId === "gemini") {
    const isWide = window.innerWidth >= 820;
    const widePair = isWide && !state.diptychSolo;
    const gemRoom = getLocalizedRoom("gemini");
    const titleEl = el.sceneTreeHead.querySelector(".scene-tree-title");
    if (titleEl) titleEl.textContent = `${gemRoom.soundLabel} ${widePair ? t("treePairsSub", { n: DIPTYCH_PAIRS.length }) : t("treeTapSub")}`;
    el.sceneTreeHead.querySelectorAll(".tree-seg-btn[data-solo]").forEach((b) => {
      const isSoloOpt = b.dataset.solo === "1";
      b.classList.toggle("is-on", Boolean(state.diptychSolo) === isSoloOpt);
    });
    el.sceneTreeGrid.querySelectorAll(".tree-pair-card[data-pair-id]").forEach((card) => {
      const leftId = card.dataset.leftId || "";
      const rightId = card.dataset.rightId || "";
      const pairSelected =
        !isCustomActive &&
        getArtworkMeta(curId).roomId === "gemini" &&
        (widePair
          ? (state.diptychLeft === leftId && state.diptychRight === rightId)
          : (curId === leftId || curId === rightId));
      card.classList.toggle("is-pair-active", pairSelected);
      card.querySelectorAll(".tree-half-btn[data-art-id]").forEach((btn) => {
        const artId = btn.dataset.artId || "";
        const side = btn.dataset.side || "";
        const isHalfActive =
          !isCustomActive &&
          (widePair
            ? (side === "left" ? state.diptychLeft === artId : state.diptychRight === artId)
            : curId === artId);
        btn.classList.toggle("is-active", isHalfActive);
        if (artId === "study_gemini") {
          const vArt = getLocalizedArtwork("study_gemini");
          const imgNode = btn.querySelector("img");
          const thumb = getThumbUri("study_gemini");
          if (imgNode && thumb && imgNode.src !== thumb) imgNode.src = thumb;
          const lblNode = btn.querySelector(".tree-half-label");
          if (lblNode && vArt) lblNode.textContent = vArt.shortTitle || vArt.title;
        }
      });
    });
    return;
  }

  if (roomId === "train") {
    el.sceneTreeHead.querySelectorAll(".tree-seg-btn[data-snow]").forEach((b) => {
      b.classList.toggle("is-on", Math.abs(Number(b.dataset.snow) - Number(state.snowAmount || 2.6)) < 0.1);
    });
  }

  el.sceneTreeGrid.querySelectorAll(".tree-card[data-art-id]").forEach((card) => {
    const active = !isCustomActive && curId === card.dataset.artId;
    card.classList.toggle("is-active", active);
    const dot = card.querySelector(".tree-card-dot");
    if (dot) dot.hidden = !active;
  });
}

function renderSceneTree(roomId, { forceRebuild = false } = {}) {
  if (!el.sceneTreePop || !el.sceneTreeHead || !el.sceneTreeGrid) return;
  const structKey = getSceneTreeStructKey(roomId);
  // Zero-jump guard: when the same tree structure is already rendered, ONLY sync active flags in-place!
  if (!forceRebuild && structKey && state.sceneTreeRenderedKey === structKey && el.sceneTreeGrid.childElementCount > 0) {
    syncSceneTreeState(roomId);
    return;
  }
  state.sceneTreeRenderedKey = structKey;
  el.sceneTreeHead.textContent = "";
  el.sceneTreeGrid.textContent = "";
  el.sceneTreeGrid.classList.toggle("is-quad-pairs", roomId === "gemini" && DIPTYCH_PAIRS.length === 4);

  const curId = effectiveArtworkId();
  const isCustomActive = Boolean(state.customArtFile);

  if (roomId === "__custom__") {
    const items = state.localArt?.artworks || [];
    const pairs = getCustomPairs();
    const manifest = getCustomManifest();
    const colName = manifest?.collection || t("customGalleryName");
    const titleSpan = document.createElement("span");
    titleSpan.className = "scene-tree-title";

    if (pairs.length > 0) {
      const isWide = window.innerWidth >= 820;
      const widePair = isWide && !state.customDiptychSolo;
      const activePair = isCustomActive ? getCustomPairForFile(state.customArtFile) : null;
      titleSpan.textContent = `${colName} ${widePair ? t("treePairsSub", { n: pairs.length }) : t("treeTapSub")}`;
      el.sceneTreeHead.appendChild(titleSpan);

      if (isWide) {
        const seg = document.createElement("div");
        seg.className = "tree-inline-seg";
        [
          { label: t("singleChip"), solo: true },
          { label: t("diptychChip"), solo: false },
        ].forEach((opt) => {
          const b = document.createElement("button");
          b.type = "button";
          b.dataset.solo = opt.solo ? "1" : "0";
          b.className = "tree-seg-btn" + (Boolean(state.customDiptychSolo) === opt.solo ? " is-on" : "");
          b.textContent = opt.label;
          b.addEventListener("click", (ev) => {
            ev.stopPropagation();
            if (Boolean(state.customDiptychSolo) !== opt.solo) toggleDiptychSolo();
            syncSceneTreeState("__custom__");
            scheduleSceneTreeAutoClose(2000, { force: false });
          });
          seg.appendChild(b);
        });
        el.sceneTreeHead.appendChild(seg);
      }

      pairs.forEach((pair, idx) => {
        const leftMeta = getCustomItemMeta(pair.left);
        const rightMeta = getCustomItemMeta(pair.right);
        const pairSelected = Boolean(
          isCustomActive &&
          (widePair
            ? (activePair && activePair.left === pair.left && activePair.right === pair.right)
            : (state.customArtFile === pair.left || state.customArtFile === pair.right))
        );

        const card = document.createElement("div");
        card.dataset.customPair = pair.id;
        card.dataset.leftFile = pair.left;
        card.dataset.rightFile = pair.right;
        card.className = "tree-pair-card" + (pairSelected ? " is-pair-active" : "");
        card.style.setProperty("--card-i", String(idx));

        const tag = document.createElement("span");
        tag.className = "tree-pair-tag";
        tag.textContent = pair.label;
        card.appendChild(tag);

        [
          { meta: leftMeta, side: "left" },
          { meta: rightMeta, side: "right" },
        ].forEach(({ meta, side }) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.dataset.customName = meta.name;
          btn.dataset.side = side;
          const isHalfActive = Boolean(
            isCustomActive &&
            (widePair
              ? (activePair && (activePair.left === meta.name || activePair.right === meta.name))
              : state.customArtFile === meta.name)
          );
          btn.className = `tree-half-btn ${side}` + (isHalfActive ? " is-active" : "");
          btn.title = meta.artistRole
            ? (isEn() ? `${meta.artistRole} — ${meta.title}` : `${meta.artistRole}《${meta.title}》`)
            : meta.title;

          const img = document.createElement("img");
          img.alt = meta.title;
          img.draggable = false;
          const pos = Array.isArray(meta.position) ? meta.position : [0.5, 0.22];
          img.style.objectPosition = `${pos[0] * 100}% ${pos[1] * 100}%`;
          const cached = state.customThumbCache.get(meta.name) || state.customArtCache.get(meta.name) || "";
          if (cached) img.src = cached;
          else {
            fetchCustomThumbUri(meta.name).then((uri) => {
              if (uri) img.src = uri;
            }).catch(() => {});
          }

          const scrim = document.createElement("span");
          scrim.className = "tree-card-scrim";
          const lbl = document.createElement("span");
          lbl.className = "tree-half-label";
          lbl.textContent = meta.shortTitle || meta.title;

          btn.append(img, scrim, lbl);
          btn.addEventListener("pointerenter", () => {
            fetchCustomArtUri(pair.left).catch(() => {});
            fetchCustomArtUri(pair.right).catch(() => {});
          });
          btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            const targetIdx = items.findIndex((a) => a.name === meta.name);
            selectCustomArtAt(targetIdx >= 0 ? targetIdx : 0, 0);
            syncSceneTreeState("__custom__");
            scheduleSceneTreeAutoClose(160, { force: true, afterPick: true });
          });
          card.appendChild(btn);
        });
        el.sceneTreeGrid.appendChild(card);
      });
    } else {
      titleSpan.textContent = `${colName} ${t("treeCountSub", { n: items.length })}`;
      el.sceneTreeHead.appendChild(titleSpan);
    }

    items.slice(0, 18).forEach((item, idx) => {
      if (getCustomPairForFile(item.name)) return;
      const active = isCustomActive && state.customArtFile === item.name;
      const card = document.createElement("button");
      card.type = "button";
      card.dataset.customName = item.name;
      card.className = "tree-card" + (active ? " is-active" : "");
      card.style.setProperty("--card-i", String(idx));

      const img = document.createElement("img");
      img.alt = item.title || item.name;
      img.draggable = false;
      const cached = state.customThumbCache.get(item.name) || state.customArtCache.get(item.name) || "";
      if (cached) img.src = cached;
      else {
        fetchCustomThumbUri(item.name).then((uri) => {
          if (uri) img.src = uri;
        }).catch(() => {});
      }

      const scrim = document.createElement("span");
      scrim.className = "tree-card-scrim";
      const meta = document.createElement("span");
      meta.className = "tree-card-meta";
      const nameEl = document.createElement("span");
      nameEl.className = "tree-card-name";
      nameEl.textContent = item.title || item.name;
      meta.appendChild(nameEl);

      const dot = document.createElement("span");
      dot.className = "tree-card-dot";
      dot.hidden = !active;

      card.append(img, scrim, meta, dot);
      card.addEventListener("pointerenter", () => {
        fetchCustomArtUri(item.name).catch(() => {});
      });
      card.addEventListener("click", (ev) => {
        ev.stopPropagation();
        selectCustomArtAt(idx, 0);
        syncSceneTreeState("__custom__");
        scheduleSceneTreeAutoClose(160, { force: true, afterPick: true });
      });
      el.sceneTreeGrid.appendChild(card);
    });
    return;
  }

  const room = getLocalizedRoom(roomId);
  if (!room || !ROOMS[roomId]) return;

  const titleSpan = document.createElement("span");
  titleSpan.className = "scene-tree-title";

  if (roomId === "gemini") {
    const isWide = window.innerWidth >= 820;
    const widePair = isWide && !state.diptychSolo;
    titleSpan.textContent = `${room.soundLabel} ${widePair ? t("treePairsSub", { n: DIPTYCH_PAIRS.length }) : t("treeTapSub")}`;
    el.sceneTreeHead.appendChild(titleSpan);

    if (isWide) {
      const seg = document.createElement("div");
      seg.className = "tree-inline-seg";
      [
        { label: t("singleChip"), solo: true },
        { label: t("diptychChip"), solo: false },
      ].forEach((opt) => {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.solo = opt.solo ? "1" : "0";
        b.className = "tree-seg-btn" + (Boolean(state.diptychSolo) === opt.solo ? " is-on" : "");
        b.textContent = opt.label;
        b.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (Boolean(state.diptychSolo) !== opt.solo) toggleDiptychSolo();
          syncSceneTreeState("gemini");
          scheduleSceneTreeAutoClose(2000, { force: false });
        });
        seg.appendChild(b);
      });
      el.sceneTreeHead.appendChild(seg);
    }

    DIPTYCH_PAIRS.forEach((rawPair, idx) => {
      const pair = getLocalizedDiptychPair(rawPair);
      const leftArt = getLocalizedArtwork(pair.left);
      const rightArt = getLocalizedArtwork(pair.right);
      const pairSelected =
        !isCustomActive &&
        getArtworkMeta(curId).roomId === "gemini" &&
        (widePair
          ? (state.diptychLeft === pair.left && state.diptychRight === pair.right)
          : (curId === pair.left || curId === pair.right));

      const card = document.createElement("div");
      card.dataset.pairId = pair.id;
      card.dataset.leftId = pair.left;
      card.dataset.rightId = pair.right;
      card.className = "tree-pair-card" + (pairSelected ? " is-pair-active" : "");
      card.style.setProperty("--card-i", String(idx));

      const tag = document.createElement("span");
      tag.className = "tree-pair-tag";
      tag.textContent = pair.label;
      card.appendChild(tag);

      [
        { art: leftArt, side: "left" },
        { art: rightArt, side: "right" },
      ].forEach(({ art, side }) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.artId = art.id;
        btn.dataset.side = side;
        const isHalfActive =
          !isCustomActive &&
          (widePair
            ? (side === "left" ? state.diptychLeft === art.id : state.diptychRight === art.id)
            : curId === art.id);
        btn.className = `tree-half-btn ${side}` + (isHalfActive ? " is-active" : "");
        btn.title = isEn() ? `${art.artistRole} — ${art.title}` : `${art.artistRole}《${art.title}》`;

        const img = document.createElement("img");
        img.src = getThumbUri(art.id) || state.sceneArtCache.get(art.id) || "";
        img.alt = art.title;
        img.draggable = false;
        img.style.objectPosition = `${art.position[0] * 100}% ${art.position[1] * 100}%`;

        const scrim = document.createElement("span");
        scrim.className = "tree-card-scrim";
        const lbl = document.createElement("span");
        lbl.className = "tree-half-label";
        lbl.textContent = art.shortTitle || art.title;

        btn.append(img, scrim, lbl);
        btn.addEventListener("pointerenter", () => {
          fetchBuiltInArtUri(pair.left).catch(() => {});
          fetchBuiltInArtUri(pair.right).catch(() => {});
        });
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const curWidePair = window.innerWidth >= 820 && !state.diptychSolo;
          if (curWidePair && !ev.altKey) {
            state.diptychLeft = pair.left;
            state.diptychRight = pair.right;
            const pairAudio = getArtworkMeta(pair.right).audio;
            selectArtwork(pair.right, { autoStartSound: true, keepAudio: state.currentScene === pairAudio });
          } else if (curWidePair && ev.altKey) {
            if (side === "left") state.diptychLeft = art.id;
            else state.diptychRight = art.id;
            syncSceneArt();
            syncScenicCaptionUI();
            persistSceneSettings();
          } else {
            state.diptychLeft = pair.left;
            state.diptychRight = pair.right;
            selectArtwork(art.id, { autoStartSound: true, keepAudio: state.currentScene === art.audio });
          }
          syncSceneTreeState("gemini");
          scheduleSceneTreeAutoClose(160, { force: true, afterPick: true });
        });
        card.appendChild(btn);
      });

      el.sceneTreeGrid.appendChild(card);
    });
    return;
  }

  // Multi-artwork standard room (雪夜 / 雨夜 / 黑胶 / 盐谷)
  titleSpan.textContent = t("treeRoomCount", { room: room.label, n: room.artworks.length });
  el.sceneTreeHead.appendChild(titleSpan);

  if (roomId === "train") {
    const seg = document.createElement("div");
    seg.className = "tree-inline-seg";
    SNOW_PRESETS.forEach((preset) => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.snow = String(preset.value);
      b.className = "tree-seg-btn" + (Math.abs(preset.value - Number(state.snowAmount || 2.6)) < 0.1 ? " is-on" : "");
      b.textContent = preset.value <= 0.6 ? t("snowLight") : (preset.value >= 2.0 ? t("snowHeavy") : t("snowMedium"));
      b.addEventListener("click", (ev) => {
        ev.stopPropagation();
        setSnowAmount(preset.value);
        syncSceneTreeState("train");
        scheduleSceneTreeAutoClose(2000, { force: false });
      });
      seg.appendChild(b);
    });
    el.sceneTreeHead.appendChild(seg);
  }

  room.artworks.forEach((artId, idx) => {
    const meta = getLocalizedArtwork(artId);
    const active = !isCustomActive && curId === artId;
    const card = document.createElement("button");
    card.type = "button";
    card.dataset.artId = artId;
    card.className = "tree-card" + (active ? " is-active" : "");
    card.style.setProperty("--card-i", String(idx));
    card.title = `${meta.title} · ${meta.medium}`;

    const img = document.createElement("img");
    img.src = getThumbUri(artId) || state.sceneArtCache.get(artId) || "";
    img.alt = meta.title;
    img.draggable = false;
    img.style.objectPosition = `${meta.position[0] * 100}% ${meta.position[1] * 100}%`;
    if (meta.pixelated) img.classList.add("is-pixelated");

    const scrim = document.createElement("span");
    scrim.className = "tree-card-scrim";
    const info = document.createElement("span");
    info.className = "tree-card-meta";
    const nm = document.createElement("span");
    nm.className = "tree-card-name";
    nm.textContent = meta.title;
    const sub = document.createElement("span");
    sub.className = "tree-card-sub";
    sub.textContent = meta.medium;
    info.append(nm, sub);

    const dot = document.createElement("span");
    dot.className = "tree-card-dot";
    dot.hidden = !active;

    card.append(img, scrim, info, dot);
    card.addEventListener("pointerenter", () => {
      fetchBuiltInArtUri(artId).catch(() => {});
    });
    card.addEventListener("click", (ev) => {
      ev.stopPropagation();
      selectArtwork(artId, {
        autoStartSound: true,
        keepAudio: state.currentScene === meta.audio,
        slideDir: idx === 0 ? -1 : 1,
      });
      syncSceneTreeState(roomId);
      scheduleSceneTreeAutoClose(160, { force: true, afterPick: true });
    });
    el.sceneTreeGrid.appendChild(card);
  });
}

function openSceneTree(roomId) {
  if (!el.sceneTreePop || !isMultiBranchRoom(roomId)) {
    closeSceneTree({ immediate: true });
    return;
  }
  cancelSceneTreeAutoClose();
  if (sceneTreeCloseAnimTimer) { clearTimeout(sceneTreeCloseAnimTimer); sceneTreeCloseAnimTimer = null; }
  if (sceneTreeEnterTimer) { clearTimeout(sceneTreeEnterTimer); sceneTreeEnterTimer = null; }
  closeArtPlaque();
  const isFreshOpen = el.sceneTreePop.hidden || el.sceneTreePop.classList.contains("is-closing") || state.sceneTreeRoom !== roomId;
  state.sceneTreeRoom = roomId;
  renderSceneTree(roomId);
  el.sceneTreePop.classList.remove("is-closing");
  el.sceneTreePop.hidden = false;
  if (typeof setScenicIdle === "function") setScenicIdle(false);
  if (el.scenicDock) {
    el.scenicDock.classList.remove("is-idle-dock", "is-tree-closing");
    el.scenicDock.classList.add("is-tree-open");
  }
  if (el.scenicStrip) {
    el.scenicStrip.querySelectorAll(".scenic-pill").forEach((b) => {
      b.classList.toggle("is-tree-open", b.dataset.room === roomId);
    });
  }
  alignSceneTreeStem(roomId);
  if (isFreshOpen) {
    el.sceneTreePop.classList.remove("is-entering");
    void el.sceneTreePop.offsetWidth;
    el.sceneTreePop.classList.add("is-entering");
    sceneTreeEnterTimer = setTimeout(() => {
      sceneTreeEnterTimer = null;
      if (el.sceneTreePop) el.sceneTreePop.classList.remove("is-entering");
    }, 340);
  }
  // Auto-fade gently after 2.8s if user simply wanted to switch series and watch; paused while hovering tree!
  updateScenicSubtitle();
  scheduleSceneTreeAutoClose(2800, { force: false });
}

function handleRoomPillClick(roomId) {
  if (roomId === "__custom__") {
    const items = state.localArt?.artworks || [];
    if (!items.length) {
      showToast(t("toastNoCustomArtDir"), "info", 2200);
      return;
    }
    if (state.sceneTreeRoom === "__custom__") {
      closeSceneTree();
      return;
    }
    if (!state.customArtFile) {
      selectCustomArtAt(state.customArtIndex || 0, 0);
    } else if (!state.scenicMutedByUser) {
      failedCustomAudios.clear();
      state.companionActive = true;
      if (!state.ownsAmbientFocus) claimAmbientFocus({ ifUnclaimedOnly: false });
      unlockScene({ force: true });
      syncScene();
    }
    if (items.length > 1) openSceneTree("__custom__");
    return;
  }

  const room = ROOMS[roomId];
  if (!room) return;
  const hasTree = isMultiBranchRoom(roomId);
  const alreadyOnRoom = !state.customArtFile && getActiveRoomId() === roomId;
  const needsAmbientWake = Boolean(
    !state.scenicMutedByUser &&
    (!state.companionActive || !state.ownsAmbientFocus || !primaryChannel || !sceneContext || sceneContext.state !== "running")
  );

  if (!hasTree) {
    closeSceneTree();
    if (!alreadyOnRoom) {
      selectRoom(roomId, { autoStartSound: true });
    } else if (needsAmbientWake) {
      state.companionActive = true;
      claimAmbientFocus({ ifUnclaimedOnly: false });
      unlockScene({ force: true });
      syncScene();
      persistSceneSettings();
    }
    return;
  }

  // Multi-artwork series: clicking an open tree tucks it away; clicking any series pill
  // switches to that series (if not already on it) AND springs open its miniature scene-tree!
  if (state.sceneTreeRoom === roomId) {
    closeSceneTree();
    return;
  }
  if (!alreadyOnRoom) {
    selectRoom(roomId, { autoStartSound: true });
  } else if (needsAmbientWake) {
    state.companionActive = true;
    claimAmbientFocus({ ifUnclaimedOnly: false });
    unlockScene({ force: true });
    syncScene();
    persistSceneSettings();
  }
  openSceneTree(roomId);
}

function renderArtPlaque() {
  if (!el.artPlaqueCard) return;
  if (state.customArtFile) {
    const manifest = getCustomManifest();
    const cur = getCustomItemMeta(state.customArtFile);
    const pair = isCustomDiptychActive() ? getCustomPairForFile(state.customArtFile) : null;
    if (pair) {
      const leftMeta = getCustomItemMeta(pair.left);
      const rightMeta = getCustomItemMeta(pair.right);
      el.artPlaqueCollection.textContent = manifest?.collection || t("customGalleryName");
      el.artPlaqueTitle.textContent = pair.title || `${leftMeta.title} · ${rightMeta.title}`;
      el.artPlaqueMedium.textContent = t("diptychMedium", {
        leftRole: leftMeta.artistRole || leftMeta.title,
        leftTitle: leftMeta.title,
        rightRole: rightMeta.artistRole || rightMeta.title,
        rightTitle: rightMeta.title,
      });
      el.artPlaqueStory.textContent = pair.caption || rightMeta.story || leftMeta.story || "";
      el.artPlaqueStage.textContent = [leftMeta.stage, rightMeta.stage].filter(Boolean).join(" ");
    } else {
      el.artPlaqueCollection.textContent = manifest?.collection || t("customGalleryName");
      el.artPlaqueTitle.textContent = cur.title || state.customArtFile;
      el.artPlaqueMedium.textContent = [cur.medium, cur.artistRole].filter(Boolean).join(" · ") || t("customGalleryMedium");
      el.artPlaqueStory.textContent = cur.story || "";
      el.artPlaqueStage.textContent = cur.stage || "";
    }
    const customStory = manifest?.story || null;
    el.artPlaqueActions.hidden = !customStory;
    if (customStory) {
      el.artPlaqueReadBtn.textContent = t("readNamedStory", { title: customStory.title });
      el.artPlaqueSpeakBtn.textContent = t("speakNamedStory", { title: customStory.title });
    }
    return;
  }
  const useDiptych = isWideDiptychActive();
  const art = getLocalizedArtwork(effectiveArtworkId());
  if (useDiptych) {
    const leftArt = getLocalizedArtwork(state.diptychLeft);
    const rightArt = getLocalizedArtwork(state.diptychRight);
    const pair = getLocalizedDiptychPair(getCurrentDiptychPairObj());
    el.artPlaqueCollection.textContent = isEn() ? "Vol. II · Seven Thousand Years" : "卷二 · 七千年后";
    el.artPlaqueTitle.textContent = formatDiptychPairTitle(leftArt, rightArt);
    el.artPlaqueMedium.textContent = t("diptychMedium", {
      leftRole: leftArt.artistRole || (isEn() ? "Bailong" : "白龙娘"),
      leftTitle: leftArt.title,
      rightRole: rightArt.artistRole || (isEn() ? "Gemina" : "姬美奈"),
      rightTitle: rightArt.title,
    });
    el.artPlaqueStory.textContent = pair ? pair.caption : rightArt.story;
    el.artPlaqueStage.textContent = `${leftArt.stage} ${rightArt.stage}`;
  } else {
    el.artPlaqueCollection.textContent = isEn()
      ? (art.collection || (art.roomId === "gemini" ? "Vol. II · Seven Thousand Years" : (art.roomId === "salt" ? "Vol. I · Salt Valley Trilogy" : "Vol. I · Eight Scenes")))
      : (art.roomId === "gemini" ? "卷二 · 七千年后" : (art.roomId === "salt" ? "卷一 · 盐谷三部曲" : "卷一 · 入夜八景"));
    el.artPlaqueTitle.textContent = art.title;
    el.artPlaqueMedium.textContent = (art.room && art.medium && !art.medium.includes(art.room))
      ? `${art.medium} · ${art.room}`
      : (art.medium || art.room || "");
    el.artPlaqueStory.textContent = art.story || "";
    el.artPlaqueStage.textContent = art.stage || "";
  }
  const sk = useDiptych ? "letter" : (art.storyKey || "");
  el.artPlaqueActions.hidden = !sk;
  const st = sk ? getStoryByKey(sk) : null;
  if (st) {
    el.artPlaqueReadBtn.textContent = t("readNamedStory", { title: st.title });
    el.artPlaqueSpeakBtn.textContent = t("speakNamedStory", { title: st.title });
  }
}

function toggleArtPlaque(force = null) {
  const next = force === null ? !state.plaqueOpen : Boolean(force);
  if (next) closeSceneTree();
  const customHasPlaque = Boolean(
    state.customArtFile &&
    (getCustomManifest()?.story || getCustomItemMeta(state.customArtFile)?.story || getCustomPairForFile(state.customArtFile)?.caption)
  );
  state.plaqueOpen = next && (!state.customArtFile || customHasPlaque);
  if (el.artPlaqueCard) el.artPlaqueCard.hidden = !state.plaqueOpen;
  if (el.scenicPlaqueBtn) el.scenicPlaqueBtn.classList.toggle("is-on", state.plaqueOpen);
  if (state.plaqueOpen) renderArtPlaque();
  updateScenicSubtitle();
}

function closeArtPlaque({ markDismissed = false } = {}) {
  if (markDismissed && state.plaqueOpen) state.plaqueDismissedAt = Date.now();
  state.plaqueOpen = false;
  if (el.artPlaqueCard) el.artPlaqueCard.hidden = true;
  if (el.scenicPlaqueBtn) el.scenicPlaqueBtn.classList.remove("is-on");
  updateScenicSubtitle();
}

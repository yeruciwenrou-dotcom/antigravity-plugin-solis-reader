// A paste becomes a reading source only after the reader accepts it.
// Include original spacing, length and order. Never put the text in a DOM attribute.
function setPastedSource(raw) {
  const text = String(raw || "").trim();
  let a = 0x811c9dc5, b = 5381;
  for (const c of text) {
    const n = c.codePointAt(0);
    a = Math.imul(a ^ n, 0x01000193);
    b = Math.imul(b, 33) ^ n;
  }
  state.pastedText = text;
  state.pastedId = "__paste__:" + text.length + ":" + (a >>> 0).toString(16) + ":" + (b >>> 0).toString(16);
  state.pasteMode = true;
  state.chatQueueMsgId = null;
}

function reviewAction(title, detail, label, images = [], { destructive = false } = {}) {
  return new Promise(resolve => {
    const dialog = document.createElement("dialog");
    dialog.className = "reader-review" + (destructive ? " is-destructive" : "");
    const heading = document.createElement("strong");
    heading.className = "reader-review-title";
    heading.textContent = title;
    dialog.setAttribute("aria-label", title);
    const body = document.createElement("pre");
    body.textContent = detail;
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "s-btn";
    cancel.textContent = t("cancel");
    cancel.onclick = () => dialog.close();
    const accept = document.createElement("button");
    accept.type = "button";
    accept.className = "s-btn " + (destructive ? "s-btn-danger" : "s-btn-solid");
    accept.textContent = label || t("close");
    accept.onclick = () => dialog.close("ok");
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "ok");
    }, { once: true });
    const scroll = document.createElement("div");
    scroll.className = "reader-review-content";
    dialog.append(heading, scroll);
    if (images.length && label) {
      const notice = document.createElement("p");
      notice.textContent = t("inkNotice");
      scroll.append(notice);
    }
    images.forEach(({ imageDataUri, quote }, i) => {
      const figure = document.createElement("figure");
      const caption = document.createElement("figcaption");
      caption.textContent = t("inkRef", { n: i + 1 }) + (quote ? " · " + quote : "");
      const img = document.createElement("img");
      img.alt = t("inkRef", { n: i + 1 });
      img.loading = "lazy";
      img.src = imageDataUri;
      figure.append(caption, img);
      scroll.append(figure);
    });
    if (detail) scroll.append(body);
    const actions = document.createElement("div");
    actions.className = "reader-review-actions";
    if (label) actions.append(cancel);
    actions.append(accept);
    dialog.append(actions);
    document.body.appendChild(dialog);
    dialog.showModal();
    (label ? cancel : accept).focus({ preventScroll: true });
    scroll.scrollTop = 0;
  });
}

// One focus owner per layer. A nested sheet restores its parent's focus.
function installReaderFocus() {
  const layers = [];
  const focusables = root => Array.from(root.querySelectorAll(
    "button, input, textarea, select, a[href], summary, [tabindex]"
  )).filter(node => !node.disabled && node.tabIndex >= 0 && node.getClientRects().length);
  for (const panel of document.querySelectorAll('[role="dialog"]:not(#sceneTreePop)')) {
    panel.tabIndex = -1;
    new MutationObserver(() => {
      const index = layers.findIndex(item => item.panel === panel);
      if (!panel.hidden && index < 0) {
        layers.push({ panel, opener: document.activeElement });
        requestAnimationFrame(() => {
          // Keep the native handles active until the reader chooses a tool.
          if (panel.matches("#selectionPopover[data-touch][data-mode=bar]")) return;
          if (!panel.hidden && layers.at(-1)?.panel === panel && !panel.contains(document.activeElement))
            (focusables(panel)[0] || panel).focus({ preventScroll: true });
        });
      } else if (panel.hidden && index >= 0) {
        const [{ opener }] = layers.splice(index, 1);
        if (index === layers.length && opener?.isConnected && opener.getClientRects().length)
          opener.focus({ preventScroll: true });
      }
    }).observe(panel, { attributes: true, attributeFilter: ["hidden"] });
  }
  document.addEventListener("keydown", ev => {
    if (ev.key !== "Tab" || ev.defaultPrevented || document.querySelector("dialog[open]")) return;
    const panel = layers.at(-1)?.panel;
    if (!panel || panel.hidden) return;
    const items = focusables(panel);
    const i = items.indexOf(document.activeElement);
    if (i < 0 || (ev.shiftKey ? i === 0 : i === items.length - 1)) {
      ev.preventDefault();
      ((ev.shiftKey ? items.at(-1) : items[0]) || panel).focus();
    }
  });
}
installReaderFocus();

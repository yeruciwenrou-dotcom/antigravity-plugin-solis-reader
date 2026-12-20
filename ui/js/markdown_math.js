// Pure Markdown editorial block parser and zero-dependency LaTeX-to-DOM math renderer.

// Continuous timeline calculations, editorial lyrics stage, and PDF-style inline annotations.

function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

function stripMarkdownMarkers(text) {
  return String(text || "")
    .replace(/^\s*(?:#{1,6}\s+|>\s+|[-*+]\s+)/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

function readingTitle(text) {
  const source = stripMarkdownMarkers(text);
  if (!source) return "";
  const chapter = source.match(/^第[零〇一二两三四五六七八九十百千万\d]+[章节回卷篇][ \t　·：:—-]*[《「【][^\n》」】]{1,70}[》」】]/u);
  const first = (chapter?.[0] || source.split(/(?<=[。！？!?])|\n/u, 1)[0]).trim();
  let title = [...first].slice(0, 44).join("");
  if (/[A-Za-z0-9]$/.test(title) && /^[A-Za-z0-9]/.test(first.slice(title.length))) {
    title += first.slice(title.length).match(/^[A-Za-z0-9]+/)[0];
  }
  return title;
}

function splitPreviewParagraphs(text) {
  return String(text || "").split(/\n+/).map((p) => p.trim()).filter(Boolean);
}

// Parse raw Markdown/prose into clean editorial blocks (headings, tables, code pills, quotes, lists, paragraphs)
// preserving visible text + inline bold/italic/code tokens for book-grade reading & PDF review.
function splitMdTableCells(line) {
  const row = String(line || "").trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells = [""];
  for (let i = 0; i < row.length; i++) {
    if (row[i] === "\\" && row[i + 1] === "|") cells[cells.length - 1] += row[++i];
    else if (row[i] === "|") cells.push("");
    else cells[cells.length - 1] += row[i];
  }
  return cells.map(c => c.trim());
}

function parseEditorialBlocks(sourceText) {
  const src = String(sourceText || "").replace(/\r\n/g, "\n").trim();
  if (!src) return [];
  const rawLines = src.split("\n");
  const blocks = [];
  let inCode = false;
  let codeLang = "";
  let codeLines = 0;
  let paraBuf = [];

  const flushPara = () => {
    if (!paraBuf.length) return;
    const joined = paraBuf.join(" ").trim();
    if (joined) blocks.push({ kind: "p", raw: joined });
    paraBuf = [];
  };

  for (let idx = 0; idx < rawLines.length; idx++) {
    const trimmed = rawLines[idx].trim();
    if (trimmed.startsWith("```")) {
      flushPara();
      if (!inCode) {
        inCode = true;
        codeLang = trimmed.slice(3).trim().split(/\s+/)[0] || "";
        codeLines = 0;
      } else {
        inCode = false;
        const langPart = codeLang ? ` · ${codeLang}` : "";
        const linePart = codeLines > 0 ? t("codeLinesUnit", { n: codeLines }) : "";
        blocks.push({ kind: "codepill", raw: t("codeBlockFolded", { lang: langPart, lines: linePart }) });
        codeLang = "";
        codeLines = 0;
      }
      continue;
    }
    if (inCode) {
      codeLines += 1;
      continue;
    }
    if (!trimmed) {
      flushPara();
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushPara();
      continue;
    }
    // Markdown pipe table: header row + |---| separator row + body rows
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      let sepIdx = idx + 1;
      while (sepIdx < rawLines.length && !rawLines[sepIdx].trim()) sepIdx++;
      const nextTrim = sepIdx < rawLines.length ? rawLines[sepIdx].trim() : "";
      if (/^\|[\s:|-]+\|$/.test(nextTrim)) {
        flushPara();
        const headers = splitMdTableCells(trimmed);
        const rows = [];
        let r = sepIdx + 1;
        while (r < rawLines.length) {
          const rt = rawLines[r].trim();
          if (!rt) {
            // Allow single blank line between rows only if next line is another pipe row
            const peek = r + 1 < rawLines.length ? rawLines[r + 1].trim() : "";
            if (peek.startsWith("|") && peek.endsWith("|") && !/^\|[\s:|-]+\|$/.test(peek)) {
              r += 1;
              continue;
            }
            break;
          }
          if (rt.startsWith("|") && rt.endsWith("|")) {
            rows.push(splitMdTableCells(rt));
            r += 1;
          } else {
            break;
          }
        }
        const plainRows = [headers.join(" | "), ...rows.map((row) => row.join(" | "))];
        blocks.push({ kind: "table", headers, rows, raw: plainRows.join("\n") });
        idx = r - 1;
        continue;
      }
    }
    const hm = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (hm) {
      flushPara();
      const lvl = Math.min(3, hm[1].length);
      blocks.push({ kind: `h${lvl}`, raw: hm[2].trim() });
      continue;
    }
    if (/^>\s?/.test(trimmed)) {
      flushPara();
      const qLines = [trimmed.replace(/^>\s?/, "").trim()];
      while (idx + 1 < rawLines.length && /^>\s?/.test(rawLines[idx + 1].trim())) {
        idx += 1;
        const nextQ = rawLines[idx].trim().replace(/^>\s?/, "").trim();
        if (nextQ) qLines.push(nextQ);
      }
      blocks.push({ kind: "quote", raw: qLines.join("\n") });
      continue;
    }
    const lm = trimmed.match(/^([-*•]|\d+\.)\s+(.+)$/);
    if (lm) {
      flushPara();
      const bullet = /^\d+\./.test(lm[1]) ? `${lm[1]} ` : "• ";
      blocks.push({ kind: "list", raw: bullet + lm[2].trim() });
      continue;
    }
    paraBuf.push(trimmed);
  }
  flushPara();

  // Compute plain display text (strip markdown markers ** / ` / [txt](url)) alongside formatting spans
  return blocks.map((b) => {
    if (b.kind === "table") {
      // Delimiters belong to the quotation, not the contents of either cell.
      let plain = "";
      const grid = [b.headers, ...b.rows].map((row, i) => row.map((cell, j) => {
        plain += j ? " | " : i ? "\n" : "";
        const start = plain.length;
        const tokens = parseInlineMarkdownTokens(cell);
        plain += tokens.map(t => t.text).join("");
        return { start, tokens };
      }));
      return { ...b, grid, plain, tokens: null };
    }
    const displayMatch = b.kind === "p" && b.raw.match(/^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])$/);
    if (displayMatch) {
      const expr = (displayMatch[1] ?? displayMatch[2] ?? "").trim();
      const formatted = formatPhysicsMathText(expr);
      return {
        kind: "mathblock",
        raw: b.raw,
        plain: formatted,
        tokens: [{ type: "math", text: formatted, rawExpr: expr }],
      };
    }
    const tokens = parseInlineMarkdownTokens(b.raw);
    const plain = tokens.map((t) => t.text).join("");
    return { kind: b.kind, raw: b.raw, plain, tokens };
  }).filter((b) => b.plain.trim().length > 0);
}

const LATEX_SYM_MAP = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε",
  zeta: "ζ", eta: "η", theta: "θ", vartheta: "θ", iota: "ι", kappa: "κ",
  lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ",
  tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
  Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  hbar: "ℏ", ell: "ℓ", infty: "∞", partial: "∂", nabla: "∇", dagger: "†",
  otimes: "⊗", oplus: "⊕", times: "×", cdot: "·", pm: "±", mp: "∓",
  le: "≤", leq: "≤", ge: "≥", geq: "≥", ll: "≪", gg: "≫", ne: "≠", neq: "≠", approx: "≈",
  equiv: "≡", sim: "∼", simeq: "≃", cong: "≅", asymp: "≍", propto: "∝", in: "∈", notin: "∉",
  subset: "⊂", subseteq: "⊆", supset: "⊃", forall: "∀", exists: "∃",
  to: "→", rightarrow: "→", leftarrow: "←", leftrightarrow: "↔",
  Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔", mapsto: "↦",
  langle: "⟨", rangle: "⟩", sum: "∑", prod: "∏", int: "∫", oint: "∮",
  circ: "∘", star: "⋆", perp: "⊥", parallel: "∥", prime: "′",
  dots: "…", ldots: "…", cdots: "⋯", vdots: "⋮", ddots: "⋱",
};
const SUP_MAP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", i: "ⁱ", T: "ᵀ", "*": "∗" };
const SUB_MAP = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎", a: "ₐ", e: "ₑ", i: "ᵢ", j: "ⱼ", k: "ₖ", m: "ₘ", n: "ₙ", o: "ₒ", p: "ₚ", r: "ᵣ", s: "ₛ", t: "ₜ", x: "ₓ" };
const BB_MAP = { R: "ℝ", C: "ℂ", Z: "ℤ", N: "ℕ", Q: "ℚ", H: "ℍ", E: "𝔼", P: "ℙ" };

function toScript(str, map) {
  const chars = [...str];
  if (chars.every((c) => c in map)) return chars.map((c) => map[c]).join("");
  return null;
}

function normalizePhysicsLatexBase(expr) {
  let s = String(expr || "").trim();
  if (!s) return "";
  s = s.replace(/\\(?:left|right|big|Big|bigg|Bigg)\s*/g, "");
  // Convert known Greek/physics symbol commands first so \hat{\rho} or \vec{\nabla} accents combine cleanly
  s = s.replace(/\\([A-Za-z]+)/g, (m, name) => (name in LATEX_SYM_MAP ? LATEX_SYM_MAP[name] : m));
  // Unwrap physics accents with Unicode combining marks & text/font wrappers in multiple passes
  // so nested forms like e^{-S(\bar{E})/2} or s_{\mathrm{th}} flatten cleanly before sub/sup DOM splitting.
  const ACCENT_MAP = {
    hat: "\u0302",
    widehat: "\u0302",
    bar: "\u0304",
    overline: "\u0304",
    tilde: "\u0303",
    widetilde: "\u0303",
    vec: "\u20D7",
    dot: "\u0307",
    ddot: "\u0308",
  };
  for (let pass = 0; pass < 3; pass++) {
    s = s.replace(/\\(wide(?:hat|tilde)|hat|bar|overline|tilde|vec|ddot|dot)\{([^{}]+)\}/g, (_, cmd, inner) => {
      const t = inner.trim();
      const mark = ACCENT_MAP[cmd] || "";
      return t.length === 1 ? (t + mark) : (t.slice(0, 1) + mark + t.slice(1));
    });
    s = s.replace(/\\(?:mathrm|text|textrm|textbf|textit|operatorname|mathbf|boldsymbol|mathit|mathsf|mathfrak)\{([^{}]+)\}/g, "$1");
    s = s.replace(/\\mathbb\{([A-Z])\}/g, (_, ch) => BB_MAP[ch] || ch);
    s = s.replace(/\\mathcal\{([A-Z])\}/g, "$1");
    s = s.replace(/\\(?:d|t)?frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, a, b) => {
      const ca = a.trim().length <= 3 ? a.trim() : `(${a.trim()})`;
      const cb = b.trim().length <= 3 ? b.trim() : `(${b.trim()})`;
      return `${ca}/${cb}`;
    });
    s = s.replace(/\\binom\{([^{}]+)\}\{([^{}]+)\}/g, (_, a, b) => `C(${a.trim()}, ${b.trim()})`);
    s = s.replace(/\\sqrt\{([^{}]+)\}/g, (_, a) => (a.trim().length <= 2 ? `√${a.trim()}` : `√(${a.trim()})`));
  }
  s = s.replace(/\\(?:qquad\b|quad\b|[ ,;:!])/g, " ");
  s = s.replace(/\\([A-Za-z]+)/g, (m, name) => (name in LATEX_SYM_MAP ? LATEX_SYM_MAP[name] : name));
  // Tighten Dirac bra-ket interior spacing for journal-grade readability
  s = s.replace(/⟨\s+/g, "⟨").replace(/\s+⟩/g, "⟩");
  return s;
}

// A script has one on-screen spelling and one linear spelling for a quotation.
// Keep both on the same run so a DOM offset maps back to the exact text.
function mathRuns(expr) {
  const s = normalizePhysicsLatexBase(expr).replace(/\s+/g, " ").trim();
  const runs = [];
  function regular(part) {
    const text = part.replace(/[{}]/g, "");
    if (text) runs.push({ text, display: text });
  }
  let last = 0;
  for (const m of s.matchAll(/([_^])(?:\{([^{}]+)\}|([0-9a-zA-Z+\-*†′α-ωΑ-Ω]))/g)) {
    regular(s.slice(last, m.index));
    const sup = m[1] === "^";
    const value = (m[2] ?? m[3]).trim();
    if (value) {
      const glyphs = sup && (value === "†" || value === "′") ? value : toScript(value, sup ? SUP_MAP : SUB_MAP);
      const prefix = glyphs ? "" : sup && m[2] ? "^(" : m[1];
      const text = glyphs || prefix + value + (prefix === "^(" ? ")" : "");
      runs.push({ text, display: value.replace(/-/g, "−"), tag: sup ? "sup" : "sub", prefix: prefix.length });
    }
    last = m.index + m[0].length;
  }
  regular(s.slice(last));
  return runs;
}

function formatPhysicsMathText(expr) {
  return mathRuns(expr).map(run => run.text).join("");
}

function appendPhysicsMathDom(container, rawExpr, append = (parent, text) => {
  parent.appendChild(document.createTextNode(text));
}) {
  for (const run of mathRuns(rawExpr)) {
    const parent = run.tag ? document.createElement(run.tag) : container;
    append(parent, run.display, run);
    if (parent !== container) container.appendChild(parent);
  }
}

function parseInlineMarkdownTokens(raw, inBold = false) {
  const cleaned = String(raw || "")
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|file:\/\/|customization:\/\/)[^)]+\)/g, "$1");
  const tokens = [];
  // Supports **bold** (including nested `code` / $math$), `code`, $$display$$, \[display\], \(inline\), $inline$, *em*
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([^\n]+?)\\\)|\$(?!\s)([^$\n]+?)(?<!\s)\$|\*([^*]+)\*)/g;
  let last = 0;
  let m;
  while ((m = re.exec(cleaned)) !== null) {
    // Currency guard for $...$: ignore pure price spans like "$100–$200" while allowing "$1.2 \times 10^{-6}$", "$2\pi$", "$L=16$"
    if (m[7] !== undefined) {
      const inner = m[7];
      const looksLikeCurrencySpan =
        /^\d+(?:[.,]\d+)?(?:\s*(?:[-–—~]|to|or|and|到|至|或|左右|元|美元|刀)[\s\d.,]*)?$/i.test(inner) &&
        !/[\\^_=<>+*/×·±α-ωΑ-Ω]/.test(inner);
      if (looksLikeCurrencySpan) {
        continue;
      }
    }
    if (m.index > last) tokens.push({ type: "text", text: cleaned.slice(last, m.index) });
    if (m[2] !== undefined && !inBold) {
      if (/[`$]|\\[\(\[]/.test(m[2])) {
        for (const sub of parseInlineMarkdownTokens(m[2], true)) {
          tokens.push(sub.type === "text" ? { type: "strong", text: sub.text } : { ...sub, bold: true });
        }
      } else {
        tokens.push({ type: "strong", text: m[2] });
      }
    } else if (m[2] !== undefined) tokens.push({ type: "strong", text: m[2] });
    else if (m[3] !== undefined) tokens.push({ type: "code", text: m[3] });
    else if (m[4] !== undefined) tokens.push({ type: "math", text: formatPhysicsMathText(m[4]), rawExpr: m[4] });
    else if (m[5] !== undefined) tokens.push({ type: "math", text: formatPhysicsMathText(m[5]), rawExpr: m[5] });
    else if (m[6] !== undefined) tokens.push({ type: "math", text: formatPhysicsMathText(m[6]), rawExpr: m[6] });
    else if (m[7] !== undefined) tokens.push({ type: "math", text: formatPhysicsMathText(m[7]), rawExpr: m[7] });
    else if (m[8] !== undefined) tokens.push({ type: "em", text: m[8] });
    last = m.index + m[0].length;
  }
  if (last < cleaned.length) tokens.push({ type: "text", text: cleaned.slice(last) });
  return tokens.length ? tokens : [{ type: "text", text: cleaned }];
}

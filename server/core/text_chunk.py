"""Language-adaptive bilingual sentence splitting and TTS chunking."""

from __future__ import annotations

import re

from .text_lang import _language_counts, _resolve_paragraph_language, detect_speech_language

DEFAULT_MAX_CHARS_ZH = 260
FIRST_CHUNK_MAX_CHARS_ZH = 110
DEFAULT_MAX_CHARS_EN = 660
FIRST_CHUNK_MAX_CHARS_EN = 400

_SENTENCE_STARTERS_AFTER_SINGLE_CAP = frozenset({
    "The", "This", "That", "These", "Those", "In", "On", "At", "By", "For",
    "From", "With", "Without", "We", "It", "They", "He", "She", "Here",
    "There", "Now", "Then", "Next", "First", "Second", "Third", "Finally",
    "However", "Therefore", "Thus", "Moreover", "Furthermore", "Consequently",
    "Meanwhile", "Instead", "Note", "See", "Let", "Consider", "Suppose",
    "Assume", "When", "Where", "While", "Although", "Because", "Since",
    "Even", "Still", "Also", "Both", "Each", "Every", "All", "Some", "Any",
    "No", "Not", "One", "Two", "Three", "Our", "Their", "Its", "As", "To",
    "If", "After", "Before", "During", "Under", "Over", "Between", "Given",
})

_ABBREV_RE = re.compile(
    r"(?:"
    r"\b(?:e\.g|i\.e|et\s+al|al|vs|etc|cf|approx|Sec|Secs|Sect|Fig|Figs|Eq|Eqs|Ref|Refs|"
    r"App|Prop|Thm|Lem|Def|Cor|No|Vol|Dr|Prof|Mr|Mrs|Ms|St|Mt|Jr|Sr|Inc|Ltd|Corp|"
    r"Jan|Feb|Mar|Apr|Aug|Sept|Oct|Nov|Dec|pp|p)\.$"
    r"|\b(?:U\.S|U\.K|E\.U|Ph\.D|M\.S|B\.S|a\.m|p\.m)\.$"
    r")",
    re.I,
)
_SINGLE_CAP_DOT_RE = re.compile(r"\b[A-Z]\.$")
_NEXT_CAP_TOKEN_RE = re.compile(r"[\s\"')\]}]*([A-Z][A-Za-z.]*)")
_INITIAL_RE = re.compile(r"[A-Z]\.")
_PARA_SPLIT_RE = re.compile(r"\n{2,}")

_STRONG_EN_CLAUSE_SPLIT_RE = re.compile(
    r"(?<=;)\s+"
    r"|(?<=—)\s+"
    r"|(?<=,)\s+(?=(?:and|but|or|yet|so|which|while|whereas|although|because|since|unless|until|when|where|however|therefore|thus)\b)"
)
# Safe comma/colon clause splitter that NEVER splits `1,000,000` or `12:30`
_SAFE_CLAUSE_SPLIT_RE = re.compile(r"(?<=[，、：])|(?<!\d)(?<=,)(?!\d)|(?<=,)(?=\s)|(?<=:)(?!\d)")


def _join_pieces(left: str, right: str) -> str:
    """Join two speech pieces preserving ASCII spacing (never gluing `word,next`)."""
    if not left:
        return right
    if not right:
        return left
    last = left[-1]
    first = right[0]
    left_ok = (last.isascii() and (last.isalnum() or last in ",;:.!?)]}\"'")) or (last in "”’—–")
    right_ok = (first.isascii() and (first.isalnum() or first in "([{\"'$")) or (first in "“‘—–")
    return f"{left} {right}" if (left_ok and right_ok) else f"{left}{right}"


def _split_sentences(para: str) -> list[str]:
    """Split a paragraph on Chinese and English sentence boundaries without breaking
    decimals, ellipses, abbreviations, or author initials."""
    sentences: list[str] = []
    buf: list[str] = []
    n = len(para)
    i = 0
    while i < n:
        ch = para[i]
        buf.append(ch)
        followed_by_cjk = i + 1 < n and "\u4e00" <= para[i + 1] <= "\u9fff"
        is_cjk_end = ch in "。！？；"
        is_ascii_end = False
        if ch in "!?;":
            is_ascii_end = (i + 1 == n) or followed_by_cjk or para[i + 1].isspace()
        elif ch == ".":
            if i + 1 < n and para[i + 1] == ".":
                i += 1
                continue
            is_ellipsis_end = i >= 2 and para[i - 1] == "." and para[i - 2] == "."
            next_is_boundary = (i + 1 == n) or followed_by_cjk or para[i + 1].isspace() or para[i + 1] in '"\'”’)]}'
            prev_is_digit = i > 0 and para[i - 1].isdigit()
            next_is_digit = i + 1 < n and para[i + 1].isdigit()
            if is_ellipsis_end:
                rem_after = para[i + 1 :].lstrip(" \t\"')]}”’")
                is_ascii_end = (not rem_after) or (rem_after[0].isupper())
            elif next_is_boundary and not (prev_is_digit and next_is_digit):
                so_far = "".join(buf)
                if not _ABBREV_RE.search(so_far):
                    if _SINGLE_CAP_DOT_RE.search(so_far):
                        m_next = _NEXT_CAP_TOKEN_RE.match(para, i + 1)
                        if m_next:
                            nxt = m_next.group(1)
                            if _INITIAL_RE.fullmatch(nxt) or (nxt.rstrip(".") not in _SENTENCE_STARTERS_AFTER_SINGLE_CAP):
                                is_ascii_end = False
                            else:
                                is_ascii_end = True
                        else:
                            is_ascii_end = True
                    else:
                        is_ascii_end = True
        if is_cjk_end or is_ascii_end:
            while i + 1 < n and para[i + 1] in '”’"\')）】》]':
                i += 1
                buf.append(para[i])
            seg = "".join(buf).strip()
            if seg:
                sentences.append(seg)
            buf = []
        i += 1
    tail = "".join(buf).strip()
    if tail:
        sentences.append(tail)
    return sentences


def _hard_wrap_segment(seg: str, max_chars: int, *, next_limit: int | None = None) -> list[str]:
    """Wrap an oversized segment cleanly at whitespace boundaries when possible."""
    out: list[str] = []
    rem = seg.strip()
    while len(rem) > max_chars:
        cut = rem.rfind(" ", int(max_chars * 0.55), max_chars + 1)
        if cut <= 0:
            cut = max_chars
        out.append(rem[:cut].strip())
        rem = rem[cut:].strip()
        if next_limit is not None:
            max_chars = next_limit
    if rem:
        out.append(rem)
    return out


def _split_long_sentence(sent: str, max_chars: int, *, lang: str) -> list[str]:
    """Split an over-budget sentence along natural prosodic pauses without breaking numbers/times."""
    if len(sent) <= max_chars:
        return [sent]
    if lang == "en":
        parts = [p.strip() for p in _STRONG_EN_CLAUSE_SPLIT_RE.split(sent) if p.strip()]
        if len(parts) > 1 and all(len(p) <= max_chars for p in parts):
            return parts
        refined: list[str] = []
        for p in parts:
            if len(p) <= max_chars:
                refined.append(p)
            else:
                refined.extend(sp.strip() for sp in _SAFE_CLAUSE_SPLIT_RE.split(p) if sp.strip())
        return refined or [sent]
    return [sp.strip() for sp in _SAFE_CLAUSE_SPLIT_RE.split(sent) if sp.strip()]


def _sentence_language(sentence: str, fallback: str) -> str:
    """Keep names, abbreviations and formulas in context, but isolate short dialogue."""
    cjk, latin = _language_counts(sentence)
    if cjk and not latin:
        return "zh"
    if not cjk:
        return "en" if re.search(r"[A-Za-z][a-z]", sentence) else fallback
    return _resolve_paragraph_language(sentence, fallback)


def split_text_chunks(text: str, max_chars: int | None = None) -> list[str]:
    """Split cleaned text into smooth, language-adaptive low-latency chunks."""
    cleaned = (text or "").strip()
    if not cleaned:
        return []

    explicit_cap = int(max_chars) if max_chars is not None and int(max_chars) > 0 else None
    doc_lang = detect_speech_language(cleaned)

    def _budget_for(para_lang: str, chunk_count: int) -> int:
        if explicit_cap is not None:
            return explicit_cap
        if para_lang == "en":
            return FIRST_CHUNK_MAX_CHARS_EN if chunk_count == 0 else DEFAULT_MAX_CHARS_EN
        return FIRST_CHUNK_MAX_CHARS_ZH if chunk_count == 0 else DEFAULT_MAX_CHARS_ZH

    # A short clip can still contain full sentences in two different languages.
    mixed = bool(re.search(r"[\u4e00-\u9fff]", cleaned) and re.search(r"[A-Za-z]", cleaned))
    if not mixed and len(cleaned) <= _budget_for(doc_lang, 0) and "\n\n" not in cleaned:
        return [cleaned]

    chunks: list[str] = []
    blocks = [b.strip() for b in _PARA_SPLIT_RE.split(cleaned) if b.strip()]
    current = ""
    current_lang = ""

    def flush() -> None:
        nonlocal current, current_lang
        if current.strip():
            chunks.append(current.strip())
        current = ""
        current_lang = ""

    for block in blocks:
        block_lang = _resolve_paragraph_language(block, doc_lang)
        sub_lines = [ln.strip() for ln in block.split("\n") if ln.strip()]
        for ln in sub_lines:
            for sent_idx, sent in enumerate(_split_sentences(ln)):
                lang = _sentence_language(sent, current_lang or block_lang) if mixed else block_lang
                if current and current_lang != lang:
                    flush()
                budget = _budget_for(lang, len(chunks))
                sep = "\n" if (sent_idx == 0 and current) else ""
                if len(sent) > budget:
                    subparts = _split_long_sentence(sent, budget, lang=lang)
                    for sp_idx, sp in enumerate(subparts):
                        cur_budget = _budget_for(lang, len(chunks))
                        if len(sp) > cur_budget:
                            flush()
                            # Only the first chunk gets the shorter Chinese startup budget.
                            initial = _budget_for(lang, len(chunks))
                            later = _budget_for(lang, len(chunks) + 1) if lang == "zh" else initial
                            chunks.extend(_hard_wrap_segment(sp, initial, next_limit=later))
                        else:
                            cand = f"{current}\n{sp}" if (sep and sp_idx == 0) else _join_pieces(current, sp)
                            if len(cand) <= cur_budget:
                                current = cand
                                current_lang = lang
                            else:
                                flush()
                                current = sp
                                current_lang = lang
                else:
                    cand = f"{current}\n{sent}" if sep else _join_pieces(current, sent)
                    if len(cand) <= budget:
                        current = cand
                        current_lang = lang
                    else:
                        flush()
                        current = sent
                        current_lang = lang

        min_hold = 90 if current_lang == "en" else 42
        if len(current) > min_hold:
            flush()

    flush()
    return [c for c in chunks if c]

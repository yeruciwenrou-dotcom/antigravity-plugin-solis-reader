"""Language detection and reading-unit metrics for bilingual speech synthesis."""

from __future__ import annotations

import re

_CJK_DETECT_RE = re.compile(r"[\u4e00-\u9fff]")
_LATIN_DETECT_RE = re.compile(r"[A-Za-z]")
_CJK_NAME_RE = re.compile(r"\([\u4e00-\u9fff]{1,3}\)|（[\u4e00-\u9fff]{1,3}）")
_LATEX_CMD_STRIP_RE = re.compile(r"\\[A-Za-z]+")
_ASCII_WORD_RE = re.compile(r"[A-Za-zÀ-ÖØ-öø-ÿ0-9]+(?:['’][A-Za-zÀ-ÖØ-öø-ÿ]+)*")


def _language_counts(text: str) -> tuple[int, int]:
    """Return (cjk_count, prose_latin_count) with LaTeX macro names excluded."""
    stripped = _LATEX_CMD_STRIP_RE.sub(" ", text or "")
    # An English byline can include the same name in Chinese in parentheses.
    if ("(" in stripped or "（" in stripped) and re.search(r"[A-Za-z]{2,}\s+[A-Za-z]{2,}", stripped):
        stripped = _CJK_NAME_RE.sub(" ", stripped)
    cjk_count = len(_CJK_DETECT_RE.findall(stripped))
    latin_count = len(_LATIN_DETECT_RE.findall(stripped))
    return cjk_count, latin_count


def detect_speech_language(text: str) -> str:
    """Return 'en' for English-dominant text, 'zh' for Chinese-dominant text.

    Uses a 3.5x information-density weight per CJK character so that:
    - An English paper mentioning a 3-char Chinese name stays `'en'`.
    - A Chinese technical sentence heavy with English acronyms stays `'zh'`.
    - LaTeX command names (`\\partial`, `\\hbar`) do not bias Chinese math into `'en'`.
    """
    s = (text or "").strip()
    if not s:
        return "zh"
    cjk_count, latin_count = _language_counts(s)
    if cjk_count == 0:
        return "en" if latin_count > 0 else "zh"
    if latin_count == 0:
        return "zh"
    weighted_cjk = cjk_count * 3.5
    return "zh" if (weighted_cjk / (weighted_cjk + latin_count)) >= 0.30 else "en"


def is_cjk_dominant(text: str) -> bool:
    """Convenience boolean aligned with `detect_speech_language`."""
    return detect_speech_language(text) == "zh"


def count_speech_units(text: str) -> dict[str, int | str | float]:
    """Return language-aware reading metrics (`lang`, `cjkChars`, `latinWords`, `estSeconds`)."""
    s = (text or "").strip()
    lang = detect_speech_language(s)
    cjk_chars = len(_CJK_DETECT_RE.findall(s))
    latin_words = len(_ASCII_WORD_RE.findall(_CJK_DETECT_RE.sub(" ", s)))
    # Natural speech pacing: ~4.3 CJK chars/sec (~260/min) + ~2.65 English words/sec (~160 wpm)
    est_seconds = (cjk_chars / 4.3) + (latin_words / 2.65)
    return {
        "lang": lang,
        "cjkChars": cjk_chars,
        "latinWords": latin_words,
        "wordCount": cjk_chars + latin_words,
        "estSeconds": round(est_seconds, 1),
    }


def _resolve_paragraph_language(para: str, doc_lang: str) -> str:
    """Allow bilingual mixed documents to switch cleanly per prose paragraph while
    letting short formulas / display equations inherit the surrounding document language."""
    cjk_count, latin_count = _language_counts(para)
    if doc_lang == "en":
        if cjk_count >= 4 and (cjk_count * 3.5) / max(1.0, cjk_count * 3.5 + latin_count) >= 0.35:
            return "zh"
        return "en"
    if latin_count >= 24 and cjk_count <= 2 and (cjk_count * 3.5) / max(1.0, cjk_count * 3.5 + latin_count) < 0.15:
        return "en"
    return "zh"

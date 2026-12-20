"""Markdown, theoretical-physics LaTeX, and bilingual sentence chunking for natural TTS.

Modular façade preserving all public exports while delegating language detection
(`text_lang.py`), LaTeX/Unicode math normalization (`text_math.py`), and sentence
chunking (`text_chunk.py`) to dedicated, precompiled modules.
"""

from __future__ import annotations

from urllib.parse import urlsplit

import html
import re

from .text_chunk import (  # noqa: F401
    DEFAULT_MAX_CHARS_EN,
    DEFAULT_MAX_CHARS_ZH,
    FIRST_CHUNK_MAX_CHARS_EN,
    _join_pieces,
    _split_long_sentence,
    _split_sentences,
    split_text_chunks,
)
from .text_lang import (  # noqa: F401
    _language_counts,
    _resolve_paragraph_language,
    count_speech_units,
    detect_speech_language,
    is_cjk_dominant,
)
from .text_math import (  # noqa: F401
    _MATH_ENV_RE,
    _clean_latex_math,
    _clean_math_expr,
    replace_unicode_math,
)

CLEAN_VERSION = "v3"

_SIGNED_NUMBER = re.compile(r"(?:^|(?<=[\s(\[=<>:,;，。；：、（“「\u3400-\u9fff]))[-−](?=\d)")


def speak_signed_numbers(text: str, *, chinese: bool) -> str:
    """Keep signs audible without treating ranges, dates or product names as negatives."""
    return _SIGNED_NUMBER.sub("负" if chinese else "minus ", text)



# English prose normalization patterns (precompiled)
_LONG_UNIX_PATH_RE = re.compile(
    r"(?:(?<=^)|(?<=[\s(\"'`]))(?:~|/)?(?:[A-Za-z0-9._-]+/){2,}([A-Za-z0-9._-]+/?)(?=$|[\s.,;:!?)\"'`])"
)
_LONG_WIN_PATH_RE = re.compile(r"\b[A-Za-z]:\\(?:[^\\\s]+\\)+([^\\\s.,;:!?)\"'`]+)")
_UUID_RE = re.compile(r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b")
_COMMIT_HASH_RE = re.compile(r"\bcommit\s+(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{16,64}\b", re.I)
_LONG_HEX_HASH_RE = re.compile(r"\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{16,64}\b")
_EXPLICIT_REF_RE = re.compile(r"\bRefs?\.\s*\[\s*(\d+(?:\s*[-–,]\s*\d+)*)\s*\]")
_REF_RANGE_RE = re.compile(r"\s*[-–]\s*")
_EQS_PAREN_RE = re.compile(r"\bEqs\.\s*\(([^()]{1,16})\)")
_EQ_PAREN_RE = re.compile(r"\bEq\.\s*\(([^()]{1,16})\)")
_FLOATING_CITE_RE = re.compile(r"(?<=\s)\[\s*\d+(?:\s*[-–,]\s*\d+)*\s*\](?=\s|[.,;:!?)]|$)")

_EN_RATE_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"((?:\$?\d+(?:,\d{3})*(?:\.\d+)?|[KMGT]?B))\s*/\s*(?:month|mo)\b", re.I), r"\1 per month"),
    (re.compile(r"((?:\$?\d+(?:,\d{3})*(?:\.\d+)?|[KMGT]?B))\s*/\s*(?:year|yr)\b", re.I), r"\1 per year"),
    (re.compile(r"((?:\$?\d+(?:,\d{3})*(?:\.\d+)?|[KMGT]?B))\s*/\s*(?:week|wk)\b", re.I), r"\1 per week"),
    (re.compile(r"((?:\$?\d+(?:,\d{3})*(?:\.\d+)?|[KMGT]?B))\s*/\s*day\b", re.I), r"\1 per day"),
    (re.compile(r"((?:\$?\d+(?:,\d{3})*(?:\.\d+)?|[KMGT]?B))\s*/\s*(?:hour|hr)\b", re.I), r"\1 per hour"),
    (re.compile(r"((?:\$?\d+(?:,\d{3})*(?:\.\d+)?|[KMGT]?B))\s*/\s*(?:sec|s)\b"), r"\1 per second"),
    (re.compile(r"((?:\$?\d+(?:,\d{3})*(?:\.\d+)?|[KMGT]?B))\s*/\s*min\b", re.I), r"\1 per minute"),
]

_DOUBLE_DASH_SEP_RE = re.compile(r"\s--\s")
_CLI_FLAG_RE = re.compile(r"(?<=\s)--([A-Za-z][A-Za-z0-9-]*)")
_ASCII_OP_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\s*(?:<=>|<->)\s*"), " if and only if "),
    (re.compile(r"\s*=>\s*"), " implies "),
    (re.compile(r"\s*->\s*"), " to "),
    (re.compile(r"\s*!=\s*"), " not equal to "),
    (re.compile(r"\s*>=\s*"), " greater than or equal to "),
    (re.compile(r"\s*<=\s*"), " less than or equal to "),
    (re.compile(r"(?<!\w)~(?=\s*\$?\d)"), "approximately "),
]
_EN_RANGE_DASH_RE = re.compile(r"(?<=\d)\s*–\s*(?=\d)")
_EM_DASH_TIGHT_RE = re.compile(r"(?<!\s)—(?!\s)")
_EM_DASH_LEFT_RE = re.compile(r"(?<!\s)—(?=\s)")
_EM_DASH_RIGHT_RE = re.compile(r"(?<=\s)—(?!\s)")
_SNAKE_CASE_RE = re.compile(r"(?<=[A-Za-z0-9])_(?=[A-Za-z0-9])")
_SPACE_BEFORE_PUNCT_RE = re.compile(r"[ \t]+([.,;:!?])")
_MULTI_COMMA_RE = re.compile(r",{2,}")

_EN_PROSE_ABBREV_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bEqs\.\s*"), "Equations "),
    (re.compile(r"\bEq\.\s*"), "Equation "),
    (re.compile(r"\bFigs\.\s*"), "Figures "),
    (re.compile(r"\bFig\.\s*"), "Figure "),
    (re.compile(r"\bSecs\.\s*"), "Sections "),
    (re.compile(r"\b(?:Sec|Sect)\.\s*"), "Section "),
    (re.compile(r"\bApp\.\s*(?=(?:[A-Z]|\d+)\b)"), "Appendix "),
    (re.compile(r"\bRefs\.\s*"), "References "),
    (re.compile(r"\bRef\.\s*"), "Reference "),
    (re.compile(r"\bThm\.\s*(?=\d|[A-Z])"), "Theorem "),
    (re.compile(r"\bProp\.\s*(?=\d|[A-Z])"), "Proposition "),
    (re.compile(r"\bLem\.\s*(?=\d|[A-Z])"), "Lemma "),
    (re.compile(r"\bDef\.\s*(?=\d|[A-Z])"), "Definition "),
    (re.compile(r"\bCor\.\s*(?=\d|[A-Z])"), "Corollary "),
    (re.compile(r"\bw\.r\.t\.", re.I), "with respect to"),
    (re.compile(r"\bi\.e\.,?", re.I), "that is,"),
    (re.compile(r"\be\.g\.,?", re.I), "for example,"),
    (re.compile(r"\bcf\.\s*", re.I), "compare "),
    (re.compile(r"\biff\b"), "if and only if"),
]

_EN_UNIT_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(\d{3,5})\s*×\s*(\d{3,5})\b"), r"\1 by \2"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*×\s*"), r"\1 times "),
    (re.compile(r"(?<!0)\b([1-9]\d*(?:\.\d+)?|\d+\.\d+)x(?=\s|[.,;:!?)]|$)"), r"\1 times"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*ms\b"), r"\1 milliseconds"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*(?:μs|µs|us)\b"), r"\1 microseconds"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*ns\b"), r"\1 nanoseconds"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*kHz\b"), r"\1 kilohertz"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*MHz\b"), r"\1 megahertz"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*GHz\b"), r"\1 gigahertz"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*Hz\b"), r"\1 hertz"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*dBFS\b"), r"\1 dB full scale"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*°C\b"), r"\1 degrees Celsius"),
    (re.compile(r"(\d+(?:\.\d+)?)\s*°F\b"), r"\1 degrees Fahrenheit"),
]

# Precompiled Markdown / XML / whitespace cleanup regexes
_SYS_TAG_RE = re.compile(
    r"<(?:SYSTEM_MESSAGE|ADDITIONAL_METADATA|USER_SETTINGS_CHANGE)>[\s\S]*?</(?:SYSTEM_MESSAGE|ADDITIONAL_METADATA|USER_SETTINGS_CHANGE)>"
)
_USER_REQ_TAG_RE = re.compile(r"</?USER_REQUEST>")
_PLUGIN_CARD_RE = re.compile(r"<plugin-card[^>]*>.*?</plugin-card>")
_HTML_COMMENT_RE = re.compile(r"<!--[\s\S]*?-->")
_BR_TAG_RE = re.compile(r"<br\s*/?>", re.I)
_INLINE_HTML_TAG_RE = re.compile(r"</?(?:kbd|code|b|i|em|strong|sup|sub|span|div|p|a|mark|small)[^>]*>", re.I)
_FENCED_CODE_RE = re.compile(r"```[\s\S]*?```")
_FENCED_HEADER_RE = re.compile(r"```[a-zA-Z0-9_+-]*\n?")
_MD_IMG_RE = re.compile(r"!\[([^\]]*)\]\([^)]+\)")
_MD_PROTO_LINK_RE = re.compile(r"\[([^\]]+)\]\((?:https?://|file://|customization://|conversation://)[^)]+\)")
_MD_ANY_LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_BARE_URL_RE = re.compile(r"(?:https?|file)://[^\s)\]>\"']+")
_TABLE_SEP_RE = re.compile(r"^\|?[\s:\-]+\|[\s:\-|]*$")
_HR_RE = re.compile(r"^[-*_]{3,}\s*$")
_HEADING_RE = re.compile(r"^\s{0,3}#{1,6}\s+")
_BULLET_DETECT_RE = re.compile(r"^\s*(?:[-*+]|\d+\.)\s+")
_BLOCKQUOTE_RE = re.compile(r"^\s*>\s*(?:\[![A-Z]+\]\s*)?")
_BULLET_STRIP_RE = re.compile(r"^\s*[-*+]\s+")
_INLINE_CODE_RE = re.compile(r"`([^`]+)`")
_BOLD_STAR_RE = re.compile(r"\*\*([^*]+)\*\*")
_BOLD_UNDER_RE = re.compile(r"__([^_]+)__")
_ITALIC_STAR_RE = re.compile(r"(?<!\*)\*([^*\n]+)\*(?!\*)")
_ITALIC_UNDER_RE = re.compile(r"(?<![A-Za-z0-9_\\])_([^_\n${}\\]+?)_(?![A-Za-z0-9_{])")
_STRIKE_RE = re.compile(r"~~([^~]+)~~")
_PARA_BREAK_RE = re.compile(r"\n{2,}")
_MULTI_SPACE_RE = re.compile(r"[ \t]{2,}")
_CJK_PUNCT_SP_RE = re.compile(r" *([，。！？；：、]) *")
_TRAIL_SP_NL_RE = re.compile(r"[ \t]+\n")
_LEAD_SP_NL_RE = re.compile(r"\n[ \t]+")
_MULTI_NL_RE = re.compile(r"\n{3,}")
_EMPTY_PAREN_RE = re.compile(r"（\s*）|\(\s*\)")


def _clean_english_prose(s: str) -> str:
    """Apply English-native speech polish: paths, hashes, operators, citations, units, abbreviations."""
    if "/" in s:
        s = _LONG_UNIX_PATH_RE.sub(lambda m: m.group(1).rstrip("/"), s)
    if "\\" in s:
        s = _LONG_WIN_PATH_RE.sub(r"\1", s)

    s = _UUID_RE.sub("ID", s)
    s = _COMMIT_HASH_RE.sub("that commit", s)
    s = _LONG_HEX_HASH_RE.sub("hash", s)

    if "[" in s:
        s = _EXPLICIT_REF_RE.sub(
            lambda m: (
                ("References " if ("-" in m.group(1) or "–" in m.group(1) or "," in m.group(1) or m.group(0).startswith("Refs")) else "Reference ")
                + _REF_RANGE_RE.sub(" to ", m.group(1))
            ),
            s,
        )
        s = re.sub(r"\b(See|see|Compare|compare|in|In)\s+\[(\d+)\]", r"\1 Reference \2", s)
        s = _FLOATING_CITE_RE.sub("", s)

    if "Eq" in s:
        s = _EQS_PAREN_RE.sub(r"Equations \1", s)
        s = _EQ_PAREN_RE.sub(r"Equation \1", s)

    if "/" in s:
        for pat, rep in _EN_RATE_RULES:
            s = pat.sub(rep, s)

    if "--" in s:
        s = _DOUBLE_DASH_SEP_RE.sub(" — ", s)
        s = _CLI_FLAG_RE.sub(lambda m: m.group(1).replace("-", " "), s)

    for pat, rep in _ASCII_OP_RULES:
        s = pat.sub(rep, s)

    if "<" in s or ">" in s:
        s = re.sub(r"(?<=[a-zA-Z0-9])\s*([<>])\s*(?=[+-]?\d)",
                   lambda m: " less than " if m[1] == "<" else " greater than ", s)

    if "–" in s:
        s = _EN_RANGE_DASH_RE.sub(" to ", s)
    if "—" in s:
        s = _EM_DASH_TIGHT_RE.sub(" — ", s)
        s = _EM_DASH_LEFT_RE.sub(" —", s)
        s = _EM_DASH_RIGHT_RE.sub("— ", s)

    if "_" in s:
        s = _SNAKE_CASE_RE.sub(" ", s)

    for pat, rep in _EN_PROSE_ABBREV_RULES:
        s = pat.sub(rep, s)
    for pat, rep in _EN_UNIT_RULES:
        s = pat.sub(rep, s)
    s = re.sub(r"(?<![\d.])1 ((?:milli|micro|nano)second)s\b", r"1 \1", s)

    s = _SPACE_BEFORE_PUNCT_RE.sub(r"\1", s)
    s = _MULTI_COMMA_RE.sub(",", s)
    return s


def _clean_paragraph_content(para: str, *, lang: str) -> str:
    """Clean a single paragraph with math, unicode symbols, and language-specific rules."""
    s = _clean_latex_math(para, lang=lang)
    if lang == "en":
        s = _clean_english_prose(s)
        s = replace_unicode_math(s, lang="en")
        s = _SPACE_BEFORE_PUNCT_RE.sub(r"\1", s)
    else:
        s = replace_unicode_math(s, lang="zh")
    return s


def _ensure_en_pause(line: str) -> str:
    """Add a gentle terminal period on unpunctuated English headings/bullets for natural TTS cadence."""
    t = line.strip()
    if not t:
        return t
    if t[-1] in ".!?:;。！？；：…\"'”’":
        return t
    if t[-1] in ")]" and len(t) >= 2 and t[-2] in ".!?":
        return t
    return t + "."


def clean_text_for_speech(
    text: str, *, clean_markdown: bool = True, skip_code_blocks: bool = True, lang: str = ""
) -> str:
    if not text:
        return ""
    s = text.replace("\r\n", "\n").replace("\r", "\n")

    if "<" in s:
        s = _SYS_TAG_RE.sub("", s)
        s = _USER_REQ_TAG_RE.sub("", s)
        s = _PLUGIN_CARD_RE.sub("", s)
        s = _HTML_COMMENT_RE.sub("", s)

    if not clean_markdown:
        return _MULTI_NL_RE.sub("\n\n", s).strip()

    if "<" in s:
        s = _BR_TAG_RE.sub("\n", s)
        s = _INLINE_HTML_TAG_RE.sub("", s)
    if "&" in s or "\u00a0" in s:
        s = html.unescape(s).replace("\u00a0", " ")

    forced_lang = lang if lang in ("zh", "en") else ""
    doc_lang = forced_lang or detect_speech_language(s)
    # Match a tilde fence only at line starts. Keep ordinary approximation symbols.
    s = re.sub(r"(?m)^([ \t]*)~{3,}", r"\1" + chr(96) * 3, s)
    s = re.sub(r"~~[^~\n]+~~", "", s)

    if "```" in s:
        if skip_code_blocks:
            placeholder = "\n\n(code block skipped)\n\n" if doc_lang == "en" else "\n\n（此处略过一段代码）\n\n"
            s = _FENCED_CODE_RE.sub(placeholder, s)
        else:
            s = _FENCED_HEADER_RE.sub("", s).replace("```", "")

    if "](" in s:
        s = _MD_IMG_RE.sub(r"\1", s)
        s = _MD_PROTO_LINK_RE.sub(r"\1", s)
        s = _MD_ANY_LINK_RE.sub(r"\1", s)
    if "://" in s:
        def spoken_link(match: re.Match[str]) -> str:
            original = match.group(0)
            link = original.rstrip(".,!?;:。；，！？")
            try:
                host = urlsplit(link).hostname or ""
            except ValueError:
                host = ""
            # Do not narrate access tokens, file paths, or query strings.
            return (host or ("link" if doc_lang == "en" else "链接")) + original[len(link):]

        s = _BARE_URL_RE.sub(spoken_link, s)

    lines_out: list[str] = []
    for line in s.split("\n"):
        stripped = line.strip()
        if not stripped:
            lines_out.append("")
            continue
        if "|" in stripped and _TABLE_SEP_RE.match(stripped):
            continue
        if stripped.startswith("|") and stripped.endswith("|") and stripped.count("|") >= 2:
            cells = [c.strip() for c in stripped.strip("|").split("|") if c.strip()]
            if cells:
                line_lang = forced_lang or _resolve_paragraph_language(" ".join(cells), doc_lang)
                if line_lang == "en":
                    lines_out.append(f"{cells[0]}: {cells[1]}." if len(cells) == 2 else "; ".join(cells) + ".")
                else:
                    lines_out.append("，".join(cells) + "。")
            continue
        if _HR_RE.match(stripped):
            continue

        is_heading = bool(_HEADING_RE.match(line))
        is_bullet = bool(_BULLET_DETECT_RE.match(line))
        if is_heading:
            line = _HEADING_RE.sub("", line)
        line = _BLOCKQUOTE_RE.sub("", line)
        line = _BULLET_STRIP_RE.sub("", line)

        line_lang = forced_lang or _resolve_paragraph_language(line, doc_lang)
        if line_lang == "en" and (is_heading or (is_bullet and len(line.split()) >= 2)):
            line = _ensure_en_pause(line)
        if is_heading:
            lines_out.append("")
            lines_out.append(line)
            lines_out.append("")
        else:
            lines_out.append(line)
    s = "\n".join(lines_out)

    if "`" in s:
        s = _INLINE_CODE_RE.sub(r"\1", s)
    if "*" in s:
        s = _BOLD_STAR_RE.sub(r"\1", s)
        s = _ITALIC_STAR_RE.sub(r"\1", s)
    if "_" in s:
        s = _BOLD_UNDER_RE.sub(r"\1", s)
        s = _ITALIC_UNDER_RE.sub(r"\1", s)
    if "~~" in s:
        s = _STRIKE_RE.sub(r"\1", s)

    raw_paras = _PARA_BREAK_RE.split(s)
    cleaned_paras: list[str] = []
    for para in raw_paras:
        p = para.strip()
        if not p:
            continue
        p_lang = forced_lang or _resolve_paragraph_language(p, doc_lang)
        if "\n" in p and not _MATH_ENV_RE.search(p) and "$$" not in p:
            sub_lines = [
                _clean_paragraph_content(ln, lang=(forced_lang or _resolve_paragraph_language(ln, p_lang)))
                for ln in p.split("\n")
                if ln.strip()
            ]
            cleaned_paras.append("\n".join(sub_lines))
        else:
            cleaned_paras.append(_clean_paragraph_content(p, lang=p_lang))
    s = "\n\n".join(cleaned_paras)

    s = _MULTI_SPACE_RE.sub(" ", s)
    s = _CJK_PUNCT_SP_RE.sub(r"\1", s)
    s = _TRAIL_SP_NL_RE.sub("\n", s)
    s = _LEAD_SP_NL_RE.sub("\n", s)
    s = _MULTI_NL_RE.sub("\n\n", s)
    s = _EMPTY_PAREN_RE.sub("", s)
    return s.strip()

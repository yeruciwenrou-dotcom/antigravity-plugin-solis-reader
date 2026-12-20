"""Currency-safe, scope-isolated LaTeX and Unicode math speech normalizer.

Compiles all ~90 LaTeX command tables into single-pass alternation regexes so
math-heavy theoretical physics replies clean in microseconds without repeated regex scans.
"""

from __future__ import annotations

import re

_DOLLAR_SENTINEL = "__SOLIS_CURR_DOLLAR__"

_LATEX_WORD_REPLACEMENTS: list[tuple[str, str]] = [
    (r"\\approx(?![A-Za-z])", "约等于"),
    (r"\\simeq(?![A-Za-z])|\\cong(?![A-Za-z])", "约等于"),
    (r"\\times(?![A-Za-z])", "乘以"),
    (r"\\div(?![A-Za-z])", "除以"),
    (r"\\pm(?![A-Za-z])", "正负"),
    (r"\\mp(?![A-Za-z])", "负正"),
    (r"\\le(?![A-Za-z])|\\leq(?![A-Za-z])|\\leqslant(?![A-Za-z])", "小于等于"),
    (r"\\ge(?![A-Za-z])|\\geq(?![A-Za-z])|\\geqslant(?![A-Za-z])", "大于等于"),
    (r"\\neq(?![A-Za-z])|\\ne(?![A-Za-z])", "不等于"),
    (r"\\equiv(?![A-Za-z])", "恒等于"),
    (r"\\propto(?![A-Za-z])", "正比于"),
    (r"\\sim(?![A-Za-z])", "约等于"),
    (r"\\ll(?![A-Za-z])", "远小于"),
    (r"\\gg(?![A-Za-z])", "远大于"),
    (r"\\leftrightarrow(?![A-Za-z])|\\iff(?![A-Za-z])|\\Longleftrightarrow(?![A-Za-z])", "等价于"),
    (r"\\Rightarrow(?![A-Za-z])|\\implies(?![A-Za-z])|\\Longrightarrow(?![A-Za-z])", "推出"),
    (r"\\rightarrow(?![A-Za-z])|\\to(?![A-Za-z])|\\mapsto(?![A-Za-z])|\\longrightarrow(?![A-Za-z])", "到"),
    (r"\\leftarrow(?![A-Za-z])", "来自"),
    (r"\\infty(?![A-Za-z])", "无穷大"),
    (r"\\cdot(?![A-Za-z])|\\cdots(?![A-Za-z])", "点乘"),
    (r"\\dots(?![A-Za-z])|\\ldots(?![A-Za-z])", "等等"),
    (r"\\otimes(?![A-Za-z])", "张量积"),
    (r"\\oplus(?![A-Za-z])", "直和"),
    (r"\\dagger(?![A-Za-z])", "厄米共轭"),
    (r"\\top(?![A-Za-z])", "转置"),
    (r"\\perp(?![A-Za-z])", "正交于"),
    (r"\\parallel(?![A-Za-z])", "平行于"),
    (r"\\notin(?![A-Za-z])", "不属于"),
    (r"\\in(?![A-Za-z])", "属于"),
    (r"\\subseteq(?![A-Za-z])|\\subset(?![A-Za-z])", "包含于"),
    (r"\\supseteq(?![A-Za-z])|\\supset(?![A-Za-z])", "包含"),
    (r"\\cup(?![A-Za-z])", "并"),
    (r"\\cap(?![A-Za-z])", "交"),
    (r"\\emptyset(?![A-Za-z])|\\varnothing(?![A-Za-z])", "空集"),
    (r"\\forall(?![A-Za-z])", "对任意"),
    (r"\\exists(?![A-Za-z])", "存在"),
    (r"\\neg(?![A-Za-z])|\\lnot(?![A-Za-z])", "非"),
    (r"\\wedge(?![A-Za-z])|\\land(?![A-Za-z])", "且"),
    (r"\\vee(?![A-Za-z])|\\lor(?![A-Za-z])", "或"),
    (r"\\sum(?![A-Za-z])", "求和"),
    (r"\\prod(?![A-Za-z])", "连乘"),
    (r"\\oint(?![A-Za-z])", "环路积分"),
    (r"\\int(?![A-Za-z])", "积分"),
    (r"\\partial(?![A-Za-z])", "偏"),
    (r"\\nabla(?![A-Za-z])", "梯度"),
    (r"\\hbar(?![A-Za-z])", "约化普朗克常数"),
    (r"\\ell(?![A-Za-z])", "l"),
    (r"\\Vert(?![A-Za-z])|\\\|", "双竖线"),
    (r"\\mid(?![A-Za-z])", "给定"),
    (r"\\Tr(?![A-Za-z])", "迹"),
    (r"\\det(?![A-Za-z])", "行列式"),
    (r"\\exp(?![A-Za-z])", "指数"),
    (r"\\ln(?![A-Za-z])", "自然对数"),
    (r"\\log(?![A-Za-z])", "对数"),
    (r"\\circ(?![A-Za-z])", "复合"),
    (r"\\langle(?![A-Za-z])", ""),
    (r"\\rangle(?![A-Za-z])", ""),
    (r"\\left(?![A-Za-z])|\\right(?![A-Za-z])|\\big(?![A-Za-z])|\\Big(?![A-Za-z])|\\bigg(?![A-Za-z])|\\Bigg(?![A-Za-z])", ""),
    (r"\\quad(?![A-Za-z])|\\qquad(?![A-Za-z])|\\,|\\;|\\:|\\!", " "),
    (r"\\alpha(?![A-Za-z])", "阿尔法"),
    (r"\\beta(?![A-Za-z])", "贝塔"),
    (r"\\gamma(?![A-Za-z])|\\Gamma(?![A-Za-z])", "伽马"),
    (r"\\delta(?![A-Za-z])|\\Delta(?![A-Za-z])", "德尔塔"),
    (r"\\epsilon(?![A-Za-z])|\\varepsilon(?![A-Za-z])", "艾普西隆"),
    (r"\\zeta(?![A-Za-z])", "泽塔"),
    (r"\\eta(?![A-Za-z])", "伊塔"),
    (r"\\theta(?![A-Za-z])|\\vartheta(?![A-Za-z])|\\Theta(?![A-Za-z])", "西塔"),
    (r"\\iota(?![A-Za-z])", "约塔"),
    (r"\\kappa(?![A-Za-z])", "卡帕"),
    (r"\\lambda(?![A-Za-z])|\\Lambda(?![A-Za-z])", "拉姆达"),
    (r"\\mu(?![A-Za-z])", "缪"),
    (r"\\nu(?![A-Za-z])", "纽"),
    (r"\\xi(?![A-Za-z])|\\Xi(?![A-Za-z])", "克西"),
    (r"\\pi(?![A-Za-z])|\\Pi(?![A-Za-z])", "派"),
    (r"\\rho(?![A-Za-z])|\\varrho(?![A-Za-z])", "柔"),
    (r"\\sigma(?![A-Za-z])|\\Sigma(?![A-Za-z])", "西格玛"),
    (r"\\tau(?![A-Za-z])", "陶"),
    (r"\\phi(?![A-Za-z])|\\varphi(?![A-Za-z])|\\Phi(?![A-Za-z])", "斐"),
    (r"\\chi(?![A-Za-z])", "卡伊"),
    (r"\\psi(?![A-Za-z])|\\Psi(?![A-Za-z])", "普赛"),
    (r"\\omega(?![A-Za-z])|\\Omega(?![A-Za-z])", "欧米伽"),
]

_LATEX_WORD_REPLACEMENTS_EN: list[tuple[str, str]] = [
    (r"\\approx(?![A-Za-z])", "is approximately"),
    (r"\\simeq(?![A-Za-z])|\\cong(?![A-Za-z])", "is approximately equal to"),
    (r"\\times(?![A-Za-z])", "times"),
    (r"\\div(?![A-Za-z])", "divided by"),
    (r"\\pm(?![A-Za-z])", "plus or minus"),
    (r"\\mp(?![A-Za-z])", "minus or plus"),
    (r"\\le(?![A-Za-z])|\\leq(?![A-Za-z])|\\leqslant(?![A-Za-z])", "less than or equal to"),
    (r"\\ge(?![A-Za-z])|\\geq(?![A-Za-z])|\\geqslant(?![A-Za-z])", "greater than or equal to"),
    (r"\\neq(?![A-Za-z])|\\ne(?![A-Za-z])", "not equal to"),
    (r"\\equiv(?![A-Za-z])", "identically equal to"),
    (r"\\propto(?![A-Za-z])", "proportional to"),
    (r"\\sim(?![A-Za-z])", "scales as"),
    (r"\\ll(?![A-Za-z])", "much less than"),
    (r"\\gg(?![A-Za-z])", "much greater than"),
    (r"\\leftrightarrow(?![A-Za-z])|\\iff(?![A-Za-z])|\\Longleftrightarrow(?![A-Za-z])", "if and only if"),
    (r"\\Rightarrow(?![A-Za-z])|\\implies(?![A-Za-z])|\\Longrightarrow(?![A-Za-z])", "implies"),
    (r"\\rightarrow(?![A-Za-z])|\\to(?![A-Za-z])|\\mapsto(?![A-Za-z])|\\longrightarrow(?![A-Za-z])", "to"),
    (r"\\leftarrow(?![A-Za-z])", "from"),
    (r"\\infty(?![A-Za-z])", "infinity"),
    (r"\\cdot(?![A-Za-z])|\\cdots(?![A-Za-z])", "dot"),
    (r"\\dots(?![A-Za-z])|\\ldots(?![A-Za-z])", "and so on"),
    (r"\\otimes(?![A-Za-z])", "tensor product"),
    (r"\\oplus(?![A-Za-z])", "direct sum"),
    (r"\\dagger(?![A-Za-z])", "dagger"),
    (r"\\top(?![A-Za-z])", "transpose"),
    (r"\\star(?![A-Za-z])", "star"),
    (r"\\circ(?![A-Za-z])", "composed with"),
    (r"\\setminus(?![A-Za-z])", "set minus"),
    (r"\\perp(?![A-Za-z])", "perpendicular to"),
    (r"\\parallel(?![A-Za-z])", "parallel to"),
    (r"\\notin(?![A-Za-z])", "not in"),
    (r"\\in(?![A-Za-z])", "in"),
    (r"\\subseteq(?![A-Za-z])|\\subset(?![A-Za-z])", "subset of"),
    (r"\\supseteq(?![A-Za-z])|\\supset(?![A-Za-z])", "superset of"),
    (r"\\cup(?![A-Za-z])", "union"),
    (r"\\cap(?![A-Za-z])", "intersection"),
    (r"\\emptyset(?![A-Za-z])|\\varnothing(?![A-Za-z])", "empty set"),
    (r"\\forall(?![A-Za-z])", "for all"),
    (r"\\exists(?![A-Za-z])", "there exists"),
    (r"\\neg(?![A-Za-z])|\\lnot(?![A-Za-z])", "not"),
    (r"\\wedge(?![A-Za-z])|\\land(?![A-Za-z])", "and"),
    (r"\\vee(?![A-Za-z])|\\lor(?![A-Za-z])", "or"),
    (r"\\sum(?![A-Za-z])", "sum over"),
    (r"\\prod(?![A-Za-z])", "product over"),
    (r"\\oint(?![A-Za-z])", "contour integral"),
    (r"\\int(?![A-Za-z])", "integral"),
    (r"\\partial(?![A-Za-z])", "partial"),
    (r"\\nabla(?![A-Za-z])", "del"),
    (r"\\hbar(?![A-Za-z])", "h-bar"),
    (r"\\ell(?![A-Za-z])", "l"),
    (r"\\Vert(?![A-Za-z])|\\\|", "double vertical bar"),
    (r"\\mid(?![A-Za-z])", "given"),
    (r"\\Tr(?![A-Za-z])", "trace of"),
    (r"\\det(?![A-Za-z])", "determinant of"),
    (r"\\exp(?![A-Za-z])", "exponential of"),
    (r"\\ln(?![A-Za-z])", "natural log of"),
    (r"\\log(?![A-Za-z])", "log"),
    (r"\\sinh(?![A-Za-z])", "hyperbolic sine"),
    (r"\\cosh(?![A-Za-z])", "hyperbolic cosine"),
    (r"\\tanh(?![A-Za-z])", "hyperbolic tangent"),
    (r"\\sin(?![A-Za-z])", "sine"),
    (r"\\cos(?![A-Za-z])", "cosine"),
    (r"\\tan(?![A-Za-z])", "tangent"),
    (r"\\lim(?![A-Za-z])", "limit"),
    (r"\\sup(?![A-Za-z])", "supremum"),
    (r"\\inf(?![A-Za-z])", "infimum"),
    (r"\\Pr(?![A-Za-z])", "probability of"),
    (r"\\langle(?![A-Za-z])", ""),
    (r"\\rangle(?![A-Za-z])", ""),
    (r"\\left(?![A-Za-z])|\\right(?![A-Za-z])|\\big(?![A-Za-z])|\\Big(?![A-Za-z])|\\bigg(?![A-Za-z])|\\Bigg(?![A-Za-z])", ""),
    (r"\\quad(?![A-Za-z])|\\qquad(?![A-Za-z])|\\,|\\;|\\:|\\!", " "),
    (r"\\alpha(?![A-Za-z])", "alpha"),
    (r"\\beta(?![A-Za-z])", "beta"),
    (r"\\gamma(?![A-Za-z])|\\Gamma(?![A-Za-z])", "gamma"),
    (r"\\delta(?![A-Za-z])|\\Delta(?![A-Za-z])", "delta"),
    (r"\\epsilon(?![A-Za-z])|\\varepsilon(?![A-Za-z])", "epsilon"),
    (r"\\zeta(?![A-Za-z])", "zeta"),
    (r"\\eta(?![A-Za-z])", "eta"),
    (r"\\theta(?![A-Za-z])|\\vartheta(?![A-Za-z])|\\Theta(?![A-Za-z])", "theta"),
    (r"\\iota(?![A-Za-z])", "iota"),
    (r"\\kappa(?![A-Za-z])", "kappa"),
    (r"\\lambda(?![A-Za-z])|\\Lambda(?![A-Za-z])", "lambda"),
    (r"\\mu(?![A-Za-z])", "mu"),
    (r"\\nu(?![A-Za-z])", "nu"),
    (r"\\xi(?![A-Za-z])|\\Xi(?![A-Za-z])", "xi"),
    (r"\\pi(?![A-Za-z])|\\Pi(?![A-Za-z])", "pi"),
    (r"\\rho(?![A-Za-z])|\\varrho(?![A-Za-z])", "rho"),
    (r"\\sigma(?![A-Za-z])|\\Sigma(?![A-Za-z])", "sigma"),
    (r"\\tau(?![A-Za-z])", "tau"),
    (r"\\phi(?![A-Za-z])|\\varphi(?![A-Za-z])|\\Phi(?![A-Za-z])", "phi"),
    (r"\\chi(?![A-Za-z])", "chi"),
    (r"\\psi(?![A-Za-z])|\\Psi(?![A-Za-z])", "psi"),
    (r"\\omega(?![A-Za-z])|\\Omega(?![A-Za-z])", "omega"),
]

_UNICODE_MATH_REPLACEMENTS: list[tuple[str, str]] = [
    ("↔", "与"), ("→", "到"), ("⇒", "推出"), ("≈", "约等于"), ("≠", "不等于"),
    ("≥", "大于等于"), ("≤", "小于等于"), ("±", "正负"), ("∞", "无穷大"),
    ("×", "乘以"), ("÷", "除以"), ("⊗", "张量积"), ("⊕", "直和"),
    ("∈", "属于"), ("∉", "不属于"), ("⊂", "包含于"), ("⊆", "包含于"),
    ("∀", "对任意"), ("∃", "存在"), ("∑", "求和"), ("∫", "积分"),
    ("∂", "偏"), ("∇", "梯度"), ("ℏ", "约化普朗克常数"), ("†", "厄米共轭"),
    ("α", "阿尔法"), ("β", "贝塔"), ("γ", "伽马"), ("Γ", "伽马"),
    ("δ", "德尔塔"), ("Δ", "德尔塔"), ("ε", "艾普西隆"), ("η", "伊塔"),
    ("θ", "西塔"), ("λ", "拉姆达"), ("Λ", "拉姆达"), ("μ", "缪"),
    ("π", "派"), ("ρ", "柔"), ("σ", "西格玛"), ("Σ", "西格玛"),
    ("τ", "陶"), ("φ", "斐"), ("Φ", "斐"), ("ψ", "普赛"), ("Ψ", "普赛"),
    ("ω", "欧米伽"), ("Ω", "欧米伽"),
]

_UNICODE_MATH_REPLACEMENTS_EN: list[tuple[str, str]] = [
    ("↔", " if and only if "), ("→", " to "), ("⇒", " implies "),
    ("≈", " approximately "), ("≠", " not equal to "),
    ("≥", " greater than or equal to "), ("≤", " less than or equal to "),
    ("±", " plus or minus "), ("∞", " infinity "), ("×", " times "),
    ("÷", " divided by "), ("⊗", " tensor product "), ("⊕", " direct sum "),
    ("∈", " in "), ("∉", " not in "), ("⊂", " subset of "), ("⊆", " subset of "),
    ("∀", " for all "), ("∃", " there exists "), ("∑", " sum "),
    ("∫", " integral "), ("∂", " partial "), ("∇", " del "),
    ("ℏ", " h-bar "), ("†", " dagger "),
    ("α", " alpha "), ("β", " beta "), ("γ", " gamma "), ("Γ", " Gamma "),
    ("δ", " delta "), ("Δ", " Delta "), ("ε", " epsilon "), ("η", " eta "),
    ("θ", " theta "), ("λ", " lambda "), ("Λ", " Lambda "), ("μ", " mu "),
    ("π", " pi "), ("ρ", " rho "), ("σ", " sigma "), ("Σ", " Sigma "),
    ("τ", " tau "), ("φ", " phi "), ("Φ", " Phi "), ("ψ", " psi "), ("Ψ", " Psi "),
    ("ω", " omega "), ("Ω", " Omega "),
]


def _compile_latex_word_table(
    table: list[tuple[str, str]],
) -> tuple[re.Pattern[str], dict[str, str]]:
    """Compile a list of LaTeX macro patterns into a single alternation regex + lookup dict."""
    lookup: dict[str, str] = {}
    parts: list[str] = []
    for pat, rep in table:
        spaced = f" {rep} " if rep else " "
        parts.append(pat)
        # Split alternatives carefully: `\\|` is escaped literal pipe inside `\\\|`
        for alt in re.split(r"(?<!\\)\|", pat):
            tok = alt.replace("(?![A-Za-z])", "")
            tok = tok.replace(r"\\", "\\").replace(r"\|", "|")
            lookup[tok] = spaced
    return re.compile("|".join(parts)), lookup


_LATEX_WORDS_ZH_RE, _LATEX_WORDS_ZH_MAP = _compile_latex_word_table(_LATEX_WORD_REPLACEMENTS)
_LATEX_WORDS_EN_RE, _LATEX_WORDS_EN_MAP = _compile_latex_word_table(_LATEX_WORD_REPLACEMENTS_EN)

_UNICODE_MATH_EN_MAP = dict(_UNICODE_MATH_REPLACEMENTS_EN)
_UNICODE_MATH_EN_RE = re.compile("|".join(re.escape(k) for k in _UNICODE_MATH_EN_MAP))

_ZH_SPACED_SYMS = frozenset({"∈", "∉", "⊂", "⊆", "⊗", "⊕"})
_UNICODE_MATH_ZH_MAP = {
    sym: (f" {rep} " if sym in _ZH_SPACED_SYMS else rep)
    for sym, rep in _UNICODE_MATH_REPLACEMENTS
}
_UNICODE_MATH_ZH_RE = re.compile("|".join(re.escape(k) for k in _UNICODE_MATH_ZH_MAP))
_ZH_NUM_TIMES_RE = re.compile(r"(\d+(?:\.\d+)?)×")

# Precompiled LaTeX structural regexes (avoid re-compiling inside loops/recursion)
_FRAC_CMD_RE = re.compile(r"\\(?:d|t)?frac\s*")
_BINOM_CMD_RE = re.compile(r"\\(?:d|t)?binom\s*")
_BIG_OP_RE = re.compile(r"\\(sum|prod|oint|int)(?![A-Za-z])")
_SCRIPT_ARG_RE = re.compile(r"\\[A-Za-z]+|[A-Za-z0-9]")
_COLOR_CMD_RE = re.compile(r"\\(?:text)?color\s*\{[^{}]*\}")
_KET_RE = re.compile(r"\\ket\{([^{}]+)\}")
_BRA_RE = re.compile(r"\\bra\{([^{}]+)\}")
_BRAKET_RE = re.compile(r"\\braket\{([^{}|]+)\|([^{}]+)\}")
_SQRT_RE = re.compile(r"\\sqrt(?:\[([^\]]+)\])?\{([^{}]+)\}")
_WRAPPER_RE = re.compile(
    r"\\(?:text|textrm|textit|textbf|textsf|texttt|mathrm|mathbf|mathit|mathcal|mathbb|"
    r"mathfrak|mathsf|boldsymbol|bm|operatorname\*?|hat|widehat|tilde|widetilde|bar|vec|"
    r"overrightarrow|overleftarrow|dot|ddot|overline|underline|underbrace|overbrace)\s*\{"
)
_ENV_LABEL_RE = re.compile(r"\\label\s*\{[^{}]*\}")
_ENV_TAG_RE = re.compile(r"\\tag\*?\s*\{[^{}]*\}")
_ENV_NOISE_RE = re.compile(
    r"\\(?:nonumber|notag|displaystyle|textstyle|scriptstyle|limits|nolimits|phantom\{[^{}]*\})(?![A-Za-z])"
)
_ENV_BEGIN_RE = re.compile(r"\\begin\s*\{[^{}]*\}(?:\[[^\]]*\])?")
_ENV_END_RE = re.compile(r"\\end\s*\{[^{}]*\}")
_ENV_NEWLINE_RE = re.compile(r"\\\\(?:\[[^\]]*\])?")
_DIRAC_EXP_RE = re.compile(r"\\langle\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*(.+?)\s*\\rangle")
_DIRAC_INNER_RE = re.compile(r"\\langle\s*([^|]+?)\s*\|\s*([^|]+?)\s*\\rangle")
_SCALAR_CDOT_RE = re.compile(r"\\cdot(?![A-Za-z])(?=\s*\d)")
_POW_RE = re.compile(r"(\([^()]+\)|[A-Za-z0-9\u4e00-\u9fff]+)\s*\^\s*(?:\{([^{}]+)\}|([+-]?(?:[0-9]+|[A-Za-z]+)))")
_NUMERIC_BASE_RE = re.compile(r"\d+(?:\.\d+)?")
_BARE_CARET_RE = re.compile(r"\^\s*")
_SUB_BRACED_RE = re.compile(r"_\{([^{}]+)\}")
_SUB_SIMPLE_RE = re.compile(r"_([A-Za-z0-9]+)")
_MATH_EQ_RE = re.compile(r"(?<![<>!=])=(?!=)")
_MATH_PLUS_LEAD_RE = re.compile(r"(?<=\s)\+(?=\s|[A-Za-z0-9(])")
_MATH_PLUS_BIN_RE = re.compile(r"(?<=[A-Za-z0-9)\]])\s*\+\s*(?=[A-Za-z0-9(])")
_MATH_MINUS_RE = re.compile(r"(?<!h)-(?!bar\b)(?=\s*[A-Za-z0-9(])")
_LEFTOVER_MACRO_RE = re.compile(r"\\([A-Za-z]+)\b")
_OPEN_BRACKET_SP_RE = re.compile(r"([(\[])\s+")
_CLOSE_BRACKET_SP_RE = re.compile(r"\s+([)\]])")
_MULTI_SP_RE = re.compile(r"[ \t]{2,}")

_MATH_ENV_RE = re.compile(
    r"\\begin\{(equation|align|aligned|gather|gathered|multline|eqnarray)\*?\}"
    r"([\s\S]*?)"
    r"\\end\{\1\*?\}"
)
_DISPLAY_DOLLAR_RE = re.compile(r"\$\$([\s\S]*?)\$\$")
_DISPLAY_BRACKET_RE = re.compile(r"\\\[([\s\S]*?)\\\]")
_INLINE_PAREN_RE = re.compile(r"\\\(([\s\S]*?)\\\)")
_INLINE_DOLLAR_MATH_RE = re.compile(r"(?<!\\)\$(?!\s)((?:[^$\n])+?)(?<!\s)(?<!\\)\$(?!\d)")
_INLINE_MATH_SIGNAL_RE = re.compile(r"[\\^_=<>+×÷±∞α-ωΑ-Ω∂∇∑∫∈∉⊂⊆⊗⊕†]")
_CURRENCY_PROSE_RE = re.compile(
    r"^\d+(?:,\d{3})*(?:\.\d+)?(?:\s*(?:k|K|M|B|T|USD|per|to|or|and|/)\b|\s+[A-Za-z]{2,})"
)
_BARE_MACRO_RE = re.compile(r"(?<![A-Za-z0-9:])\\([A-Za-z]{2,})\b")
_ZH_SENTINEL_CURR_RE = re.compile(rf"{_DOLLAR_SENTINEL}(\d+(?:,\d{{3}})*(?:\.\d+)?)")
_ZH_DOLLAR_CURR_RE = re.compile(r"(?<!\w)\$(\d+(?:,\d{3})*(?:\.\d+)?)")

_BIG_OP_NAMES = {
    "sum": ("sum", "求和"),
    "prod": ("product", "连乘"),
    "int": ("integral", "积分"),
    "oint": ("contour integral", "环路积分"),
}


def _extract_braced(s: str, start: int) -> tuple[str, int] | None:
    """Extract balanced `{...}` group starting at `start`."""
    if start >= len(s) or s[start] != "{":
        return None
    depth = 0
    for i in range(start, len(s)):
        ch = s[i]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return s[start + 1 : i], i + 1
    return None


def _replace_latex_two_arg(
    s: str,
    pat: re.Pattern[str],
    fmt_en: str,
    fmt_zh: str,
    *,
    lang: str = "zh",
) -> str:
    """Replace nested two-argument LaTeX macros such as `\\frac{a}{b}` or `\\binom{n}{k}`."""
    if "\\" not in s:
        return s
    out: list[str] = []
    i = 0
    n = len(s)
    while i < n:
        m = pat.match(s, i)
        if m:
            pos = m.end()
            g1 = _extract_braced(s, pos)
            if g1:
                a1, pos2 = g1
                while pos2 < n and s[pos2].isspace():
                    pos2 += 1
                g2 = _extract_braced(s, pos2)
                if g2:
                    a2, pos3 = g2
                    c1 = _replace_latex_two_arg(a1, pat, fmt_en, fmt_zh, lang=lang)
                    c2 = _replace_latex_two_arg(a2, pat, fmt_en, fmt_zh, lang=lang)
                    tpl = fmt_en if lang == "en" else fmt_zh
                    out.append(tpl.format(a=c1.strip(), b=c2.strip()))
                    i = pos3
                    continue
        out.append(s[i])
        i += 1
    return "".join(out)


def _replace_latex_frac(s: str, *, lang: str = "zh") -> str:
    s = re.sub(r"\\(?:d|t)?frac\s*([A-Za-z0-9])\s*([A-Za-z0-9])", r"\\frac{\1}{\2}", s)
    return _replace_latex_two_arg(s, _FRAC_CMD_RE, "{a} over {b}", "{b}分之{a}", lang=lang)


def _replace_latex_binom(s: str, *, lang: str = "zh") -> str:
    return _replace_latex_two_arg(s, _BINOM_CMD_RE, "{a} choose {b}", "{a}选{b}", lang=lang)


def _replace_bounded_big_ops(s: str, *, lang: str = "zh") -> str:
    """Convert bounded `\\sum_{i=1}^{N}`, `\\prod_{k=1}^{n}`, `\\int_{0}^{\\infty}` smoothly."""
    if "\\" not in s:
        return s

    def _read_script_arg(txt: str, pos: int) -> tuple[str, int] | None:
        n = len(txt)
        while pos < n and txt[pos].isspace():
            pos += 1
        if pos >= n:
            return None
        if txt[pos] == "{":
            return _extract_braced(txt, pos)
        m_cmd = _SCRIPT_ARG_RE.match(txt, pos)
        if m_cmd:
            return m_cmd.group(0), m_cmd.end()
        return None

    out: list[str] = []
    i = 0
    n = len(s)
    while i < n:
        m = _BIG_OP_RE.match(s, i)
        if m:
            op = m.group(1)
            pos = m.end()
            low: str | None = None
            high: str | None = None
            for _ in range(2):
                p2 = pos
                while p2 < n and s[p2].isspace():
                    p2 += 1
                if p2 < n and s[p2] == "_" and low is None:
                    res = _read_script_arg(s, p2 + 1)
                    if res:
                        low, pos = res
                        continue
                if p2 < n and s[p2] == "^" and high is None:
                    res = _read_script_arg(s, p2 + 1)
                    if res:
                        high, pos = res
                        continue
                break
            en_name, zh_name = _BIG_OP_NAMES[op]
            if low is not None and high is not None:
                out.append(f" {en_name} from {low} to {high} " if lang == "en" else f" 从 {low} 到 {high} {zh_name} ")
                i = pos
                continue
            if low is not None:
                out.append(f" {en_name} over {low} " if lang == "en" else f" 对 {low} {zh_name} ")
                i = pos
                continue
        out.append(s[i])
        i += 1
    return "".join(out)


def _replace_latex_wrappers(s: str, *, lang: str = "zh") -> str:
    """Unwrap formatting commands like \\mathcal{H}, \\mathbb{E}, \\hat{H}, \\ket{\\psi}."""
    if "\\" not in s:
        return s
    s = _COLOR_CMD_RE.sub(" ", s)
    if lang == "en":
        s = _KET_RE.sub(r"ket \1", s)
        s = _BRA_RE.sub(r"bra \1", s)
        s = _BRAKET_RE.sub(r"inner product of \1 and \2", s)
        s = _SQRT_RE.sub(
            lambda m: f"{m.group(1)}th root of {m.group(2)}" if m.group(1) else f"square root of {m.group(2)}",
            s,
        )
    else:
        s = _KET_RE.sub(r"态 \1", s)
        s = _BRA_RE.sub(r"左矢 \1", s)
        s = _BRAKET_RE.sub(r"\1 与 \2 的内积", s)
        s = _SQRT_RE.sub(
            lambda m: f"{m.group(2)}的{m.group(1)}次方根" if m.group(1) else f"根号{m.group(2)}",
            s,
        )

    for _ in range(5):
        if "\\" not in s:
            break
        changed = False
        out: list[str] = []
        i = 0
        while i < len(s):
            m = _WRAPPER_RE.match(s, i)
            if m:
                grp = _extract_braced(s, m.end() - 1)
                if grp:
                    inner, end_pos = grp
                    out.append(inner)
                    i = end_pos
                    changed = True
                    continue
            out.append(s[i])
            i += 1
        s = "".join(out)
        if not changed:
            break
    return s


def _strip_latex_env_noise(s: str, *, lang: str = "zh") -> str:
    """Remove non-spoken LaTeX equation environment directives (`\\label`, `\\tag`, `\\begin`)."""
    if "\\" in s:
        s = _ENV_LABEL_RE.sub("", s)
        s = _ENV_TAG_RE.sub("", s)
        s = _ENV_NOISE_RE.sub("", s)
        s = _ENV_BEGIN_RE.sub(" ", s)
        s = _ENV_END_RE.sub(" ", s)
        s = _ENV_NEWLINE_RE.sub(", " if lang == "en" else "，", s)
    if "&" in s:
        s = s.replace("&", " ")
    return s


def _sub_latex_words(s: str, *, lang: str) -> str:
    if "\\" not in s:
        return s
    if lang == "en":
        return _LATEX_WORDS_EN_RE.sub(lambda m: _LATEX_WORDS_EN_MAP[m.group(0)], s)
    return _LATEX_WORDS_ZH_RE.sub(lambda m: _LATEX_WORDS_ZH_MAP[m.group(0)], s)


def _clean_math_expr(expr: str, *, lang: str = "zh") -> str:
    """Clean a single isolated LaTeX math expression into natural spoken text."""
    s = _strip_latex_env_noise(expr, lang=lang)
    s = _replace_latex_frac(s, lang=lang)
    s = _replace_latex_binom(s, lang=lang)
    s = _replace_bounded_big_ops(s, lang=lang)
    s = _replace_latex_wrappers(s, lang=lang)

    if "\\langle" in s:
        if lang == "en":
            def _dirac_exp_en(m: re.Match[str]) -> str:
                a, op, b = m.group(1).strip(), m.group(2).strip(), m.group(3).strip()
                if a == b:
                    return f"expectation value of {op} in state {a}"
                return f"expectation value of {op} between {a} and {b}"

            s = _DIRAC_EXP_RE.sub(_dirac_exp_en, s)
            s = _DIRAC_INNER_RE.sub(r"inner product of \1 and \2", s)
        else:
            s = _DIRAC_EXP_RE.sub(r"\1 在 \2 下的期望", s)
            s = _DIRAC_INNER_RE.sub(r"\1 与 \2 的内积", s)

    if lang == "en":
        s = re.sub(r"\|\s*([^|<>]+?)\s*\\rangle", r"ket \1 ", s)
        s = re.sub(r"\\langle\s*([^|<>]+?)\s*\|", r"bra \1 ", s)
        s = s.replace("<=", " less than or equal to ").replace(">=", " greater than or equal to ")
        s = s.replace("<", " less than ").replace(">", " greater than ")
    else:
        s = re.sub(r"\|\s*([^|<>]+?)\s*\\rangle", r"右矢 \1 ", s)
        s = re.sub(r"\\langle\s*([^|<>]+?)\s*\|", r"左矢 \1 ", s)
        s = s.replace("<=", " 小于等于 ").replace(">=", " 大于等于 ")
        s = s.replace("<", " 小于 ").replace(">", " 大于 ")
    if "\\cdot" in s:
        s = _SCALAR_CDOT_RE.sub(" times " if lang == "en" else " 乘以 ", s)

    s = _sub_latex_words(s, lang=lang)

    if "^" in s:
        def _pow_rep(m: re.Match[str]) -> str:
            base = (m.group(1) or "").strip()
            exp = (m.group(2) or m.group(3) or "").strip()
            if not exp:
                return base
            is_numeric_base = bool(_NUMERIC_BASE_RE.fullmatch(base))
            if lang == "en":
                if exp == "2":
                    return f"{base} squared"
                if exp == "3":
                    return f"{base} cubed"
                if exp == "-1" and not is_numeric_base:
                    return f"{base} inverse"
                if exp in ("T", "transpose") and not is_numeric_base:
                    return f"{base} transpose"
                if exp in ("*", "star") and not is_numeric_base:
                    return f"{base} star"
                if exp == "dagger":
                    return f"{base} dagger"
                if exp.startswith("-"):
                    return f"{base} to the minus {exp[1:].strip()}"
                return f"{base} to the power of {exp}"
            if exp == "2":
                return f"{base}的平方"
            if exp == "3":
                return f"{base}的立方"
            if exp == "-1" and not is_numeric_base:
                return f"{base}的逆"
            if exp in ("T", "转置") and not is_numeric_base:
                return f"{base}的转置"
            if exp == "*" and not is_numeric_base:
                return f"{base}共轭"
            if exp == "厄米共轭":
                return f"{base}厄米共轭"
            exp_spoken = exp.replace("-", "负")
            return f"{base}的{exp_spoken}次方"

        s = _POW_RE.sub(_pow_rep, s)
        s = _BARE_CARET_RE.sub(" ", s)

    if "_" in s:
        s = _SUB_BRACED_RE.sub(r" \1 ", s)
        s = _SUB_SIMPLE_RE.sub(r" \1", s)

    if lang == "en":
        if "=" in s:
            s = _MATH_EQ_RE.sub(" equals ", s)
        if "+" in s:
            s = _MATH_PLUS_LEAD_RE.sub(" plus ", s)
            s = _MATH_PLUS_BIN_RE.sub(" plus ", s)
        if "-" in s:
            s = _MATH_MINUS_RE.sub(" minus ", s)
    elif "=" in s:
        s = _MATH_EQ_RE.sub(" 等于 ", s)

    if "\\" in s:
        s = _LEFTOVER_MACRO_RE.sub(r" \1 ", s)
        s = s.replace("\\", " ")
    s = s.replace("{", " ").replace("}", " ")
    s = _OPEN_BRACKET_SP_RE.sub(r"\1", s)
    s = _CLOSE_BRACKET_SP_RE.sub(r"\1", s)
    s = _MULTI_SP_RE.sub(" ", s)
    return f" {s.strip()} "


def _looks_like_inline_math(inner: str) -> bool:
    """Guard against mistaking two currency amounts on the same line (`$20 ... $100`) as math."""
    t = inner.strip()
    if not t:
        return False
    if _INLINE_MATH_SIGNAL_RE.search(t):
        return True
    if _CURRENCY_PROSE_RE.match(t):
        return False
    return len(t) <= 32


def _clean_latex_math(s: str, *, lang: str = "zh") -> str:
    """Clean LaTeX math blocks while preserving currency `$200` and prose underscores."""
    if "\\" not in s and "$" not in s:
        return s

    s = s.replace(r"\$", _DOLLAR_SENTINEL)

    if "\\begin{" in s:
        s = _MATH_ENV_RE.sub(lambda m: _clean_math_expr(m.group(2), lang=lang), s)
    if "$$" in s:
        s = _DISPLAY_DOLLAR_RE.sub(lambda m: _clean_math_expr(m.group(1), lang=lang), s)
    if r"\[" in s:
        s = _DISPLAY_BRACKET_RE.sub(lambda m: _clean_math_expr(m.group(1), lang=lang), s)
    if r"\(" in s:
        s = _INLINE_PAREN_RE.sub(lambda m: _clean_math_expr(m.group(1), lang=lang), s)

    if "$" in s:
        def _inline_rep(m: re.Match[str]) -> str:
            inner = m.group(1)
            if not _looks_like_inline_math(inner):
                return m.group(0)
            return _clean_math_expr(inner, lang=lang)

        s = _INLINE_DOLLAR_MATH_RE.sub(_inline_rep, s)

    if "\\" in s:
        s = _strip_latex_env_noise(s, lang=lang)
        s = _replace_latex_frac(s, lang=lang)
        s = _replace_latex_binom(s, lang=lang)
        s = _replace_bounded_big_ops(s, lang=lang)
        s = _replace_latex_wrappers(s, lang=lang)
        s = _sub_latex_words(s, lang=lang)
        s = _BARE_MACRO_RE.sub(r" \1 ", s)

    if lang == "en":
        if _DOLLAR_SENTINEL in s:
            s = s.replace(_DOLLAR_SENTINEL, "$")
    else:
        if _DOLLAR_SENTINEL in s:
            s = _ZH_SENTINEL_CURR_RE.sub(r"\1美元", s)
            s = s.replace(_DOLLAR_SENTINEL, "美元")
        if "$" in s:
            s = _ZH_DOLLAR_CURR_RE.sub(r"\1美元", s)

    return s


def replace_unicode_math(s: str, *, lang: str) -> str:
    """Single-pass Unicode math symbol substitution for English or Chinese prose."""
    if lang == "en":
        return _UNICODE_MATH_EN_RE.sub(lambda m: _UNICODE_MATH_EN_MAP[m.group(0)], s)
    if "×" in s:
        s = _ZH_NUM_TIMES_RE.sub(r"\1倍", s)
    return _UNICODE_MATH_ZH_RE.sub(lambda m: _UNICODE_MATH_ZH_MAP[m.group(0)], s)

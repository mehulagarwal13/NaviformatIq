"""
XML-safe text helpers.
=======================

OOXML (`.docx`) text lives in XML, and XML 1.0 forbids most C0 control
characters — only tab (0x09), line-feed (0x0A) and carriage-return (0x0D) are
allowed. python-docx / lxml raise

    ValueError: All strings must be XML compatible: Unicode or ASCII,
                no NULL bytes or control characters

the moment you try to write such a character into a run. These characters reach
us routinely: Word stores a soft line break (Shift+Enter) and page/column breaks
as the vertical-tab (0x0B) / form-feed (0x0C) code points inside text, LLM output
occasionally contains stray control bytes, and pasted content can carry NULs.

Every place that writes *externally sourced* text (rewritten bodies, reviewer
edits, delimited-table cells, derived header/footer text) must pass it through
:func:`xml_safe` first so a single bad byte can never crash a whole render.
"""
from __future__ import annotations

import re
from typing import Optional

# C0 controls that XML 1.0 forbids, EXCEPT \t (09) \n (0A) \r (0D). Also strip
# the rarely-valid C1 range and the Unicode non-characters ￾/￿.
_ILLEGAL_XML = re.compile(
    "[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x84\x86-\x9f￾￿]"
)


# Leading "bullet-like" markers an LLM may emit instead of "- ": unicode bullet
# glyphs, ASCII */+, or a stray control char (models sometimes output 0x10 etc.).
_PSEUDO_BULLET = re.compile(
    r"^(\s*)(?:[•◦▪‣·●○◆◇■□▸►▹–—]|[*+]|[\x01-\x08\x0b\x0c\x0e-\x1f])\s+(?=\S)"
)


def normalize_list_markers(text: Optional[str]) -> str:
    """Rewrite each line's leading pseudo-bullet marker to a clean ``- ``.

    LLM output frequently uses a unicode bullet, ``*``, or even a stray control
    character as a list marker. Normalising to ``- `` means the downstream
    list-aware renderer and diff view recognise it as a real bullet instead of
    flattening it into a paragraph."""
    if not text:
        return text or ""
    return "\n".join(
        _PSEUDO_BULLET.sub(lambda m: m.group(1) + "- ", line) for line in text.split("\n")
    )


def xml_safe(text: Optional[str]) -> str:
    """Return ``text`` with XML-illegal control characters removed.

    Vertical-tab / form-feed (Word soft line / page breaks) become spaces so the
    surrounding words don't run together; all other illegal control chars are
    dropped. ``None`` becomes an empty string."""
    if not text:
        return "" if text is None else text
    # Soft line break (VT) and page/column break (FF) → space (preserve spacing).
    text = text.replace("\x0b", " ").replace("\x0c", " ")
    return _ILLEGAL_XML.sub("", text)

"""
Style-preserving Word emission via docxtpl.

Two render modes:

  1. **Jinja-marker templates** — the template's body contains ``{{ slot_id }}``
     placeholders (and optionally ``{%tr for row in table_xxx %}`` row loops).
     We render with ``docxtpl.DocxTemplate``; the template owns every style.

  2. **Heading-driven templates** — no markers. We open the original .docx
     with python-docx and, for each heading whose ``slot_id`` matches a key
     in ``rewritten``, replace the body paragraphs that follow the heading
     (up to the next heading) with the rewritten text. We never touch the
     heading paragraph itself, so its run-level formatting survives.

The output is always ``bytes`` (a complete .docx file).
"""

from __future__ import annotations

import base64
import io
import re
from copy import deepcopy
from typing import Optional

from docx import Document
from docx.oxml.ns import qn
from docx.shared import Inches
from docx.text.paragraph import Paragraph

from app.schemas.document_model import HeadingSlot, TemplateFingerprint


# Markdown-ish list markers the rewriter emits so structure survives regeneration.
_BULLET_MD = re.compile(r"^(\s*)[-*•◦▪‣]\s+(.*\S)\s*$")
_NUM_MD = re.compile(r"^(\s*)\(?\s*(?:\d{1,3}|[ivxlcdmIVXLCDM]+|[a-zA-Z])\s*[.)\]]\s+(.*\S)\s*$")


def _classify_md_line(raw: str) -> tuple[str, int, str]:
    """Classify one rewritten line as ('bullet'|'numbered'|'body', level, text)."""
    indent = len(raw) - len(raw.lstrip(" "))
    level = min(indent // 2, 3)
    m = _BULLET_MD.match(raw)
    if m:
        return "bullet", level, m.group(2).strip()
    m = _NUM_MD.match(raw)
    if m:
        return "numbered", level, m.group(2).strip()
    return "body", 0, raw.strip()


def _remove_numpr(p: Paragraph) -> None:
    pPr = p._p.find(qn("w:pPr"))
    if pPr is not None:
        for np in pPr.findall(qn("w:numPr")):
            pPr.remove(np)


# ---------------------------------------------------------------------------
# Public entry point
# ---------------------------------------------------------------------------

def render_template(
    fingerprint: TemplateFingerprint,
    rewritten: dict[str, str],
    tables: Optional[dict[str, list[list[str]]]] = None,
) -> bytes:
    """Render the template using ``rewritten`` (slot_id → body text)."""
    if not fingerprint.template_b64:
        # PDF-sourced template or callers stripped the bytes — fall back to
        # a brand-new doc that simulates the structure as best we can.
        return _render_synthesized(fingerprint, rewritten, tables or {})

    raw = base64.b64decode(fingerprint.template_b64)
    if _has_jinja_markers(fingerprint):
        return _render_via_docxtpl(raw, fingerprint, rewritten, tables or {})
    return _render_via_heading_walk(raw, fingerprint, rewritten, tables or {})


# ---------------------------------------------------------------------------
# Mode detection
# ---------------------------------------------------------------------------

def _has_jinja_markers(fingerprint: TemplateFingerprint) -> bool:
    return any(s.placeholder_marker for s in fingerprint.heading_hierarchy)


# ---------------------------------------------------------------------------
# Mode 1 — docxtpl rendering
# ---------------------------------------------------------------------------

def _render_via_docxtpl(
    template_bytes: bytes,
    fingerprint: TemplateFingerprint,
    rewritten: dict[str, str],
    tables: dict[str, list[list[str]]],
) -> bytes:
    from docxtpl import DocxTemplate

    tpl = DocxTemplate(io.BytesIO(template_bytes))
    context = {s.slot_id: rewritten.get(s.slot_id, "") for s in fingerprint.heading_hierarchy}
    # Tables expected as ``table_<slot_id>`` in the Jinja context
    for slot_id, grid in tables.items():
        context[f"table_{slot_id}"] = grid
    tpl.render(context)

    out = io.BytesIO()
    tpl.save(out)
    return out.getvalue()


# ---------------------------------------------------------------------------
# Mode 2 — heading-driven body replacement
# ---------------------------------------------------------------------------

def _render_via_heading_walk(
    template_bytes: bytes,
    fingerprint: TemplateFingerprint,
    rewritten: dict[str, str],
    tables: dict[str, list[list[str]]],
) -> bytes:
    from app.services.style.structure_apply import _NumberingManager

    doc = Document(io.BytesIO(template_bytes))
    slots = fingerprint.heading_hierarchy
    slot_by_title = {s.title.strip(): s for s in slots}
    numbering = _NumberingManager(doc)

    body_paragraphs = list(doc.paragraphs)
    heading_indices: list[tuple[int, HeadingSlot]] = []
    for idx, para in enumerate(body_paragraphs):
        text = (para.text or "").strip()
        if text in slot_by_title:
            heading_indices.append((idx, slot_by_title[text]))

    # Pair each heading with the index of the next heading (or end-of-doc)
    for n, (idx, slot) in enumerate(heading_indices):
        next_idx = (
            heading_indices[n + 1][0]
            if n + 1 < len(heading_indices)
            else len(body_paragraphs)
        )
        new_text = rewritten.get(slot.slot_id, "")
        if not new_text:
            continue
        _replace_body_paragraphs(
            body_paragraphs[idx + 1 : next_idx], new_text, doc, numbering, group_base=n + 1
        )

    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def _replace_body_paragraphs(
    paragraphs: list[Paragraph],
    new_text: str,
    doc,
    numbering,
    *,
    group_base: int,
) -> None:
    """Replace the body paragraphs between two headings with ``new_text``,
    reconstructing real bullet/numbered lists from markdown-style markers.

    The previous implementation dumped newline-split lines into the template's
    body paragraphs and left leftover (often bullet-styled) paragraphs *empty* —
    the source of the "empty bullets / blank gaps" the user reported. This
    version rebuilds the range cleanly: one paragraph per non-empty line, lists
    get real numbering, and no empty paragraphs survive.
    """
    if not paragraphs:
        return

    items = [_classify_md_line(ln) for ln in (new_text or "").split("\n") if ln.strip()]

    anchor = paragraphs[0]
    try:
        body_style = anchor.style
    except Exception:
        body_style = None

    # Drop every template paragraph in the range except the anchor (we clone the
    # anchor for new paragraphs so the body style is preserved).
    for p in paragraphs[1:]:
        try:
            p._p.getparent().remove(p._p)
        except Exception:
            pass
    for r in list(anchor.runs):
        r._r.getparent().remove(r._r)
    _remove_numpr(anchor)

    if not items:
        return  # leave a single empty anchor as a spacer

    # Number groups: each contiguous numbered run gets its own group so it
    # restarts at 1; bullets share one (their number is irrelevant).
    group_ids: list[Optional[int]] = []
    counter = 0
    prev_kind = None
    for kind, _lvl, _txt in items:
        if kind == "numbered":
            if prev_kind != "numbered":
                counter += 1
            group_ids.append(group_base * 1000 + counter)
        elif kind == "bullet":
            group_ids.append(group_base * 1000)
        else:
            group_ids.append(None)
        prev_kind = kind

    cur = anchor
    for i, (kind, level, text) in enumerate(items):
        if i == 0:
            p = anchor
        else:
            new_p = deepcopy(anchor._p)
            cur._p.addnext(new_p)
            p = Paragraph(new_p, anchor._parent)
            for r in list(p.runs):
                r._r.getparent().remove(r._r)
            _remove_numpr(p)
        _write_body_line(p, kind, level, text, doc, numbering, group_ids[i], body_style)
        cur = p


def _write_body_line(p, kind, level, text, doc, numbering, group_id, body_style) -> None:
    if kind in ("bullet", "numbered"):
        try:
            p.style = doc.styles["List Paragraph"]
        except KeyError:
            if body_style is not None:
                p.style = body_style
        if numbering is not None and numbering.available():
            numbering.attach(p, "bullet" if kind == "bullet" else "numbered", level, group_id or 0)
        pf = p.paragraph_format
        pf.left_indent = Inches(0.25 + level * 0.25)
        pf.first_line_indent = Inches(-0.25)
    elif body_style is not None:
        try:
            p.style = body_style
        except Exception:
            pass
    if text:
        p.add_run(text)


# ---------------------------------------------------------------------------
# Fallback for PDF-sourced templates (no .docx bytes available)
# ---------------------------------------------------------------------------

def _render_synthesized(
    fingerprint: TemplateFingerprint,
    rewritten: dict[str, str],
    tables: dict[str, list[list[str]]],
) -> bytes:
    """Last-resort rendering: build a new .docx from scratch.

    Style fidelity is necessarily limited — the source template was a PDF or
    its bytes were stripped — so we reuse the existing apply_styling path,
    which produces a reasonable Word document.
    """
    from app.services.formatting.formater_apply import apply_styling
    from app.schemas.document_model import (
        ContentElement,
        DocumentContent,
        DocumentMetadata,
        ElementType,
        ListType,
        TextRun,
    )

    elements: list[ContentElement] = []
    for slot in fingerprint.heading_hierarchy:
        elements.append(
            ContentElement(
                type=ElementType.HEADING,
                level=slot.level,
                content=[TextRun(text=slot.title)],
            )
        )
        text = rewritten.get(slot.slot_id, "")
        for raw in (text or "").split("\n"):
            if not raw.strip():
                continue
            kind, level, body = _classify_md_line(raw)
            if kind in ("bullet", "numbered"):
                elements.append(
                    ContentElement(
                        type=ElementType.LIST_ITEM,
                        content=[TextRun(text=body)],
                        list_type=ListType.BULLET if kind == "bullet" else ListType.NUMBERED,
                        list_level=level,
                    )
                )
            else:
                elements.append(
                    ContentElement(
                        type=ElementType.PARAGRAPH,
                        content=[TextRun(text=body)],
                    )
                )

    content = DocumentContent(
        metadata=DocumentMetadata(
            source_file=fingerprint.metadata.source_file or "synthesized.docx"
        ),
        elements=elements,
    )
    stream = apply_styling(content, fingerprint.style_registry)
    stream.seek(0)
    return stream.read()

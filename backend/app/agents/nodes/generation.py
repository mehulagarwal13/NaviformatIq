"""Content generator node — rewrite each slot + RAG fill (ported), then apply
the user's free-text suggestions (Flow 1) via one LLM pass."""
from __future__ import annotations

import json
from typing import Any

from app.core.concurrency import run_sync
from app.core.logging import get_logger
from app.llm.base import Message
from app.llm.router import get_llm

log = get_logger(__name__)


async def _apply_suggestions(
    rewritten: dict[str, str], suggestions: str, doc_context: str | None = None
) -> dict[str, str]:
    """One LLM pass that revises only the sections the instructions touch."""
    from app.core.config import get_settings

    if not get_settings().azure_openai_configured():
        return rewritten
    llm = get_llm()
    system = (
        (f"Document context: {doc_context}\n" if doc_context else "")
        + "You revise document sections according to the user's instructions. "
        "Return a JSON object mapping slot_id -> revised_text ONLY for sections "
        "you actually changed. Preserve every existing fact, number and named "
        "entity unless the instruction explicitly changes it; do not invent "
        "citations.\n"
        "CRITICAL — preserve the section's STRUCTURE so it re-formats cleanly:\n"
        "• Keep bullet points on their own lines, each starting with '- ' (or "
        "keep an existing '• '); keep numbered steps on their own lines starting "
        "with '1.', '2.', …\n"
        "• When the user asks to ADD a point to a list, append it as a NEW "
        "bullet/numbered line in the same style — never merge it into a "
        "paragraph and never drop the other bullets.\n"
        "• Keep ordinary paragraphs as plain lines separated by a blank line. "
        "Do NOT emit markdown headings ('#'), tables, or JSON inside the text, "
        "and never produce an empty bullet or number."
    )
    user = (
        f"Instructions:\n{suggestions}\n\n"
        "Revise only the relevant sections below, keeping each section's bullet/"
        "numbered list structure intact.\n"
        f"Sections (JSON slot_id -> text):\n{json.dumps(rewritten)[:12000]}"
    )
    try:
        comp = await llm.complete(
            [Message("system", system), Message("user", user)],
            temperature=0.3,
            json_mode=True,
        )
        changes = json.loads(comp.text or "{}")
    except Exception as e:  # noqa: BLE001
        log.warning("apply_suggestions failed: %s", e)
        return rewritten
    out = dict(rewritten)
    for k, v in changes.items():
        if isinstance(v, str) and k in out:
            out[k] = v
    return out


async def content_generator_node(state: dict[str, Any]) -> dict[str, Any]:
    from app.rag.retriever import load_domain_profile
    from app.schemas.document_model import (
        DraftStructure,
        SectionMapping,
        TemplateFingerprint,
    )
    from app.services.generation.doc_profile import build_profile_and_updates
    from app.services.orchestration.pipeline_steps import build_rewritten_bodies

    fp = TemplateFingerprint(**state["fingerprint"])
    draft = DraftStructure(**state["draft_structure"])
    mapping = SectionMapping(**state["section_mapping"])
    domain = await run_sync(load_domain_profile, state.get("domain_id") or "generic")
    suggestions = state.get("user_suggestions")

    # Profile the document (type/tone/summary) and plan the auto field-updates
    # (version bump, date, revision row) so the user need not edit them by hand.
    plan = await run_sync(
        build_profile_and_updates,
        draft,
        version_bump=state.get("version_bump", "minor"),
        change_summary=(suggestions or "")[:200],
    )
    doc_context = plan["context_str"]

    rewritten, sources = await run_sync(
        build_rewritten_bodies, fp, draft, mapping, domain, doc_context
    )

    if suggestions:
        rewritten = await _apply_suggestions(rewritten, suggestions, doc_context)

    # Normalise any odd bullet markers the model emitted (unicode glyphs, stray
    # control chars) to "- " so the diff view and renderer treat them as lists.
    from app.services.formatting.text_safe import normalize_list_markers
    rewritten = {k: normalize_list_markers(v) for k, v in rewritten.items()}

    return {
        "rewritten": rewritten,
        "sources": sources,
        "doc_profile": plan["profile"],
        "field_updates": plan["field_updates"],
        "current_agent": "content_generator",
    }

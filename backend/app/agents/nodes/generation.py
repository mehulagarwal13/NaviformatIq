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


async def _apply_suggestions(rewritten: dict[str, str], suggestions: str) -> dict[str, str]:
    """One LLM pass that revises only the sections the instructions touch."""
    from app.core.config import get_settings

    if not get_settings().azure_openai_configured():
        return rewritten
    llm = get_llm()
    system = (
        "You revise document sections according to the user's instructions. "
        "Return a JSON object mapping slot_id -> revised_text ONLY for sections you "
        "actually changed. Preserve facts; do not invent citations."
    )
    user = (
        f"Instructions:\n{suggestions}\n\n"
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
    from app.services.orchestration.pipeline_steps import build_rewritten_bodies

    fp = TemplateFingerprint(**state["fingerprint"])
    draft = DraftStructure(**state["draft_structure"])
    mapping = SectionMapping(**state["section_mapping"])
    domain = await run_sync(load_domain_profile, state.get("domain_id") or "generic")

    rewritten, sources = await run_sync(build_rewritten_bodies, fp, draft, mapping, domain)

    suggestions = state.get("user_suggestions")
    if suggestions:
        rewritten = await _apply_suggestions(rewritten, suggestions)

    return {"rewritten": rewritten, "sources": sources, "current_agent": "content_generator"}

"""RAG retriever node — loads the domain profile; actual per-slot fill happens
in content_generator (ported rag_fill). Kept as a distinct node so the SSE
timeline shows a retrieval step and to surface corpus availability.
"""
from __future__ import annotations

from typing import Any

from app.core.concurrency import run_sync
from app.core.logging import get_logger

log = get_logger(__name__)


async def rag_retriever_node(state: dict[str, Any]) -> dict[str, Any]:
    from app.rag.retriever import load_domain_profile

    domain_id = state.get("domain_id") or "generic"
    prof = await run_sync(load_domain_profile, domain_id)
    has_corpus = bool(getattr(prof, "corpus_path", None))
    return {
        "rag_chunks": [],
        "domain_id": domain_id,
        "current_agent": "rag_retriever",
        "warnings": list(state.get("warnings") or [])
        + ([] if has_corpus else [f"Domain '{domain_id}' has no corpus; gaps filled with placeholders."]),
    }

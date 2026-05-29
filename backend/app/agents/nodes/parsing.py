"""Template/draft parsing nodes (wrap the ported sync extractors)."""
from __future__ import annotations

from typing import Any

from app.agents.nodes.common import filename_from_uri, load_bytes
from app.core.concurrency import run_sync


async def template_parser_node(state: dict[str, Any]) -> dict[str, Any]:
    from app.services.orchestration.pipeline_steps import fingerprint_template

    uri = state["template_file_uri"]
    name = filename_from_uri(uri, "template.docx")
    data = await run_sync(load_bytes, uri)
    fp = await run_sync(fingerprint_template, data, name)
    fp.template_b64 = None  # keep checkpoint small; reloaded in docx_writer
    return {"fingerprint": fp.model_dump(mode="json"), "current_agent": "template_parser"}


async def draft_parser_node(state: dict[str, Any]) -> dict[str, Any]:
    from app.services.orchestration.pipeline_steps import structure_draft

    uri = state["draft_file_uri"]
    name = filename_from_uri(uri, "draft.docx")
    data = await run_sync(load_bytes, uri)
    draft = await run_sync(structure_draft, data, name)
    return {"draft_structure": draft.model_dump(mode="json"), "current_agent": "draft_parser"}

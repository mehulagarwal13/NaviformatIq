"""Doc-chat sessions + messages (runs the tool-calling agent)."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.chat.agent import run_chat_agent
from app.core.concurrency import run_sync
from app.core.exceptions import NotFoundError
from app.deps import get_db, resolve_artifact_uri
from app.models.chat import ChatMessage, ChatSession
from app.schemas.api import (
    ChatMessageCreate,
    ChatMessageRead,
    ChatSessionCreate,
    ChatSessionRead,
    ChatTurnResponse,
)

router = APIRouter(prefix="/api/v1/chat", tags=["Chat"])


@router.post("/sessions", response_model=ChatSessionRead)
async def create_session(body: ChatSessionCreate, db: AsyncSession = Depends(get_db)):
    cs = ChatSession(
        project_id=body.project_id, title=body.title, subject_document_id=body.subject_document_id
    )
    db.add(cs)
    await db.flush()
    return cs


@router.get("/sessions/{session_id}")
async def get_session(session_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    cs = await db.get(ChatSession, session_id)
    if not cs:
        raise NotFoundError("session not found")
    msgs = (
        await db.execute(
            select(ChatMessage)
            .where(ChatMessage.session_id == session_id)
            .order_by(ChatMessage.created_at)
        )
    ).scalars().all()
    return {
        "session": ChatSessionRead.model_validate(cs),
        "messages": [ChatMessageRead.model_validate(m) for m in msgs],
    }


@router.get("/sessions/{session_id}/messages", response_model=list[ChatMessageRead])
async def list_messages(session_id: uuid.UUID, db: AsyncSession = Depends(get_db)):
    return (
        await db.execute(
            select(ChatMessage)
            .where(ChatMessage.session_id == session_id)
            .order_by(ChatMessage.created_at)
        )
    ).scalars().all()


@router.post("/sessions/{session_id}/messages", response_model=ChatTurnResponse)
async def post_message(
    session_id: uuid.UUID, body: ChatMessageCreate, db: AsyncSession = Depends(get_db)
):
    cs = await db.get(ChatSession, session_id)
    if not cs:
        raise NotFoundError("session not found")

    subject_uri = None
    subj_doc = body.subject_document_id or cs.subject_document_id
    if body.subject_artifact_id or subj_doc:
        subject_uri, _, _ = await resolve_artifact_uri(
            db, artifact_id=body.subject_artifact_id, document_id=subj_doc
        )

    prior = (
        await db.execute(
            select(ChatMessage)
            .where(ChatMessage.session_id == session_id)
            .order_by(ChatMessage.created_at)
        )
    ).scalars().all()
    history = [{"role": m.role, "content": m.content} for m in prior]

    db.add(ChatMessage(session_id=session_id, role="user", content=body.message))
    await db.flush()

    result = await run_sync(
        run_chat_agent, body.message, subject_uri=subject_uri, history=history
    )
    answer = result.get("answer", "")
    steps = result.get("steps", [])

    db.add(
        ChatMessage(
            session_id=session_id,
            role="assistant",
            content=answer,
            tool_result_ref={"steps": steps} if steps else None,
        )
    )
    await db.flush()
    return ChatTurnResponse(answer=answer, steps=steps)

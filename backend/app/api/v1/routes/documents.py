"""Document upload (R2/local) + download + on-the-fly content/styling JSON."""
from __future__ import annotations

import hashlib
import io
import uuid

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.nodes.common import ext_of, filename_from_uri
from app.core.concurrency import run_sync
from app.core.exceptions import BadRequestError, NotFoundError
from app.deps import get_db
from app.models.artifact import Artifact
from app.models.document import Document, DocumentVersion
from app.models.project import Project
from app.schemas.api import UploadRead
from app.storage import get_storage

router = APIRouter(prefix="/api/v1", tags=["Documents"])


@router.post("/projects/{project_id}/uploads", response_model=UploadRead)
async def upload(
    project_id: uuid.UUID,
    file: UploadFile = File(...),
    kind: str = Form("source"),
    db: AsyncSession = Depends(get_db),
):
    if not await db.get(Project, project_id):
        raise NotFoundError("project not found")
    data = await file.read()
    storage = get_storage()
    key = storage.make_key(project_id=str(project_id), kind=kind, filename=file.filename or "upload")
    obj = await run_sync(storage.put, data, key=key, content_type=file.content_type)
    art = Artifact(
        project_id=project_id,
        uri=obj.uri,
        r2_key=obj.key if obj.bucket else None,
        bucket=obj.bucket,
        kind="upload",
        filename=file.filename or "upload",
        mime=file.content_type,
        size_bytes=len(data),
        sha256=hashlib.sha256(data).hexdigest(),
    )
    db.add(art)
    await db.flush()
    doc = Document(
        project_id=project_id, kind=kind, display_name=file.filename or "document", current_version=1
    )
    db.add(doc)
    await db.flush()
    db.add(DocumentVersion(document_id=doc.id, version=1, artifact_id=art.id))
    await db.flush()
    return UploadRead(
        document_id=doc.id, version=1, artifact_id=art.id, uri=obj.uri, filename=file.filename or "upload"
    )


@router.get("/artifacts/{artifact_id}/download")
async def download(
    artifact_id: uuid.UUID, presign: bool = Query(False), db: AsyncSession = Depends(get_db)
):
    art = await db.get(Artifact, artifact_id)
    if not art:
        raise NotFoundError("artifact not found")
    storage = get_storage()
    if presign:
        url = storage.presign_get(art.uri)
        if url:
            return JSONResponse({"url": url})
    data = await run_sync(storage.get, art.uri)
    return StreamingResponse(
        io.BytesIO(data),
        media_type=art.mime or "application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="{art.filename}"'},
    )


async def _version_artifact(db: AsyncSession, document_id: uuid.UUID, version: int):
    ver = (
        await db.execute(
            select(DocumentVersion).where(
                DocumentVersion.document_id == document_id, DocumentVersion.version == version
            )
        )
    ).scalars().first()
    if not ver:
        raise NotFoundError("version not found")
    return ver


def _extract(uri: str):
    data = get_storage().get(uri)
    name = filename_from_uri(uri, "doc")
    ext = ext_of(uri)
    if ext == "docx":
        from app.services.extraction.word_ext import extract_word_document

        content, styling = extract_word_document(file_stream=io.BytesIO(data), filename=name)

        # LLM refinement pass — reclassifies misidentified elements when
        # the LLM is available; falls back silently if not.
        try:
            from app.services.extraction.doc_understanding import refine_document
            content = refine_document(content)
        except Exception:
            pass  # never block extraction on LLM errors

        return content, styling
    if ext == "pdf":
        from app.services.extraction.pdf_ext import extract_pdf_document

        return extract_pdf_document(file_stream=io.BytesIO(data), filename=name)
    raise BadRequestError(f"cannot extract {ext!r}")


@router.get("/documents/{document_id}/versions/{version}/styling.json")
async def version_styling(
    document_id: uuid.UUID, version: int, db: AsyncSession = Depends(get_db)
):
    ver = await _version_artifact(db, document_id, version)
    if ver.styling_json:
        return JSONResponse(ver.styling_json)
    if not ver.artifact_id:
        raise NotFoundError("no artifact for this version")
    art = await db.get(Artifact, ver.artifact_id)
    _, styling = await run_sync(_extract, art.uri)
    styling_data = styling.model_dump(exclude_none=True)
    # Cache so subsequent requests skip extraction
    ver.styling_json = styling_data
    await db.flush()
    return JSONResponse(styling_data)


@router.get("/documents/{document_id}/versions/{version}/content.json")
async def version_content(
    document_id: uuid.UUID, version: int, db: AsyncSession = Depends(get_db)
):
    ver = await _version_artifact(db, document_id, version)
    if ver.content_json:
        return JSONResponse(ver.content_json)
    if not ver.artifact_id:
        raise NotFoundError("no artifact for this version")
    art = await db.get(Artifact, ver.artifact_id)
    content, _ = await run_sync(_extract, art.uri)
    content_data = content.model_dump(exclude_none=True)
    # Cache so subsequent requests skip extraction
    ver.content_json = content_data
    await db.flush()
    return JSONResponse(content_data)

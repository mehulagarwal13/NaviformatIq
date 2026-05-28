# Pharma Document Pipeline

An AI-driven, multi-agent workflow that takes a **template** (the shape you
want) and a **draft** (the content you have) and emits a fully reformatted
report — the template's styling is preserved, content is mapped into the
right sections, gaps are filled from a reference corpus (RAG), and a
side-by-side diff is surfaced for human review.

The architecture is domain-agnostic. Swap the Domain Profile (glossary +
corpus) and it works for legal, finance, audit, or any other report type.
The default profile ships with pharmaceutical industry content.

---

## What it does

| Stage | What happens |
|---|---|
| **1. Fingerprint** | Reads the template (`.docx` or `.pdf`) and extracts its heading hierarchy, styles, numbering, table schemas, headers/footers, and TOC location. For PDFs, Azure Document Intelligence recovers semantic layout. |
| **2. Structure** | Converts the inbound draft (`.docx`, `.pdf` text **or scanned**, `.txt`) into a section-tagged JSON tree. Scanned PDFs auto-route to Azure DI or local Tesseract OCR. |
| **3. Map** | An LLM (Azure OpenAI) decides which draft section fills which template slot, and tags each pairing as `fill`, `rewrite`, `rag`, or `flag`. Falls back to TF-IDF cosine matching when the LLM is unavailable. |
| **4. Rewrite + RAG** | Each section is rewritten into the template's voice (facts preserved, glossary terms locked). Missing sections are synthesized from a BM25-indexed reference corpus, with sentence-level source tags. |
| **5. Compliance check** | Flags empty required sections, TODO placeholders, sections that miss expected keywords, and Domain-Profile format-rule violations. |
| **6. Emit** | Renders into the **original template file** via `docxtpl` (Jinja-marker templates) or in-place body replacement (heading-driven templates). Template styles are preserved — never reconstructed. |
| **7. Refresh + Export** | Headless LibreOffice updates TOC + page numbers and exports `.docx`, `.pdf`, or PDF/A-1b. |
| **8. HITL diff** | Returns a per-slot diff (original vs proposed + sources) for accept / edit / reject. Reviewer decisions are re-rendered into the final artifact. |

---

## Quick start

### 1. Install

From the repo root:

```bash
cd tests
python3 -m pip install -r requirements.txt
```

> On macOS the binary is `pip3` / `python3`, not `pip`. `python3 -m pip` is
> the safest form — it always installs into the same interpreter you'll
> run the app with.

Optional system tools:

```bash
# macOS
brew install --cask libreoffice
brew install tesseract poppler

# Debian / Ubuntu
sudo apt-get install -y libreoffice tesseract-ocr poppler-utils
```

Then bootstrap LibreOffice so it refreshes TOCs on save:

```bash
bash scripts/bootstrap_libreoffice.sh
```

### 2. Configure (optional)

Everything runs without keys — LLM/OCR steps degrade to deterministic
fallbacks. To enable Azure features, set:

```bash
export AZURE_OPENAI_ENDPOINT="https://<resource>.openai.azure.com/"
export AZURE_OPENAI_KEY="..."
export AZURE_OPENAI_DEPLOYMENT="<deployment-name>"

export AZURE_DI_ENDPOINT="https://<resource>.cognitiveservices.azure.com/"
export AZURE_DI_KEY="..."
```

Other knobs (all optional):

```bash
export SOFFICE_BIN=/Applications/LibreOffice.app/Contents/MacOS/soffice
export DOMAIN_PROFILES_DIR=/path/to/profiles
export OCR_CHAR_THRESHOLD=50      # avg chars/page below this → OCR
export MAX_UPLOAD_MB=100
```

### 3. Run

```bash
uvicorn main:app --reload --port 8000 --app-dir tests
```

Open the interactive docs at <http://localhost:8000/docs>.

### 4. Try the pipeline

```bash
curl -X POST http://localhost:8000/process \
  -F "template_file=@my_template.docx" \
  -F "draft_file=@messy_draft.pdf" \
  -F "domain_profile_id=pharma" \
  -F "output_format=pdf" \
  -o result.json
```

The response includes:

- `fingerprint` — structural read of the template
- `structure` — section-tagged draft
- `mapping` — slot → draft-section assignments
- `flags` — compliance gaps
- `diff` — per-slot diff for HITL review
- `artifact_docx_b64` / `artifact_pdf_b64` — base64-encoded final document
- `warnings` — anything that degraded (missing LibreOffice, etc.)

---

## API reference

All endpoints are documented at `/docs` (Swagger UI) and `/redoc`.

| Method | Path | What it does |
|---|---|---|
| `POST` | `/fingerprint/template` | Extract a `TemplateFingerprint` from a `.docx`/`.pdf`. |
| `POST` | `/structure/draft` | Convert a `.docx`/`.pdf`/`.txt` draft into a `DraftStructure`. |
| `POST` | `/process` | **End-to-end:** template + draft → `ProcessJobResult` with diff + artifact. |
| `POST` | `/review/diff` | Apply reviewer accept/edit/reject decisions; returns the final file. |
| `POST` | `/extract/word` | (Legacy) Single-doc content + styling JSON. |
| `POST` | `/extract/pdf` | (Legacy) Single-doc content + styling JSON. |
| `POST` | `/apply/docx` | (Legacy) Send JSON, get a generated `.docx`. |
| `POST` | `/apply/style-transfer` | **Apply any document's look onto another's content** (see below). |
| `GET`  | `/health` | Liveness check. |

---

## Style transfer — apply any document's look to any document

`POST /apply/style-transfer` (engine: [`style_engine.py`](tests/style_engine.py))
takes a **content** document (whose text/structure you keep) and a **style
source** (whose visual identity you want), and returns the content wearing
the source's look. It edits the content document's OOXML package **in place**
— it never rebuilds from a JSON intermediate — so **every paragraph, table,
image and list is preserved** and it scales to very large documents.

```bash
curl -X POST http://localhost:8000/apply/style-transfer \
  -F "content_source=@report.docx" \
  -F "style_source=@brand_letter.pdf" \
  -F "normalize_fonts=true" \
  -F "promote_headings=true" \
  -o styled.docx
```

Two paths, chosen automatically from the style source's type:

- **DOCX style source** → transplants the source's `styles.xml` (merged by
  styleId, source wins), `docDefaults`, and `theme1.xml` into the content
  package. Maximum fidelity, zero content loss.
- **PDF style source** → infers a **StyleProfile** via PyMuPDF (body
  font/size/colour, justified-vs-ragged alignment, page margins, heading
  scale, accent colour) and applies it to the content document's named
  styles, `docDefaults`, and page margins.

Options:
- `normalize_fonts` (default `true`) — rewrites every non-heading style's
  font to the source body font and clears direct run-level font overrides,
  so mixed-font content (e.g. stray Times New Roman / Helvetica runs) becomes
  uniform. Bold/italic/colour emphasis is preserved.
- `promote_headings` (default `true`) — uses **gpt-5-chat** (falls back to a
  heuristic offline) to detect paragraphs that are *visually* headings but
  authored as plain bold text, and assigns them real `Heading n` styles so
  they pick up the source's heading treatment.

> Note: the content document must be a `.docx` (its OOXML is edited directly).
> The style source may be `.docx` or `.pdf`.

The older `formater_apply.style_transfer(content_json, styling_json)` is
**deprecated** — it rebuilt from JSON and was lossy. Use the engine instead.

---

## Authoring templates

You have two ways to mark up a template `.docx`:

**A. Heading-driven (zero setup).** Just write the template with normal
headings. The pipeline replaces the body paragraphs *between* each
heading and the next, leaving the heading's font/color/size untouched.
This is the easiest path — no Jinja required.

**B. Jinja markers (`docxtpl`).** Put `{{ slot_id }}` placeholders in body
paragraphs. The pipeline renders straight into them with full type
control. Slot IDs are derived from the heading text — slugified to
`snake_case`. Use the `/fingerprint/template` endpoint to see exactly
which slot IDs your template will produce.

---

## Domain Profiles

A Domain Profile is a JSON file at
`tests/domain_profiles/<id>.json`:

```json
{
  "name": "Pharmaceutical Industry Report",
  "corpus_path": "pharma_corpus",
  "glossary": {
    "GLP-1": "glucagon-like peptide-1 receptor agonists ...",
    "ADC":   "antibody-drug conjugates"
  },
  "format_rules": [
    "must include: source citations",
    "Section titles use Title Case."
  ]
}
```

- **`glossary`** — terms the rewriter must preserve verbatim.
- **`corpus_path`** — directory of `.txt` files indexed via BM25 for RAG.
- **`format_rules`** — `must include: X` rules become compliance flags.

Drop new profiles in the same folder and reference them by ID in the
`domain_profile_id` form field on `/process`.

---

## Run the test suite

```bash
cd tests
python3 test_e2e.py
```

You should see seven passing tests:

- Word round-trip (extract → apply)
- Style transfer
- JSON reload
- **Template fingerprint** (styles.xml + numbering captured)
- **Full pipeline** (template + draft → emitted v2 with right content per slot)
- **Diff shape** (one entry per template slot)
- **OCR path** (skips gracefully when no OCR backend is installed)

---

## Project layout

```
tests/
├── main.py                 ← FastAPI app + endpoints
├── pipeline.py             ← Sequential orchestrator (LangGraph-swappable)
├── config.py               ← Env-driven settings (one place to monkeypatch)
│
├── word_ext.py             ← Word extractor + template fingerprinter
├── pdf_ext.py              ← PDF extractor + OCR routing + PDF fingerprinter
├── azure_di.py             ← Azure Document Intelligence + Tesseract fallback
│
├── section_mapper.py       ← LLM mapping + TF-IDF fallback (greedy 1:1)
├── rewriter.py             ← Section rewriting + RAG synthesis + compliance
├── rag_client.py           ← Domain Profiles + BM25 retriever
├── llm_client.py           ← Azure OpenAI wrapper (chat_json / chat_text)
│
├── style_engine.py         ← In-place style transfer (PDF/DOCX → DOCX, zero loss)
├── doc_understanding.py    ← LLM element re-classification (headings/lists)
├── template_emitter.py     ← docxtpl rendering + heading-walk replacement
├── office_pipeline.py      ← Headless LibreOffice (TOC refresh + PDF export)
├── formater_apply.py       ← JSON→docx applier (native lists, font normalize)
├── models.py               ← All Pydantic schemas
│
├── domain_profiles/
│   ├── pharma.json
│   └── pharma_corpus/      ← Seed reference docs (.txt) for RAG
│
├── scripts/
│   └── bootstrap_libreoffice.sh   ← One-time UpdateLinks=2 patch
│
└── test_e2e.py             ← Round-trip + pipeline tests
```

The top-level `pharma navi spark.html` is a standalone front-end mockup
of the seven-phase UX (Report → Ingest → Insights → Suggest → Review →
Doc v2 → Agent). It is not wired to the backend — open it directly in a
browser to walk through the intended user flow.

---

## How it degrades

The pipeline never hard-fails on a missing optional dependency — instead
it surfaces a `warnings[]` entry on the response:

| Missing | Effect |
|---|---|
| Azure OpenAI | Section mapper uses TF-IDF + stemming. Rewriter returns source text unchanged. RAG returns raw retrieved passages. |
| Azure DI + Tesseract | Scanned PDFs return whatever pdfplumber/PyMuPDF can scrape (may be empty). |
| LibreOffice | `.docx` still emits, but TOC + page numbers won't refresh, and PDF export is skipped. |
| Domain Profile / corpus | RAG returns `[TODO]` placeholders; reviewer must author. |

---

## License

Internal hackathon project. No license declared.

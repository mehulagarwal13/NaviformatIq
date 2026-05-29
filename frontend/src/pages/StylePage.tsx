import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { WizardLayout } from "@/components/wizard/WizardLayout";
import { RunProgress } from "@/components/wizard/RunProgress";
import { NeedsSourcePanel, ErrorPanel } from "@/components/wizard/States";
import {
  PaintBrushIcon,
  FileTextIcon,
  CheckCircleIcon,
  RefreshIcon,
} from "@/components/icons/Icons";
import { useDocument } from "@/context/DocumentContext";
import { startStyle, getStyling, ApiError } from "@/lib/api";
import { useRun } from "@/lib/useRun";
import { pathForStep } from "@/lib/stepRouting";
import type { DocumentStyling } from "@/types/api";

function fontsOf(styling: DocumentStyling | null): string[] {
  if (!styling) return [];
  const set = new Set<string>();
  for (const rs of Object.values(styling.run_styles)) {
    if (rs.font_name) set.add(rs.font_name);
  }
  return [...set].sort();
}

/**
 * Style page (style-update flow).
 *
 * Applies the uploaded style template's formatting to the content document
 * via the `style` flow, with options to normalize fonts and promote
 * headings. Shows a before/after of the detected page setup and fonts, then
 * the rendered output.
 */
export function StylePage() {
  const navigate = useNavigate();
  const { project, source, secondary, runId, setRunId, markComplete, setCurrentStep } =
    useDocument();
  const { run, events, status } = useRun(runId);

  const [normalizeFonts, setNormalizeFonts] = useState(true);
  const [promoteHeadings, setPromoteHeadings] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contentStyle, setContentStyle] = useState<DocumentStyling | null>(null);
  const [templateStyle, setTemplateStyle] = useState<DocumentStyling | null>(null);
  const startedRef = useRef(false);

  // Track current step for resume-on-reopen
  useEffect(() => {
    setCurrentStep("style");
  }, [setCurrentStep]);

  // Background-fetch both stylings for the before/after comparison.
  useEffect(() => {
    if (source) {
      getStyling(source.documentId, source.version)
        .then(setContentStyle)
        .catch(() => {});
    }
  }, [source]);
  useEffect(() => {
    if (secondary) {
      getStyling(secondary.documentId, secondary.version)
        .then(setTemplateStyle)
        .catch(() => {});
    }
  }, [secondary]);

  useEffect(() => {
    if (status === "done") markComplete("style");
  }, [status, markComplete]);

  const apply = useCallback(async () => {
    if (!project || !source || !secondary || startedRef.current) return;
    startedRef.current = true;
    setStarting(true);
    setError(null);
    try {
      const { run_id } = await startStyle(project.id, {
        content_document_id: source.documentId,
        style_document_id: secondary.documentId,
        normalize_fonts: normalizeFonts,
        promote_headings: promoteHeadings,
      });
      setRunId(run_id);
    } catch (e) {
      startedRef.current = false;
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    } finally {
      setStarting(false);
    }
  }, [project, source, secondary, normalizeFonts, promoteHeadings, setRunId]);

  const restart = () => {
    startedRef.current = false;
    setRunId(null);
    setError(null);
  };

  if (!source || !secondary) {
    return (
      <WizardLayout activeKey="style" title="Apply style template">
        <NeedsSourcePanel
          message={
            !source
              ? "Upload the content document to continue."
              : "Upload a style template (a DOCX whose formatting will be applied) on the Upload step."
          }
        />
      </WizardLayout>
    );
  }

  const primaryAction =
    status === "done"
      ? { label: "Continue to Export", onClick: () => navigate(pathForStep("export")) }
      : { label: "Continue", onClick: () => {}, disabled: true };

  return (
    <WizardLayout
      activeKey="style"
      title="Apply style template"
      subtitle="Transfer the template's fonts, headings, and layout onto your content document."
      primaryAction={primaryAction}
    >
      {status === "error" ? (
        <ErrorPanel
          title="Style transfer failed"
          message={run?.error ?? error ?? "The run did not complete."}
          onRetry={restart}
        />
      ) : status === "done" && run ? (
        <div className="mx-auto max-w-xl">
          <div className="nf-card flex flex-col items-center gap-3 p-8 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-inset ring-emerald-100">
              <CheckCircleIcon className="h-6 w-6" />
            </span>
            <h2 className="text-lg font-bold text-ink-800">Style applied</h2>
            <p className="max-w-md text-sm text-ink-500">
              {source.filename} now follows {secondary.filename}'s formatting. Continue to Export to download the result.
            </p>
          </div>
        </div>
      ) : runId ? (
        <div className="mx-auto max-w-2xl">
          <RunProgress run={run} events={events} title="Applying styles…" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Before / after comparison */}
          <div className="lg:col-span-2">
            <div className="nf-card p-5">
              <header className="mb-4 flex items-center gap-2">
                <PaintBrushIcon className="h-4 w-4 text-brand-500" />
                <h2 className="text-sm font-bold text-ink-800">Before → after</h2>
              </header>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <StyleSnapshot
                  label="Content (current)"
                  filename={source.filename}
                  styling={contentStyle}
                />
                <StyleSnapshot
                  label="Template (target)"
                  filename={secondary.filename}
                  styling={templateStyle}
                  accent
                />
              </div>
            </div>
          </div>

          {/* Options + apply */}
          <aside className="space-y-6">
            <div className="nf-card p-5">
              <h3 className="mb-3 text-sm font-bold text-ink-800">Options</h3>
              <div className="space-y-3">
                <Toggle
                  label="Normalize fonts"
                  hint="Replace body fonts with the template's."
                  checked={normalizeFonts}
                  onChange={setNormalizeFonts}
                />
                <Toggle
                  label="Promote headings"
                  hint="Re-map heading levels to the template's styles."
                  checked={promoteHeadings}
                  onChange={setPromoteHeadings}
                />
              </div>
              {error && (
                <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {error}
                </p>
              )}
              <button
                type="button"
                onClick={apply}
                disabled={starting}
                className="nf-btn-primary mt-4 w-full justify-center"
              >
                {starting ? (
                  <RefreshIcon className="h-4 w-4 animate-spin" />
                ) : (
                  <PaintBrushIcon className="h-4 w-4" />
                )}
                {starting ? "Starting…" : "Apply style"}
              </button>
            </div>
          </aside>
        </div>
      )}
    </WizardLayout>
  );
}

function StyleSnapshot({
  label,
  filename,
  styling,
  accent,
}: {
  label: string;
  filename: string;
  styling: DocumentStyling | null;
  accent?: boolean;
}) {
  const fonts = fontsOf(styling);
  const page = styling?.page_style;
  return (
    <div
      className={`rounded-xl border p-4 ${
        accent ? "border-brand-200 bg-brand-50/50" : "border-ink-100 bg-ink-50/40"
      }`}
    >
      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">
        {label}
      </p>
      <p className="mb-3 flex items-center gap-1.5 truncate text-sm font-bold text-ink-800">
        <FileTextIcon className="h-4 w-4 shrink-0 text-ink-400" />
        {filename}
      </p>
      {styling ? (
        <dl className="space-y-1.5 text-[12.5px]">
          <Row label="Page" value={`${page!.width_inches}″ × ${page!.height_inches}″`} />
          <Row
            label="Margins"
            value={`${page!.margins.top_inches}/${page!.margins.left_inches}″`}
          />
          <Row label="Para styles" value={String(Object.keys(styling.paragraph_styles).length)} />
          <div>
            <dt className="text-ink-500">Fonts</dt>
            <dd className="mt-1 flex flex-wrap gap-1">
              {fonts.length ? (
                fonts.slice(0, 6).map((f) => (
                  <span
                    key={f}
                    className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-ink-700 ring-1 ring-inset ring-ink-100"
                  >
                    {f}
                  </span>
                ))
              ) : (
                <span className="text-ink-400">—</span>
              )}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-[12px] text-ink-400">Loading styling…</p>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="text-ink-500">{label}</dt>
      <dd className="font-semibold text-ink-800">{value}</dd>
    </div>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-start gap-3 rounded-lg bg-ink-50/60 px-3 py-2.5 text-left transition-colors hover:bg-ink-50"
    >
      <span
        className={`mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors ${
          checked ? "bg-brand-500" : "bg-ink-300"
        }`}
      >
        <span
          className={`h-4 w-4 rounded-full bg-white transition-transform ${
            checked ? "translate-x-4" : "translate-x-0"
          }`}
        />
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold text-ink-800">{label}</span>
        <span className="block text-[12px] text-ink-500">{hint}</span>
      </span>
    </button>
  );
}

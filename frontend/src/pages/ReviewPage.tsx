import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { WizardLayout } from "@/components/wizard/WizardLayout";
import { RunProgress } from "@/components/wizard/RunProgress";
import { NeedsSourcePanel, ErrorPanel } from "@/components/wizard/States";
import {
  SparklesIcon,
  MagicWandIcon,
  CheckCircleIcon,
  RefreshIcon,
  ArrowRightIcon,
} from "@/components/icons/Icons";
import { useDocument } from "@/context/DocumentContext";
import { startRegenerate, resumeRun, ApiError } from "@/lib/api";
import { useRun } from "@/lib/useRun";
import { pathForStep } from "@/lib/stepRouting";
import type { ReviewDiff } from "@/types/api";

/**
 * Page 3 (second-version flow) — Review.
 *
 * Starts the `regenerate` flow against the uploaded draft, streams the
 * agents' progress, then pauses at the human-in-the-loop diff so the user
 * can accept or edit each proposed section before the document is rendered
 * on the Generate step.
 */
export function ReviewPage() {
  const navigate = useNavigate();
  const { project, source, secondary, runId, setRunId, markComplete, setCurrentStep } =
    useDocument();
  const { run, events, status } = useRun(runId);

  const [suggestions, setSuggestions] = useState("");
  const [starting, setStarting] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const startedRef = useRef(false);

  // Track current step for resume-on-reopen
  useEffect(() => {
    setCurrentStep("review");
  }, [setCurrentStep]);

  const startRun = useCallback(async () => {
    if (!project || !source || startedRef.current) return;
    startedRef.current = true;
    setStarting(true);
    setError(null);
    try {
      const { run_id } = await startRegenerate(project.id, {
        draft_document_id: source.documentId,
        template_document_id: secondary?.documentId,
        user_suggestions: suggestions.trim() || null,
      });
      setRunId(run_id);
    } catch (e) {
      startedRef.current = false;
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    } finally {
      setStarting(false);
    }
  }, [project, source, secondary, suggestions, setRunId]);

  const submitReview = useCallback(async () => {
    if (!runId || !run) return;
    setResuming(true);
    setError(null);
    try {
      const decisions = run.diff.map((d) => ({
        slot_id: d.slot_id,
        accepted: true,
        reviewer_edit: edits[d.slot_id] ?? d.proposed,
      }));
      await resumeRun(runId, decisions);
      markComplete("review");
      navigate(pathForStep("generate"));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
      setResuming(false);
    }
  }, [runId, run, edits, markComplete, navigate]);

  const restart = () => {
    startedRef.current = false;
    setRunId(null);
    setEdits({});
    setError(null);
  };

  if (!source) {
    return (
      <WizardLayout activeKey="review" title="Review changes">
        <NeedsSourcePanel />
      </WizardLayout>
    );
  }

  const primaryAction =
    status === "hitl"
      ? {
          label: resuming ? "Generating…" : "Approve & generate",
          onClick: submitReview,
          disabled: resuming,
        }
      : status === "done"
      ? {
          label: "View generated document",
          onClick: () => navigate(pathForStep("generate")),
        }
      : { label: "Continue", onClick: () => {}, disabled: true };

  return (
    <WizardLayout
      activeKey="review"
      title="Review changes"
      subtitle="The agents draft a revised version of your document. Approve or edit each proposed section before it's rendered."
      primaryAction={primaryAction}
    >
      {/* Pre-run: collect optional guidance and kick off the flow. */}
      {!runId && (
        <div className="mx-auto max-w-2xl">
          <div className="nf-card p-6">
            <header className="mb-4 flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-500 ring-1 ring-inset ring-brand-100">
                <MagicWandIcon className="h-6 w-6" />
              </span>
              <div>
                <h2 className="text-base font-bold text-ink-800">
                  Generate a revised version
                </h2>
                <p className="text-[13px] text-ink-500">
                  We'll rewrite{" "}
                  <span className="font-medium">{source.filename}</span> section
                  by section, preserving its structure.
                </p>
              </div>
            </header>
            <label
              htmlFor="suggestions"
              className="mb-1.5 block text-[12px] font-semibold uppercase tracking-wider text-ink-500"
            >
              Change requests (optional)
            </label>
            <textarea
              id="suggestions"
              value={suggestions}
              onChange={(e) => setSuggestions(e.target.value)}
              rows={4}
              placeholder="e.g. Tighten the executive summary, update the safety section to reflect the latest results, and use a more formal tone."
              className="w-full resize-y rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-800 placeholder:text-ink-400 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
            {error && (
              <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={startRun}
              disabled={starting}
              className="nf-btn-primary mt-4 w-full justify-center"
            >
              {starting ? (
                <RefreshIcon className="h-4 w-4 animate-spin" />
              ) : (
                <SparklesIcon className="h-4 w-4" />
              )}
              {starting ? "Starting…" : "Generate revised draft"}
            </button>
          </div>
        </div>
      )}

      {/* Running (before the review gate). */}
      {runId && status !== "hitl" && status !== "done" && status !== "error" && (
        <div className="mx-auto max-w-2xl">
          <RunProgress run={run} events={events} title="Drafting revised version…" />
        </div>
      )}

      {/* Error. */}
      {runId && status === "error" && (
        <ErrorPanel
          title="Generation failed"
          message={run?.error ?? error ?? "The run did not complete."}
          onRetry={restart}
        />
      )}

      {/* Already generated (returning to this step). */}
      {runId && status === "done" && (
        <div className="mx-auto max-w-2xl">
          <div className="nf-card flex flex-col items-center gap-3 p-8 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-inset ring-emerald-100">
              <CheckCircleIcon className="h-6 w-6" />
            </span>
            <h2 className="text-lg font-bold text-ink-800">Revision generated</h2>
            <p className="max-w-md text-sm text-ink-500">
              Your reviewed changes have been applied and the document was rendered.
            </p>
            <button
              type="button"
              onClick={() => navigate(pathForStep("generate"))}
              className="nf-btn-primary"
            >
              View generated document
              <ArrowRightIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* HITL — the diff review. */}
      {runId && status === "hitl" && run && (
        <div className="space-y-5">
          <div className="flex flex-col gap-2 rounded-xl bg-brand-50/70 px-4 py-3 text-[13px] text-brand-800 ring-1 ring-inset ring-brand-100 sm:flex-row sm:items-center sm:justify-between">
            <span className="inline-flex items-center gap-2 font-semibold">
              <SparklesIcon className="h-4 w-4" />
              {run.diff.length} proposed{" "}
              {run.diff.length === 1 ? "change" : "changes"} ready for review
            </span>
            <span className="text-brand-700/80">
              Edit any section inline; your final text is what gets rendered.
            </span>
          </div>

          {run.diff.length === 0 ? (
            <div className="nf-card p-6 text-center text-sm text-ink-500">
              No section-level changes were proposed. You can proceed to render
              the document as-is.
            </div>
          ) : (
            <ul className="space-y-4">
              {run.diff.map((d) => (
                <DiffCard
                  key={d.slot_id}
                  diff={d}
                  value={edits[d.slot_id] ?? d.proposed}
                  onChange={(v) =>
                    setEdits((prev) => ({ ...prev, [d.slot_id]: v }))
                  }
                  onReset={() =>
                    setEdits((prev) => {
                      const next = { ...prev };
                      delete next[d.slot_id];
                      return next;
                    })
                  }
                  onUseOriginal={() =>
                    setEdits((prev) => ({ ...prev, [d.slot_id]: d.original }))
                  }
                />
              ))}
            </ul>
          )}

          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          )}
        </div>
      )}
    </WizardLayout>
  );
}

function DiffCard({
  diff,
  value,
  onChange,
  onReset,
  onUseOriginal,
}: {
  diff: ReviewDiff;
  value: string;
  onChange: (v: string) => void;
  onReset: () => void;
  onUseOriginal: () => void;
}) {
  const edited = value !== diff.proposed;
  return (
    <li className="nf-card p-5">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-ink-800">
          {diff.title || diff.slot_id}
        </h3>
        <div className="flex items-center gap-2">
          {edited && (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
              edited
            </span>
          )}
          <button
            type="button"
            onClick={onUseOriginal}
            className="nf-btn-ghost px-2 py-1 text-[12px]"
          >
            Use original
          </button>
          <button
            type="button"
            onClick={onReset}
            className="nf-btn-ghost px-2 py-1 text-[12px]"
          >
            Reset to proposed
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-500">
            Original
          </p>
          <div className="max-h-56 overflow-auto rounded-lg bg-ink-50/70 px-3 py-2 text-[13px] leading-relaxed text-ink-600">
            {diff.original ? (
              diff.original
            ) : (
              <span className="italic text-ink-400">(empty)</span>
            )}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-500">
            Revised (editable)
          </p>
          <textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            rows={Math.min(12, Math.max(4, Math.ceil(value.length / 64)))}
            className="w-full resize-y rounded-lg border border-ink-200 bg-white px-3 py-2 text-[13px] leading-relaxed text-ink-800 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>
      </div>

      {diff.sources && diff.sources.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">
            Sources
          </span>
          {diff.sources.map((s, i) => (
            <span
              key={i}
              className="rounded-full bg-ink-50 px-2 py-0.5 text-[11px] font-medium text-ink-600 ring-1 ring-inset ring-ink-100"
            >
              {s}
            </span>
          ))}
        </div>
      )}
    </li>
  );
}

import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { WizardLayout } from "@/components/wizard/WizardLayout";
import { RunProgress } from "@/components/wizard/RunProgress";
import { DocumentRenderer } from "@/components/wizard/DocumentRenderer";
import { ArtifactDownloads } from "@/components/wizard/ArtifactDownloads";
import { NeedsSourcePanel, ErrorPanel } from "@/components/wizard/States";
import {
  CheckCircleIcon,
  MagicWandIcon,
  ArrowRightIcon,
  FileTextIcon,
  ExpandIcon,
  RefreshIcon,
  ToggleIcon,
} from "@/components/icons/Icons";
import { useDocument } from "@/context/DocumentContext";
import { useRun } from "@/lib/useRun";
import { pathForStep } from "@/lib/stepRouting";
import { sectionChanged } from "@/lib/docBlocks";

/**
 * Result page (formerly "Generate").
 *
 * When the run completes, shows a side-by-side comparison of the
 * original document (V1) and the updated/generated document with
 * formatted rendering and diff highlighting.
 */
export function GeneratePage() {
  const navigate = useNavigate();
  const { source, runId, markComplete, setCurrentStep } = useDocument();
  const { run, events, status } = useRun(runId);

  const [showHighlights, setShowHighlights] = useState(true);
  const [expandedPanel, setExpandedPanel] = useState<
    "original" | "proposed" | null
  >(null);

  // Track current step for resume-on-reopen
  useEffect(() => {
    setCurrentStep("generate");
  }, [setCurrentStep]);

  useEffect(() => {
    if (status === "done") markComplete("generate");
  }, [status, markComplete]);

  if (!source) {
    return (
      <WizardLayout activeKey="generate" title="Result">
        <NeedsSourcePanel />
      </WizardLayout>
    );
  }

  // No run started yet — the user needs to go through Review first.
  if (!runId) {
    return (
      <WizardLayout activeKey="generate" title="Result">
        <div className="mx-auto max-w-xl">
          <div className="nf-card flex flex-col items-center gap-3 p-8 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-500 ring-1 ring-inset ring-brand-100">
              <MagicWandIcon className="h-6 w-6" />
            </span>
            <h2 className="text-lg font-bold text-ink-800">Nothing to show yet</h2>
            <p className="max-w-md text-sm text-ink-500">
              Review and approve the proposed changes first — results appear
              once you submit your review.
            </p>
            <Link to={pathForStep("review")} className="nf-btn-primary">
              Go to Review
              <ArrowRightIcon className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </WizardLayout>
    );
  }

  // Build the primary action for the footer.
  const primaryAction =
    status === "done"
      ? {
          label: "Continue to Export",
          onClick: () => navigate(pathForStep("export")),
        }
      : { label: "Continue", onClick: () => {}, disabled: true };

  // ── Non-done states ──────────────────────────────────────────────
  if (status === "error") {
    return (
      <WizardLayout
        activeKey="generate"
        title="Result"
        subtitle="Compare your original and updated documents side by side."
        primaryAction={primaryAction}
      >
        <ErrorPanel
          title="Rendering failed"
          message={run?.error ?? "The document could not be rendered."}
          onRetry={() => navigate(pathForStep("review"))}
        />
      </WizardLayout>
    );
  }

  if (status === "hitl") {
    return (
      <WizardLayout
        activeKey="generate"
        title="Result"
        subtitle="Compare your original and updated documents side by side."
        primaryAction={primaryAction}
      >
        <div className="mx-auto max-w-xl">
          <div className="nf-card flex flex-col items-center gap-3 p-8 text-center">
            <h2 className="text-lg font-bold text-ink-800">Awaiting your review</h2>
            <p className="max-w-md text-sm text-ink-500">
              This document is paused at the review gate. Approve the changes to
              render it.
            </p>
            <Link to={pathForStep("review")} className="nf-btn-primary">
              Go to Review
              <ArrowRightIcon className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </WizardLayout>
    );
  }

  if (status !== "done" || !run) {
    return (
      <WizardLayout
        activeKey="generate"
        title="Result"
        subtitle="Rendering your reviewed revision into a formatted document."
        primaryAction={primaryAction}
      >
        <div className="mx-auto max-w-2xl">
          <RunProgress run={run} events={events} title="Rendering document…" />
        </div>
      </WizardLayout>
    );
  }

  // ── Done — show the comparison view ──────────────────────────────

  const sectionCount = run.diff.length;
  const changeCount = run.diff.filter((d) =>
    sectionChanged(d.original, d.proposed)
  ).length;
  const hasContent = sectionCount > 0;

  return (
    <WizardLayout
      activeKey="generate"
      title="Result"
      subtitle="Compare your original and updated documents side by side."
      primaryAction={primaryAction}
      headerActions={
        <div className="flex items-center gap-2">
          {/* Highlight toggle */}
          <button
            type="button"
            onClick={() => setShowHighlights((v) => !v)}
            className={`nf-btn-ghost gap-1.5 ${
              showHighlights ? "text-brand-600" : ""
            }`}
            aria-pressed={showHighlights}
            title={showHighlights ? "Hide highlights" : "Show highlights"}
          >
            <ToggleIcon
              className="h-5 w-5"
              on={showHighlights}
            />
            <span className="text-[13px]">
              {showHighlights ? "Highlights On" : "Highlights Off"}
            </span>
          </button>
        </div>
      }
    >
      {/* Summary bar */}
      <div className="mb-5 flex flex-col gap-2 rounded-xl bg-brand-50/60 px-4 py-3 text-[13px] text-brand-800 ring-1 ring-inset ring-brand-100 sm:flex-row sm:items-center sm:justify-between">
        <span className="inline-flex items-center gap-2 font-semibold">
          <CheckCircleIcon className="h-4 w-4 text-emerald-600" />
          Document generated successfully — {changeCount} section
          {changeCount !== 1 ? "s" : ""} updated
        </span>
        <span className="text-brand-700/80 text-[12px]">
          {showHighlights ? (
            <>
              <span className="inline-block w-3 h-3 rounded-sm bg-amber-200/80 mr-1 align-middle" />
              Modified in original
              <span className="mx-2 text-brand-300">|</span>
              <span className="inline-block w-3 h-3 rounded-sm bg-emerald-200/80 mr-1 align-middle" />
              New in updated
            </>
          ) : (
            "Highlights off — showing clean documents"
          )}
        </span>
      </div>

      {/* Side-by-side panels */}
      <div
        className={`grid gap-5 ${
          expandedPanel
            ? "grid-cols-1"
            : "grid-cols-1 lg:grid-cols-2"
        }`}
      >
        {/* LEFT: Original document */}
        {expandedPanel !== "proposed" && (
          <div className="nf-card overflow-hidden flex flex-col">
            {/* Panel header */}
            <div className="flex items-center justify-between border-b border-ink-100 bg-ink-50/40 px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-500 ring-1 ring-inset ring-brand-100">
                  <FileTextIcon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink-800 truncate">
                    {source.filename}
                  </p>
                  <p className="text-[11px] text-ink-500">
                    Original Document (Version 1)
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <span className="rounded-md bg-brand-100 px-2 py-0.5 text-[11px] font-bold text-brand-700 uppercase">
                  {source.kind.toUpperCase()}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setExpandedPanel(
                      expandedPanel === "original" ? null : "original"
                    )
                  }
                  className="nf-btn-ghost p-1.5"
                  title={
                    expandedPanel === "original"
                      ? "Exit fullscreen"
                      : "Expand panel"
                  }
                >
                  <ExpandIcon className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Document content */}
            <div
              className="flex-1 overflow-auto"
              style={{ maxHeight: expandedPanel ? "70vh" : "65vh" }}
            >
              {hasContent ? (
                <DocumentRenderer
                  diffs={run.diff}
                  mode="original"
                  showHighlights={showHighlights}
                  filename={source.filename}
                />
              ) : (
                <div className="flex items-center justify-center py-20">
                  <p className="text-sm text-ink-400 italic">
                    No content changes were made
                  </p>
                </div>
              )}
            </div>

            {/* Panel footer */}
            <div className="border-t border-ink-100 bg-ink-50/30 px-4 py-2 flex items-center justify-between">
              <span className="text-[11px] text-ink-500">
                {sectionCount} section{sectionCount !== 1 ? "s" : ""}
              </span>
              {showHighlights && (
                <div className="flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 rounded-sm bg-amber-200/80" />
                  <span className="text-[11px] text-ink-500">
                    Modified content
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* RIGHT: Updated document */}
        {expandedPanel !== "original" && (
          <div className="nf-card overflow-hidden flex flex-col">
            {/* Panel header */}
            <div className="flex items-center justify-between border-b border-ink-100 bg-ink-50/40 px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 ring-1 ring-inset ring-emerald-100">
                  <CheckCircleIcon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink-800 truncate">
                    {source.filename.replace(
                      /(\.[^.]+)$/,
                      "_v2$1"
                    )}
                  </p>
                  <p className="text-[11px] text-ink-500">
                    Updated Document
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                  {changeCount} CHANGES
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setExpandedPanel(
                      expandedPanel === "proposed" ? null : "proposed"
                    )
                  }
                  className="nf-btn-ghost p-1.5"
                  title={
                    expandedPanel === "proposed"
                      ? "Exit fullscreen"
                      : "Expand panel"
                  }
                >
                  <ExpandIcon className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Document content */}
            <div
              className="flex-1 overflow-auto"
              style={{ maxHeight: expandedPanel ? "70vh" : "65vh" }}
            >
              {hasContent ? (
                <DocumentRenderer
                  diffs={run.diff}
                  mode="proposed"
                  showHighlights={showHighlights}
                  filename={source.filename.replace(
                    /(\.[^.]+)$/,
                    "_v2$1"
                  )}
                />
              ) : (
                <div className="flex items-center justify-center py-20">
                  <p className="text-sm text-ink-400 italic">
                    No content changes were made
                  </p>
                </div>
              )}
            </div>

            {/* Panel footer */}
            <div className="border-t border-ink-100 bg-ink-50/30 px-4 py-2 flex items-center justify-between">
              <span className="text-[11px] text-ink-500">
                {sectionCount} section{sectionCount !== 1 ? "s" : ""}
              </span>
              {showHighlights && (
                <div className="flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 rounded-sm bg-emerald-200/80" />
                  <span className="text-[11px] text-ink-500">
                    New content
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom action bar */}
      <div className="mt-5 flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigate(pathForStep("review"))}
          className="nf-btn-ghost"
        >
          <RefreshIcon className="h-4 w-4" />
          Rerun
        </button>

        {run.artifacts.length > 0 && (
          <div className="max-w-md">
            <ArtifactDownloads run={run} />
          </div>
        )}
      </div>
    </WizardLayout>
  );
}

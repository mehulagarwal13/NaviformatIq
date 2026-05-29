import { useMemo } from "react";
import { CheckCircleIcon, RefreshIcon } from "@/components/icons/Icons";
import type { RunDetail, RunEvent } from "@/types/api";

/** Friendly labels for the LangGraph node names the backend streams. */
const NODE_LABELS: Record<string, string> = {
  ingestion_router: "Ingesting documents",
  template_parser: "Parsing template structure",
  draft_parser: "Parsing draft content",
  structure_mapper: "Mapping sections",
  rag_retriever: "Retrieving domain knowledge",
  content_generator: "Generating content",
  rules_compliance: "Checking compliance rules",
  coverage_validator: "Validating coverage",
  diff_builder: "Building change diff",
  style_apply: "Applying styles",
  docx_writer: "Rendering document",
  review_gate: "Awaiting review",
  system: "Run",
};

function label(node: string): string {
  return NODE_LABELS[node] ?? node.replace(/_/g, " ");
}

/**
 * Renders the live progress of a flow run as a node timeline. Driven by the
 * persisted `run.traces` (authoritative completed steps) and the live SSE
 * `events` (for the in-flight step).
 */
export function RunProgress({
  run,
  events,
  title = "Working…",
}: {
  run: RunDetail | null;
  events: RunEvent[];
  title?: string;
}) {
  const steps = useMemo(() => {
    // Ordered, de-duplicated node names from persisted traces.
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const t of run?.traces ?? []) {
      if (t.agent && t.agent !== "system" && !seen.has(t.agent)) {
        seen.add(t.agent);
        ordered.push(t.agent);
      }
    }
    // Fold in live events not yet persisted.
    for (const e of events) {
      if (e.agent && e.agent !== "system" && !seen.has(e.agent)) {
        seen.add(e.agent);
        ordered.push(e.agent);
      }
    }
    return ordered;
  }, [run, events]);

  const active = run?.status === "running" || run?.status === "pending";
  const current = steps[steps.length - 1];

  return (
    <div className="nf-card p-6">
      <header className="mb-4 flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-500 ring-1 ring-inset ring-brand-100">
          <RefreshIcon className={`h-5 w-5 ${active ? "animate-spin" : ""}`} />
        </span>
        <div>
          <h2 className="text-sm font-bold text-ink-800">{title}</h2>
          <p className="text-[12px] text-ink-500">
            {active
              ? "This can take a moment while the agents run."
              : "Pipeline finished."}
          </p>
        </div>
      </header>

      {steps.length === 0 ? (
        <p className="rounded-lg bg-ink-50/60 px-3 py-3 text-center text-xs text-ink-500">
          Starting the pipeline…
        </p>
      ) : (
        <ol className="space-y-1.5">
          {steps.map((node, i) => {
            const isCurrent = active && node === current && i === steps.length - 1;
            return (
              <li
                key={node}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] ${
                  isCurrent ? "bg-brand-50 text-brand-800" : "text-ink-700"
                }`}
              >
                {isCurrent ? (
                  <RefreshIcon className="h-4 w-4 shrink-0 animate-spin text-brand-500" />
                ) : (
                  <CheckCircleIcon className="h-4 w-4 shrink-0 text-emerald-600" />
                )}
                <span className="font-medium">{label(node)}</span>
              </li>
            );
          })}
        </ol>
      )}

      {run?.warnings && run.warnings.length > 0 && (
        <ul className="mt-4 space-y-1.5">
          {run.warnings.map((w, i) => (
            <li
              key={i}
              className="rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-800"
            >
              {w}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

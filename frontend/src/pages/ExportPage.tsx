import { useEffect } from "react";
import { Link } from "react-router-dom";
import { WizardLayout } from "@/components/wizard/WizardLayout";
import { ArtifactDownloads } from "@/components/wizard/ArtifactDownloads";
import { RunProgress } from "@/components/wizard/RunProgress";
import { NeedsSourcePanel, ErrorPanel } from "@/components/wizard/States";
import {
  CheckCircleIcon,
  DownloadIcon,
  FileTextIcon,
  ShieldCheckIcon,
} from "@/components/icons/Icons";
import { useDocument } from "@/context/DocumentContext";
import { useRun } from "@/lib/useRun";
import { pathForStep } from "@/lib/stepRouting";
import type { RunDetail } from "@/types/api";

function buildComplianceReport(run: RunDetail, filename: string): string {
  const score =
    run.compliance_score != null ? `${Math.round(run.compliance_score * 100)}%` : "n/a";
  const lines: string[] = [
    `Compliance Report`,
    `=================`,
    ``,
    `Document: ${filename}`,
    `Domain:   ${run.domain_id ?? "—"}`,
    `Score:    ${score}`,
    ``,
  ];
  if (run.coverage) {
    lines.push(
      `Coverage`,
      `--------`,
      `Required sections: ${run.coverage.required_total ?? 0}`,
      `Filled:            ${run.coverage.filled?.length ?? 0}`,
      `Missing:           ${run.coverage.missing?.length ?? 0}`,
      ``
    );
  }
  lines.push(`Findings (${run.flags.length})`, `--------`);
  if (run.flags.length === 0) {
    lines.push(`No issues found.`);
  } else {
    run.flags.forEach((f, i) =>
      lines.push(`${i + 1}. [${f.kind}] ${f.slot_id}: ${f.note}`)
    );
  }
  return lines.join("\n");
}

function downloadText(text: string, filename: string) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Export page — the terminal step for every workflow.
 *
 * Surfaces the finished run: rendered documents to download (regenerate /
 * style), or a downloadable findings report (compliance check).
 */
export function ExportPage() {
  const { source, runId, markComplete, setCurrentStep } = useDocument();
  const { run, events, status } = useRun(runId);

  // Track current step for resume-on-reopen
  useEffect(() => {
    setCurrentStep("export");
  }, [setCurrentStep]);

  useEffect(() => {
    if (status === "done") markComplete("export");
  }, [status, markComplete]);

  if (!source) {
    return (
      <WizardLayout activeKey="export" title="Export" hideFooter>
        <NeedsSourcePanel />
      </WizardLayout>
    );
  }

  if (!runId) {
    return (
      <WizardLayout activeKey="export" title="Export">
        <div className="mx-auto max-w-xl">
          <div className="nf-card flex flex-col items-center gap-3 p-8 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-500 ring-1 ring-inset ring-brand-100">
              <DownloadIcon className="h-6 w-6" />
            </span>
            <h2 className="text-lg font-bold text-ink-800">Nothing to export yet</h2>
            <p className="max-w-md text-sm text-ink-500">
              Complete the workflow's previous steps to produce an output to export.
            </p>
            <Link to={pathForStep("extract")} className="nf-btn-primary">
              Back to the workflow
            </Link>
          </div>
        </div>
      </WizardLayout>
    );
  }

  if (status === "error") {
    return (
      <WizardLayout activeKey="export" title="Export" hideFooter>
        <ErrorPanel
          title="Run failed"
          message={run?.error ?? "The run did not complete, so there is nothing to export."}
        />
      </WizardLayout>
    );
  }

  if (status !== "done" || !run) {
    return (
      <WizardLayout activeKey="export" title="Export" hideFooter>
        <div className="mx-auto max-w-2xl">
          <RunProgress run={run} events={events} title="Finishing up…" />
        </div>
      </WizardLayout>
    );
  }

  const isComplianceCheck = run.flow === "compliance" && run.artifacts.length === 0;
  const changeCount = run.diff.length;
  const score =
    run.compliance_score != null ? `${Math.round(run.compliance_score * 100)}%` : null;

  return (
    <WizardLayout
      activeKey="export"
      title="Export"
      subtitle="Your file is ready. Download the result below, or continue to Chat to refine it further."
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Output / download */}
        <div className="lg:col-span-2">
          <div className="nf-card p-6">
            <header className="mb-4 flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-inset ring-emerald-100">
                <CheckCircleIcon className="h-6 w-6" />
              </span>
              <div>
                <h2 className="text-base font-bold text-ink-800">Ready to download</h2>
                <p className="text-[13px] text-ink-500">
                  {isComplianceCheck
                    ? "Export the compliance findings as a report."
                    : "Your rendered document is ready."}
                </p>
              </div>
            </header>

            {isComplianceCheck ? (
              <button
                type="button"
                onClick={() =>
                  downloadText(
                    buildComplianceReport(run, source.filename),
                    `compliance-report-${source.filename.replace(/\.[^.]+$/, "")}.txt`
                  )
                }
                className="flex w-full items-center gap-3 rounded-lg border border-ink-100 bg-white px-4 py-3 text-left transition-colors hover:bg-ink-50"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-500 ring-1 ring-inset ring-brand-100">
                  <ShieldCheckIcon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-ink-800">
                    Compliance report
                  </span>
                  <span className="block text-[12px] text-ink-500">
                    {run.flags.length} findings · score {score ?? "n/a"}
                  </span>
                </span>
                <DownloadIcon className="h-4 w-4 text-ink-400" />
              </button>
            ) : (
              <ArtifactDownloads run={run} />
            )}
          </div>
        </div>

        {/* Summary */}
        <aside>
          <div className="nf-card p-5">
            <h3 className="mb-3 text-sm font-bold text-ink-800">Summary</h3>
            <dl className="space-y-2.5 text-[13px]">
              <SummaryRow icon={<FileTextIcon className="h-4 w-4" />} label="Document" value={source.filename} />
              <SummaryRow label="Workflow" value={run.flow} />
              {run.mode && <SummaryRow label="Mode" value={run.mode} />}
              {score && <SummaryRow label="Compliance" value={score} />}
              {changeCount > 0 && (
                <SummaryRow label="Sections changed" value={String(changeCount)} />
              )}
              {run.warnings.length > 0 && (
                <SummaryRow label="Warnings" value={String(run.warnings.length)} />
              )}
            </dl>
          </div>
        </aside>
      </div>
    </WizardLayout>
  );
}

function SummaryRow({
  icon,
  label,
  value,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="flex items-center gap-2 text-ink-500">
        {icon}
        {label}
      </dt>
      <dd className="min-w-0 truncate font-semibold text-ink-800">{value}</dd>
    </div>
  );
}

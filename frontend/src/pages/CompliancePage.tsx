import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { WizardLayout } from "@/components/wizard/WizardLayout";
import { RunProgress } from "@/components/wizard/RunProgress";
import { NeedsSourcePanel, ErrorPanel } from "@/components/wizard/States";
import {
  ShieldCheckIcon,
  CheckCircleIcon,
  AlertTriangleIcon,
  RefreshIcon,
} from "@/components/icons/Icons";
import { useDocument } from "@/context/DocumentContext";
import { startCompliance, listDomains, ApiError } from "@/lib/api";
import { useRun } from "@/lib/useRun";
import { pathForStep } from "@/lib/stepRouting";
import type { ComplianceFlag, DomainRead, RunDetail } from "@/types/api";

type Triage = "open" | "resolved" | "ignored";

// Full literal class strings (Tailwind JIT can't see interpolated names).
const SEVERITY: Record<string, { label: string; badge: string }> = {
  missing: { label: "Critical", badge: "bg-rose-100 text-rose-700" },
  length: { label: "Warning", badge: "bg-amber-100 text-amber-700" },
  format: { label: "Format", badge: "bg-amber-100 text-amber-700" },
  guidance: { label: "Guidance", badge: "bg-brand-100 text-brand-700" },
};
const DEFAULT_SEVERITY = { label: "Issue", badge: "bg-ink-100 text-ink-600" };

function severityOf(kind: string) {
  return SEVERITY[kind] ?? DEFAULT_SEVERITY;
}

function scoreFor(run: RunDetail | null): number | null {
  if (!run) return null;
  if (run.compliance_score != null) return Math.round(run.compliance_score * 100);
  const cov = run.coverage;
  if (cov?.required_total) {
    const missing = cov.missing?.length ?? 0;
    return Math.round(((cov.required_total - missing) / cov.required_total) * 100);
  }
  return null;
}

/**
 * Compliance page (compliance-check flow).
 *
 * Runs the `compliance` flow in `check` mode against the uploaded document
 * for a chosen domain, then renders the real compliance score, coverage,
 * and findings with reviewer triage.
 */
export function CompliancePage() {
  const navigate = useNavigate();
  const { project, source, runId, setRunId, markComplete, setCurrentStep } = useDocument();
  const { run, events, status } = useRun(runId);

  const [domains, setDomains] = useState<DomainRead[]>([]);
  const [domainId, setDomainId] = useState("pharma");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [triage, setTriage] = useState<Record<number, Triage>>({});
  const startedRef = useRef(false);

  // Track current step for resume-on-reopen
  useEffect(() => {
    setCurrentStep("compliance");
  }, [setCurrentStep]);

  useEffect(() => {
    listDomains()
      .then((d) => {
        setDomains(d);
        if (d.length && !d.some((x) => x.slug === "pharma")) setDomainId(d[0].slug);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (status === "done") markComplete("compliance");
  }, [status, markComplete]);

  const runCheck = useCallback(async () => {
    if (!project || !source || startedRef.current) return;
    startedRef.current = true;
    setStarting(true);
    setError(null);
    try {
      const { run_id } = await startCompliance(project.id, {
        draft_document_id: source.documentId,
        domain_id: domainId,
        mode: "check",
      });
      setRunId(run_id);
    } catch (e) {
      startedRef.current = false;
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    } finally {
      setStarting(false);
    }
  }, [project, source, domainId, setRunId]);

  const restart = () => {
    startedRef.current = false;
    setRunId(null);
    setTriage({});
    setError(null);
  };

  const score = scoreFor(run);

  const openCount = useMemo(() => {
    if (!run) return 0;
    return run.flags.filter((_, i) => (triage[i] ?? "open") === "open").length;
  }, [run, triage]);

  if (!source) {
    return (
      <WizardLayout activeKey="compliance" title="Compliance check">
        <NeedsSourcePanel />
      </WizardLayout>
    );
  }

  const primaryAction =
    status === "done"
      ? { label: "Continue to Export", onClick: () => navigate(pathForStep("export")) }
      : { label: "Continue", onClick: () => {}, disabled: true };

  return (
    <WizardLayout
      activeKey="compliance"
      title="Compliance check"
      subtitle="Review the document against a domain's GxP rules and triage the findings."
      primaryAction={primaryAction}
    >
      {status === "error" ? (
        <ErrorPanel
          title="Compliance check failed"
          message={run?.error ?? error ?? "The run did not complete."}
          onRetry={restart}
        />
      ) : runId && status !== "done" ? (
        <div className="mx-auto max-w-2xl">
          <RunProgress run={run} events={events} title="Running compliance checks…" />
        </div>
      ) : status === "done" && run ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Score + coverage */}
          <section className="space-y-6 lg:col-span-4">
            <div className="nf-card p-5">
              <header className="mb-3 flex items-center gap-2">
                <ShieldCheckIcon className="h-4 w-4 text-brand-500" />
                <h2 className="text-sm font-bold text-ink-800">Compliance score</h2>
              </header>
              <ScoreDonut score={score} />
            </div>
            {run.coverage && (
              <div className="nf-card p-5">
                <h2 className="mb-3 text-sm font-bold text-ink-800">Section coverage</h2>
                <dl className="space-y-2 text-[13px]">
                  <CovRow label="Required sections" value={run.coverage.required_total ?? 0} />
                  <CovRow label="Filled" value={run.coverage.filled?.length ?? 0} />
                  <CovRow
                    label="Missing"
                    value={run.coverage.missing?.length ?? 0}
                    danger={(run.coverage.missing?.length ?? 0) > 0}
                  />
                </dl>
              </div>
            )}
          </section>

          {/* Findings */}
          <section className="lg:col-span-8">
            <div className="nf-card p-5">
              <header className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-ink-800">
                  Findings{" "}
                  <span className="font-normal text-ink-500">
                    ({openCount} open / {run.flags.length} total)
                  </span>
                </h2>
                <span className="rounded-full bg-ink-50 px-2 py-0.5 text-[11px] font-semibold text-ink-600 ring-1 ring-inset ring-ink-100">
                  {run.domain_id ?? domainId}
                </span>
              </header>
              {run.flags.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-lg bg-emerald-50 px-4 py-10 text-center">
                  <CheckCircleIcon className="h-8 w-8 text-emerald-600" />
                  <p className="text-sm font-semibold text-emerald-800">
                    No compliance issues found.
                  </p>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {run.flags.map((f, i) => (
                    <FindingRow
                      key={i}
                      flag={f}
                      status={triage[i] ?? "open"}
                      onStatus={(s) => setTriage((p) => ({ ...p, [i]: s }))}
                    />
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      ) : (
        // Pre-run configuration.
        <div className="mx-auto max-w-xl">
          <div className="nf-card p-6">
            <header className="mb-4 flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-500 ring-1 ring-inset ring-brand-100">
                <ShieldCheckIcon className="h-6 w-6" />
              </span>
              <div>
                <h2 className="text-base font-bold text-ink-800">Run a compliance check</h2>
                <p className="text-[13px] text-ink-500">
                  Check <span className="font-medium">{source.filename}</span> against a
                  domain's rules.
                </p>
              </div>
            </header>
            <label
              htmlFor="domain"
              className="mb-1.5 block text-[12px] font-semibold uppercase tracking-wider text-ink-500"
            >
              Domain
            </label>
            <select
              id="domain"
              value={domainId}
              onChange={(e) => setDomainId(e.target.value)}
              className="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-800 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
            >
              {domains.length === 0 && <option value="pharma">pharma</option>}
              {domains.map((d) => (
                <option key={d.slug} value={d.slug}>
                  {d.name}
                  {d.has_corpus ? " · corpus" : ""}
                </option>
              ))}
            </select>
            {error && (
              <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={runCheck}
              disabled={starting}
              className="nf-btn-primary mt-4 w-full justify-center"
            >
              {starting ? (
                <RefreshIcon className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheckIcon className="h-4 w-4" />
              )}
              {starting ? "Starting…" : "Run compliance check"}
            </button>
          </div>
        </div>
      )}
    </WizardLayout>
  );
}

function FindingRow({
  flag,
  status,
  onStatus,
}: {
  flag: ComplianceFlag;
  status: Triage;
  onStatus: (s: Triage) => void;
}) {
  const sev = severityOf(flag.kind);
  const resolved = status !== "open";
  return (
    <li
      className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 ${
        resolved ? "border-ink-100 bg-ink-50/50 opacity-70" : "border-ink-100 bg-white"
      }`}
    >
      <span
        className={`mt-0.5 inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${sev.badge}`}
      >
        {sev.label}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold text-ink-800">{flag.slot_id}</p>
        <p className="text-[12.5px] text-ink-600">{flag.note}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {(["resolved", "ignored"] as Triage[]).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onStatus(status === s ? "open" : s)}
            className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
              status === s
                ? "bg-brand-500 text-white"
                : "bg-ink-100 text-ink-600 hover:bg-ink-200"
            }`}
          >
            {s === "resolved" ? "Resolve" : "Ignore"}
          </button>
        ))}
      </div>
    </li>
  );
}

function CovRow({
  label,
  value,
  danger,
}: {
  label: string;
  value: number;
  danger?: boolean;
}) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-ink-600">{label}</dt>
      <dd className={`font-bold tabular-nums ${danger ? "text-rose-600" : "text-ink-800"}`}>
        {value}
      </dd>
    </div>
  );
}

function ScoreDonut({ score }: { score: number | null }) {
  const value = score ?? 0;
  const radius = 40;
  const c = 2 * Math.PI * radius;
  const dash = (value / 100) * c;
  const color = value >= 85 ? "#F26722" : value >= 60 ? "#B45309" : "#BE123C";
  return (
    <div className="flex items-center gap-4">
      <svg width="100" height="100" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={radius} stroke="#EEF2F4" strokeWidth="9" fill="none" />
        <circle
          cx="50"
          cy="50"
          r={radius}
          stroke={color}
          strokeWidth="9"
          fill="none"
          strokeDasharray={`${dash} ${c}`}
          strokeLinecap="round"
          transform="rotate(-90 50 50)"
        />
        <text x="50" y="55" textAnchor="middle" fontSize="20" fontWeight="800" fill={color}>
          {score == null ? "—" : `${value}%`}
        </text>
      </svg>
      <div className="min-w-0">
        <p className="text-sm font-bold text-ink-800">Overall</p>
        <p className="mt-0.5 inline-flex items-center gap-1 text-[12px] font-semibold text-ink-500">
          {value >= 85 ? (
            <>
              <CheckCircleIcon className="h-3.5 w-3.5 text-emerald-600" />
              Strong
            </>
          ) : (
            <>
              <AlertTriangleIcon className="h-3.5 w-3.5 text-amber-600" />
              Needs attention
            </>
          )}
        </p>
      </div>
    </div>
  );
}

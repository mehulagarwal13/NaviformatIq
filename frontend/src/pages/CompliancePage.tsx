import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useNavigate } from "react-router-dom";
import { WizardLayout } from "@/components/wizard/WizardLayout";
import { RunProgress } from "@/components/wizard/RunProgress";
import { NeedsSourcePanel, ErrorPanel } from "@/components/wizard/States";
import { Toggle } from "@/components/wizard/Toggle";
import {
  ScoreGauge,
  DimensionBars,
  SectionBars,
  SeverityBar,
  scorePct,
} from "@/components/wizard/Charts";
import {
  ClipboardListIcon,
  RefreshIcon,
  ChevronRightIcon,
  ChevronDownIcon,
  FilterIcon,
  MessageSquareIcon,
} from "@/components/icons/Icons";
import { Button } from "@/components/ui/button";
import { useDocument } from "@/context/DocumentContext";
import { startCompliance, listGuidelines, getGuideline, ApiError } from "@/lib/api";
import { useRun } from "@/lib/useRun";
import { pathForStep } from "@/lib/stepRouting";
import type {
  ComplianceDimension,
  ComplianceFinding,
  ComplianceResult,
  FindingSeverity,
  FindingStatus,
  Guideline,
  GuidelineDetail,
  RunDetail,
} from "@/types/api";

type Triage = "open" | "resolved" | "ignored";

const DIMENSIONS: ComplianceDimension[] = ["content", "structure", "formatting", "style", "tone"];

// Full literal class strings — Tailwind JIT cannot see interpolated names.
const STATUS_STYLE: Record<FindingStatus, { label: string; badge: string; dot: string }> = {
  compliant: { label: "Compliant", badge: "bg-emerald-100 text-emerald-700", dot: "bg-emerald-500" },
  partial: { label: "Partial", badge: "bg-amber-100 text-amber-700", dot: "bg-amber-500" },
  non_compliant: { label: "Gap", badge: "bg-rose-100 text-rose-700", dot: "bg-rose-500" },
  not_applicable: { label: "N/A", badge: "bg-ink-100 text-ink-500", dot: "bg-ink-300" },
};
const SEVERITY_STYLE: Record<FindingSeverity, { label: string; badge: string }> = {
  critical: { label: "Critical", badge: "bg-rose-100 text-rose-700" },
  major: { label: "Major", badge: "bg-orange-100 text-orange-700" },
  minor: { label: "Minor", badge: "bg-amber-100 text-amber-700" },
  info: { label: "Info", badge: "bg-blue-100 text-blue-700" },
};
const SEV_RANK: Record<FindingSeverity, number> = { critical: 0, major: 1, minor: 2, info: 3 };

/** Map a legacy run (flags/coverage/score) onto the rich result shape. */
function legacyResult(run: RunDetail): ComplianceResult | null {
  if (!run.flags?.length && run.compliance_score == null && !run.coverage) return null;
  const kindToSeverity: Record<string, FindingSeverity> = {
    missing: "critical", length: "minor", format: "minor", guidance: "info",
  };
  const findings: ComplianceFinding[] = (run.flags ?? []).map((f, i) => ({
    id: `legacy-${i}`,
    section: f.slot_id,
    requirement_title: f.note || f.slot_id,
    dimension: "content",
    status: "non_compliant",
    severity: kindToSeverity[f.kind] ?? "minor",
  }));
  let overall = run.compliance_score ?? 0;
  if (run.compliance_score == null && run.coverage?.required_total) {
    const missing = run.coverage.missing?.length ?? 0;
    overall = (run.coverage.required_total - missing) / run.coverage.required_total;
  }
  const severity_counts: Partial<Record<FindingSeverity, number>> = {};
  for (const f of findings) severity_counts[f.severity] = (severity_counts[f.severity] ?? 0) + 1;
  return {
    overall_score: overall,
    per_dimension: {},
    per_section: [],
    severity_counts,
    findings,
    summary: null,
  };
}

const topOf = (section?: string | null) => (section ? section.split(".")[0] : "—");

/**
 * Compliance page (compliance-check flow).
 *
 * Audits the uploaded document against the selected pre-loaded guideline
 * (e.g. ICH E3) across content/structure/formatting/style/tone, then renders a
 * rich dashboard: overall score, per-dimension + per-section + severity charts,
 * and grouped findings with evidence, guideline citations and suggested fixes.
 */
export function CompliancePage() {
  const navigate = useNavigate();
  const {
    project,
    source,
    runId,
    domainId,
    guidelineId,
    setRunId,
    setGuidelineId,
    markComplete,
    setCurrentStep,
  } = useDocument();
  const { run, events, status } = useRun(runId);

  const [detail, setDetail] = useState<GuidelineDetail | null>(null);
  const [fallbackGuidelines, setFallbackGuidelines] = useState<Guideline[]>([]);
  const [dims, setDims] = useState<Set<ComplianceDimension>>(new Set(DIMENSIONS));
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [triage, setTriage] = useState<Record<string, Triage>>({});
  const startedRef = useRef(false);

  useEffect(() => {
    setCurrentStep("compliance");
  }, [setCurrentStep]);

  // Load the selected guideline's detail for the pre-run "audit target" card.
  useEffect(() => {
    if (!guidelineId) return;
    getGuideline(guidelineId).then(setDetail).catch(() => setDetail(null));
  }, [guidelineId]);

  // If we arrived without a selection (deep-link), offer a guideline picker.
  useEffect(() => {
    if (guidelineId || status === "done") return;
    listGuidelines(domainId ?? "pharma")
      .then((gs) => {
        setFallbackGuidelines(gs);
        if (gs.length) {
          const e3 = gs.find((g) => g.code === "ICH-E3");
          setGuidelineId((e3 ?? gs[0]).id);
        }
      })
      .catch(() => {});
  }, [guidelineId, domainId, status, setGuidelineId]);

  useEffect(() => {
    if (status === "done") markComplete("compliance");
  }, [status, markComplete]);

  const runCheck = useCallback(async () => {
    if (!project || !source || !guidelineId || startedRef.current) return;
    startedRef.current = true;
    setStarting(true);
    setError(null);
    try {
      const subset = dims.size < DIMENSIONS.length ? Array.from(dims) : undefined;
      const { run_id } = await startCompliance(project.id, {
        draft_document_id: source.documentId,
        domain_id: domainId ?? "pharma",
        guideline_id: guidelineId,
        dimensions: subset,
        mode: "check",
      });
      setRunId(run_id);
    } catch (e) {
      startedRef.current = false;
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    } finally {
      setStarting(false);
    }
  }, [project, source, guidelineId, domainId, dims, setRunId]);

  const restart = () => {
    startedRef.current = false;
    setRunId(null);
    setTriage({});
    setError(null);
  };

  const result: ComplianceResult | null = useMemo(
    () => (run?.compliance ?? (run ? legacyResult(run) : null)),
    [run]
  );
  const guidelineCode = result?.guideline?.code ?? detail?.code ?? "ICH-E3";

  if (!source) {
    return (
      <WizardLayout activeKey="compliance" title="Compliance audit">
        <NeedsSourcePanel />
      </WizardLayout>
    );
  }

  const primaryAction =
    status === "done"
      ? { label: "Export", onClick: () => navigate(pathForStep("export")) }
      : { label: "Continue", onClick: () => {}, disabled: true };

  return (
    <WizardLayout
      activeKey="compliance"
      title="Compliance audit"
      subtitle="Audit the document against the selected guideline across content, structure, formatting, style and tone."
      primaryAction={primaryAction}
    >
      {status === "error" ? (
        <ErrorPanel
          title="Compliance audit failed"
          message={run?.error ?? error ?? "The run did not complete."}
          onRetry={restart}
        />
      ) : runId && status !== "done" ? (
        <div className="mx-auto max-w-2xl">
          <RunProgress run={run} events={events} title={`Auditing against ${guidelineCode}…`} />
        </div>
      ) : status === "done" && run && result ? (
        <Dashboard
          result={result}
          guidelineCode={guidelineCode}
          triage={triage}
          setTriage={setTriage}
          onAsk={(f) =>
            navigate(pathForStep("chat"), {
              state: {
                prefill: `How do I fix "${f.requirement_title}" in section ${f.section ?? ""} to comply with ${guidelineCode}?`,
              },
            })
          }
        />
      ) : (
        <PreRun
          filename={source.filename}
          detail={detail}
          fallbackGuidelines={fallbackGuidelines}
          guidelineId={guidelineId}
          onPickGuideline={setGuidelineId}
          dims={dims}
          setDims={setDims}
          starting={starting}
          error={error}
          onRun={runCheck}
        />
      )}
    </WizardLayout>
  );
}

/* ── pre-run configuration ──────────────────────────────────────────────── */
function PreRun({
  filename,
  detail,
  fallbackGuidelines,
  guidelineId,
  onPickGuideline,
  dims,
  setDims,
  starting,
  error,
  onRun,
}: {
  filename: string;
  detail: GuidelineDetail | null;
  fallbackGuidelines: Guideline[];
  guidelineId: string | null;
  onPickGuideline: (id: string) => void;
  dims: Set<ComplianceDimension>;
  setDims: (s: Set<ComplianceDimension>) => void;
  starting: boolean;
  error: string | null;
  onRun: () => void;
}) {
  const toggle = (d: ComplianceDimension) => {
    const next = new Set(dims);
    if (next.has(d)) next.delete(d);
    else next.add(d);
    if (next.size === 0) return; // keep at least one
    setDims(next);
  };
  return (
    <div className="w-full">
      <div className="nf-card p-6 shadow-sm ring-1 ring-black/5">
        <div className="flex flex-col lg:flex-row lg:items-start gap-8">
          
          <div className="flex-1 space-y-6">
            <header>
              <h2 className="text-xl font-bold text-ink-900">Run Compliance Audit</h2>
              <p className="mt-1.5 text-sm text-ink-500">
                Audit <span className="font-medium text-ink-700">{filename}</span> against the guideline.
              </p>
            </header>

            {guidelineId && detail ? (
              <div className="rounded-xl border border-ink-100 bg-gradient-to-br from-ink-50/80 to-white p-5 shadow-sm">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-600">Audit Target</p>
                <p className="mt-1 text-sm font-bold text-ink-900">
                  {detail.code} <span className="text-ink-400 font-normal mx-1">—</span> {detail.title}
                </p>
                {detail.version && <p className="mt-0.5 text-[12px] text-ink-500">{detail.version}</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {(detail.dimension_coverage ?? []).map((d) => (
                    <span key={d} className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold capitalize text-ink-700 shadow-sm ring-1 ring-inset ring-ink-200/50">
                      {d}
                    </span>
                  ))}
                  {detail.requirement_count != null && (
                    <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 ring-1 ring-inset ring-brand-200/50">
                      {detail.requirement_count} requirements
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div>
                <label htmlFor="cmp-g" className="mb-1.5 block text-[12px] font-semibold uppercase tracking-wider text-ink-500">
                  Guideline
                </label>
                <select
                  id="cmp-g"
                  value={guidelineId ?? ""}
                  onChange={(e) => onPickGuideline(e.target.value)}
                  className="w-full rounded-lg border border-ink-200 bg-white px-4 py-3 text-sm font-medium text-ink-800 shadow-sm transition-shadow focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                >
                  {fallbackGuidelines.length === 0 && <option value="">Loading guidelines…</option>}
                  {fallbackGuidelines.map((g) => (
                    <option key={g.id} value={g.id}>{g.code} — {g.title}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex-1 space-y-6 lg:border-l lg:border-ink-100 lg:pl-8">
            <div className="rounded-xl border border-ink-100 bg-ink-50/30 p-5">
              <p className="mb-3 text-[12px] font-semibold uppercase tracking-wider text-ink-500">Dimensions to check</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {DIMENSIONS.map((d) => (
                  <Toggle key={d} label={d[0].toUpperCase() + d.slice(1)} checked={dims.has(d)} onChange={() => toggle(d)} />
                ))}
              </div>
            </div>

            {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700 ring-1 ring-inset ring-rose-200/50">{error}</p>}
            
            <div className="pt-2">
              <Button
                type="button"
                size="lg"
                onClick={onRun}
                disabled={starting || !guidelineId}
                className="w-full text-[15px] tracking-wide shadow-md transition-all hover:-translate-y-0.5 hover:shadow-lg disabled:hover:translate-y-0 disabled:hover:shadow-md"
              >
                {starting && <RefreshIcon className="h-5 w-5 animate-spin" />}
                {starting ? "Starting…" : "Run Compliance Audit"}
              </Button>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}

/* ── results dashboard ──────────────────────────────────────────────────── */
function Dashboard({
  result,
  guidelineCode,
  triage,
  setTriage,
  onAsk,
}: {
  result: ComplianceResult;
  guidelineCode: string;
  triage: Record<string, Triage>;
  setTriage: Dispatch<SetStateAction<Record<string, Triage>>>;
  onAsk: (f: ComplianceFinding) => void;
}) {
  const [dimFilter, setDimFilter] = useState<ComplianceDimension | "all">("all");
  const [sevFilter, setSevFilter] = useState<FindingSeverity | "all">("all");
  const [statusFilter, setStatusFilter] = useState<FindingStatus | "all">("all");
  const [sectionFocus, setSectionFocus] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return result.findings.filter(
      (f) =>
        (dimFilter === "all" || f.dimension === dimFilter) &&
        (sevFilter === "all" || f.severity === sevFilter) &&
        (statusFilter === "all" || f.status === statusFilter) &&
        (!sectionFocus || topOf(f.section) === sectionFocus)
    );
  }, [result.findings, dimFilter, sevFilter, statusFilter, sectionFocus]);

  // Group filtered findings by top-level section, ordered numerically.
  const groups = useMemo(() => {
    const by: Record<string, ComplianceFinding[]> = {};
    for (const f of filtered) (by[topOf(f.section)] ??= []).push(f);
    const order = Object.keys(by).sort((a, b) =>
      a === "—" ? 1 : b === "—" ? -1 : Number(a) - Number(b)
    );
    return order.map((sec) => ({
      sec,
      title: result.per_section.find((s) => s.section === sec)?.title ?? "",
      score: result.per_section.find((s) => s.section === sec)?.score ?? null,
      findings: by[sec].sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity]),
    }));
  }, [filtered, result.per_section]);

  const openIssues = useMemo(
    () =>
      result.findings.filter(
        (f) =>
          (f.status === "non_compliant" || f.status === "partial") &&
          (triage[f.id] ?? "open") === "open"
      ).length,
    [result.findings, triage]
  );

  return (
    <div className="space-y-6">
      {/* top band */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="nf-card p-5 lg:col-span-4">
          <header className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ClipboardListIcon className="h-4 w-4 text-brand-500" />
              <h2 className="text-sm font-bold text-ink-800">Compliance score</h2>
            </div>
            <span className="rounded-full bg-ink-50 px-2 py-0.5 text-[11px] font-semibold text-ink-600 ring-1 ring-inset ring-ink-100">
              {guidelineCode}
            </span>
          </header>
          <ScoreGauge
            value={result.overall_score}
            caption={(result.status_label ?? "").toUpperCase() || undefined}
          />
          {result.summary && <p className="mt-4 text-[12.5px] leading-relaxed text-ink-600">{result.summary}</p>}
        </section>

        <section className="nf-card p-5 lg:col-span-4">
          <h2 className="mb-3 text-sm font-bold text-ink-800">Scores by dimension</h2>
          <DimensionBars data={result.per_dimension} />
          <h2 className="mb-2 mt-5 text-sm font-bold text-ink-800">Open issues by severity</h2>
          <SeverityBar counts={result.severity_counts} />
        </section>

        <section className="nf-card p-5 lg:col-span-4">
          <h2 className="mb-3 text-sm font-bold text-ink-800">Compliance by section</h2>
          <div className="max-h-72 overflow-y-auto pr-1">
            <SectionBars
              data={result.per_section}
              onSelect={(s) => setSectionFocus((prev) => (prev === s ? null : s))}
            />
          </div>
        </section>
      </div>

      {/* findings */}
      <section className="nf-card p-5">
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-ink-800">
            Findings <span className="font-normal text-ink-500">({openIssues} open · {result.findings.length} checked)</span>
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <FilterIcon className="h-4 w-4 text-ink-400" />
            <Select value={dimFilter} onChange={setDimFilter} options={["all", ...DIMENSIONS]} />
            <Select value={sevFilter} onChange={setSevFilter} options={["all", "critical", "major", "minor", "info"]} />
            <Select
              value={statusFilter}
              onChange={setStatusFilter}
              options={["all", "compliant", "partial", "non_compliant", "not_applicable"]}
            />
            {sectionFocus && (
              <button
                type="button"
                onClick={() => setSectionFocus(null)}
                className="rounded-md bg-brand-50 px-2 py-1 text-[11px] font-semibold text-brand-700 ring-1 ring-inset ring-brand-100"
              >
                Section {sectionFocus} ✕
              </button>
            )}
          </div>
        </header>

        {filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-1 rounded-lg bg-emerald-50 px-4 py-10 text-center">
            <p className="text-sm font-semibold text-emerald-800">No findings match these filters.</p>
            <p className="text-[12px] text-emerald-700/80">Adjust the filters above to see more.</p>
          </div>
        ) : (
          <div className="space-y-5">
            {groups.map((g) => (
              <div key={g.sec}>
                <div className="mb-2 flex items-center gap-2 border-b border-ink-100 pb-1.5">
                  <h3 className="text-[13px] font-bold text-ink-700">
                    Section {g.sec}
                    {g.title ? <span className="font-normal text-ink-500"> · {g.title}</span> : null}
                  </h3>
                  {g.score != null && (
                    <span className="ml-auto text-[12px] font-bold tabular-nums text-ink-600">{scorePct(g.score)}%</span>
                  )}
                </div>
                <ul className="space-y-2">
                  {g.findings.map((f) => (
                    <FindingCard
                      key={f.id}
                      f={f}
                      triage={triage[f.id] ?? "open"}
                      onTriage={(s) => setTriage((p) => ({ ...p, [f.id]: s }))}
                      onAsk={() => onAsk(f)}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function Select<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: T[];
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className="rounded-md border border-ink-200 bg-white px-2 py-1 text-[12px] font-medium capitalize text-ink-700 focus:border-brand-400 focus:outline-none"
    >
      {options.map((o) => (
        <option key={o} value={o}>
          {o === "all" ? "All" : o.replace(/_/g, " ")}
        </option>
      ))}
    </select>
  );
}

function FindingCard({
  f,
  triage,
  onTriage,
  onAsk,
}: {
  f: ComplianceFinding;
  triage: Triage;
  onTriage: (s: Triage) => void;
  onAsk: () => void;
}) {
  const [open, setOpen] = useState(false);
  const st = STATUS_STYLE[f.status];
  const sev = SEVERITY_STYLE[f.severity];
  const resolved = triage !== "open";
  const hasDetail = f.evidence || f.citation?.quote || f.rationale || f.suggested_fix;
  return (
    <li className={`rounded-lg border ${resolved ? "border-ink-100 bg-ink-50/40 opacity-70" : "border-ink-100 bg-white"}`}>
      <div className="flex items-start gap-3 px-3 py-2.5">
        <span className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${st.dot}`} aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${st.badge}`}>
              {st.label}
            </span>
            <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${sev.badge}`}>
              {sev.label}
            </span>
            <span className="rounded-full bg-ink-50 px-2 py-0.5 text-[10px] font-semibold capitalize text-ink-500 ring-1 ring-inset ring-ink-100">
              {f.dimension}
            </span>
          </div>
          <p className="mt-1 text-[13px] font-semibold text-ink-800">{f.requirement_title}</p>
          {f.doc_location && <p className="text-[12px] text-ink-500">{f.doc_location}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {hasDetail && (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              className="rounded-md p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
              aria-label={open ? "Collapse" : "Expand"}
            >
              {open ? <ChevronDownIcon className="h-4 w-4" /> : <ChevronRightIcon className="h-4 w-4" />}
            </button>
          )}
        </div>
      </div>

      {open && hasDetail && (
        <div className="space-y-2.5 border-t border-ink-100 px-3 py-3 pl-8">
          {f.evidence && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-400">Evidence in your document</p>
              <p className="mt-0.5 text-[12.5px] italic text-ink-600">“{f.evidence}”</p>
            </div>
          )}
          {f.rationale && <p className="text-[12.5px] text-ink-600">{f.rationale}</p>}
          {f.citation?.quote && (
            <div className="rounded-md border-l-2 border-brand-300 bg-ink-50 px-3 py-2">
              <p className="text-[11px] font-bold text-brand-700">
                {f.citation.guideline_section ? `Guideline §${f.citation.guideline_section}` : "Guideline"}
              </p>
              <p className="mt-0.5 text-[12.5px] text-ink-700">{f.citation.quote}</p>
            </div>
          )}
          {f.suggested_fix && (
            <div className="rounded-md bg-emerald-50 px-3 py-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Suggested fix</p>
              <p className="mt-0.5 text-[12.5px] text-emerald-900">{f.suggested_fix}</p>
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-ink-100 px-3 py-2">
        <button
          type="button"
          onClick={onAsk}
          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-brand-600 hover:text-brand-700"
        >
          <MessageSquareIcon className="h-3.5 w-3.5" /> Ask about this
        </button>
        <div className="flex items-center gap-1">
          {(["resolved", "ignored"] as Triage[]).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onTriage(triage === s ? "open" : s)}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                triage === s ? "bg-brand-500 text-white" : "bg-ink-100 text-ink-600 hover:bg-ink-200"
              }`}
            >
              {s === "resolved" ? "Resolve" : "Ignore"}
            </button>
          ))}
        </div>
      </div>
    </li>
  );
}

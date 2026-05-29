import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { TopNavBar } from "@/components/layout/TopNavBar";
import { RecentDocuments } from "@/components/dashboard/RecentDocuments";
import { NewWorkflowModal } from "@/components/dashboard/NewWorkflowModal";
import {
  PlusCircleIcon,
  ArrowRightIcon,
} from "@/components/icons/Icons";
import { WORKFLOW_DEFINITIONS } from "@/config/wizardSteps";
import { useWorkflow } from "@/context/WorkflowContext";
import { useDocument } from "@/context/DocumentContext";
import { listProjects, getProject, getDocumentVersions, createProject, deleteProject } from "@/lib/api";
import { pathForStep } from "@/lib/stepRouting";
import type {
  RecentDocument,
  WorkflowType,
  WizardStepKey,
} from "@/types/workflow";

function isWorkflow(v: string | null | undefined): v is WorkflowType {
  return (
    v === "second-version" || v === "style-update" || v === "compliance-check"
  );
}

function kindFromName(name: string): "pdf" | "docx" {
  return name.toLowerCase().endsWith(".pdf") ? "pdf" : "docx";
}

/** All known wizard step keys for validation. */
const VALID_STEPS = new Set<string>([
  "upload", "extract", "review", "compliance", "style", "generate", "chat", "export",
]);

function isValidStep(step: string | null | undefined): step is WizardStepKey {
  return typeof step === "string" && VALID_STEPS.has(step);
}

/**
 * Infer the best page to resume from based on completion flags and runs.
 * Walks from the most-advanced step backwards and returns the first completed one,
 * then advances by one to put the user at the *next* step to work on.
 */
function inferResumeStep(
  completion: Record<string, boolean> | undefined,
  workflow: WorkflowType | null
): WizardStepKey {
  const def = WORKFLOW_DEFINITIONS[workflow ?? "second-version"];
  const stepKeys = def.steps.map((s) => s.key);
  const comp = completion ?? {};

  // Find the last completed step
  let lastCompletedIdx = -1;
  for (let i = 0; i < stepKeys.length; i++) {
    if (comp[stepKeys[i]]) lastCompletedIdx = i;
  }

  // Navigate to the step *after* the last completed one (so the user
  // can continue where they left off). If we're at the end, stay there.
  if (lastCompletedIdx >= 0) {
    const nextIdx = Math.min(lastCompletedIdx + 1, stepKeys.length - 1);
    return stepKeys[nextIdx];
  }

  // Nothing completed — if there's a source doc, at least go to extract
  return "upload";
}

/**
 * Workflow Selection Dashboard — GSK QA Assist style.
 *
 * Layout:
 *   1. TopNavBar (orange)
 *   2. Welcome section
 *   3. "Start New Analysis" CTA box
 *   4. OR divider
 *   5. Recent Analyses card grid
 *   6. Footer
 */
export function WorkflowSelectionDashboard() {
  const navigate = useNavigate();
  const { setSelectedWorkflow, setWorkflowName } = useWorkflow();
  const {
    setProject,
    setSource,
    setSecondary,
    setRunId,
    hydrateCompletion,
    markComplete,
    reset,
  } = useDocument();

  const [recent, setRecent] = useState<RecentDocument[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listProjects(8)
      .then((projects) => {
        if (cancelled) return;
        setRecent(
          projects.map((p) => ({
            id: p.id,
            name: p.name,
            lastModified: p.updated_at ?? p.created_at ?? new Date().toISOString(),
            workflow: isWorkflow(p.flow_hint) ? p.flow_hint : null,
          }))
        );
      })
      .catch(() => {
        /* backend offline — show empty state */
      })
      .finally(() => !cancelled && setLoadingRecent(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const handleStartNew = async (name: string, type: WorkflowType) => {
    reset(); // fresh pipeline
    setSelectedWorkflow(type);
    setWorkflowName(name);

    try {
      // Create the project on the backend immediately so we store the name
      const p = await createProject(name, {
        flow_hint: type,
        meta: {
          started_at: new Date().toISOString(),
          workflow_type: type,
          workflow_title: WORKFLOW_DEFINITIONS[type].title,
        },
      });
      setProject({ id: p.id, name: p.name });
    } catch {
      // If backend is offline, project will be created on upload
    }

    setModalOpen(false);
    navigate("/upload");
  };

  const handleOpenRecent = async (doc: RecentDocument) => {
    try {
      const detail = await getProject(doc.id);
      reset();

      // ── 1. Restore workflow type + name ────────────────────────────
      const wf = isWorkflow(detail.flow_hint) ? detail.flow_hint : null;
      if (wf) setSelectedWorkflow(wf);
      setWorkflowName(detail.name);
      setProject({ id: detail.id, name: detail.name });

      // ── 2. Restore completion flags from DB ────────────────────────
      if (detail.completion && Object.keys(detail.completion).length > 0) {
        hydrateCompletion(detail.completion);
      }

      // ── 3. Restore source document (uploaded file) ─────────────────
      const srcDoc = detail.documents.find((d) => d.kind === "source") ?? detail.documents[0];
      if (srcDoc) {
        try {
          const versions = await getDocumentVersions(detail.id, srcDoc.id);
          const latest = versions[0]; // ordered newest-first
          if (latest?.artifact_id) {
            setSource({
              documentId: srcDoc.id,
              artifactId: latest.artifact_id,
              version: latest.version,
              filename: srcDoc.display_name,
              kind: kindFromName(srcDoc.display_name),
            });
          }
        } catch {
          /* doc versions not available — leave source null */
        }
      }

      // ── 4. Restore secondary/style document ────────────────────────
      const styleDocs = detail.documents.filter(
        (d) => d.kind === "style" || d.kind === "template"
      );
      if (styleDocs.length > 0) {
        const styleDoc = styleDocs[0];
        try {
          const versions = await getDocumentVersions(detail.id, styleDoc.id);
          const latest = versions[0];
          if (latest?.artifact_id) {
            setSecondary({
              documentId: styleDoc.id,
              artifactId: latest.artifact_id,
              version: latest.version,
              filename: styleDoc.display_name,
              kind: kindFromName(styleDoc.display_name),
            });
          }
        } catch {
          /* style doc versions not available */
        }
      }

      // ── 5. Restore run ID from latest non-cancelled run ────────────
      if (detail.runs.length > 0) {
        const activeRun = detail.runs.find(
          (r) => r.status !== "cancelled"
        );
        if (activeRun) {
          setRunId(activeRun.id);
        }
      }

      // ── 6. Navigate to the right page ──────────────────────────────
      // Use the persisted current_step if valid, otherwise infer from
      // completion flags and the workflow definition.
      let targetStep: WizardStepKey;
      if (isValidStep(detail.current_step)) {
        targetStep = detail.current_step;
      } else {
        targetStep = inferResumeStep(
          detail.completion,
          wf
        );
      }

      // If we have a source doc but the target step needs it, make sure
      // upload is considered complete
      if (srcDoc && targetStep !== "upload") {
        markComplete("upload");
      }

      navigate(pathForStep(targetStep));
    } catch {
      navigate("/upload");
    }
  };

  const handleDeleteRecent = async (docId: string) => {
    try {
      await deleteProject(docId);
      setRecent((prev) => prev.filter((doc) => doc.id !== docId));
    } catch (err) {
      console.error("Failed to delete project", err);
    }
  };

  return (
    <div className="min-h-screen bg-ink-50">
      <TopNavBar />

      <main
        id="main"
        className="mx-auto w-full max-w-[1280px] px-4 pb-16 pt-8 sm:px-6 lg:px-8"
      >
        {/* Welcome section */}
        <section className="animate-fade-up">
          <h1 className="text-2xl font-extrabold tracking-tight text-ink-800 sm:text-3xl">
            Welcome back!
          </h1>
          <p className="mt-1 text-sm text-ink-500 sm:text-base">
            Select an existing Document Formatting or start a new Document Formatting
          </p>
        </section>

        {/* Start New Analysis CTA */}
        <section className="mt-6 animate-fade-up" style={{ animationDelay: "60ms" }}>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="group flex w-full items-center gap-4 rounded-2xl border-2 border-dashed border-brand-300 bg-brand-50/40 px-6 py-5 text-left transition-all duration-200 hover:border-brand-500 hover:bg-brand-50 hover:shadow-card-hover focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
            id="start-new-analysis"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-500 text-white shadow-sm transition-transform duration-200 group-hover:scale-105">
              <PlusCircleIcon className="h-6 w-6" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold tracking-tight text-ink-800">
                Start New Document Formatting
              </h2>
              <p className="text-sm text-ink-500">
                Begin a new Document Formatting project
              </p>
            </div>
            <ArrowRightIcon className="h-5 w-5 shrink-0 text-brand-400 transition-all duration-200 group-hover:translate-x-1 group-hover:text-brand-600" />
          </button>
        </section>

        {/* OR Divider */}
        <div
          className="my-8 flex items-center gap-4 animate-fade-up"
          style={{ animationDelay: "120ms" }}
        >
          <span className="h-px flex-1 bg-ink-200" />
          <span className="text-sm font-medium text-ink-400">OR</span>
          <span className="h-px flex-1 bg-ink-200" />
        </div>

        {/* Recent Analyses */}
        <div className="animate-fade-up" style={{ animationDelay: "180ms" }}>
          <RecentDocuments
            documents={recent}
            onOpen={handleOpenRecent}
            onDelete={handleDeleteRecent}
            loading={loadingRecent}
          />
        </div>

        {/* Footer */}
        <footer className="mt-12 flex flex-col items-center justify-between gap-2 border-t border-ink-100 pt-6 text-xs text-ink-400 sm:flex-row">
          <span>&copy; {new Date().getFullYear()} Navikenz. All rights reserved.</span>
          <span>Navi FormatiQ &middot; v0.1.0</span>
        </footer>
      </main>

      {/* New Workflow Modal */}
      <NewWorkflowModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onStart={handleStartNew}
      />
    </div>
  );
}

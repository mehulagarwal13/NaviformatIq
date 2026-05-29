import { useState } from "react";
import { DownloadIcon, FileTextIcon, RefreshIcon } from "@/components/icons/Icons";
import { downloadArtifact, ApiError } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import type { ArtifactRead, RunDetail } from "@/types/api";

function pickArtifacts(run: RunDetail): ArtifactRead[] {
  // Prefer the rendered outputs; fall back to any docx/pdf attached to the run.
  const rendered = run.artifacts.filter((a) =>
    a.kind.startsWith("rendered")
  );
  const list = rendered.length ? rendered : run.artifacts;
  return list.filter(
    (a) =>
      a.filename.toLowerCase().endsWith(".docx") ||
      a.filename.toLowerCase().endsWith(".pdf")
  );
}

/** Download buttons for a finished run's rendered artifacts. */
export function ArtifactDownloads({ run }: { run: RunDetail }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const artifacts = pickArtifacts(run);

  const handle = async (a: ArtifactRead) => {
    setBusy(a.id);
    setError(null);
    try {
      await downloadArtifact(a.id, a.filename);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (artifacts.length === 0) {
    return (
      <p className="rounded-lg bg-ink-50/60 px-3 py-3 text-center text-sm text-ink-500">
        No downloadable file was produced by this run.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {artifacts.map((a) => (
        <div
          key={a.id}
          className="flex items-center gap-3 rounded-lg border border-ink-100 bg-white px-4 py-3"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-500 ring-1 ring-inset ring-brand-100">
            <FileTextIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink-800">{a.filename}</p>
            <p className="text-[12px] text-ink-500">
              {a.filename.toLowerCase().endsWith(".pdf") ? "PDF" : "Word document"}
              {a.size_bytes > 0 && <> · {formatBytes(a.size_bytes)}</>}
            </p>
          </div>
          <button
            type="button"
            onClick={() => handle(a)}
            disabled={busy === a.id}
            className="nf-btn-primary"
          >
            {busy === a.id ? (
              <RefreshIcon className="h-4 w-4 animate-spin" />
            ) : (
              <DownloadIcon className="h-4 w-4" />
            )}
            Download
          </button>
        </div>
      ))}
      {error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
      )}
    </div>
  );
}

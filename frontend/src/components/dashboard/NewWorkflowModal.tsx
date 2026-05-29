import { useEffect, useRef, useState } from "react";
import {
  XIcon,
  DocumentDuplicateIcon,
  PaintBrushIcon,
  ShieldCheckIcon,
  ArrowRightIcon,
} from "@/components/icons/Icons";
import { WORKFLOW_DEFINITIONS, WORKFLOW_ORDER } from "@/config/wizardSteps";
import type { WorkflowType } from "@/types/workflow";

interface NewWorkflowModalProps {
  open: boolean;
  onClose: () => void;
  onStart: (name: string, type: WorkflowType) => void;
}

const WORKFLOW_ICONS: Record<WorkflowType, typeof DocumentDuplicateIcon> = {
  "second-version": DocumentDuplicateIcon,
  "style-update": PaintBrushIcon,
  "compliance-check": ShieldCheckIcon,
};

/**
 * Modal dialog for starting a new workflow.
 *
 * Prompts the user for a workflow name and lets them pick the workflow
 * type before creating the backend project and navigating to upload.
 */
export function NewWorkflowModal({ open, onClose, onStart }: NewWorkflowModalProps) {
  const [name, setName] = useState("");
  const [selectedType, setSelectedType] = useState<WorkflowType>("second-version");
  const inputRef = useRef<HTMLInputElement>(null);

  // Reset + autofocus when opened.
  useEffect(() => {
    if (open) {
      setName("");
      setSelectedType("second-version");
      // Small delay to let the animation play before focusing.
      const t = setTimeout(() => inputRef.current?.focus(), 120);
      return () => clearTimeout(t);
    }
  }, [open]);

  // Close on Escape.
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  if (!open) return null;

  const canSubmit = name.trim().length > 0;

  const handleSubmit = () => {
    if (canSubmit) onStart(name.trim(), selectedType);
  };

  return (
    <div
      className="nf-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Start new analysis"
    >
      <div className="nf-modal-panel">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-ink-100 px-6 py-4">
          <h2 className="text-lg font-bold tracking-tight text-ink-800">
            Start New Document Formatting
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-400 transition-colors hover:bg-ink-100 hover:text-ink-700"
            aria-label="Close"
          >
            <XIcon className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-5">
          {/* Workflow name */}
          <div>
            <label
              htmlFor="workflow-name"
              className="block text-sm font-semibold text-ink-700 mb-1.5"
            >
              Workflow Name
            </label>
            <input
              ref={inputRef}
              id="workflow-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canSubmit) handleSubmit();
              }}
              placeholder="e.g. Email Demo, Q3 Compliance Review"
              className="w-full rounded-lg border border-ink-200 px-3.5 py-2.5 text-sm text-ink-800 placeholder-ink-400 outline-none transition-colors focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
            />
          </div>

          {/* Workflow type */}
          <div>
            <label className="block text-sm font-semibold text-ink-700 mb-2">
              Select Workflow Type
            </label>
            <div className="space-y-2">
              {WORKFLOW_ORDER.map((type) => {
                const def = WORKFLOW_DEFINITIONS[type];
                const Icon = WORKFLOW_ICONS[type];
                const isSelected = selectedType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setSelectedType(type)}
                    className={`flex w-full items-center gap-3.5 rounded-xl border-2 px-4 py-3 text-left transition-all duration-200 ${
                      isSelected
                        ? "border-brand-500 bg-brand-50/60 shadow-sm"
                        : "border-ink-100 bg-white hover:border-ink-200 hover:bg-ink-50/50"
                    }`}
                    aria-pressed={isSelected}
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors ${
                        isSelected
                          ? "bg-brand-500 text-white"
                          : "bg-ink-100 text-ink-500"
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-semibold ${isSelected ? "text-brand-700" : "text-ink-700"}`}>
                        {def.title}
                      </p>
                      <p className="truncate text-xs text-ink-500">
                        {def.category}
                      </p>
                    </div>
                    {isSelected && (
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-500 text-white">
                        <svg className="h-3 w-3" viewBox="0 0 12 12" fill="none">
                          <path d="M2.5 6l2.5 2.5 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-ink-100 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="nf-btn-ghost"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={handleSubmit}
            className="nf-btn-primary"
          >
            Start Formatting
            <ArrowRightIcon className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

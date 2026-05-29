import { Link } from "react-router-dom";
import { pathForStep } from "@/lib/stepRouting";
import type { WizardStep, WizardStepKey } from "@/types/workflow";

interface StepRailProps {
  steps: WizardStep[];
  activeKey: WizardStepKey;
  completedKeys: Set<WizardStepKey>;
}

/**
 * Chevron/arrow-shaped horizontal step rail (QA Assist style).
 *
 * Every step — including the first — has the inward arrow cut on the left
 * and the outward arrow point on the right. Steps overlap via negative
 * margin so the right arrow of each step slides over the next step's left
 * indent.
 *
 * The currently active step is highlighted with a brighter background,
 * slight scale, and a glow effect so it clearly stands out.
 */
export function StepRail({ steps, activeKey, completedKeys }: StepRailProps) {
  const activeIndex = steps.findIndex((s) => s.key === activeKey);
  const total = steps.length;

  // Same clip-path for ALL steps — including the first.
  // Left: inward arrow cut at 20px; Right: outward arrow point at 20px.
  const CLIP =
    "polygon(0 0, calc(100% - 20px) 0, 100% 50%, calc(100% - 20px) 100%, 0 100%, 20px 50%)";

  return (
    <nav
      aria-label="Wizard progress"
      className="overflow-x-auto py-3"
    >
      <div className="flex items-center justify-center">
        {steps.map((step, idx) => {
          const isActive = step.key === activeKey;
          const isComplete = completedKeys.has(step.key) && !isActive;
          const isPast = idx < activeIndex;
          const navigable = isComplete || isPast;
          const isFirst = idx === 0;
          const isFilled = isActive || isComplete || isPast;

          // Z-index: active step gets the highest z-index so the glow is visible;
          // otherwise highest on left so right arrows overlap correctly.
          const zIndex = isActive ? total + 1 : total - idx;

          // Colors — active step gets a brighter, more vivid teal
          const bg = isActive
            ? "#0E7490"
            : isFilled
            ? "#0A5A66"
            : "#EEF2F4";
          const color = isFilled ? "#FFFFFF" : "#6B7280";
          const fontWeight = isActive ? 700 : 600;

          // Outline via drop-shadow (follows clip-path unlike CSS border)
          // Active step gets a prominent glow
          const borderColor = isFilled ? "#063F48" : "#B7C2C8";
          const dropShadow = isActive
            ? `drop-shadow(0 0 6px rgba(14, 116, 144, 0.6)) drop-shadow(0 0 1px #063F48) drop-shadow(0 2px 4px rgba(0,0,0,0.12))`
            : `drop-shadow(0 0 0.5px ${borderColor}) drop-shadow(0 1px 2px rgba(0,0,0,0.06))`;

          // Label only — no tick icon
          const content = (
            <span className="flex items-center gap-1.5">
              <span>{step.label}</span>
            </span>
          );

          const sharedStyle: React.CSSProperties = {
            clipPath: CLIP,
            zIndex,
            padding: "14px 44px",
            marginLeft: isFirst ? 0 : "-12px",
            minWidth: "150px",
            backgroundColor: bg,
            color,
            fontWeight,
            fontSize: isActive ? "15px" : "14px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            position: "relative",
            whiteSpace: "nowrap",
            userSelect: "none",
            transition: "all 0.25s ease",
            letterSpacing: isActive ? "0.03em" : "0.01em",
            filter: dropShadow,
            transform: isActive ? "scale(1.04)" : "scale(1)",
          };

          if (navigable) {
            return (
              <Link
                key={step.key}
                to={pathForStep(step.key)}
                style={sharedStyle}
                aria-current={isActive ? "step" : undefined}
                aria-label={`Step ${idx + 1}: ${step.label}${
                  isComplete ? " (completed)" : ""
                }`}
              >
                {content}
              </Link>
            );
          }

          return (
            <span
              key={step.key}
              style={sharedStyle}
              aria-current={isActive ? "step" : undefined}
              aria-label={`Step ${idx + 1}: ${step.label}${
                isActive ? " (current)" : " (upcoming)"
              }`}
            >
              {content}
            </span>
          );
        })}
      </div>
    </nav>
  );
}


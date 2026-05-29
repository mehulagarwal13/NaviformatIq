import { Link } from "react-router-dom";
import { Logo } from "./Logo";
import { UserCircleIcon } from "@/components/icons/Icons";

interface TopNavBarProps {
  /** Page title rendered in the center chip (e.g. workflow name | project ID). */
  title?: string;
  /** Optional subtitle / campaign ID shown beside the title. */
  campaignId?: string;
}

/**
 * Sticky enterprise navigation bar (GSK QA Assist style).
 *
 *   - Left:   Logo + pipe + "Navi FormatiQ"
 *   - Center: Workflow name chip (when in wizard)
 *   - Right:  User avatar icon
 *
 * Orange background with high-contrast white iconography to match the brand.
 */
export function TopNavBar({ title, campaignId }: TopNavBarProps) {
  return (
    <header
      className="sticky top-0 z-40 w-full bg-brand-500 text-white shadow-nav"
      role="banner"
    >
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Left: logo + pipe + product name */}
        <Link
          to="/"
          className="flex min-w-0 items-center gap-3 rounded-lg focus-visible:ring-2 focus-visible:ring-white/60"
          aria-label="Navi FormatiQ home"
        >
          <Logo className="h-8 w-8 shrink-0" />
          <span
            aria-hidden="true"
            className="h-6 w-px bg-white/40"
          />
          <span className="text-[15px] font-bold tracking-tight text-white">
            Navi FormatiQ
          </span>
        </Link>

        {/* Center: workflow name chip */}
        {(title || campaignId) && (
          <div className="hidden md:flex md:items-center md:gap-2">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-1.5 text-[13px] font-semibold backdrop-blur-sm">
              {title && <span>{title}</span>}
              {title && campaignId && (
                <span className="h-3.5 w-px bg-white/30" aria-hidden="true" />
              )}
              {campaignId && (
                <span className="text-white/80">{campaignId}</span>
              )}
            </span>
          </div>
        )}

        {/* Right: user avatar */}
        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/60"
          aria-label="User menu"
        >
          <UserCircleIcon className="h-5 w-5" />
        </button>
      </div>
    </header>
  );
}

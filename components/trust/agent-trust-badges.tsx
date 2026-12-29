import { Lock, ShieldCheck } from "lucide-react"
import { PILOT } from "@/lib/pilot/config"
import { cn } from "@/lib/utils"

interface AgentTrustBadgesProps {
  /** Set true only when the run was verified by an enterprise QUAS key. Defaults to the locked, upsell state. */
  kyaVerified?: boolean
  /** Where the tooltip's upgrade link points. Defaults to the enterprise pilot page. */
  upgradeHref?: string
  /** Which edge of the KYA badge the tooltip lines up with. Use "end" when the badges sit at the right edge of the page. */
  tooltipAlign?: "start" | "end"
  className?: string
}

const TOOLTIP_ID = "kya-upgrade-tooltip"

export function AgentTrustBadges({
  kyaVerified = false,
  upgradeHref = PILOT.url,
  tooltipAlign = "start",
  className,
}: AgentTrustBadgesProps) {
  return (
    <div role="group" aria-label="Agent payload verification" className={cn("flex flex-wrap items-stretch gap-3 font-mono", className)}>
      <div className="flex items-center gap-3 rounded-md border border-[#06b6d4] bg-slate-950 px-3.5 py-2.5 shadow-[0_0_14px_rgba(6,182,212,0.22)]">
        <Lock className="size-5 shrink-0 text-[#06b6d4]" aria-hidden="true" />
        <div className="flex flex-col gap-0.5 leading-none">
          <span className="text-sm font-bold tracking-wider text-slate-50">PQC SECURED</span>
          <span className="text-[10px] tracking-wide text-[#06b6d4]">FIPS-204 ML-DSA Transit</span>
        </div>
      </div>

      {kyaVerified ? (
        <div className="flex items-center gap-3 rounded-md border border-emerald-400 bg-slate-950 px-3.5 py-2.5 shadow-[0_0_14px_rgba(52,211,153,0.22)]">
          <ShieldCheck className="size-5 shrink-0 text-emerald-400" aria-hidden="true" />
          <div className="flex flex-col gap-0.5 leading-none">
            <span className="text-sm font-bold tracking-wider text-slate-50">KYA VERIFIED</span>
            <span className="text-[10px] tracking-wide text-emerald-400">QUAS TEE Execution</span>
          </div>
        </div>
      ) : (
        <div className="group relative">
          <div
            tabIndex={0}
            aria-describedby={TOOLTIP_ID}
            className="flex cursor-not-allowed items-center gap-3 rounded-md border border-slate-800 bg-slate-950 px-3.5 py-2.5 opacity-50 outline-none transition-opacity focus-visible:opacity-80 focus-visible:ring-2 focus-visible:ring-[#06b6d4] group-hover:opacity-80"
          >
            <ShieldCheck className="size-5 shrink-0 text-slate-400" aria-hidden="true" />
            <div className="flex flex-col gap-0.5 leading-none">
              <span className="text-sm font-bold tracking-wider text-slate-200">KYA VERIFIED</span>
              <span className="text-[10px] tracking-wide text-slate-400">QUAS TEE Execution</span>
            </div>
          </div>

          <div
            id={TOOLTIP_ID}
            role="tooltip"
            className={cn(
              "pointer-events-none invisible absolute top-full z-50 w-72 max-w-[calc(100vw-2rem)] pt-2 opacity-0 transition-opacity",
              tooltipAlign === "end" ? "right-0" : "left-0",
              "duration-150 group-focus-within:pointer-events-auto group-focus-within:visible group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:visible group-hover:opacity-100",
            )}
          >
            <div className="rounded-md border border-slate-700 bg-slate-950 p-3 text-xs leading-relaxed text-slate-300 shadow-xl shadow-black/50">
              <p>
                <span className="text-[#06b6d4]">{"// "}</span>
                Hardware-isolated execution and KYA compliance require an AetherNet QUAS Enterprise API key.
              </p>
              <a
                href={upgradeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-block text-[#06b6d4] underline underline-offset-2 hover:text-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06b6d4]"
              >
                {"> Upgrade to Enterprise Pilot"}
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

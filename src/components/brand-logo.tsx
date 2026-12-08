import type { LucideIcon } from "lucide-react";
import { Box, Cpu, Network, Sparkles, Zap } from "lucide-react";
import { ConnectorLogo } from "@/components/connector-logo";
import type { ConnectorKey } from "@/lib/integrations/catalog";
import { cn } from "@/lib/utils";

/**
 * Brand marks for AI providers and coding agents. These are deliberately not
 * `ConnectorKey`s (that's the connector catalog); every connector key also
 * works here and renders through `ConnectorLogo`.
 */
export type BrandKey =
  | ConnectorKey
  | "claude"
  | "grok"
  | "openai"
  | "ai-gateway"
  | "sandbox"
  | "text-models";

const CLAUDE_ORANGE = "#D97757";

/**
 * Claude's sunburst, drawn as rounded rays of varying length around a
 * centre point in Claude's brand orange.
 */
const CLAUDE_RAYS = [
  10.5, 8, 10, 7.5, 10.5, 8.5, 10, 7.5, 10.5, 8, 9.5, 7.5,
];

function ClaudeMark({ className }: { className?: string }) {
  const step = 360 / CLAUDE_RAYS.length;
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("size-4", className)}
      aria-hidden
      focusable="false"
    >
      <g
        stroke={CLAUDE_ORANGE}
        strokeWidth={2.1}
        strokeLinecap="round"
        fill="none"
      >
        {CLAUDE_RAYS.map((length, i) => {
          const angle = ((i * step + 8) * Math.PI) / 180;
          const x = 12 + Math.cos(angle) * length;
          const y = 12 + Math.sin(angle) * length;
          return (
            <line
              key={i}
              x1={12}
              y1={12}
              x2={Number(x.toFixed(2))}
              y2={Number(y.toFixed(2))}
            />
          );
        })}
      </g>
    </svg>
  );
}

/** Neutral fallbacks where we don't ship a brand mark. */
const ICONS: Partial<Record<BrandKey, LucideIcon>> = {
  grok: Zap,
  openai: Sparkles,
  "ai-gateway": Network,
  sandbox: Box,
  "text-models": Cpu,
};

export function BrandLogo({
  brand,
  className,
}: {
  brand: BrandKey;
  className?: string;
}) {
  if (brand === "claude") return <ClaudeMark className={className} />;
  const Icon = ICONS[brand];
  if (Icon) {
    return <Icon className={cn("size-4", className)} aria-hidden />;
  }
  return (
    <ConnectorLogo connectorKey={brand as ConnectorKey} className={className} />
  );
}

/** The white rounded tile used for every logo on settings cards. */
export function BrandLogoTile({
  brand,
  size = "md",
}: {
  brand: BrandKey;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-lg bg-white text-[var(--console-ink)] ring-1 ring-[var(--console-line)]",
        size === "sm" ? "size-7" : "size-9",
      )}
    >
      <BrandLogo
        brand={brand}
        className={size === "sm" ? "size-4" : "size-[18px]"}
      />
    </span>
  );
}

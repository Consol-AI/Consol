import { cn } from "@/lib/utils";

/** Consol logo mark: quiet ink tile with a light core. */
export function BrandMark({
  className,
  glow = false,
}: {
  className?: string;
  glow?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-md bg-zinc-900",
        glow && "shadow-[0_0_16px_rgb(24_24_27/0.28)]",
        className,
      )}
    >
      <span className="size-[33%] rounded-[3px] bg-white" />
    </span>
  );
}

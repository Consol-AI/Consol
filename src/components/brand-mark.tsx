import { cn } from "@/lib/utils";

/** Consol logo mark: ClickUp-style violet tile with a white core. */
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
        "grid size-6 shrink-0 place-items-center rounded-md bg-gradient-to-br from-[#8b7cf0] to-[#6954e8]",
        glow && "shadow-[0_0_16px_rgb(123_104_238/0.45)]",
        className,
      )}
    >
      <span className="size-[33%] rounded-[3px] bg-white" />
    </span>
  );
}

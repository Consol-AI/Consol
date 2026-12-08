import { cn } from "@/lib/utils";

export function spaceHue(name: string) {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return 210 + (hash % 120);
}

export function SpaceAvatar({
  name,
  hue,
  className,
}: {
  name: string;
  hue?: number;
  className?: string;
}) {
  const letter = (name.trim()[0] || "S").toUpperCase();
  const resolved = hue ?? spaceHue(name);
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-5 shrink-0 place-items-center rounded-[5px] text-[10px] font-semibold text-white",
        className,
      )}
      style={{
        background: `linear-gradient(145deg, hsl(${resolved} 72% 62%), hsl(${(resolved + 28) % 360} 68% 48%))`,
      }}
    >
      {letter}
    </span>
  );
}

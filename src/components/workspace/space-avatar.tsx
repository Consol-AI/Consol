import { cn } from "@/lib/utils";

export function spaceHue(name: string) {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  // Keep avatars in a quiet slate/teal band — not neon violet.
  return 190 + (hash % 50);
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
  const letter = (name.trim()[0] || "P").toUpperCase();
  const resolved = hue ?? spaceHue(name);
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-5 shrink-0 place-items-center rounded-[5px] text-[10px] font-semibold text-white",
        className,
      )}
      style={{
        background: `linear-gradient(145deg, hsl(${resolved} 18% 42%), hsl(${(resolved + 12) % 360} 22% 28%))`,
      }}
    >
      {letter}
    </span>
  );
}

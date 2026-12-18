import { CrystalOrb } from "./crystal-orb";

/** A small crystal on a black rounded square, for white pages where clear glass would vanish. */
export function CrystalTile({ size, className = "" }: { size: number; className?: string }) {
  return (
    <div
      className={`overflow-hidden rounded-2xl bg-neutral-950 ${className}`}
      style={{ width: size, height: size }}
    >
      <CrystalOrb size={size} />
    </div>
  );
}

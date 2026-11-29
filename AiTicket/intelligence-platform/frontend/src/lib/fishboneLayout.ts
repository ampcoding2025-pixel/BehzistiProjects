import type { FishboneCategory } from "@/types/fishbone";

/** Palette for agent-discovered bones (cycles for any N). */
export const FISH_PALETTE = [
  "#f97316", // orange
  "#ec4899", // pink
  "#9f1239", // maroon
  "#7c3aed", // purple
  "#22d3ee", // cyan
  "#22c55e", // green
  "#0f766e", // teal
  "#b45309", // amber
];

export type BranchLayout = {
  categoryIndex: number;
  categoryId: string;
  color: string;
  joinX: number;
  tipX: number;
  tipY: number;
  labelX: number;
  labelY: number;
  isTop: boolean;
  causeSlots: { x: number; y: number; causeIndex: number }[];
};

const VIEW = { width: 1200, height: 640, spineY: 320, headX: 980, spineStart: 120 };

/**
 * Dynamic Ishikawa layout for N agent-discovered categories.
 * Pairs top/bottom bones along the spine (classic fish look); any count works.
 */
export function layoutFishbone(categories: FishboneCategory[]): {
  view: typeof VIEW;
  branches: BranchLayout[];
} {
  const n = categories.length;
  if (!n) return { view: VIEW, branches: [] };

  const topCount = Math.ceil(n / 2);
  const bottomCount = Math.floor(n / 2);
  const usable = 700;
  const left = 210;

  const branches: BranchLayout[] = categories.map((cat, index) => {
    const isTop = index < topCount;
    const sideIndex = isTop ? index : index - topCount;
    const sideTotal = isTop ? topCount : bottomCount;
    const step = sideTotal > 1 ? usable / (sideTotal - 1) : 0;
    const joinX = left + sideIndex * step;
    const color = FISH_PALETTE[index % FISH_PALETTE.length]!;

    // Bones slant toward the head (right) and into the spine
    const tipX = joinX - 110;
    const tipY = isTop ? 88 : 552;
    const labelX = tipX - 8;
    const labelY = isTop ? 42 : 606;

    const causeSlots = cat.causes.map((_, causeIndex) => {
      const t = (causeIndex + 1) / (cat.causes.length + 1);
      const x = joinX + (tipX - joinX) * t;
      const y = VIEW.spineY + (tipY - VIEW.spineY) * t;
      return { x, y, causeIndex };
    });

    return {
      categoryIndex: index,
      categoryId: cat.id,
      color,
      joinX,
      tipX,
      tipY,
      labelX,
      labelY,
      isTop,
      causeSlots,
    };
  });

  return { view: VIEW, branches };
}

export function hexagonPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 30);
    pts.push(`${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`);
  }
  return pts.join(" ");
}

export function elongatedHexPoints(cx: number, cy: number, w: number, h: number): string {
  const hw = w / 2;
  const hh = h / 2;
  const tip = Math.min(18, hw * 0.35);
  return [
    `${cx - hw + tip},${cy - hh}`,
    `${cx + hw - tip},${cy - hh}`,
    `${cx + hw},${cy}`,
    `${cx + hw - tip},${cy + hh}`,
    `${cx - hw + tip},${cy + hh}`,
    `${cx - hw},${cy}`,
  ].join(" ");
}

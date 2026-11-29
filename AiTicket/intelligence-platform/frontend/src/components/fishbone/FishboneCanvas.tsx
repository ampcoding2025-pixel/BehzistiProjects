"use client";

import { elongatedHexPoints, hexagonPoints, layoutFishbone } from "@/lib/fishboneLayout";
import type { FishboneCategory, FishboneCause } from "@/types/fishbone";
import { STATUS_COLORS } from "@/types/fishbone";

export function FishboneCanvas({
  problem,
  categories,
  selectedCauseId,
  onSelectCause,
}: {
  problem: string;
  categories: FishboneCategory[];
  selectedCauseId?: string | null;
  onSelectCause: (categoryId: string, cause: FishboneCause) => void;
}) {
  const { view, branches } = layoutFishbone(categories);

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-3">
      <h3 className="mb-2 px-2 text-lg font-bold text-slate-900">نمودار استخوان ماهی</h3>
      <svg
        viewBox={`0 0 ${view.width} ${view.height}`}
        className="min-w-[920px] w-full"
        role="img"
        aria-label="Dynamic fishbone root cause diagram"
      >
        {/* Tail */}
        <path
          d={`M ${view.spineStart - 8} ${view.spineY}
              L 28 ${view.spineY - 72}
              L 52 ${view.spineY}
              L 28 ${view.spineY + 72} Z`}
          fill="#475569"
        />

        {/* Spine */}
        <line
          x1={view.spineStart}
          y1={view.spineY}
          x2={view.headX}
          y2={view.spineY}
          stroke="#475569"
          strokeWidth="10"
          strokeLinecap="round"
        />

        {/* Fish head */}
        <path
          d={`M ${view.headX - 18} ${view.spineY - 98}
              Q ${view.headX + 45} ${view.spineY - 115} ${view.headX + 175} ${view.spineY - 42}
              Q ${view.headX + 215} ${view.spineY} ${view.headX + 175} ${view.spineY + 42}
              Q ${view.headX + 45} ${view.spineY + 115} ${view.headX - 18} ${view.spineY + 98}
              Q ${view.headX + 12} ${view.spineY} ${view.headX - 18} ${view.spineY - 98} Z`}
          fill="#475569"
        />
        <circle cx={view.headX + 155} cy={view.spineY - 30} r="11" fill="white" />
        <circle cx={view.headX + 158} cy={view.spineY - 30} r="5" fill="#0f172a" />

        {/* PROBLEM badge */}
        <rect x={view.headX + 22} y={view.spineY - 30} width="118" height="60" rx="12" fill="#db2777" />
        <text
          x={view.headX + 81}
          y={view.spineY - 6}
          textAnchor="middle"
          fill="white"
          fontSize="13"
          fontWeight="800"
        >
          مسئله
        </text>
        <foreignObject x={view.headX + 28} y={view.spineY + 4} width="106" height="28">
          <div className="break-words text-center text-[9px] font-semibold leading-3 text-white">
            {problem.length > 60 ? `${problem.slice(0, 58)}…` : problem}
          </div>
        </foreignObject>

        {branches.map((branch) => {
          const category = categories[branch.categoryIndex];
          if (!category) return null;
          return (
            <g key={category.id}>
              <line
                x1={branch.joinX}
                y1={view.spineY}
                x2={branch.tipX}
                y2={branch.tipY}
                stroke={branch.color}
                strokeWidth="4.5"
                strokeLinecap="round"
              />
              <circle cx={branch.joinX} cy={view.spineY} r="6" fill="#334155" />

              <polygon
                points={elongatedHexPoints(branch.labelX, branch.labelY, 168, 38)}
                fill={branch.color}
                stroke="#fff"
                strokeWidth="2"
              />
              <text
                x={branch.labelX}
                y={branch.labelY + 5}
                textAnchor="middle"
                fill="white"
                fontSize="13"
                fontWeight="800"
              >
                {(category.name || category.id).slice(0, 22)}
              </text>

              {category.causes.map((cause, i) => {
                const slot = branch.causeSlots[i];
                if (!slot) return null;
                const active = selectedCauseId === cause.id;
                const fill = STATUS_COLORS[cause.status] || branch.color;
                const labelY = slot.y + (branch.isTop ? -16 : 20);
                return (
                  <g
                    key={cause.id}
                    className="cursor-pointer"
                    onClick={() => onSelectCause(category.id, cause)}
                  >
                    <polygon
                      points={hexagonPoints(slot.x, slot.y, active ? 11 : 9)}
                      fill={fill}
                      stroke={active ? "#0f172a" : "#fff"}
                      strokeWidth={active ? 2.5 : 1.5}
                    />
                    <text
                      x={slot.x + 14}
                      y={labelY}
                      fontSize="11"
                      fontWeight={active ? 700 : 500}
                      fill="#be185d"
                    >
                      {cause.text.length > 22 ? `${cause.text.slice(0, 21)}…` : cause.text}
                    </text>
                    <title>{cause.text}</title>
                  </g>
                );
              })}
            </g>
          );
        })}

        {!categories.length ? (
          <text x={view.width / 2} y={view.spineY - 28} textAnchor="middle" fill="#64748b" fontSize="15">
            هنوز دسته‌ای از شواهد ساخته نشده — ابتدا تحقیق را اجرا کنید
          </text>
        ) : null}
      </svg>
    </div>
  );
}

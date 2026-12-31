import { memo, useId } from "react";
import rough from "roughjs";
import { getStroke } from "perfect-freehand";
import { isFrame, isConnector, type Shape } from "./scene";
const gen = rough.generator();
import { layout, handwriting, measurer, wrap } from "./label";
import { pick } from "../i18n";
function drawing(a: Shape) {
  const { w, h, kind } = a;
  if (kind === "pen") {
    const pts = getStroke(a.points!, { size: 4, thinning: 0.35, last: true });
    return (
      "M" +
      pts.map(([x, y]) => x.toFixed(2) + "," + y.toFixed(2)).join("L") +
      "Z"
    );
  }
  const opts = { seed: 23, roughness: 0.75, strokeWidth: 2 };
  const theta = Math.atan2(h, w),
    length = Math.min(16, Math.hypot(w, h) * 0.4);
  const wing = (offset: number): [number, number] => [
    w - length * Math.cos(theta + offset),
    h - length * Math.sin(theta + offset),
  ];
  const shape =
    kind === "ellipse"
      ? gen.ellipse(w / 2, h / 2, w, h, { ...opts, curveFitting: 1 })
      : kind === "diamond"
        ? gen.polygon(
            [
              [w / 2, 0],
              [w, h / 2],
              [w / 2, h],
              [0, h / 2],
            ],
            opts,
          )
        : kind === "arrow"
          ? gen.linearPath(
              [[0, 0], [w, h], wing(0.48), [w, h], wing(-0.48)],
              opts,
            )
          : kind === "line"
            ? gen.line(0, 0, w, h, opts)
            : gen.rectangle(0, 0, w, h, opts);
  return gen
    .toPaths(shape)
    .map((p) => p.d)
    .join(" ");
}
const isCard = (kind: string) =>
  kind === "task" || kind === "note" || kind === "schedule";
const cardWidth = 182;
// Two lines of the card title, ending in "…" when it runs longer.
function cardLines(label: string) {
  const measure = measurer("14px system-ui");
  const lines = wrap(label.replace(/\s+/g, " ").trim(), cardWidth, measure);
  if (lines.length <= 2) return lines;
  let second = lines[1];
  while (second && measure(second + "…") > cardWidth)
    second = Array.from(second).slice(0, -1).join("").trimEnd();
  return [lines[0], second + "…"];
}
export const Mark = memo(function Mark({
  a,
  label,
  tag,
  check,
  done,
  editing,
}: {
  a: Shape;
  label?: string;
  /** The small line above the title. */
  tag?: string;
  /** Can be finished right on the board. */
  check?: boolean;
  done?: boolean;
  editing?: boolean;
}) {
  const { x, y, w, h, kind, value } = a;
  const color = a.color || "currentColor",
    card = isCard(kind);
  const d = card || kind === "text" || kind === "image" ? "" : drawing(a);
  const clip = useId();
  const bound = isFrame(kind) || isConnector(kind);
  const text = (bound || kind === "text") && value ? layout(a) : undefined;
  const gap =
    (text || editing) && isConnector(kind)
      ? {
          x: (w - (text?.width ?? 0)) / 2 - 7,
          y: (h - (text?.height ?? 32.4)) / 2 - 3,
          w: (text?.width ?? 0) + 14,
          h: (text?.height ?? 32.4) + 6,
        }
      : undefined;
  const lines = card ? cardLines(label || "") : [];
  return (
    <g transform={`translate(${x} ${y})`} data-shape={a.id}>
      {!isConnector(kind) &&
        kind !== "pen" &&
        (kind === "ellipse" ? (
          <ellipse
            cx={w / 2}
            cy={h / 2}
            rx={w / 2}
            ry={h / 2}
            fill="transparent"
          />
        ) : kind === "diamond" ? (
          <polygon
            points={`${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`}
            fill="transparent"
          />
        ) : (
          <rect width={w} height={h} fill="transparent" />
        ))}
      {card ? (
        <svg
          width={w}
          height={h}
          viewBox="0 0 230 88"
          preserveAspectRatio="none"
          fontFamily="system-ui"
          fill="#2c302a"
        >
          <rect
            x="1"
            y="1"
            rx="15"
            width="228"
            height="86"
            fill={
              kind === "task"
                ? "#e8f4c1"
                : kind === "note"
                  ? "#ffe5ca"
                  : "#dbeaf0"
            }
            stroke="#454231"
            strokeOpacity=".16"
          />
          <text x="16" y="23" fontSize="12" opacity=".7">
            {tag ?? pick("日程", "Schedule")}
          </text>
          <text
            x="16"
            y="49"
            fontSize="14"
            opacity={done ? 0.65 : 1}
            textDecoration={done ? "line-through" : undefined}
          >
            {lines[0]}
            <tspan x="16" dy="20">
              {lines[1]}
            </tspan>
          </text>
          {label !== undefined && (
            <g data-act="open" style={{ cursor: "pointer" }}>
              <title>{pick("打开", "Open")}</title>
              <rect x="194" width="36" height="36" fill="transparent" />
              <path
                d="M207 24l10 -10m-10 0h10v10"
                fill="none"
                stroke="#37382e"
                strokeWidth="1.7"
              />
            </g>
          )}
          {check && label !== undefined && (
            <g
              data-act="check"
              style={{
                cursor: done && kind === "schedule" ? undefined : "pointer",
              }}
            >
              <title>
                {kind === "schedule"
                  ? done
                    ? pick("已完成", "Done")
                    : pick("完成", "Done")
                  : done
                    ? pick("恢复待办", "Reopen")
                    : pick("完成任务", "Complete")}
              </title>
              <rect x="156" width="38" height="36" fill="transparent" />
              <circle
                cx="176"
                cy="19"
                r="9"
                fill={done ? "#353c24" : "none"}
                stroke="#353c24"
              />
              {done && (
                <path
                  d="M171 19l4 4 6 -8"
                  fill="none"
                  stroke="white"
                  strokeWidth="2"
                />
              )}
            </g>
          )}
          {label === undefined && (
            <text x="16" y="55" fontSize="14">
              {pick("已移至回收站", "In trash")}
            </text>
          )}
        </svg>
      ) : kind === "image" ? (
        <image href={value} width={w} height={h} preserveAspectRatio="none" />
      ) : kind === "text" ? null : (
        <>
          {gap && (
            <>
              <clipPath id={clip}>
                <path
                  clipRule="evenodd"
                  d={`M${Math.min(w, 0) - 24} ${Math.min(h, 0) - 24}h${Math.abs(w) + 48}v${Math.abs(h) + 48}h-${Math.abs(w) + 48}Z M${gap.x} ${gap.y}h${gap.w}v${gap.h}h-${gap.w}Z`}
                />
              </clipPath>
              <rect
                x={gap.x}
                y={gap.y}
                width={gap.w}
                height={gap.h}
                fill="transparent"
              />
            </>
          )}
          <path
            d={d}
            stroke="transparent"
            strokeWidth="14"
            vectorEffect="non-scaling-stroke"
            fill="none"
          />
          <path
            d={d}
            clipPath={gap ? `url(#${clip})` : undefined}
            stroke={color}
            strokeWidth={kind === "pen" ? 0 : 2}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill={kind === "pen" ? color : "none"}
          />
        </>
      )}
      {text &&
        !editing &&
        text.lines.map((line, i) => (
          <text
            key={i}
            x={bound ? w / 2 : 0}
            textAnchor={bound ? "middle" : "start"}
            y={(bound ? (h - text.height) / 2 : 0) + text.size * (1 + i * 1.35)}
            fontFamily={handwriting}
            fontSize={text.size}
            fill={color}
            xmlSpace="preserve"
            style={{ cursor: "text" }}
          >
            {line}
          </text>
        ))}
    </g>
  );
});

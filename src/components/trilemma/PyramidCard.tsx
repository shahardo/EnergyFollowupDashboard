import { toPct } from '../../model/units';
import { Paper } from '@mantine/core';
import { useEffect, useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { he } from '../../i18n/he';
import {
  buildPyramid,
  clampPitch,
  DEFAULT_VIEW,
  groundPoint,
  normalizeYaw,
  project,
  type PyramidView,
  type Vec3,
} from '../../model/pyramid';
import { pyramidColors, TRILEMMA_AXES, type TrilemmaScore } from '../../model/trilemma';
import { AXIS_STROKE, AxisLabel, CardHeader, FeasibilityLine, GRID, gridStroke, HALO, pts, scoreSummary } from './parts';
import classes from './trilemma.module.css';

interface Props {
  label: string;
  /** The channel's icon key (the source key). */
  iconKey?: string;
  score: TrilemmaScore;
  /** The channel's hue (0..360). A solid colour: feasibility is encoded in height only, not in colour. */
  hue: number;
  /** The view direction (a rotation about the feasibility axis and its tilt toward the viewer), shared by all the boxes. */
  view: PyramidView;
  onView: (view: PyramidView) => void;
}

const W = 240;
const H = 170;
/** The feasibility axis (the base's centroid) on the screen: in the middle of the width, and the scene rotates about it. Its height is set by the tilt. */
const CX = W / 2;
const R = 60;
/** The pyramid height at 100% feasibility (before the tilt's foreshortening). */
const H_MAX = 100;
/** The margin for the 100% label above the axis, and for the axis labels above and below the floor. */
const PAD_TOP = 6;
const LABEL_ABOVE = 14;
const LABEL_BELOW = 18;
/** The minimum spacing between ticks (in pixels) to show their labels; otherwise only 100%. */
const TICK_LABEL_MIN_GAP = 8;
const TICKS = [25, 50, 75, 100];
/** Rotation / tilt per pixel of dragging, and per arrow press. */
const RAD_PER_PX = (0.8 * Math.PI) / 180;
const KEY_STEP = (10 * Math.PI) / 180;
/** An axis label: how far to move it from the vertex, and the margin from the box edge at which the anchor flips so the text does not go outside. */
const LABEL_GAP = 9;
const LABEL_ROOM = 52;

/** The position of an axis label: away from the vertex, in the direction that moves away from the feasibility axis; the anchor by side, without leaving the box. */
function labelPlace([vx, vy]: [number, number], cy: number) {
  const dx = vx - CX;
  const dy = vy - cy;
  const n = Math.hypot(dx, dy) || 1;
  let x = vx + (dx / n) * LABEL_GAP;
  const y = vy + (dy / n) * LABEL_GAP + (dy >= 0 ? 8 : 0);
  let anchor: 'start' | 'middle' | 'end' = dx / n > 0.35 ? 'start' : dx / n < -0.35 ? 'end' : 'middle';
  if (anchor !== 'end' && x > W - LABEL_ROOM) {
    anchor = 'end';
    x = Math.min(x, W - 2);
  } else if (anchor !== 'start' && x < LABEL_ROOM) {
    anchor = 'start';
    x = Math.max(x, 2);
  }
  return { x, y, anchor };
}

/** The approximate width of an axis label (name + score) and the row height, to move labels that fall on each other. */
const LABEL_W = 50;
const LABEL_LINE = 12;

/** The positions of the three axis labels; a label that overlaps the one above it moves down a row (for example in a side view). */
function placeLabels(vertices: [number, number][], cy: number) {
  const labels = vertices.map((v) => labelPlace(v, cy));
  const span = (l: (typeof labels)[number]) =>
    l.anchor === 'start' ? [l.x, l.x + LABEL_W] : l.anchor === 'end' ? [l.x - LABEL_W, l.x] : [l.x - LABEL_W / 2, l.x + LABEL_W / 2];
  const order = labels.map((_, i) => i).sort((a, b) => labels[a]!.y - labels[b]!.y);
  order.forEach((i, k) => {
    const [a0, a1] = span(labels[i]!);
    for (const j of order.slice(0, k)) {
      const [b0, b1] = span(labels[j]!);
      if (a0! < b1! && b0! < a1! && Math.abs(labels[i]!.y - labels[j]!.y) < LABEL_LINE) {
        labels[i]!.y = labels[j]!.y + LABEL_LINE;
      }
    }
  });
  return labels;
}

/**
 * The height of the feasibility axis on the screen: the content (the axis up to 100%, the floor and the labels) is vertically centred in the box.
 * Depends on the tilt and on the largest distance from the axis to an outer vertex of the floor, which does not change with rotation, so the pyramid does not jump while rotating.
 */
function pivotY(pitch: number, reach: number): number {
  const s = Math.sin(pitch);
  const above = Math.max(H_MAX * Math.cos(pitch), reach * s + LABEL_ABOVE) + PAD_TOP;
  const below = reach * s + LABEL_BELOW;
  return above + Math.max(0, (H - above - below) / 2);
}

/**
 * A supply channel box: a pyramid whose base is the trilemma triangle and whose height is feasibility, with a ticked height axis.
 * Dragging right and left rotates the whole scene about the feasibility axis, and up and down tilts the axis toward the viewer (or away from it);
 * the arrows do the same, and a double click resets.
 */
export function PyramidCard({ label, iconKey, score, hue, view, onView }: Props) {
  const t = he.trilemma;
  const { yaw, pitch } = view;
  const drag = useRef<{ x: number; y: number; view: PyramidView } | null>(null);
  const p = buildPyramid(score, R, H_MAX, yaw, pitch);
  // The largest distance from the axis to an outer vertex of the floor: depends only on the scores, not on the view.
  const [cx, , cz] = p.centroid;
  const reach = useMemo(
    () =>
      Math.max(
        ...TRILEMMA_AXES.map((ax) => {
          const [x, , z] = groundPoint(ax, 10, R);
          return Math.hypot(x - cx, z - cz);
        }),
      ),
    [cx, cz],
  );
  const CY = pivotY(pitch, reach);
  const scr = (v: Vec3) => project(v, CX, CY, pitch, yaw, p.centroid);
  const tickGap = (H_MAX / TICKS.length) * Math.cos(pitch);
  const labels = placeLabels(
    TRILEMMA_AXES.map((ax) => scr(groundPoint(ax, 10, R))),
    CY,
  );
  const { main: color, edge, face } = pyramidColors(hue);
  const pct = Math.round(toPct(score.feasibility));
  const summary = `${scoreSummary(score)}, ${t.feasibility} ${pct}%`;

  const origin = scr([0, 0, 0]);
  const apex = scr(p.apex);
  const top = scr([p.centroid[0], H_MAX, p.centroid[2]]);

  // While dragging, the view is updated at most once per frame: every update redraws all the boxes.
  const frame = useRef<number | null>(null);
  const pending = useRef<PyramidView | null>(null);
  const scheduleView = (v: PyramidView) => {
    pending.current = v;
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      if (pending.current) onView(pending.current);
    });
  };
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, view };
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    // Right/left: rotation about the feasibility axis; down: the axis top comes toward the viewer (a view more from above)
    scheduleView({
      yaw: normalizeYaw(d.view.yaw + (e.clientX - d.x) * RAD_PER_PX),
      pitch: clampPitch(d.view.pitch + (e.clientY - d.y) * RAD_PER_PX),
    });
  };
  const endDrag = (e: PointerEvent<SVGSVGElement>) => {
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onKeyDown = (e: KeyboardEvent<SVGSVGElement>) => {
    const turn = e.key === 'ArrowRight' ? KEY_STEP : e.key === 'ArrowLeft' ? -KEY_STEP : 0;
    const tilt = e.key === 'ArrowDown' ? KEY_STEP : e.key === 'ArrowUp' ? -KEY_STEP : 0;
    if (turn || tilt) {
      e.preventDefault();
      onView({ yaw: normalizeYaw(yaw + turn), pitch: clampPitch(pitch + tilt) });
    } else if (e.key === 'Home') {
      e.preventDefault();
      onView(DEFAULT_VIEW);
    }
  };

  return (
    <Paper withBorder p="sm" radius="md">
      {/* The title and the score in the pyramid's colour */}
      <CardHeader label={label} iconKey={iconKey} score={score} color={color} titleColor={color} scoreColor={color} />
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="img"
        tabIndex={0}
        aria-label={`${label}: ${summary}. ${t.rotateHint}`}
        className={classes.spin}
        onPointerDown={onPointerDown}
        // A mouse drag does not move focus (no focus frame after a rotation); the keyboard still reaches it with Tab
        onMouseDown={(e) => e.preventDefault()}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => onView(DEFAULT_VIEW)}
        onKeyDown={onKeyDown}
      >
        <title>{t.rotateHint}</title>
        {/* The floor: the trilemma grid (25%..100%) and the three axes, projected */}
        {GRID.map((g) => (
          <polygon
            key={g}
            points={pts(TRILEMMA_AXES.map((ax) => scr(groundPoint(ax, g, R))))}
            fill={g === 10 ? 'var(--accent-tint)' : 'none'}
            {...gridStroke(g)}
          />
        ))}
        {TRILEMMA_AXES.map((ax) => {
          const [x, y] = scr(groundPoint(ax, 10, R));
          return <line key={ax} x1={origin[0]} y1={origin[1]} x2={x} y2={y} {...AXIS_STROKE} />;
        })}

        {/* The visible faces: a solid colour, the lightness only by the face direction relative to the light */}
        {p.faces.map((f, i) =>
          f.visible ? (
            <polygon
              key={i}
              points={pts(f.points.map(scr))}
              fill={face(f.light)}
              stroke={edge}
              strokeWidth={1}
              strokeLinejoin="round"
            />
          ) : null,
        )}

        {/* The feasibility axis: dashed inside the pyramid, solid above the apex, with ticks every 25% */}
        <line
          x1={CX}
          y1={CY}
          x2={apex[0]}
          y2={apex[1]}
          stroke="white"
          strokeOpacity={0.85}
          strokeWidth={1.2}
          strokeDasharray="2 2"
        />
        <line x1={apex[0]} y1={apex[1]} x2={top[0]} y2={top[1]} stroke="var(--mantine-color-text)" strokeWidth={1.2} />
        {TICKS.map((tk) => {
          const y = CY - ((H_MAX * tk) / 100) * Math.cos(pitch);
          const inside = (H_MAX * tk) / 100 < p.height - 0.5;
          return (
            <g key={tk}>
              <line
                x1={CX - 4}
                y1={y}
                x2={CX + 4}
                y2={y}
                stroke={inside ? 'white' : 'var(--mantine-color-text)'}
                strokeOpacity={inside ? 0.85 : 1}
                strokeWidth={tk === 100 ? 1.4 : 1}
              />
              {(tk === 100 || tickGap >= TICK_LABEL_MIN_GAP) && (
                <text
                  x={CX - 7}
                  y={y + 3}
                  textAnchor="end"
                  fontSize={8}
                  fill="var(--mantine-color-dimmed)"
                  style={{ direction: 'ltr', unicodeBidi: 'plaintext' }}
                  {...HALO}
                >
                  {tk}%
                </text>
              )}
            </g>
          );
        })}
        <circle cx={apex[0]} cy={apex[1]} r={2.8} fill={edge} stroke="white" strokeWidth={1} />

        {/* The axis labels and the score, near the outer vertices of the floor */}
        {TRILEMMA_AXES.map((ax, i) => {
          const l = labels[i];
          return <AxisLabel key={ax} axis={ax} value={score[ax]} x={l!.x} y={l!.y} anchor={l!.anchor} halo />;
        })}
      </svg>
      <FeasibilityLine pct={pct} />
    </Paper>
  );
}

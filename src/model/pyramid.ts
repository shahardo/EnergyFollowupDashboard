import { clamp } from './math';
import { TRILEMMA_AXES, axisPoint, type TrilemmaScore } from './trilemma';

/**
 * The trilemma pyramid: the score triangle lies on a horizontal "floor", and the pyramid's apex is above its centroid,
 * at a height proportional to feasibility. Orthographic projection: the view rotates about the vertical axis (yaw) and is tilted above the horizon (pitch).
 * pitch 0 = a side view (the floor is a line), 90° = a view from above (the feasibility axis points straight at the viewer).
 *
 * 3D coordinates: X to the right, Y up (height), Z in depth (positive = far). The floor's centre is at (0,0,0).
 */
export type Vec3 = [number, number, number];

/** The default view angle above the horizon (radians): the floor shortens in depth by sin, and the height by cos (a 1:2 ratio). */
const PITCH = Math.atan(0.5);
/** The tilt range: a side view to almost from above. */
const PITCH_MIN = 0;
/** The maximum tilt (80°): almost a view from above. */
export const PITCH_MAX = (80 * Math.PI) / 180;
/** The view's rotation about the vertical axis (radians), so the faces do not look symmetric and flat. */
const YAW = (20 * Math.PI) / 180;

/** A point on the floor from a score on an axis: the axis position in 2D becomes depth (the security axis is at the back). */
export function groundPoint(axis: (typeof TRILEMMA_AXES)[number], value: number, r: number): Vec3 {
  const [x, y] = axisPoint(axis, value, 0, 0, r);
  return [x, 0, -y];
}

/**
 * The projection of a 3D point to the screen (SVG, y downward), after a yaw rotation about the vertical axis through the pivot
 * and a pitch tilt above the horizon. The pivot is projected exactly to (cx, cy).
 */
export function project(
  [x, y, z]: Vec3,
  cx: number,
  cy: number,
  pitch = PITCH,
  yaw = YAW,
  pivot: Vec3 = [0, 0, 0],
): [number, number] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const dx = x - pivot[0];
  const dz = z - pivot[2];
  return [cx + dx * c - dz * s, cy - (dx * s + dz * c) * Math.sin(pitch) - (y - pivot[1]) * Math.cos(pitch)];
}

/** The view direction, shared by all the pyramids: a rotation about the feasibility axis and a tilt of the axis toward the viewer. */
export interface PyramidView {
  yaw: number;
  pitch: number;
}
/** The initial view (a double click or Home returns to it). */
export const DEFAULT_VIEW: PyramidView = { yaw: YAW, pitch: PITCH };

/** A tilt within the range PITCH_MIN..PITCH_MAX. */
export const clampPitch = (pitch: number) => clamp(pitch, PITCH_MIN, PITCH_MAX);

/** An angle in the range −π..π. */
export function normalizeYaw(yaw: number): number {
  const t = 2 * Math.PI;
  const r = (((yaw + Math.PI) % t) + t) % t;
  return r - Math.PI;
}

/** A vector toward the viewer (from above and the front), normalised. Points along it are projected to the same screen point. */
export function viewDir(pitch = PITCH, yaw = YAW): Vec3 {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => {
  const n = Math.hypot(a[0], a[1], a[2]);
  return n > 1e-9 ? [a[0] / n, a[1] / n, a[2] / n] : [0, 0, 0];
};

/** The light direction in the camera frame (from above, the left and the front): the light turns with the view, so the face toward the viewer is always lit. */
const LIGHT_CAM = unit([-0.5, 1, -0.6]);

/** A vector in the camera frame → the world frame, by yaw (the inverse of project's rotation). */
function camToWorld([x, y, z]: Vec3, yaw: number): Vec3 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [x * c + z * s, y, -x * s + z * c];
}

/** One side face of the pyramid. */
export interface PyramidFace {
  /** The three vertices (two on the floor and the apex), in 3D. */
  points: [Vec3, Vec3, Vec3];
  /** The outward normal, normalised. */
  normal: Vec3;
  /** Whether the face points toward the viewer (back faces are not drawn). */
  visible: boolean;
  /** The light intensity 0..1 (for a brightness gradient between the faces, not for encoding data). */
  light: number;
}

/** A built pyramid: 3D vertices and faces ready to draw. */
export interface Pyramid {
  /** The three base vertices (the score triangle) on the floor. */
  base: [Vec3, Vec3, Vec3];
  /** The base's centroid, on the floor. */
  centroid: Vec3;
  /** The apex, above the centroid. */
  apex: Vec3;
  /** The apex height: maxHeight × feasibility. */
  height: number;
  faces: PyramidFace[];
}

/**
 * Builds the pyramid: the base = the score triangle with radius r, the height = maxHeight × feasibility.
 * The faces in order: security–price, price–sustainability, sustainability–security. yaw and pitch decide which faces are visible; the light turns with yaw.
 */
export function buildPyramid(score: TrilemmaScore, r: number, maxHeight: number, yaw = YAW, pitch = PITCH): Pyramid {
  const base = TRILEMMA_AXES.map((ax) => groundPoint(ax, score[ax], r)) as [Vec3, Vec3, Vec3];
  const centroid: Vec3 = [(base[0][0] + base[1][0] + base[2][0]) / 3, 0, (base[0][2] + base[1][2] + base[2][2]) / 3];
  const height = maxHeight * clamp(score.feasibility, 0, 1);
  const apex: Vec3 = [centroid[0], height, centroid[2]];
  // An inner point, slightly below the floor, so that even in a flat pyramid the normals point up
  const inside: Vec3 = [centroid[0], height / 4 - 1e-3, centroid[2]];
  const view = viewDir(pitch, yaw);
  const light = camToWorld(LIGHT_CAM, yaw);

  const faces = base.map((a, i): PyramidFace => {
    const b = base[(i + 1) % 3]!;
    let n = unit(cross(sub(b, a), sub(apex, a)));
    const mid: Vec3 = [(a[0] + b[0] + apex[0]) / 3, (a[1] + b[1] + apex[1]) / 3, (a[2] + b[2] + apex[2]) / 3];
    if (dot(n, sub(mid, inside)) < 0) n = [-n[0], -n[1], -n[2]];
    const degenerate = n[0] === 0 && n[1] === 0 && n[2] === 0;
    return {
      points: [a, b, apex],
      normal: n,
      visible: !degenerate && dot(n, view) > 1e-6,
      light: Math.max(0, dot(n, light)),
    };
  });

  return { base, centroid, apex, height, faces };
}

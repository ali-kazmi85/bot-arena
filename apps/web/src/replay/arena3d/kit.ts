import {
  EdgesGeometry,
  GreaterDepth,
  MeshBasicMaterial,
  ShaderMaterial,
  type BufferGeometry,
  type Color,
} from 'three';
import { LineMaterial, type LineMaterialParameters } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import type { ColorName, Colors } from './colors.ts';

/*
 * There are no lights. As in the design, a face's color only depends on whether it faces up, the
 * left of the screen or the right of it, and it's exactly the token's color. So the two sides that
 * can be seen never look the same, wherever the camera is.
 */
const VERTEX = `
  varying vec3 side;
  varying vec3 across;
  void main() {
    side = normalize(mat3(modelMatrix) * normal);
    // The way to the right of the screen, in the arena.
    across = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const FRAGMENT = `
  uniform vec3 up;
  uniform vec3 left;
  uniform vec3 right;
  varying vec3 side;
  varying vec3 across;
  void main() {
    float turned = smoothstep(-0.7, 0.7, sqrt(2.0) * dot(side, across));
    gl_FragColor = vec4(mix(mix(left, right, turned), up, step(0.9, side.y)), 1.0);
    #include <colorspace_fragment>
  }`;

/** How wide lines are, in cells. */
export const LINE = 0.028;
/** In pixels. Thinner lines would come and go from one pixel to the next. */
const THINNEST = 1;

export type Kit = ReturnType<typeof createKit>;

/** Makes the parts of one arena in the design's colors, and frees all of them together. */
export function createKit(colors: Colors) {
  const parts: { dispose: () => void }[] = [];
  const widths = new Map<LineMaterial, number>();
  const own = <T extends { dispose: () => void }>(part: T): T => {
    parts.push(part);
    return part;
  };

  const inkOf = (color: Color, width: number, options: LineMaterialParameters = {}) => {
    const material = own(new LineMaterial({ color, ...options }));
    widths.set(material, width);
    return material;
  };
  /** `color` as it looks over another one. As one solid color, lines can cross without a trace. */
  const mix = (color: ColorName, over: ColorName, share: number) =>
    colors[over]
      .clone()
      .convertLinearToSRGB()
      .lerp(colors[color].clone().convertLinearToSRGB(), share)
      .convertSRGBToLinear();
  const lineShape = (points: ArrayLike<number>) =>
    own(new LineSegmentsGeometry().setPositions(new Float32Array(points)));
  const line = (shape: LineSegmentsGeometry, ink: LineMaterial) => new LineSegments2(shape, ink);

  return {
    own,
    /** What a body is made of: its color on top and on the two sides that can be seen. */
    solid: (up: ColorName, left: ColorName, right: ColorName) =>
      own(
        new ShaderMaterial({
          uniforms: {
            up: { value: colors[up] },
            left: { value: colors[left] },
            right: { value: colors[right] },
          },
          vertexShader: VERTEX,
          fragmentShader: FRAGMENT,
          // Just behind the lines on its edges.
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        }),
      ),
    flat: (color: ColorName, { over = color, share = 1, isLate = false } = {}) =>
      own(new MeshBasicMaterial({ color: mix(color, over, share), transparent: isLate })),
    /** Light on the floor. */
    glow: (color: ColorName) =>
      own(
        new MeshBasicMaterial({
          color: colors[color],
          transparent: true,
          opacity: 0.18,
          depthWrite: false,
        }),
      ),
    ink: (color: ColorName, width = LINE, options: LineMaterialParameters = {}) =>
      inkOf(colors[color], width, options),
    /** What a flat part of an effect is made of, which is drawn like `mark`. */
    paint: (color: ColorName) =>
      own(new MeshBasicMaterial({ color: colors[color], transparent: true, depthTest: false })),
    /** For effects: lines that nothing hides. They're drawn last, in the order given to them. */
    mark: (color: ColorName, width: number) =>
      inkOf(colors[color], width, { transparent: true, depthTest: false }),
    /** The same, but under the bots, which are drawn after it. */
    markUnder: (color: ColorName, width: number) =>
      inkOf(colors[color], width, { depthTest: false, depthWrite: false }),
    /** Fainter lines, only where walls are in front of them. */
    hidden: (color: ColorName, width: number) =>
      inkOf(mix(color, 'wall-right', 0.4), width, { depthFunc: GreaterDepth, depthWrite: false }),
    /** The points of some lines, for `line`. Copies them, as `x, y, z, x, y, z, …`. */
    lineShape,
    line,
    /** Lines between pairs of points, which can be dashed. */
    lines: (points: ArrayLike<number>, ink: LineMaterial) =>
      line(lineShape(points), ink).computeLineDistances(),
    /** The points of a shape's edges, for `lines`. */
    edgesOf(shape: BufferGeometry): ArrayLike<number> {
      const edges = new EdgesGeometry(shape);
      const points = edges.getAttribute('position').array;
      edges.dispose();
      return points;
    },
    /** Keeps the lines as wide as they should be for a cell that is this many pixels wide. */
    setCell: (pixels: number) => {
      for (const [material, width] of widths) {
        material.linewidth = Math.max(width * pixels, THINNEST);
      }
    },
    /** Frees what the graphics card holds for all of it. */
    dispose: () => {
      for (const part of parts) part.dispose();
    },
  };
}

import { EdgesGeometry, MeshBasicMaterial, ShaderMaterial, type BufferGeometry } from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import type { ColorName, Colors } from './colors.ts';

/*
 * There are no lights. As in the design, a face's color only depends on whether it faces up, the
 * left of the screen or the right of it, and it's exactly the token's color.
 */
const VERTEX = `
  varying vec3 side;
  void main() {
    side = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const FRAGMENT = `
  uniform vec3 up;
  uniform vec3 left;
  uniform vec3 right;
  varying vec3 side;
  void main() {
    // The camera is over the south-east corner, so east is to the right and south to the left.
    float turned = smoothstep(-0.7, 0.7, side.x - side.z);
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
    flat: (color: ColorName) => own(new MeshBasicMaterial({ color: colors[color] })),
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
    ink(color: ColorName, width = LINE, isDashed = false) {
      const material = own(
        new LineMaterial({
          color: colors[color],
          dashed: isDashed,
          dashSize: 0.12,
          gapSize: 0.08,
        }),
      );
      widths.set(material, width);
      return material;
    },
    /** Lines between pairs of points. Copies the points, as `x, y, z, x, y, z, …`. */
    lines(points: ArrayLike<number>, ink: LineMaterial) {
      const geometry = own(new LineSegmentsGeometry().setPositions(new Float32Array(points)));
      return new LineSegments2(geometry, ink).computeLineDistances();
    },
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

'use client';

import type React from 'react';
import { useEffect, useRef } from 'react';
import './GradientASCII.css';

export type GradientASCIIShape = 'horizon' | 'pinch' | 'rise' | 'eclipse';
export type GradientASCIIClickEffect = 'none' | 'wave' | 'burst';

export interface GradientASCIIProps
  extends React.HTMLAttributes<HTMLDivElement> {
  shape?: GradientASCIIShape;
  colors?: string[];
  characters?: string;
  font?: string;
  scale?: number;
  softness?: number;
  flow?: number;
  density?: number;
  opacity?: number;
  flicker?: number;
  depth?: number;
  cellSize?: number;
  radius?: number;
  clickEffect?: GradientASCIIClickEffect;
  mouseInteraction?: boolean;
  autoMorph?: boolean;
  theme?: 'dark' | 'light';
  seed?: [number, number];
}

const MAX_COLORS = 8;
const MAX_CLICKS = 4;
const MAX_TRAIL = 24;
const CLICK_LIFE = 1.2;
const TRAIL_LIFE = 0.7;
const TRAIL_STEP = 0.015;
const INTRO_SECONDS = 2.4;
const ATLAS_CELL_W = 60;
const ATLAS_CELL_H = 100;
const ATLAS_COLUMNS = 16;
const FONT_SCALE = 0.78;

// Luxury Bullion Gold OKLab stops (Obsidian Gold -> Champagne Gleam)
const DEFAULT_GOLD_DARK = ['#190f02', '#704907', '#c59424', '#f2ca52', '#fff4cc'];
const DEFAULT_GOLD_LIGHT = ['#573805', '#996a10', '#d4af37', '#ecc34b', '#f8eab6'];
const DEFAULT_CHARACTERS = ' =+xX0S8#@';
const DEFAULT_FONT =
  '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

const SHAPES: Record<GradientASCIIShape, number> = {
  horizon: 0,
  pinch: 1,
  rise: 2,
  eclipse: 3,
};

const CLICK_EFFECTS: Record<GradientASCIIClickEffect, number> = {
  none: 0,
  wave: 1,
  burst: 2,
};

const VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const COMMON = `
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;

const FIELD = `#version 300 es
precision highp float;
precision highp int;
uniform float uAspect;
uniform float uTime;
uniform int uShape;
uniform vec3 uRamp[8];
uniform int uCount;
uniform float uScale;
uniform float uSoftness;
uniform float uFlow;
uniform vec2 uSeed;
uniform vec4 uTrail[24];
uniform float uRadius;
uniform vec4 uClicks[4];
uniform int uClickEffect;
uniform float uIntro;
uniform float uFrame;
uniform float uHover;
uniform float uAutoMorph;
in vec2 vUv;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outAux;
${COMMON}
vec2 hash22(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy) * 2.0 - 1.0;
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(hash22(i), f);
  float b = dot(hash22(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
  float c = dot(hash22(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
  float d = dot(hash22(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
  return 0.5 + 0.5 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

vec3 labToRgb(vec3 lab) {
  float l = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
  float m = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
  float s = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;
  l = l * l * l;
  m = m * m * m;
  s = s * s * s;
  return vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
}

vec3 encode(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

vec3 horizon(vec2 p, float time, out float order) {
  float span = 0.5 * max(uAspect, 1.0);
  float x = p.x / span;
  float arch = -0.17 - 0.2 * x * x + 0.02 * sin(time * 0.6);
  float soft = mix(0.05, 0.22, uSoftness);
  float edge = p.y - arch;
  float rim = 0.38 * smoothstep(-soft, 0.42, edge);
  vec2 sun = vec2(0.08 * sin(time * 0.31) * span, 0.58);
  float spread = length((p - sun) / vec2(0.95 * span, 0.75));
  float sky = mix(0.55, 1.0, smoothstep(0.2, 0.95, spread));
  order = clamp(edge * 1.3, 0.0, 1.0);
  return vec3(rim, sky, smoothstep(0.18, 0.62, edge));
}

vec3 pinch(vec2 p, float time, out float order) {
  float span = 0.5 * max(uAspect, 0.75);
  float x = p.x / span;
  float sway = 0.02 * sin(x * 1.7 + time * 0.55);
  float breathe = 1.0 + 0.06 * sin(time * 0.8);
  float width = (0.13 + 0.22 * x * x) * breathe * mix(0.85, 1.2, uSoftness);
  float y = abs(p.y - sway) / width;
  float t = exp(-pow(y, 2.2)) * (0.42 + 0.58 * exp(-x * x * 1.8));
  order = clamp(abs(p.y - sway) * 2.4 + abs(x) * 0.3, 0.0, 1.0);
  return vec3(t, t, 0.0);
}

vec3 rise(vec2 p, float time, out float order) {
  float wide = max(uAspect, 0.9);
  vec2 center = vec2(0.05 * sin(time * 0.45) * wide, -0.7);
  vec2 radius = vec2(0.82 * wide, 0.64 * (1.0 + 0.04 * sin(time * 0.8)));
  float d = length((p - center) / radius);
  float soft = mix(0.6, 1.15, uSoftness);
  float t = clamp(pow(clamp(1.0 - d, 0.0, 1.0), soft) * 1.35, 0.0, 1.0);
  order = clamp((d - 0.2) * 1.3, 0.0, 1.0);
  return vec3(t, t, 0.0);
}

vec3 eclipse(vec2 p, float time, out float order) {
  float fit = min(1.0, uAspect * 1.25);
  float r = 0.23 * fit * (1.0 + 0.015 * sin(time * 0.9));
  float angle = atan(p.y, p.x);
  float rays = noise(vec2(cos(angle), sin(angle)) * 2.2 + time * 0.08) * 0.8 + 0.6;
  float d = length(p) - r;
  float reach = mix(0.07, 0.15, uSoftness) * rays * fit;
  float t = smoothstep(-0.006, 0.006 + 0.02 * uSoftness, d) * exp(-max(d, 0.0) / reach);
  order = clamp(d * 2.0, 0.0, 1.0);
  return vec3(t, t, 0.0);
}

vec4 tone(float t) {
  float x = smoothstep(0.28, 1.0, t) * float(uCount - 1);
  int index = int(floor(x));
  return vec4(
    mix(uRamp[index], uRamp[min(index + 1, uCount - 1)], fract(x)),
    smoothstep(0.0, 0.36, t)
  );
}

vec3 evalShape(int id, vec2 q, float time, out float order) {
  if (id == 0) return horizon(q, time, order);
  if (id == 1) return eclipse(q, time, order);
  if (id == 2) return pinch(q, time, order);
  return rise(q, time, order);
}

void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  float time = uTime;
  vec2 q = p / uScale;
  vec2 warp = vec2(
    noise(q * 1.6 + uSeed + vec2(0.0, time * 0.3)),
    noise(q * 1.6 + uSeed.yx + vec2(4.3, -time * 0.24))
  ) - 0.5;
  q += warp * (uFlow + uHover * 0.08) * (uShape == 3 ? 0.04 : 0.18);
  float order = 0.0;
  vec3 shape;
  if (uAutoMorph > 0.5) {
    float cycle = mod(time * 0.11, 4.0);
    int sA = int(floor(cycle));
    int sB = sA == 3 ? 0 : sA + 1;
    float blend = smoothstep(0.45, 0.98, fract(cycle));
    float orderA = 0.0;
    float orderB = 0.0;
    vec3 a = evalShape(sA, q, time, orderA);
    vec3 b = evalShape(sB, q, time, orderB);
    shape = mix(a, b, blend);
    order = mix(orderA, orderB, blend);
  } else {
    if (uShape == 0) shape = horizon(q, time, order);
    else if (uShape == 1) shape = pinch(q, time, order);
    else if (uShape == 2) shape = rise(q, time, order);
    else shape = eclipse(q, time, order);
  }

  float reveal = clamp((uIntro * 1.45 - order) / 0.45, 0.0, 1.0);
  reveal = reveal * reveal * (3.0 - 2.0 * reveal);

  float scramble = 0.0;
  for (int i = 0; i < 24; i++) {
    vec4 point = uTrail[i];
    if (point.z <= 0.0) continue;
    vec2 d = p - point.xy;
    scramble = max(scramble, point.z * exp(-dot(d, d) / (uRadius * uRadius)));
  }
  for (int i = 0; i < 4; i++) {
    vec4 c = uClicks[i];
    if (c.w <= 0.0) continue;
    float d = length(p - c.xy);
    if (uClickEffect == 1) {
      scramble = max(scramble, exp(-pow((d - c.z * 0.75) / 0.06, 2.0)) * c.w);
    } else if (uClickEffect == 2) {
      float size = 0.08 + 0.22 * (1.0 - exp(-c.z * 5.0));
      scramble = max(scramble, (1.0 - smoothstep(size * 0.6, size, d)) * c.w);
    }
  }

  vec2 t = clamp(shape.xy * mix(0.7, 1.0, reveal) + uHover * 0.045, 0.0, 1.0);
  vec4 mixed = mix(tone(t.x), tone(t.y), shape.z);
  vec3 color = encode(labToRgb(mixed.rgb));
  float alpha = mixed.a * reveal;
  float dither = (hash12(gl_FragCoord.xy + uFrame * 13.7) - 0.5) / 255.0;
  outColor = clamp(vec4(color * alpha + dither, alpha + dither), 0.0, 1.0);
  outAux = vec4(reveal, clamp(scramble, 0.0, 1.0), 0.0, 1.0);
}`;

const DISPLAY = `#version 300 es
precision highp float;
uniform sampler2D uField;
uniform sampler2D uAux;
uniform sampler2D uAtlas;
uniform vec2 uResolution;
uniform vec2 uCell;
uniform vec2 uOffset;
uniform vec2 uAtlasGrid;
uniform float uCount;
uniform float uDensity;
uniform float uOpacity;
uniform float uFlicker;
uniform float uDepth;
uniform float uGlyphTime;
uniform float uSeedValue;
uniform float uLight;
uniform float uHover;
in vec2 vUv;
out vec4 fragColor;
${COMMON}
float sampleGlyph(float index, vec2 local, vec2 coord, float soft) {
  float column = mod(index, uAtlasGrid.x);
  float row = floor(index / uAtlasGrid.x);
  vec2 atlasUv = vec2((column + local.x) / uAtlasGrid.x, (row + 1.0 - local.y) / uAtlasGrid.y);
  vec2 continuous = coord / uAtlasGrid;
  float scale = exp2(soft);
  return textureGrad(uAtlas, atlasUv, dFdx(continuous) * scale, dFdy(continuous) * scale).a;
}

vec4 glyphAt(vec2 px, out float decodeOut, out float glowOut) {
  vec2 coord = (px - uOffset) / uCell;
  vec2 cell = floor(coord);
  vec2 local = coord - cell;
  vec2 uv = clamp(((cell + 0.5) * uCell + uOffset) / uResolution, vec2(0.0), vec2(1.0));
  vec4 field = texture(uField, uv);
  vec4 aux = texture(uAux, uv);
  vec3 visible = uLight > 0.5 ? field.rgb + (1.0 - field.a) : field.rgb;
  float luma = dot(visible, vec3(0.2126, 0.7152, 0.0722));
  float value = uLight > 0.5 ? clamp((1.0 - luma) * 1.45, 0.0, 1.0) : luma;
  float pick = hash12(cell + uSeedValue * 7.31);
  float level = hash12(cell * 1.73 + 4.1 + uSeedValue);
  float tick = floor(uGlyphTime * 9.0 + level * 9.0);
  float wobble = (hash12(cell * 2.31 + tick * 17.7) - 0.5) * uFlicker * 0.4 + (level - 0.5) * 0.1;
  float tone = clamp(pow(value, 0.72) + wobble, 0.0, 1.0);
  float index = floor(tone * (uCount - 1.0) + 0.5);
  float decode = max(aux.g, 1.0 - aux.r);
  if (decode > 0.02) {
    float frame = floor(uGlyphTime * 18.0);
    if (hash12(cell * 3.7 + frame * 5.3) < decode * 1.25) {
      index = 1.0 + floor(hash12(cell + frame * 1.37) * (uCount - 1.0));
    }
  }
  float effDensity = clamp(uDensity + uHover * 0.06, 0.0, 1.0);
  float present = step(pick, effDensity * mix(1.0, 0.3 + tone * 1.1, 0.55));
  float cutoff = smoothstep(0.03, 0.1, value);
  float focus = step(hash12(cell * 0.71 + 9.2 + uSeedValue), uDepth);
  float coverage = sampleGlyph(index, local, coord, focus * 1.15);

  float sheen = 1.0 + tone * 0.35 + decode * 0.3 + uHover * 0.12;
  vec3 tint = uLight > 0.5
    ? mix(vec3(0.45, 0.28, 0.04), field.rgb, 0.55)
    : field.rgb * sheen;
  float alpha = clamp(coverage * present * cutoff * uOpacity * mix(0.62, 1.0, focus) * field.a, 0.0, 1.0);
  decodeOut = aux.g;
  glowOut = field.a;
  return vec4(tint * alpha, alpha);
}

void main() {
  vec4 bgField = texture(uField, vUv);
  vec2 texel = 1.0 / max(uResolution, vec2(1.0));
  vec3 halo = (
    texture(uField, vUv + vec2(texel.x * 6.0, 0.0)).rgb +
    texture(uField, vUv - vec2(texel.x * 6.0, 0.0)).rgb +
    texture(uField, vUv + vec2(0.0, texel.y * 6.0)).rgb +
    texture(uField, vUv - vec2(0.0, texel.y * 6.0)).rgb
  ) * 0.25;

  float scrambleGlow = 0.0;
  float fieldGlow = 0.0;
  vec4 glyph = glyphAt(gl_FragCoord.xy, scrambleGlow, fieldGlow);

  float bgWeight = mix(0.38, 0.48, uHover) * (1.0 - uLight * 0.5);
  vec3 ambient = bgField.rgb * bgWeight + halo * (0.16 + 0.08 * scrambleGlow);
  vec3 composed = ambient + glyph.rgb * (1.0 + 0.22 * scrambleGlow);
  float outAlpha = clamp(max(glyph.a, bgField.a * 0.45), 0.0, 1.0);
  fragColor = vec4(clamp(composed, 0.0, 1.0), outAlpha);
}`;

function srgbChannelToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function hexToOklab(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = srgbChannelToLinear(parseInt(full.slice(0, 2), 16) / 255);
  const g = srgbChannelToLinear(parseInt(full.slice(2, 4), 16) / 255);
  const b = srgbChannelToLinear(parseInt(full.slice(4, 6), 16) / 255);

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function buildRampFloatArray(colors: string[]): {
  data: Float32Array;
  count: number;
} {
  const clamped = colors.slice(0, MAX_COLORS);
  const count = Math.max(2, clamped.length);
  const data = new Float32Array(MAX_COLORS * 3);
  for (let i = 0; i < MAX_COLORS; i++) {
    const hex = clamped[Math.min(i, clamped.length - 1)] || '#d4af37';
    const [L, a, b] = hexToOklab(hex);
    data[i * 3] = L;
    data[i * 3 + 1] = a;
    data[i * 3 + 2] = b;
  }
  return { data, count };
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Unable to allocate WebGL shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Shader compile error';
    gl.deleteShader(shader);
    throw new Error(info);
  }
  return shader;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vsSource: string,
  fsSource: string,
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  const prog = gl.createProgram();
  if (!prog) throw new Error('Unable to allocate WebGL program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || 'Program link error';
    gl.deleteProgram(prog);
    throw new Error(info);
  }
  return prog;
}

function createGlyphAtlas(
  gl: WebGL2RenderingContext,
  characters: string,
  font: string,
): { texture: WebGLTexture; rows: number; count: number } {
  const chars = Array.from(characters || DEFAULT_CHARACTERS);
  const count = Math.max(1, chars.length);
  const cols = ATLAS_COLUMNS;
  const rows = Math.max(1, Math.ceil(count / cols));

  const canvas = document.createElement('canvas');
  canvas.width = cols * ATLAS_CELL_W;
  canvas.height = rows * ATLAS_CELL_H;

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.round(ATLAS_CELL_H * FONT_SCALE)}px ${font}`;
    for (let i = 0; i < count; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = (col + 0.5) * ATLAS_CELL_W;
      const y = (row + 0.5) * ATLAS_CELL_H;
      ctx.fillText(chars[i], x, y);
    }
  }

  const texture = gl.createTexture();
  if (!texture) throw new Error('Unable to create glyph atlas texture');
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return { texture, rows, count };
}

interface ClickRipple {
  x: number;
  y: number;
  age: number;
  life: number;
}

interface TrailPoint {
  x: number;
  y: number;
  life: number;
}

export function GradientASCII({
  shape = 'horizon',
  colors,
  characters = DEFAULT_CHARACTERS,
  font = DEFAULT_FONT,
  scale = 1.1,
  softness = 0.55,
  flow = 0.65,
  density = 0.9,
  opacity = 0.92,
  flicker = 0.14,
  depth = 0.25,
  cellSize = 14,
  radius = 0.14,
  clickEffect = 'wave',
  mouseInteraction = true,
  autoMorph = true,
  theme = 'dark',
  seed = [2.41, 7.13],
  className = '',
  style,
  children,
  ...rest
}: GradientASCIIProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hoveredRef = useRef(false);
  const hoverSmoothRef = useRef(0);
  const lastTrailPosRef = useRef<{ x: number; y: number } | null>(null);
  const trailRef = useRef<TrailPoint[]>([]);
  const clicksRef = useRef<ClickRipple[]>([]);

  const resolvedColors =
    colors && colors.length >= 2
      ? colors
      : theme === 'light'
        ? DEFAULT_GOLD_LIGHT
        : DEFAULT_GOLD_DARK;

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    });
    if (!gl) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let fieldProg: WebGLProgram;
    let displayProg: WebGLProgram;
    let vao: WebGLVertexArrayObject | null = null;
    let fbo: WebGLFramebuffer | null = null;
    let colorTex: WebGLTexture | null = null;
    let auxTex: WebGLTexture | null = null;
    let atlasTex: WebGLTexture | null = null;
    let atlasRows = 1;
    let atlasCount = 1;

    try {
      fieldProg = createProgram(gl, VERTEX, FIELD);
      displayProg = createProgram(gl, VERTEX, DISPLAY);
      vao = gl.createVertexArray();
      const atlas = createGlyphAtlas(gl, characters, font);
      atlasTex = atlas.texture;
      atlasRows = atlas.rows;
      atlasCount = atlas.count;
    } catch {
      return;
    }

    const createTargetTex = (w: number, h: number) => {
      const tex = gl.createTexture();
      if (!tex) return null;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        w,
        h,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return tex;
    };

    let widthPx = 1;
    let heightPx = 1;
    let dpr = 1;

    const rebuildFbo = () => {
      const rect = container.getBoundingClientRect();
      const maxDpr = rect.width > 0 && rect.width < 520 ? 1.5 : 2;
      dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      widthPx = Math.max(1, Math.floor(rect.width * dpr));
      heightPx = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== widthPx || canvas.height !== heightPx) {
        canvas.width = widthPx;
        canvas.height = heightPx;
      }

      if (colorTex) gl.deleteTexture(colorTex);
      if (auxTex) gl.deleteTexture(auxTex);
      if (fbo) gl.deleteFramebuffer(fbo);

      colorTex = createTargetTex(widthPx, heightPx);
      auxTex = createTargetTex(widthPx, heightPx);
      fbo = gl.createFramebuffer();
      if (fbo && colorTex && auxTex) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_2D,
          colorTex,
          0,
        );
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT1,
          gl.TEXTURE_2D,
          auxTex,
          0,
        );
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
    };

    rebuildFbo();
    const ro = new ResizeObserver(rebuildFbo);
    ro.observe(container);

    const fLoc = {
      uAspect: gl.getUniformLocation(fieldProg, 'uAspect'),
      uTime: gl.getUniformLocation(fieldProg, 'uTime'),
      uShape: gl.getUniformLocation(fieldProg, 'uShape'),
      uRamp:
        gl.getUniformLocation(fieldProg, 'uRamp') ??
        gl.getUniformLocation(fieldProg, 'uRamp[0]'),
      uCount: gl.getUniformLocation(fieldProg, 'uCount'),
      uScale: gl.getUniformLocation(fieldProg, 'uScale'),
      uSoftness: gl.getUniformLocation(fieldProg, 'uSoftness'),
      uFlow: gl.getUniformLocation(fieldProg, 'uFlow'),
      uSeed: gl.getUniformLocation(fieldProg, 'uSeed'),
      uTrail:
        gl.getUniformLocation(fieldProg, 'uTrail') ??
        gl.getUniformLocation(fieldProg, 'uTrail[0]'),
      uRadius: gl.getUniformLocation(fieldProg, 'uRadius'),
      uClicks:
        gl.getUniformLocation(fieldProg, 'uClicks') ??
        gl.getUniformLocation(fieldProg, 'uClicks[0]'),
      uClickEffect: gl.getUniformLocation(fieldProg, 'uClickEffect'),
      uIntro: gl.getUniformLocation(fieldProg, 'uIntro'),
      uFrame: gl.getUniformLocation(fieldProg, 'uFrame'),
      uHover: gl.getUniformLocation(fieldProg, 'uHover'),
      uAutoMorph: gl.getUniformLocation(fieldProg, 'uAutoMorph'),
    };

    const dLoc = {
      uField: gl.getUniformLocation(displayProg, 'uField'),
      uAux: gl.getUniformLocation(displayProg, 'uAux'),
      uAtlas: gl.getUniformLocation(displayProg, 'uAtlas'),
      uResolution: gl.getUniformLocation(displayProg, 'uResolution'),
      uCell: gl.getUniformLocation(displayProg, 'uCell'),
      uOffset: gl.getUniformLocation(displayProg, 'uOffset'),
      uAtlasGrid: gl.getUniformLocation(displayProg, 'uAtlasGrid'),
      uCount: gl.getUniformLocation(displayProg, 'uCount'),
      uDensity: gl.getUniformLocation(displayProg, 'uDensity'),
      uOpacity: gl.getUniformLocation(displayProg, 'uOpacity'),
      uFlicker: gl.getUniformLocation(displayProg, 'uFlicker'),
      uDepth: gl.getUniformLocation(displayProg, 'uDepth'),
      uGlyphTime: gl.getUniformLocation(displayProg, 'uGlyphTime'),
      uSeedValue: gl.getUniformLocation(displayProg, 'uSeedValue'),
      uLight: gl.getUniformLocation(displayProg, 'uLight'),
      uHover: gl.getUniformLocation(displayProg, 'uHover'),
    };

    const ramp = buildRampFloatArray(resolvedColors);
    const trailArray = new Float32Array(MAX_TRAIL * 4);
    const clicksArray = new Float32Array(MAX_CLICKS * 4);

    let rafId = 0;
    const startMs = performance.now();
    let prevMs = startMs;
    let frameNum = 0;
    let disposed = false;

    const renderFrame = (nowMs: number) => {
      if (disposed || gl.isContextLost()) return;
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - prevMs) / 1000));
      prevMs = nowMs;

      const elapsed = reducedMotion ? 1.5 : (nowMs - startMs) / 1000;
      const intro = reducedMotion ? 1.0 : Math.min(1.0, elapsed / INTRO_SECONDS);
      frameNum += 1;

      const targetHover = hoveredRef.current ? 1 : 0;
      hoverSmoothRef.current += (targetHover - hoverSmoothRef.current) * Math.min(1, dt * 6);

      // Decay pointer trail and click waves
      const nextTrail: TrailPoint[] = [];
      for (const pt of trailRef.current) {
        const life = pt.life - dt / TRAIL_LIFE;
        if (life > 0) nextTrail.push({ x: pt.x, y: pt.y, life });
      }
      trailRef.current = nextTrail.slice(-MAX_TRAIL);

      const nextClicks: ClickRipple[] = [];
      for (const c of clicksRef.current) {
        const age = c.age + dt;
        const life = Math.max(0, 1 - age / CLICK_LIFE);
        if (life > 0) nextClicks.push({ x: c.x, y: c.y, age, life });
      }
      clicksRef.current = nextClicks.slice(-MAX_CLICKS);

      trailArray.fill(0);
      for (let i = 0; i < trailRef.current.length; i++) {
        const pt = trailRef.current[i];
        trailArray[i * 4] = pt.x;
        trailArray[i * 4 + 1] = pt.y;
        trailArray[i * 4 + 2] = pt.life;
        trailArray[i * 4 + 3] = 1;
      }

      clicksArray.fill(0);
      for (let i = 0; i < clicksRef.current.length; i++) {
        const c = clicksRef.current[i];
        clicksArray[i * 4] = c.x;
        clicksArray[i * 4 + 1] = c.y;
        clicksArray[i * 4 + 2] = c.age;
        clicksArray[i * 4 + 3] = c.life;
      }

      const aspect = widthPx / Math.max(1, heightPx);

      // Pass 1: Render OKLab gradient + scramble aux into FBO
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, widthPx, heightPx);
      gl.useProgram(fieldProg);
      gl.bindVertexArray(vao);

      gl.uniform1f(fLoc.uAspect, aspect);
      gl.uniform1f(fLoc.uTime, elapsed);
      gl.uniform1i(fLoc.uShape, SHAPES[shape]);
      gl.uniform3fv(fLoc.uRamp, ramp.data);
      gl.uniform1i(fLoc.uCount, ramp.count);
      gl.uniform1f(fLoc.uScale, scale);
      gl.uniform1f(fLoc.uSoftness, softness);
      gl.uniform1f(fLoc.uFlow, flow);
      gl.uniform2f(fLoc.uSeed, seed[0], seed[1]);
      gl.uniform4fv(fLoc.uTrail, trailArray);
      gl.uniform1f(fLoc.uRadius, radius);
      gl.uniform4fv(fLoc.uClicks, clicksArray);
      gl.uniform1i(fLoc.uClickEffect, CLICK_EFFECTS[clickEffect]);
      gl.uniform1f(fLoc.uIntro, intro);
      gl.uniform1f(fLoc.uFrame, frameNum);
      gl.uniform1f(fLoc.uHover, hoverSmoothRef.current);
      gl.uniform1f(fLoc.uAutoMorph, autoMorph ? 1 : 0);

      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Pass 2: Composite ASCII glyph atlas + subtle gold bloom onto canvas
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, widthPx, heightPx);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.useProgram(displayProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, colorTex);
      gl.uniform1i(dLoc.uField, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, auxTex);
      gl.uniform1i(dLoc.uAux, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.uniform1i(dLoc.uAtlas, 2);

      const cellW = Math.max(8, cellSize * dpr * 0.62);
      const cellH = Math.max(12, cellSize * dpr);
      const offsetX = (widthPx % cellW) * 0.5;
      const offsetY = (heightPx % cellH) * 0.5;

      gl.uniform2f(dLoc.uResolution, widthPx, heightPx);
      gl.uniform2f(dLoc.uCell, cellW, cellH);
      gl.uniform2f(dLoc.uOffset, offsetX, offsetY);
      gl.uniform2f(dLoc.uAtlasGrid, ATLAS_COLUMNS, atlasRows);
      gl.uniform1f(dLoc.uCount, atlasCount);
      gl.uniform1f(dLoc.uDensity, density);
      gl.uniform1f(dLoc.uOpacity, opacity);
      gl.uniform1f(dLoc.uFlicker, reducedMotion ? 0 : flicker);
      gl.uniform1f(dLoc.uDepth, depth);
      gl.uniform1f(dLoc.uGlyphTime, elapsed);
      gl.uniform1f(dLoc.uSeedValue, seed[0] + seed[1]);
      gl.uniform1f(dLoc.uLight, theme === 'light' ? 1 : 0);
      gl.uniform1f(dLoc.uHover, hoverSmoothRef.current);

      gl.drawArrays(gl.TRIANGLES, 0, 3);

      if (!reducedMotion) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    if (reducedMotion) {
      renderFrame(performance.now());
    } else {
      rafId = requestAnimationFrame(renderFrame);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      if (colorTex) gl.deleteTexture(colorTex);
      if (auxTex) gl.deleteTexture(auxTex);
      if (atlasTex) gl.deleteTexture(atlasTex);
      if (fbo) gl.deleteFramebuffer(fbo);
      if (vao) gl.deleteVertexArray(vao);
      gl.deleteProgram(fieldProg);
      gl.deleteProgram(displayProg);
    };
  }, [
    characters,
    clickEffect,
    cellSize,
    density,
    depth,
    flicker,
    flow,
    font,
    opacity,
    radius,
    resolvedColors.join('|'),
    scale,
    seed[0],
    seed[1],
    shape,
    softness,
    theme,
    autoMorph,
  ]);

  const toNormalizedFieldCoords = (
    clientX: number,
    clientY: number,
  ): { x: number; y: number } | null => {
    const el = containerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const aspect = rect.width / rect.height;
    const x = ((clientX - rect.left) / rect.width - 0.5) * aspect;
    const y = (0.5 - (clientY - rect.top) / rect.height);
    return { x, y };
  };

  const handlePointerEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mouseInteraction) hoveredRef.current = true;
    rest.onPointerEnter?.(e);
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    hoveredRef.current = false;
    lastTrailPosRef.current = null;
    rest.onPointerLeave?.(e);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mouseInteraction) {
      hoveredRef.current = true;
      const pt = toNormalizedFieldCoords(e.clientX, e.clientY);
      if (pt) {
        const last = lastTrailPosRef.current;
        const dist = last
          ? Math.hypot(pt.x - last.x, pt.y - last.y)
          : TRAIL_STEP + 1;
        if (dist >= TRAIL_STEP) {
          trailRef.current.push({ x: pt.x, y: pt.y, life: 1 });
          if (trailRef.current.length > MAX_TRAIL) {
            trailRef.current.shift();
          }
          lastTrailPosRef.current = pt;
        }
      }
    }
    rest.onPointerMove?.(e);
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (mouseInteraction && clickEffect !== 'none') {
      const pt = toNormalizedFieldCoords(e.clientX, e.clientY);
      if (pt) {
        clicksRef.current.push({ x: pt.x, y: pt.y, age: 0, life: 1 });
        if (clicksRef.current.length > MAX_CLICKS) {
          clicksRef.current.shift();
        }
      }
    }
    rest.onClick?.(e);
  };

  const hasExplicitPosition = /\b(absolute|fixed|sticky|relative)\b/.test(className);

  return (
    <div
      ref={containerRef}
      {...rest}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onPointerMove={handlePointerMove}
      onClick={handleClick}
      className={`gradient-ascii ${hasExplicitPosition ? '' : 'relative '} ${className}`}
      style={{
        background:
          theme === 'light'
            ? 'radial-gradient(120% 90% at 50% 90%, rgba(212,175,55,0.22), rgba(247,242,228,0.92))'
            : 'radial-gradient(120% 90% at 50% 88%, rgba(196,144,32,0.22), #080603 72%)',
        ...style,
      }}
    >
      <canvas ref={canvasRef} aria-hidden="true" className="gradient-ascii-canvas" />
      {children}
    </div>
  );
}

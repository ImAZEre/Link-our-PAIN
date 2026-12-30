'use strict';

// Screen-wide filters. A transparent overlay cannot read the pixels below it,
// so these run in the compositor (Hyprland shader) or the Windows Magnification API.

const FILTER_IDS = [
  'blur_light', 'blur_heavy', 'sepia', 'mirror_screen', 'quake_zoom', 'invert_colors',
  'bad_3d', 'gameboy', 'grayscale', 'contrast_sat', 'colorblind', 'night_extreme',
  'os_invert_combo', 'fps_30'
];

const L = [0.2126, 0.7152, 0.0722];
const ID = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

function saturate(s) {
  return [0, 1, 2].map((r) => [0, 1, 2].map((c) => L[c] * (1 - s) + (r === c ? s : 0)));
}
function scale(m, k) { return m.map((row) => row.map((v) => v * k)); }
function mul(a, b) { return a.map((row) => [0, 1, 2].map((c) => row[0] * b[0][c] + row[1] * b[1][c] + row[2] * b[2][c])); }

const COLOR = {
  sepia: { m: [[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]] },
  grayscale: { m: saturate(0) },
  invert_colors: { m: scale(ID, -1), o: [1, 1, 1] },
  os_invert_combo: { m: scale(ID, -1), o: [1, 1, 1] },
  contrast_sat: { m: scale(saturate(2.4), 1.6), o: [-0.3, -0.3, -0.3] },
  colorblind: { m: [[0.367, 0.861, -0.228], [0.28, 0.673, 0.047], [-0.012, 0.043, 0.969]] },
  night_extreme: { m: [[1, 0, 0], [0, 0.42, 0], [0, 0, 0]] },
  gameboy: { m: [[L[0] * 0.55, L[1] * 0.55, L[2] * 0.55], [L[0] * 0.55, L[1] * 0.55, L[2] * 0.55], [L[0] * 0.0, L[1] * 0.0, L[2] * 0.0]], o: [0.06, 0.22, 0.06] }
};

function colorTransform(ids) {
  let m = ID;
  let o = [0, 0, 0];
  let any = false;
  for (const id of Object.keys(COLOR)) {
    if (!ids.has(id)) continue;
    const t = COLOR[id];
    const to = t.o || [0, 0, 0];
    o = t.m.map((row, r) => row[0] * o[0] + row[1] * o[1] + row[2] * o[2] + to[r]);
    m = mul(t.m, m);
    any = true;
  }
  return any ? { m, o } : null;
}

// MAGCOLOREFFECT is row-vector based: out[c] = sum(in[r] * T[r][c]).
function magMatrix(ids) {
  const t = colorTransform(ids);
  if (!t) return null;
  const out = [];
  for (let r = 0; r < 3; r += 1) out.push(t.m[0][r], t.m[1][r], t.m[2][r], 0, 0);
  out.push(0, 0, 0, 1, 0);
  out.push(t.o[0], t.o[1], t.o[2], 0, 1);
  return out;
}

const f = (n) => Number(n).toFixed(4);

function buildShader(counts) {
  const ids = new Set(Object.keys(counts).filter((id) => counts[id] > 0));
  const has = (id) => ids.has(id);
  const used = FILTER_IDS.filter((id) => ids.has(id));
  if (!used.length) return null;

  const blur = (counts.blur_light || 0) * 2.2 + (counts.blur_heavy || 0) * 9;
  const animated = has('quake_zoom') || has('fps_30');
  let uv = 'vec2 uv = v_texcoord;\n';
  if (has('mirror_screen')) uv += '  uv.x = 1.0 - uv.x;\n';
  if (has('quake_zoom')) {
    uv += '  uv = (uv - 0.5) / 1.2 + 0.5 + vec2(sin(time * 37.0), cos(time * 29.0)) * 0.006 + vec2(sin(time * 11.0), sin(time * 13.0)) * 0.006;\n';
  }
  if (has('fps_30')) uv += '  float st = floor(time * 8.0);\n  uv += (vec2(fract(sin(st * 12.9898) * 43758.5), fract(sin(st * 78.233) * 43758.5)) - 0.5) * 0.008;\n';
  if (has('gameboy')) uv += '  vec2 grid = size / 6.0;\n  uv = (floor(uv * grid) + 0.5) / grid;\n';

  let sample;
  if (blur > 0) {
    sample = `vec3 c = vec3(0.0);
  for (int i = 0; i < 24; i++) {
    float a = float(i) * 2.39996;
    float r = sqrt((float(i) + 0.5) / 24.0) * ${f(Math.min(blur, 24))};
    c += texture(tex, uv + vec2(cos(a), sin(a)) * r / size).rgb;
  }
  c /= 24.0;\n`;
  } else if (has('bad_3d')) {
    sample = 'vec2 d = vec2(7.0 / size.x, 0.0);\n  vec3 c = vec3(texture(tex, uv + d).r, texture(tex, uv - d).gb);\n';
  } else {
    sample = 'vec3 c = texture(tex, uv).rgb;\n';
  }

  let post = '';
  if (has('gameboy')) post += '  c = vec3(floor(dot(c, vec3(0.2126, 0.7152, 0.0722)) * 3.0 + 0.5) / 3.0);\n';
  const t = colorTransform(ids);
  if (t) {
    const cols = [0, 1, 2].map((cI) => [0, 1, 2].map((r) => f(t.m[r][cI])).join(', ')).join(', ');
    post += `  c = clamp(mat3(${cols}) * c + vec3(${t.o.map(f).join(', ')}), 0.0, 1.0);\n`;
  }
  if (has('fps_30')) post += '  c *= 0.93 + 0.07 * fract(sin(st * 3.1) * 999.0);\n';

  const source = `#version 300 es
precision highp float;
in vec2 v_texcoord;
uniform sampler2D tex;
${animated ? 'uniform float time;\n' : ''}layout(location = 0) out vec4 fragColor;
void main() {
  vec2 size = vec2(textureSize(tex, 0));
  ${uv}  ${sample}${post}  fragColor = vec4(c, 1.0);
}
`;
  return { source, animated, used };
}

module.exports = { FILTER_IDS, COLOR, colorTransform, magMatrix, buildShader };

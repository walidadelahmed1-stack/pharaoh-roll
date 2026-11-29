// Minimal WebGL renderer: one lit/fogged textured program, one sky program,
// a procedural texture atlas and a geometry builder. No external libraries.

import { mat4Perspective, mat4LookAt } from './math.js';

export const UV = {
    wood: [0.004, 0.004, 0.496, 0.496],
    sand: [0.504, 0.004, 0.996, 0.496],
    gold: [0.004, 0.504, 0.496, 0.996],
    glyph: [0.504, 0.504, 0.996, 0.996],
};

// Eight different plank grains stacked in the wood tile of the atlas.
export function woodUv(i) {
    const v0 = 0.004 + (i % 8) * 0.0615;
    return [0.01, v0 + 0.003, 0.49, v0 + 0.0555];
}

const VS_MAIN = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec2 aUv;
attribute vec3 aColor;
uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
uniform vec3 uLightDir;
uniform vec3 uCamPos;
uniform float uFogNear;
uniform float uFogFar;
uniform float uLite;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vN;
varying vec3 vV;
varying float vFog;
varying float vSpec;
varying float vH;
void main() {
    vec4 wp = uModel * vec4(aPos, 1.0);
    vec3 n = normalize((uModel * vec4(aNormal, 0.0)).xyz);
    vec3 vdir = normalize(uCamPos - wp.xyz);
    vN = n;
    vV = vdir;
    vH = wp.y;
    vColor = aColor;
    vSpec = 0.0;
    if (uLite > 0.5) {
        float d = max(dot(n, normalize(uLightDir)), 0.0);
        float hemi = 0.5 + 0.5 * n.y;
        vColor = aColor * (0.50 + 0.55 * d + 0.16 * hemi);
        vSpec = pow(max(dot(reflect(-normalize(uLightDir), n), vdir), 0.0), 26.0);
    }
    vUv = aUv;
    vec4 vp = uView * wp;
    vFog = clamp((-vp.z - uFogNear) / max(uFogFar - uFogNear, 1.0), 0.0, 1.0);
    gl_Position = uProj * vp;
}`;

const FS_MAIN = `
precision mediump float;
uniform sampler2D uTex;
uniform vec3 uFogColor;
uniform vec3 uLightDirF;
uniform float uAlpha;
uniform float uLiteF;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vN;
varying vec3 vV;
varying float vFog;
varying float vSpec;
varying float vH;
void main() {
    vec4 t = texture2D(uTex, vUv);
    vec3 c;
    if (uLiteF > 0.5) {
        c = t.rgb * vColor + vec3(1.0, 0.95, 0.82) * vSpec * 0.40;
    } else {
        vec3 n = normalize(vN);
        vec3 L = normalize(uLightDirF);
        float ndl = dot(n, L);
        float wrap = clamp(ndl * 0.75 + 0.25, 0.0, 1.0);
        vec3 sun = vec3(1.08, 0.97, 0.80) * wrap;
        vec3 sky = mix(vec3(0.46, 0.42, 0.40), vec3(0.50, 0.62, 0.80), clamp(n.y * 0.5 + 0.5, 0.0, 1.0));
        float under = clamp(-n.y, 0.0, 1.0);
        vec3 bounce = vec3(0.34, 0.26, 0.17) * under;
        vec3 lit = sun * 0.80 + sky * 0.62 + bounce;
        vec3 V = normalize(vV);
        vec3 H = normalize(L + V);
        float gold = step(0.5, vUv.y) * step(vUv.x, 0.5);
        float lapis = step(0.5, vUv.y) * step(0.5, vUv.x);
        float rough = 0.06 + gold * 0.85 + lapis * 0.45;
        float shin = mix(18.0, 60.0, gold);
        float spec = pow(max(dot(n, H), 0.0), shin) * rough * step(0.0, ndl);
        float fres = pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 3.0) * (0.10 + lapis * 0.25 + gold * 0.2);
        c = t.rgb * vColor * lit + vec3(1.0, 0.93, 0.76) * spec + vec3(0.75, 0.85, 1.0) * fres;
    }
    float fog = vFog * 0.92;
    fog = clamp(fog + clamp(-vH * 0.0035, 0.0, 0.18) * vFog, 0.0, 1.0);
    c = mix(c, uFogColor, fog);
    gl_FragColor = vec4(c, uAlpha * t.a);
}`;

const VS_SKY = `
attribute vec3 aPos;
uniform mat4 uProj;
uniform mat4 uView;
uniform vec3 uCamPos;
varying vec3 vDir;
void main() {
    vDir = aPos;
    gl_Position = uProj * uView * vec4(aPos + uCamPos, 1.0);
}`;

const FS_SKY = `
precision mediump float;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
varying vec3 vDir;
void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 c = mix(uHorizon, uZenith, pow(h, 1.15));
    float sd = max(dot(d, normalize(uSunDir)), 0.0);
    c += uSunColor * (pow(sd, 320.0) * 1.4 + pow(sd, 14.0) * 0.16);
    gl_FragColor = vec4(c, 1.0);
}`;

function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s);
        gl.deleteShader(s);
        throw new Error('shader: ' + log);
    }
    return s;
}

function program(gl, vsSrc, fsSrc) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        throw new Error('program: ' + gl.getProgramInfoLog(p));
    }
    return p;
}

function makeAtlas(gl) {
    const size = 1024;
    const half = size / 2;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext('2d');

    // 0: wood planks, eight grains stacked (one band per plank)
    g.save();
    g.beginPath(); g.rect(0, 0, half, half); g.clip();
    const bandH = half / 8;
    for (let n = 0; n < 8; n++) {
        const y0 = n * bandH;
        const hue = 28 + Math.random() * 7;
        const light = 36 + Math.random() * 12;
        const gb = g.createLinearGradient(0, y0, 0, y0 + bandH);
        gb.addColorStop(0, 'hsl(' + hue + ',48%,' + (light - 7) + '%)');
        gb.addColorStop(0.18, 'hsl(' + hue + ',50%,' + (light + 2) + '%)');
        gb.addColorStop(0.85, 'hsl(' + hue + ',48%,' + (light - 2) + '%)');
        gb.addColorStop(1, 'hsl(' + hue + ',50%,' + (light - 9) + '%)');
        g.fillStyle = gb; g.fillRect(0, y0, half, bandH);
        // long grain lines
        for (let i = 0; i < 34; i++) {
            const y = y0 + 4 + Math.random() * (bandH - 8);
            g.strokeStyle = 'rgba(' + (60 + Math.random() * 30 | 0) + ',32,12,' + (0.07 + Math.random() * 0.2).toFixed(3) + ')';
            g.lineWidth = 0.6 + Math.random() * 1.8;
            g.beginPath();
            g.moveTo(0, y);
            const ph = Math.random() * 6, amp = 0.6 + Math.random() * 1.6;
            for (let x = 0; x <= half; x += 32) g.lineTo(x, y + Math.sin(x / 90 + ph) * amp);
            g.stroke();
        }
        // a knot or two
        for (let k = 0; k < (Math.random() < 0.55 ? 1 : 0) + (Math.random() < 0.2 ? 1 : 0); k++) {
            const cx = 60 + Math.random() * (half - 120), cy = y0 + bandH * (0.3 + Math.random() * 0.4);
            for (let r = 4; r > 0; r--) {
                g.strokeStyle = 'rgba(70,36,14,' + (0.18 + 0.09 * (5 - r)).toFixed(2) + ')';
                g.lineWidth = 1.6;
                g.beginPath(); g.ellipse(cx, cy, r * 5.5, r * 2.3, 0, 0, Math.PI * 2); g.stroke();
            }
        }
        // worn highlight near the top edge, dark seam at both long edges
        g.fillStyle = 'rgba(255,225,170,0.10)';
        g.fillRect(0, y0 + 3, half, 3);
        g.fillStyle = 'rgba(40,20,6,0.55)';
        g.fillRect(0, y0, half, 2);
        g.fillRect(0, y0 + bandH - 2, half, 2);
        // iron nails near each end
        for (const nx of [18, half - 18]) {
            for (const ny of [bandH * 0.3, bandH * 0.7]) {
                g.fillStyle = 'rgba(30,22,16,0.8)';
                g.beginPath(); g.arc(nx, y0 + ny, 3.2, 0, Math.PI * 2); g.fill();
                g.fillStyle = 'rgba(210,190,150,0.55)';
                g.beginPath(); g.arc(nx - 0.8, y0 + ny - 0.8, 1.1, 0, Math.PI * 2); g.fill();
            }
        }
        // darker ends (end grain)
        const ge = g.createLinearGradient(0, 0, half, 0);
        ge.addColorStop(0, 'rgba(50,25,8,0.35)');
        ge.addColorStop(0.04, 'rgba(50,25,8,0)');
        ge.addColorStop(0.96, 'rgba(50,25,8,0)');
        ge.addColorStop(1, 'rgba(50,25,8,0.35)');
        g.fillStyle = ge; g.fillRect(0, y0, half, bandH);
    }
    g.restore();

    // 1: sandstone
    g.save();
    g.beginPath(); g.rect(half, 0, half, half); g.clip();
    const sg = g.createLinearGradient(half, 0, half, half);
    sg.addColorStop(0, '#efd9ae');
    sg.addColorStop(1, '#dcbe8b');
    g.fillStyle = sg; g.fillRect(half, 0, half, half);
    for (let i = 0; i < 1400; i++) {
        g.fillStyle = 'rgba(' + (150 + Math.random() * 60 | 0) + ',' + (120 + Math.random() * 50 | 0) + ',90,' + (0.05 + Math.random() * 0.18).toFixed(3) + ')';
        g.fillRect(half + Math.random() * half, Math.random() * half, 2 + Math.random() * 5, 2 + Math.random() * 4);
    }
    g.restore();

    // 2: gold foil
    g.save();
    g.beginPath(); g.rect(0, half, half, half); g.clip();
    const gg = g.createLinearGradient(0, half, half, size);
    gg.addColorStop(0, '#e8bb43');
    gg.addColorStop(0.35, '#c9962a');
    gg.addColorStop(0.55, '#f2d574');
    gg.addColorStop(1, '#b8842a');
    g.fillStyle = gg; g.fillRect(0, half, half, half);
    for (let i = 0; i < 260; i++) {
        g.fillStyle = 'rgba(255, 240, 190, ' + (0.04 + Math.random() * 0.12).toFixed(3) + ')';
        g.fillRect(Math.random() * half, half + Math.random() * half, 2 + Math.random() * 30, 1 + Math.random() * 2);
    }
    // faint engraved hieroglyphs so gold surfaces read as Egyptian, not plain metal
    g.strokeStyle = 'rgba(122, 82, 16, 0.42)';
    g.lineWidth = 3.5;
    const gcell = 86;
    for (let ry = 0; ry < 6; ry++) {
        for (let rx = 0; rx < 6; rx++) {
            const x = rx * gcell + 22;
            const y = half + ry * gcell + 20;
            const kind = (rx * 5 + ry * 4) % 4;
            if (kind === 0) {
                g.beginPath(); g.ellipse(x + 20, y + 20, 13, 20, 0, 0, Math.PI * 2); g.stroke();
            } else if (kind === 1) {
                g.beginPath(); g.moveTo(x, y + 40); g.lineTo(x + 20, y); g.lineTo(x + 40, y + 40); g.stroke();
            } else if (kind === 2) {
                g.beginPath(); g.arc(x + 20, y + 20, 11, 0, Math.PI * 2); g.stroke();
                g.beginPath(); g.moveTo(x + 20, y + 6); g.lineTo(x + 20, y + 34); g.stroke();
            } else {
                g.beginPath(); g.moveTo(x + 2, y + 12); g.lineTo(x + 38, y + 12); g.stroke();
                g.beginPath(); g.moveTo(x + 10, y + 30); g.lineTo(x + 30, y + 30); g.stroke();
            }
        }
    }
    g.restore();

    // 3: lapis with gold hieroglyphs
    g.save();
    g.beginPath(); g.rect(half, half, half, half); g.clip();
    const lg = g.createLinearGradient(half, half, half, size);
    lg.addColorStop(0, '#1d3d86');
    lg.addColorStop(1, '#16306b');
    g.fillStyle = lg; g.fillRect(half, half, half, half);
    g.strokeStyle = 'rgba(226, 178, 66, 0.92)';
    g.fillStyle = 'rgba(226, 178, 66, 0.92)';
    const cell = 64;
    for (let ry = 0; ry < 8; ry++) {
        for (let rx = 0; rx < 8; rx++) {
            const x = half + rx * cell + 10;
            const y = half + ry * cell + 10;
            const kind = (rx * 7 + ry * 3) % 6;
            g.lineWidth = 3;
            if (kind === 0) {
                g.beginPath(); g.arc(x + 20, y + 20, 12, 0, Math.PI * 2); g.stroke();
                g.beginPath(); g.arc(x + 20, y + 20, 4, 0, Math.PI * 2); g.fill();
            } else if (kind === 1) {
                g.beginPath(); g.moveTo(x, y + 34); g.lineTo(x + 20, y + 4); g.lineTo(x + 40, y + 34); g.stroke();
            } else if (kind === 2) {
                g.beginPath(); g.moveTo(x + 20, y); g.lineTo(x + 20, y + 38); g.stroke();
                g.beginPath(); g.moveTo(x + 4, y + 14); g.lineTo(x + 36, y + 14); g.stroke();
            } else if (kind === 3) {
                g.beginPath(); g.moveTo(x + 4, y + 6); g.lineTo(x + 36, y + 6); g.stroke();
                g.beginPath(); g.moveTo(x + 8, y + 20); g.lineTo(x + 32, y + 20); g.stroke();
                g.beginPath(); g.moveTo(x + 12, y + 34); g.lineTo(x + 28, y + 34); g.stroke();
            } else if (kind === 4) {
                g.beginPath(); g.moveTo(x + 20, y + 2); g.bezierCurveTo(x + 40, y + 16, x + 30, y + 34, x + 20, y + 38); g.stroke();
            } else {
                g.beginPath(); g.rect(x + 8, y + 8, 24, 24); g.stroke();
            }
        }
    }
    g.restore();

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return tex;
}

export class Builder {
    constructor() { this.data = []; this.count = 0; }

    vert(px, py, pz, nx, ny, nz, u, v, r, g, b) {
        this.data.push(px, py, pz, nx, ny, nz, u, v, r, g, b);
        this.count++;
    }

    // Four corners given counter-clockwise from outside, with a normal and a uv rect.
    quad(p0, p1, p2, p3, n, uv, color) {
        const [u0, v0, u1, v1] = uv;
        const [r, g, b] = color;
        this.vert(p0[0], p0[1], p0[2], n[0], n[1], n[2], u0, v0, r, g, b);
        this.vert(p1[0], p1[1], p1[2], n[0], n[1], n[2], u1, v0, r, g, b);
        this.vert(p2[0], p2[1], p2[2], n[0], n[1], n[2], u1, v1, r, g, b);
        this.vert(p0[0], p0[1], p0[2], n[0], n[1], n[2], u0, v0, r, g, b);
        this.vert(p2[0], p2[1], p2[2], n[0], n[1], n[2], u1, v1, r, g, b);
        this.vert(p3[0], p3[1], p3[2], n[0], n[1], n[2], u0, v1, r, g, b);
    }

    // Oriented box: center, three half-axis vectors, top colour, side colour, uv rect.
    boxBasis(c, ax, ay, az, colTop, colSide, uv) {
        const P = (sx, sy, sz) => [
            c[0] + ax[0] * sx + ay[0] * sy + az[0] * sz,
            c[1] + ax[1] * sx + ay[1] * sy + az[1] * sz,
            c[2] + ax[2] * sx + ay[2] * sy + az[2] * sz,
        ];
        const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
        const nAx = nrm(ax), nAy = nrm(ay), nAz = nrm(az);
        const top = colTop || colSide;
        // +Y and -Y
        this.quad(P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1), nAy, uv, top);
        this.quad(P(-1, -1, 1), P(1, -1, 1), P(1, -1, -1), P(-1, -1, -1), [-nAy[0], -nAy[1], -nAy[2]], uv, colSide);
        // +Z / -Z
        this.quad(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), nAz, uv, colSide);
        this.quad(P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), [-nAz[0], -nAz[1], -nAz[2]], uv, colSide);
        // +X / -X
        this.quad(P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), nAx, uv, colSide);
        this.quad(P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), [-nAx[0], -nAx[1], -nAx[2]], uv, colSide);
    }

    // Axis-aligned box by center and full size.
    box(cx, cy, cz, sx, sy, sz, colTop, colSide, uv) {
        this.boxBasis([cx, cy, cz], [sx / 2, 0, 0], [0, sy / 2, 0], [0, 0, sz / 2], colTop, colSide, uv);
    }

    // Four-sided tapered prism: bottom half-size (bx,bz), top half-size (tx,tz), height.
    prism(cx, cy, cz, bx, bz, tx, tz, h, colTop, colSide, uv, yaw) {
        const a = yaw || 0;
        const ca = Math.cos(a), sa = Math.sin(a);
        const rot = (x, z) => [x * ca - z * sa, x * sa + z * ca];
        const y0 = cy, y1 = cy + h;
        const b0 = rot(-bx, -bz), b1 = rot(bx, -bz), b2 = rot(bx, bz), b3 = rot(-bx, bz);
        const t0 = rot(-tx, -tz), t1 = rot(tx, -tz), t2 = rot(tx, tz), t3 = rot(-tx, tz);
        const P = (p, y) => [cx + p[0], y, cz + p[1]];
        const face = (p0, p1, q1, q0) => {
            const ex = p1[0] - p0[0], ey = p1[1] - p0[1], ez = p1[2] - p0[2];
            const fx = q0[0] - p0[0], fy = q0[1] - p0[1], fz = q0[2] - p0[2];
            let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
            const l = Math.hypot(nx, ny, nz) || 1;
            this.quad(p0, p1, q1, q0, [nx / l, ny / l, nz / l], uv, colSide);
        };
        face(P(b0, y0), P(b1, y0), P(t1, y1), P(t0, y1));
        face(P(b1, y0), P(b2, y0), P(t2, y1), P(t1, y1));
        face(P(b2, y0), P(b3, y0), P(t3, y1), P(t2, y1));
        face(P(b3, y0), P(b0, y0), P(t0, y1), P(t3, y1));
        this.quad(P(t0, y1), P(t1, y1), P(t2, y1), P(t3, y1), [0, 1, 0], uv, colTop || colSide);
    }

    sphere(cx, cy, cz, r, seg, rings, color, uv) {
        const [u0, v0, u1, v1] = uv;
        const [cr, cg, cb] = color;
        const at = (i, j) => {
            const phi = (i / seg) * Math.PI * 2;
            const theta = (j / rings) * Math.PI;
            const sx = Math.sin(theta) * Math.cos(phi);
            const sy = Math.cos(theta);
            const sz = Math.sin(theta) * Math.sin(phi);
            return [sx, sy, sz];
        };
        for (let i = 0; i < seg; i++) {
            for (let j = 0; j < rings; j++) {
                const a = at(i, j), b = at(i + 1, j), c2 = at(i + 1, j + 1), d = at(i, j + 1);
                const pa = [cx + a[0] * r, cy + a[1] * r, cz + a[2] * r];
                const pb = [cx + b[0] * r, cy + b[1] * r, cz + b[2] * r];
                const pc = [cx + c2[0] * r, cy + c2[1] * r, cz + c2[2] * r];
                const pd = [cx + d[0] * r, cy + d[1] * r, cz + d[2] * r];
                const uu0 = u0 + (u1 - u0) * (i / seg), uu1 = u0 + (u1 - u0) * ((i + 1) / seg);
                const vv0 = v0 + (v1 - v0) * (j / rings), vv1 = v0 + (v1 - v0) * ((j + 1) / rings);
                const put = (p, n, uu, vv) => this.vert(p[0], p[1], p[2], n[0], n[1], n[2], uu, vv, cr, cg, cb);
                put(pa, a, uu0, vv0); put(pb, b, uu1, vv0); put(pc, c2, uu1, vv1);
                put(pa, a, uu0, vv0); put(pc, c2, uu1, vv1); put(pd, d, uu0, vv1);
            }
        }
    }

    cylinder(cx, cy, cz, r, h, seg, color, uv, capColor) {
        const [u0, v0, u1, v1] = uv;
        const [cr, cg, cb] = color;
        const top = capColor || color;
        for (let i = 0; i < seg; i++) {
            const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
            const x0 = Math.cos(a0), z0 = Math.sin(a0), x1 = Math.cos(a1), z1 = Math.sin(a1);
            const uu0 = u0 + (u1 - u0) * (i / seg), uu1 = u0 + (u1 - u0) * ((i + 1) / seg);
            const n0 = [x0, 0, z0], n1 = [x1, 0, z1];
            const p = (x, y, z) => [cx + x * r, cy + y, cz + z * r];
            this.vert(p(x0, -h / 2, z0)[0], p(x0, -h / 2, z0)[1], p(x0, -h / 2, z0)[2], n0[0], 0, n0[2], uu0, v0, cr, cg, cb);
            this.vert(p(x1, -h / 2, z1)[0], p(x1, -h / 2, z1)[1], p(x1, -h / 2, z1)[2], n1[0], 0, n1[2], uu1, v0, cr, cg, cb);
            this.vert(p(x1, h / 2, z1)[0], p(x1, h / 2, z1)[1], p(x1, h / 2, z1)[2], n1[0], 0, n1[2], uu1, v1, cr, cg, cb);
            this.vert(p(x0, -h / 2, z0)[0], p(x0, -h / 2, z0)[1], p(x0, -h / 2, z0)[2], n0[0], 0, n0[2], uu0, v0, cr, cg, cb);
            this.vert(p(x1, h / 2, z1)[0], p(x1, h / 2, z1)[1], p(x1, h / 2, z1)[2], n1[0], 0, n1[2], uu1, v1, cr, cg, cb);
            this.vert(p(x0, h / 2, z0)[0], p(x0, h / 2, z0)[1], p(x0, h / 2, z0)[2], n0[0], 0, n0[2], uu0, v1, cr, cg, cb);
            if (top) {
                this.vert(cx, cy + h / 2, cz, 0, 1, 0, u0, v0, top[0], top[1], top[2]);
                this.vert(p(x1, h / 2, z1)[0], p(x1, h / 2, z1)[1], p(x1, h / 2, z1)[2], 0, 1, 0, u1, v0, top[0], top[1], top[2]);
                this.vert(p(x0, h / 2, z0)[0], p(x0, h / 2, z0)[1], p(x0, h / 2, z0)[2], 0, 1, 0, u0, v1, top[0], top[1], top[2]);
            }
        }
    }

    // A cone along an arbitrary direction, for spikes and pointed ornaments.
    cone(cx, cy, cz, dx, dy, dz, radius, height, seg, color, uv) {
        const [u0, v0, u1, v1] = uv;
        const [cr, cg, cb] = color;
        let l = Math.hypot(dx, dy, dz) || 1;
        const d = [dx / l, dy / l, dz / l];
        const up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
        let ax = up[1] * d[2] - up[2] * d[1];
        let ay = up[2] * d[0] - up[0] * d[2];
        let az = up[0] * d[1] - up[1] * d[0];
        l = Math.hypot(ax, ay, az) || 1;
        ax /= l; ay /= l; az /= l;
        const bx = d[1] * az - d[2] * ay;
        const by = d[2] * ax - d[0] * az;
        const bz = d[0] * ay - d[1] * ax;
        const apex = [cx + d[0] * height, cy + d[1] * height, cz + d[2] * height];
        for (let i = 0; i < seg; i++) {
            const t0 = (i / seg) * Math.PI * 2, t1 = ((i + 1) / seg) * Math.PI * 2;
            const c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
            const p0 = [cx + (ax * c0 + bx * s0) * radius, cy + (ay * c0 + by * s0) * radius, cz + (az * c0 + bz * s0) * radius];
            const p1 = [cx + (ax * c1 + bx * s1) * radius, cy + (ay * c1 + by * s1) * radius, cz + (az * c1 + bz * s1) * radius];
            const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
            const e2 = [apex[0] - p0[0], apex[1] - p0[1], apex[2] - p0[2]];
            let nx = e1[1] * e2[2] - e1[2] * e2[1];
            let ny = e1[2] * e2[0] - e1[0] * e2[2];
            let nz = e1[0] * e2[1] - e1[1] * e2[0];
            l = Math.hypot(nx, ny, nz) || 1;
            nx /= l; ny /= l; nz /= l;
            this.vert(p0[0], p0[1], p0[2], nx, ny, nz, u0, v0, cr, cg, cb);
            this.vert(p1[0], p1[1], p1[2], nx, ny, nz, u1, v0, cr, cg, cb);
            this.vert(apex[0], apex[1], apex[2], nx, ny, nz, u1, v1, cr, cg, cb);
            this.vert(p1[0], p1[1], p1[2], d[0], d[1], d[2], u1, v0, cr, cg, cb);
            this.vert(p0[0], p0[1], p0[2], d[0], d[1], d[2], u0, v0, cr, cg, cb);
            this.vert(cx, cy, cz, d[0], d[1], d[2], u0, v1, cr, cg, cb);
        }
    }

    build(gl) {
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.data), gl.STATIC_DRAW);
        const mesh = { buffer, count: this.count, mode: gl.TRIANGLES };
        this.data = null;
        return mesh;
    }
}

export function createRenderer(canvas) {
    const opts = { antialias: true, alpha: false, depth: true, powerPreference: 'high-performance' };
    const gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    if (!gl) throw new Error('WebGL is not available in this browser');

    const main = program(gl, VS_MAIN, FS_MAIN);
    const skyProg = program(gl, VS_SKY, FS_SKY);
    const tex = makeAtlas(gl);

    const loc = {
        aPos: gl.getAttribLocation(main, 'aPos'),
        aNormal: gl.getAttribLocation(main, 'aNormal'),
        aUv: gl.getAttribLocation(main, 'aUv'),
        aColor: gl.getAttribLocation(main, 'aColor'),
        uProj: gl.getUniformLocation(main, 'uProj'),
        uView: gl.getUniformLocation(main, 'uView'),
        uModel: gl.getUniformLocation(main, 'uModel'),
        uLightDir: gl.getUniformLocation(main, 'uLightDir'),
        uLightDirF: gl.getUniformLocation(main, 'uLightDirF'),
        uLiteF: gl.getUniformLocation(main, 'uLiteF'),
        uFogNear: gl.getUniformLocation(main, 'uFogNear'),
        uFogFar: gl.getUniformLocation(main, 'uFogFar'),
        uFogColor: gl.getUniformLocation(main, 'uFogColor'),
        uTex: gl.getUniformLocation(main, 'uTex'),
        uAlpha: gl.getUniformLocation(main, 'uAlpha'),
        uCamPos: gl.getUniformLocation(main, 'uCamPos'),
        uLite: gl.getUniformLocation(main, 'uLite'),
    };
    const skyLoc = {
        aPos: gl.getAttribLocation(skyProg, 'aPos'),
        uProj: gl.getUniformLocation(skyProg, 'uProj'),
        uView: gl.getUniformLocation(skyProg, 'uView'),
        uCamPos: gl.getUniformLocation(skyProg, 'uCamPos'),
        uZenith: gl.getUniformLocation(skyProg, 'uZenith'),
        uHorizon: gl.getUniformLocation(skyProg, 'uHorizon'),
        uSunDir: gl.getUniformLocation(skyProg, 'uSunDir'),
        uSunColor: gl.getUniformLocation(skyProg, 'uSunColor'),
    };

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

    const skyBuilder = new Builder();
    skyBuilder.sphere(0, 0, 0, 300, 20, 12, [1, 1, 1], [0, 0, 1, 1]);
    const skyMesh = skyBuilder.build(gl);

    const proj = new Float32Array(16);
    const view = new Float32Array(16);
    let dpr = 1;
    let maxDpr = 2;
    let lite = 0;

    const api = {
        gl,
        proj,
        view,
        builder: () => new Builder(),
        mesh: (builder) => builder.build(gl),

        resize(cssWidth, cssHeight, pixelRatio) {
            dpr = Math.min(pixelRatio || 1, maxDpr);
            const w = Math.max(1, Math.round(cssWidth * dpr));
            const h = Math.max(1, Math.round(cssHeight * dpr));
            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
            }
            gl.viewport(0, 0, w, h);
            return { aspect: w / h, width: w, height: h };
        },

        // quality 2 = full shading at up to 2x pixel ratio, 1 = full shading at 1.35x, 0 = light shading at 1x
        setQuality(q) {
            maxDpr = q >= 2 ? 2 : q === 1 ? 1.35 : 1;
            lite = q <= 0 ? 1 : 0;
        },
        get maxDpr() { return maxDpr; },

        begin(cam, look, fovDeg, near, far, fog, up) {
            gl.clearColor(fog[0], fog[1], fog[2], 1);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            const aspect = canvas.width / canvas.height;
            mat4Perspective(proj, (fovDeg * Math.PI) / 180, aspect, near, far);
            const upv = up || [0, 1, 0];
            mat4LookAt(view, cam[0], cam[1], cam[2], look[0], look[1], look[2], upv[0], upv[1], upv[2]);

            // Sky first, with depth writes off so everything draws over it.
            gl.useProgram(skyProg);
            gl.depthMask(false);
            gl.uniformMatrix4fv(skyLoc.uProj, false, proj);
            gl.uniformMatrix4fv(skyLoc.uView, false, view);
            gl.uniform3f(skyLoc.uCamPos, cam[0], cam[1], cam[2]);
            gl.uniform3f(skyLoc.uZenith, 0.24, 0.52, 0.82);
            gl.uniform3f(skyLoc.uHorizon, 0.93, 0.85, 0.70);
            gl.uniform3f(skyLoc.uSunDir, 0.42, 0.55, 0.72);
            gl.uniform3f(skyLoc.uSunColor, 1.0, 0.92, 0.70);
            gl.bindBuffer(gl.ARRAY_BUFFER, skyMesh.buffer);
            gl.enableVertexAttribArray(skyLoc.aPos);
            gl.vertexAttribPointer(skyLoc.aPos, 3, gl.FLOAT, false, 44, 0);
            gl.drawArrays(gl.TRIANGLES, 0, skyMesh.count);
            gl.depthMask(true);

            gl.useProgram(main);
            gl.uniformMatrix4fv(loc.uProj, false, proj);
            gl.uniformMatrix4fv(loc.uView, false, view);
            gl.uniform3f(loc.uLightDir, 0.38, 0.86, 0.34);
            gl.uniform3f(loc.uLightDirF, 0.38, 0.86, 0.34);
            gl.uniform3f(loc.uCamPos, cam[0], cam[1], cam[2]);
            gl.uniform3f(loc.uFogColor, fog[0], fog[1], fog[2]);
            gl.uniform1f(loc.uFogNear, fog[3]);
            gl.uniform1f(loc.uFogFar, fog[4]);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.uniform1i(loc.uTex, 0);
            gl.uniform1f(loc.uAlpha, 1);
            gl.uniform1f(loc.uLite, lite);
            gl.uniform1f(loc.uLiteF, lite);
        },

        draw(mesh, model, alpha) {
            gl.uniformMatrix4fv(loc.uModel, false, model);
            gl.uniform1f(loc.uAlpha, alpha === undefined ? 1 : alpha);
            gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
            gl.enableVertexAttribArray(loc.aPos);
            gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, 44, 0);
            gl.enableVertexAttribArray(loc.aNormal);
            gl.vertexAttribPointer(loc.aNormal, 3, gl.FLOAT, false, 44, 12);
            gl.enableVertexAttribArray(loc.aUv);
            gl.vertexAttribPointer(loc.aUv, 2, gl.FLOAT, false, 44, 24);
            gl.enableVertexAttribArray(loc.aColor);
            gl.vertexAttribPointer(loc.aColor, 3, gl.FLOAT, false, 44, 32);
            gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
        },

        deleteMesh(mesh) { if (mesh && mesh.buffer) gl.deleteBuffer(mesh.buffer); },
        dispose() {
            api.deleteMesh(skyMesh);
            gl.deleteTexture(tex);
            gl.deleteProgram(main);
            gl.deleteProgram(skyProg);
            const lose = gl.getExtension('WEBGL_lose_context');
            if (lose) lose.loseContext();
        },
    };
    return api;
}

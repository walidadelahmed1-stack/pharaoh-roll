// Small math helpers: no dependencies, column-major mat4 like WebGL expects.

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function damp(a, b, lambda, dt) { return lerp(a, b, 1 - Math.exp(-lambda * dt)); }
export function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }

export function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function mat4() { return new Float32Array(16); }

export function mat4Identity(o) {
    o[0] = 1; o[1] = 0; o[2] = 0; o[3] = 0;
    o[4] = 0; o[5] = 1; o[6] = 0; o[7] = 0;
    o[8] = 0; o[9] = 0; o[10] = 1; o[11] = 0;
    o[12] = 0; o[13] = 0; o[14] = 0; o[15] = 1;
    return o;
}

export function mat4Perspective(o, fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2);
    const nf = 1 / (near - far);
    o[0] = f / aspect; o[1] = 0; o[2] = 0; o[3] = 0;
    o[4] = 0; o[5] = f; o[6] = 0; o[7] = 0;
    o[8] = 0; o[9] = 0; o[10] = (far + near) * nf; o[11] = -1;
    o[12] = 0; o[13] = 0; o[14] = 2 * far * near * nf; o[15] = 0;
    return o;
}

export function mat4LookAt(o, ex, ey, ez, cx, cy, cz, ux, uy, uz) {
    let zx = ex - cx, zy = ey - cy, zz = ez - cz;
    let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
    let xx = uy * zz - uz * zy, xy = uz * zx - ux * zz, xz = ux * zy - uy * zx;
    l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    o[0] = xx; o[1] = yx; o[2] = zx; o[3] = 0;
    o[4] = xy; o[5] = yy; o[6] = zy; o[7] = 0;
    o[8] = xz; o[9] = yz; o[10] = zz; o[11] = 0;
    o[12] = -(xx * ex + xy * ey + xz * ez);
    o[13] = -(yx * ex + yy * ey + yz * ez);
    o[14] = -(zx * ex + zy * ey + zz * ez);
    o[15] = 1;
    return o;
}

export function mat4Multiply(o, a, b) {
    const t = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
            t[c * 4 + r] =
                a[r] * b[c * 4] +
                a[4 + r] * b[c * 4 + 1] +
                a[8 + r] * b[c * 4 + 2] +
                a[12 + r] * b[c * 4 + 3];
        }
    }
    o.set(t);
    return o;
}

// Build a model matrix from three axis vectors (already scaled) and a position.
export function mat4FromAxes(o, px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz) {
    o[0] = ax; o[1] = ay; o[2] = az; o[3] = 0;
    o[4] = bx; o[5] = by; o[6] = bz; o[7] = 0;
    o[8] = cx; o[9] = cy; o[10] = cz; o[11] = 0;
    o[12] = px; o[13] = py; o[14] = pz; o[15] = 1;
    return o;
}

// Uniform-scale translate matrix for a 3x3 rotation held in r (column-major).
export function mat4FromRotation(o, px, py, pz, r, scale) {
    o[0] = r[0] * scale; o[1] = r[1] * scale; o[2] = r[2] * scale; o[3] = 0;
    o[4] = r[3] * scale; o[5] = r[4] * scale; o[6] = r[5] * scale; o[7] = 0;
    o[8] = r[6] * scale; o[9] = r[7] * scale; o[10] = r[8] * scale; o[11] = 0;
    o[12] = px; o[13] = py; o[14] = pz; o[15] = 1;
    return o;
}

export function mat3Identity(o) {
    o[0] = 1; o[1] = 0; o[2] = 0;
    o[3] = 0; o[4] = 1; o[5] = 0;
    o[6] = 0; o[7] = 0; o[8] = 1;
    return o;
}

// o = R(axis, angle) * o, rotating about a world axis.
export function mat3RotateAxis(o, ax, ay, az, angle) {
    const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
    const R = [
        t * ax * ax + c, t * ax * ay + s * az, t * ax * az - s * ay,
        t * ax * ay - s * az, t * ay * ay + c, t * ay * az + s * ax,
        t * ax * az + s * ay, t * ay * az - s * ax, t * az * az + c,
    ];
    const m = [o[0], o[1], o[2], o[3], o[4], o[5], o[6], o[7], o[8]];
    for (let r = 0; r < 3; r++) {
        for (let col = 0; col < 3; col++) {
            o[col * 3 + r] =
                R[r * 3] * m[col * 3] +
                R[r * 3 + 1] * m[col * 3 + 1] +
                R[r * 3 + 2] * m[col * 3 + 2];
        }
    }
    return o;
}

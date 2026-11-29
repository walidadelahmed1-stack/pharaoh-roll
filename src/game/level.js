// Level generation: a floating plank road through a pharaonic desert sky.
// The road is a list of samples (position, forward, right, half-width, deck).

import { Builder, UV, woodUv } from './gl.js';
import { clamp, lerp, mulberry32 } from './math.js';

export const STEP = 0.5;
export const LEVEL_COUNT = 20;
export const GROUND_Y = -88;

function sampleIndex(level, s) {
    const i = clamp(s / STEP, 0, level.samples.length - 1.0001);
    return i;
}

const VEC_KEYS = ['tx', 'ty', 'tz', 'rx', 'ry', 'rz', 'ux', 'uy', 'uz'];

export function sampleAt(level, s) {
    const f = sampleIndex(level, s);
    const i = Math.floor(f);
    const t = f - i;
    const a = level.samples[i];
    const b = level.samples[Math.min(i + 1, level.samples.length - 1)];
    const fx = lerp(a.fx, b.fx, t), fz = lerp(a.fz, b.fz, t);
    const fl = Math.hypot(fx, fz) || 1;
    const o = {
        x: lerp(a.x, b.x, t),
        y: lerp(a.y, b.y, t),
        z: lerp(a.z, b.z, t),
        fx: fx / fl,
        fz: fz / fl,
        w: lerp(a.w, b.w, t),
        sp: lerp(a.sp || 0, b.sp || 0, t),
        deck: t < 0.5 ? a.deck : b.deck,
        loop: t < 0.5 ? a.loop : b.loop,
        bank: lerp(a.bank || 0, b.bank || 0, t),
    };
    for (const k of VEC_KEYS) o[k] = lerp(a[k], b[k], t);
    // renormalise the three frame axes
    for (const g of ['t', 'r', 'u']) {
        const l = Math.hypot(o[g + 'x'], o[g + 'y'], o[g + 'z']) || 1;
        o[g + 'x'] /= l; o[g + 'y'] /= l; o[g + 'z'] /= l;
    }
    return o;
}

// World position of a point on the road frame: u along the road's right axis, h along its up axis.
export function frameAt(sm, u, h) {
    return [
        sm.x + sm.rx * u + sm.ux * h,
        sm.y + sm.ry * u + sm.uy * h,
        sm.z + sm.rz * u + sm.uz * h,
    ];
}

function nearestDeckS(level, s) {
    let best = s;
    for (let d = 0; d < 30; d += 0.5) {
        if (sampleAt(level, s + d).deck) { best = s + d; break; }
        if (sampleAt(level, s - d).deck) { best = s - d; break; }
    }
    return best;
}

export function buildLevel(num) {
    const levelNum = Math.max(1, Math.min(100000, Math.round(num) || 1)); // endless: after the 20 hand-tuned levels, difficulty keeps rising
    const rnd = mulberry32(9173 + levelNum * 7919);
    const k = Math.min(1, (levelNum - 1) / 19);
    const over = Math.max(0, Math.min(40, levelNum - 20)); // extra difficulty past level 20
    const dn = Math.min(levelNum, 60);
    const baseW = Math.max(1.3, 3.5 - k * 1.5 - over * 0.006); // wide sweeping roads, tightening with level

    // ---- plan the road ----
    // long winding elevated track: wide sweeps, switchbacks, slopes, thin bridges, split lanes
    const segs = [{ kind: 'straight', len: 22, w: baseW }];
    let remaining = 250 + Math.min(levelNum, 28) * 25;
    const totalPlan = remaining;
    let lastKind = 'straight';
    const loopCount = levelNum < 3 ? 0 : Math.min(4, 1 + Math.floor((levelNum - 3) / 7));
    let loopsDone = 0;
    const bridgeW = Math.max(1.05, baseW * (0.58 - k * 0.1));
    while (remaining > 0) {
        const r = rnd();
        const sign = rnd() < 0.5 ? -1 : 1;
        let len = 0;
        if (loopsDone < loopCount && remaining < totalPlan * (1 - (loopsDone + 0.7) / (loopCount + 0.5))) {
            // a loop in the sky: the road climbs, goes upside down and comes back down, drifting sideways
            const lr = 8 + k * 1.5;
            const lw = Math.min(baseW, 2.6);
            segs.push({ kind: 'straight', len: 14, w: lw });
            segs.push({ kind: 'loop', len: 2 * Math.PI * lr, R: lr, L: 9.5, side: sign, w: lw });
            segs.push({ kind: 'straight', len: 16, w: baseW });
            len = 30 + 2 * Math.PI * lr;
            loopsDone++;
            lastKind = 'loop';
        } else if (r < 0.14) {
            len = 14 + rnd() * 10;
            segs.push({ kind: 'straight', len, w: baseW });
            lastKind = 'straight';
        } else if (r < 0.36) {
            len = 34 + rnd() * 20;
            segs.push({ kind: 'sweep', len, angle: sign * (1.3 + rnd() * 1.2), w: baseW });
            lastKind = 'sweep';
        } else if (r < 0.46) {
            len = 13 + rnd() * 8;
            segs.push({ kind: 'curve', len, angle: sign * (0.9 + rnd() * (0.6 + k * 0.7)), w: baseW * 0.92 });
            lastKind = 'curve';
        } else if (r < 0.62) {
            len = 22 + rnd() * 10;
            segs.push({ kind: 'ramp', len, dy: (rnd() < 0.5 ? -1 : 1) * (4 + rnd() * (4 + k * 4)), w: baseW });
            lastKind = 'ramp';
        } else if (r < 0.73 && levelNum >= 2) {
            // switchback: alternating tight turns
            const n = 4;
            const zs = rnd() < 0.5 ? -1 : 1;
            for (let i = 0; i < n; i++) {
                const l = 10 + rnd() * 4;
                segs.push({ kind: 'curve', len: l, angle: zs * (i % 2 ? -1 : 1) * (0.95 + k * 0.45), w: baseW * 0.88 });
                len += l;
            }
            lastKind = 'zig';
        } else if (r < 0.83 && levelNum >= 3 && lastKind !== 'bridge') {
            len = 16 + rnd() * 12;
            segs.push({ kind: 'bridge', len, w: bridgeW });
            lastKind = 'bridge';
        } else if (r < 0.95 && levelNum >= 3 && lastKind !== 'split') {
            len = 30 + rnd() * 12;
            const sw = baseW * 1.15;
            segs.push({ kind: 'straight', len: 10, w: baseW });
            segs.push({ kind: 'split', len, w: sw, sp: sw * 0.4 });
            segs.push({ kind: 'straight', len: 12, w: baseW });
            len += 22;
            lastKind = 'split';
        } else {
            len = 16 + rnd() * 8;
            segs.push({ kind: 'straight', len, w: baseW });
            lastKind = 'straight';
        }
        remaining -= len;
    }
    segs.push({ kind: 'straight', len: 24, w: baseW * 1.12 });

    // ---- walk the road into samples ----
    const raw = [];
    let x = 0, y = 0, z = 0, h = 0, w = baseW, sp = 0, bk = 0;
    raw.push({ x, y, z, h, w, sp, bk, loop: false });
    for (const seg of segs) {
        const steps = Math.max(1, Math.round(seg.len / STEP));
        const dStep = seg.len / steps;
        const turn = (seg.angle || 0) / steps;
        const dy = (seg.dy || 0) / steps;
        const bankTarget = seg.angle ? clamp((seg.angle / seg.len) * 6.5, -0.5, 0.5) : 0;
        let th = 0;
        for (let i = 0; i < steps; i++) {
            if (seg.kind === 'loop') {
                const dth = (Math.PI * 2) / steps;
                const mid = th + dth / 2;
                th += dth;
                const ds = dStep;
                x += Math.sin(h) * Math.cos(mid) * ds;
                z += Math.cos(h) * Math.cos(mid) * ds;
                y += Math.sin(mid) * ds;
                const dl = (seg.L / steps) * seg.side;
                x += Math.cos(h) * dl;
                z -= Math.sin(h) * dl;
            } else {
                h += turn;
                x += Math.sin(h) * dStep;
                z += Math.cos(h) * dStep;
                y += dy;
            }
            w = lerp(w, seg.w, 1 - Math.exp(-0.9 * dStep));
            sp = lerp(sp, seg.sp || 0, 1 - Math.exp(-0.7 * dStep));
            bk = lerp(bk, bankTarget, 1 - Math.exp(-0.4 * dStep));
            raw.push({ x, y, z, h, w, sp, bk, loop: seg.kind === 'loop' });
        }
    }
    // frames: tangent from neighbours, right axis from heading, banked about the tangent
    const samples = [];
    const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    for (let i = 0; i < raw.length; i++) {
        const a = raw[Math.max(0, i - 1)], c = raw[Math.min(raw.length - 1, i + 1)], r0 = raw[i];
        let T = nrm([c.x - a.x, c.y - a.y, c.z - a.z]);
        const R0 = [Math.cos(r0.h), 0, -Math.sin(r0.h)];
        const d = T[0] * R0[0] + T[1] * R0[1] + T[2] * R0[2];
        T = nrm([T[0] - R0[0] * d, T[1] - R0[1] * d, T[2] - R0[2] * d]);
        const U0 = [T[1] * R0[2] - T[2] * R0[1], T[2] * R0[0] - T[0] * R0[2], T[0] * R0[1] - T[1] * R0[0]];
        const cb = Math.cos(r0.bk), sb = Math.sin(r0.bk);
        const R = [R0[0] * cb - U0[0] * sb, R0[1] * cb - U0[1] * sb, R0[2] * cb - U0[2] * sb];
        const U = [U0[0] * cb + R0[0] * sb, U0[1] * cb + R0[1] * sb, U0[2] * cb + R0[2] * sb];
        samples.push({
            x: r0.x, y: r0.y, z: r0.z, fx: Math.sin(r0.h), fz: Math.cos(r0.h),
            w: r0.w, sp: r0.sp, deck: true, loop: r0.loop, bank: r0.bk,
            tx: T[0], ty: T[1], tz: T[2], rx: R[0], ry: R[1], rz: R[2], ux: U[0], uy: U[1], uz: U[2],
        });
    }

    const level = { num: levelNum, samples, baseW };
    level.length = (samples.length - 1) * STEP;
    level.finishS = level.length - 8;

    // deck spans, for support tests
    const spans = [];
    let spanStart = -1;
    for (let i = 0; i < samples.length; i++) {
        if (samples[i].deck && spanStart < 0) spanStart = i * STEP;
        if (!samples[i].deck && spanStart >= 0) { spans.push([spanStart, i * STEP]); spanStart = -1; }
    }
    if (spanStart >= 0) spans.push([spanStart, level.length]);
    level.spans = spans;

    // ---- coins ----
    const coins = [];
    let s = 24;
    while (s < level.length - 16) {
        const sm = sampleAt(level, s);
        if (!sm.deck || sm.sp > 0.3) { s += 1.5; continue; }
        if (rnd() < 0.5) {
            for (let i = 0; i < 3; i++) {
                const u = (i - 1) * 1.05;
                if (Math.abs(u) < sm.w - 0.25) coins.push({ s, u, taken: false, ph: rnd() * 6.28 });
            }
            s += 9 + rnd() * 7;
        } else {
            const baseU = (rnd() - 0.5) * sm.w * 1.0;
            for (let i = 0; i < 3; i++) {
                const cs = s + i * 1.8;
                const csm = sampleAt(level, cs);
                if (csm.deck && csm.sp < 0.3 && Math.abs(baseU) < csm.w - 0.25) coins.push({ s: cs, u: baseU, taken: false, ph: rnd() * 6.28 });
            }
            s += 3 * 1.8 + 8 + rnd() * 6;
        }
    }
    level.coins = coins;

    // ---- obstacles ----
    const obstacles = [];
    const count = Math.min(42 + Math.floor(over * 0.6), 7 + Math.floor(levelNum * 1.9));
    for (let i = 0; i < count; i++) {
        const os = 42 + ((i + 0.6) / count) * (level.length - 80) + (rnd() - 0.5) * 8;
        const sm = sampleAt(level, os);
        if (!sm.deck || sm.sp > 0.2 || sm.loop || sampleAt(level, os - 6).loop || sampleAt(level, os + 6).loop) continue;
        // usable half-width for the ball centre; skip spots too tight to dodge fairly
        const F = sm.w - 0.34;
        if (F < 0.6) continue;
        const kind = rnd();
        if (levelNum >= 4 && kind < 0.22) {
            // gate: a wall across the road with one clear lane
            const gapHalf = Math.max(0.7, 1.2 - k * 0.42 - over * 0.004);
            const lane = rnd() < 0.5 ? -1 : 1;
            obstacles.push({ type: 'gate', s: os, u: lane * (sm.w - gapHalf - 0.2), gapHalf, w: sm.w, r: 0.6 });
        } else if (levelNum >= 2 && kind < 0.44) {
            obstacles.push({ type: 'bar', s: os, u: 0, speed: (rnd() < 0.5 ? -1 : 1) * (1.3 + dn * 0.13), phase: rnd() * 6.28, half: sm.w * 0.94, r: 0.42 });
        } else if (levelNum >= 3 && kind < 0.68) {
            obstacles.push({ type: 'spike', s: os, u: (rnd() - 0.5) * sm.w * 0.6, amp: sm.w * 0.62, speed: 1.2 + dn * 0.11 + rnd() * 0.6, phase: rnd() * 6.28, r: 0.62 });
        } else {
            // crate hugs one side, always leaving a lane of about 2 units on the other
            const side = rnd() < 0.5 ? -1 : 1;
            const u = F > 2.2 ? (rnd() * 2 - 1) * (F - 0.7) : side * Math.min(F - 0.05, Math.max(0.5, 2.6 - F));
            obstacles.push({ type: 'crate', s: os, u, size: 1.25, r: 0.62 });
        }
    }
    level.obstacles = obstacles;

    // ---- boost pads ----
    const boosts = [];
    const boostCount = 2 + Math.floor(Math.min(levelNum, 30) / 3);
    for (let i = 0; i < boostCount; i++) {
        const bs = 55 + ((i + 0.5) / boostCount) * (level.length - 110) + (rnd() - 0.5) * 10;
        const sm = sampleAt(level, bs);
        if (!sm.deck || sm.sp > 0.2 || sm.loop) continue;
        boosts.push({ s: bs, u: (rnd() - 0.5) * sm.w * 0.6 });
    }
    level.boosts = boosts;

    // ---- checkpoints ----
    level.checkpoints = [];
    for (const frac of [0.34, 0.67]) {
        let cs = nearestDeckS(level, level.length * frac);
        for (let g = 0; g < 400 && (sampleAt(level, cs).loop || sampleAt(level, cs + 6).loop || sampleAt(level, cs - 6).loop); g++) cs += 1;
        level.checkpoints.push({ s: cs, hit: false });
    }

    // ---- static scenery geometry ----
    level.staticBuilder = buildStaticGeometry(level, rnd);
    return level;
}

function buildStaticGeometry(level, rnd) {
    const b = new Builder();
    const WOOD_TOP = [1.02, 0.98, 0.94];
    const WOOD_SIDE = [0.82, 0.72, 0.62];
    const WOOD_DARK = [0.55, 0.44, 0.34];
    const GOLD = [1.06, 0.94, 0.72];
    const GOLD_DARK = [0.85, 0.7, 0.45];
    const SAND = [1.0, 0.97, 0.92];
    const SAND_DARK = [0.9, 0.84, 0.76];
    const LEAF = [0.55, 0.78, 0.45];
    const LEAF_DARK = [0.4, 0.62, 0.34];
    const TEAL = [0.3, 0.8, 0.88];
    const TEAL_DARK = [0.18, 0.58, 0.68];

    // desert floor, far below
    b.box(0, GROUND_Y - 1.5, 0, 2400, 3, 2400, SAND, SAND_DARK, UV.sand);

    const V = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
    const Rv = (sm) => [sm.rx, sm.ry, sm.rz];
    const Uv = (sm) => [sm.ux, sm.uy, sm.uz];
    const Tv = (sm) => [sm.tx, sm.ty, sm.tz];
    const dim = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

    // planks across the road, each with its own grain band and tint
    const plankLen = 1.04;
    const pitch = plankLen + 0.09;
    for (let s = 0; s < level.length - 0.2; s += pitch) {
        const sm = sampleAt(level, s + plankLen / 2);
        if (!sm.deck) continue;
        const n = Math.floor(((s * 7.31) % 1 + 1) % 1 * 8) % 8;
        const shade = 0.86 + ((s * 5.17) % 1) * 0.26;
        const ay = V(Uv(sm), 0.17);
        const az = V(Tv(sm), plankLen / 2);
        const cy = (u) => frameAt(sm, u, -0.17);
        const topC = dim(WOOD_TOP, shade);
        const sideC = dim(WOOD_SIDE, shade * 0.8);
        const uv = woodUv(n);
        if (sm.sp > 0.4) {
            const half = (sm.w - sm.sp - 0.04) / 2;
            const mid = (sm.w + sm.sp) / 2;
            for (const side of [-1, 1]) {
                b.boxBasis(cy(side * mid), V(Rv(sm), half), ay, az, topC, sideC, uv);
            }
        } else {
            b.boxBasis(cy(0), V(Rv(sm), sm.w - 0.04), ay, az, topC, sideC, uv);
        }
    }

    for (let s = 0; s < level.length - 0.4; s += 2.1) {
        const sm = sampleAt(level, s + 1.05);
        if (!sm.deck) continue;
        const T = Tv(sm), R = Rv(sm), U = Uv(sm);
        const sides = sm.sp > 0.4 ? [[-1, sm.w - 0.1], [1, sm.w - 0.1], [-1, sm.sp + 0.1], [1, sm.sp + 0.1]] : [[-1, sm.w - 0.1], [1, sm.w - 0.1]];
        for (const [side, off] of sides) {
            const u = side * off;
            // contact shadow of the rail on the deck
            const inward = -side * 0.22 * (off > sm.w - 0.2 ? 1 : -1);
            b.boxBasis(frameAt(sm, u + inward, 0.02), V(R, 0.1), V(U, 0.004), V(T, 1.12), dim(WOOD_DARK, 0.8), dim(WOOD_DARK, 0.8), woodUv(6));
            // low turquoise board
            b.boxBasis(frameAt(sm, u, 0.22), V(R, 0.09), V(U, 0.2), V(T, 1.12), TEAL, TEAL_DARK, UV.sand);
            // gold top rail
            b.boxBasis(frameAt(sm, u, 0.66), V(R, 0.1), V(U, 0.05), V(T, 1.12), GOLD, GOLD_DARK, UV.gold);
            // post with a gold cap
            b.boxBasis(frameAt(sm, u, 0.38), V(R, 0.12), V(U, 0.38), V(T, 0.12), TEAL, TEAL_DARK, UV.sand);
            b.boxBasis(frameAt(sm, u, 0.8), V(R, 0.16), V(U, 0.05), V(T, 0.16), GOLD, GOLD_DARK, UV.gold);
        }
        // underside: cross beam, longer ones every few metres, and a thin stringer
        if (sm.sp < 0.4) {
            b.boxBasis(frameAt(sm, 0, -0.58), V(R, sm.w * 0.62), V(U, 0.26), V(T, 0.5), dim(WOOD_DARK, 0.9), dim(WOOD_DARK, 0.7), woodUv(3));
            for (const side of [-1, 1]) {
                b.boxBasis(frameAt(sm, side * sm.w * 0.5, -0.46), V(R, 0.14), V(U, 0.14), V(T, 1.1), dim(WOOD_DARK, 0.8), dim(WOOD_DARK, 0.6), woodUv(2));
            }
        }
    }

    // sandstone pylons holding the road up, vanishing into the clouds
    for (let s = 20; s < level.length - 12; s += 34) {
        const sm = sampleAt(level, s);
        if (sampleAt(level, s - 14).loop || sampleAt(level, s + 14).loop || sm.loop) continue;
        const top = sm.y - 0.8;
        const hgt = top - (GROUND_Y + 1.5);
        const wide = Math.min(sm.w * 0.4, 1.1);
        b.prism(sm.x, GROUND_Y + 1.5, sm.z, wide * 1.3, wide * 1.3, wide * 0.6, wide * 0.6, hgt, SAND, dim(SAND_DARK, 0.95), UV.sand, Math.atan2(sm.fx, sm.fz));
        b.boxBasis(frameAt(sm, 0, -0.95), V(Rv(sm), sm.w * 0.92), [0, 0.24, 0], V(Tv(sm), 0.7), SAND, SAND_DARK, UV.sand);
        b.boxBasis(frameAt(sm, 0, -0.68), V(Rv(sm), sm.w * 0.97), [0, 0.06, 0], V(Tv(sm), 0.78), TEAL, TEAL_DARK, UV.sand);
    }

    // boost pads
    for (const boost of level.boosts) {
        const sm = sampleAt(level, boost.s);
        const u = boost.u;
        const R = Rv(sm), U = Uv(sm), T = Tv(sm);
        b.boxBasis(frameAt(sm, u, 0.03), V(R, 0.85), V(U, 0.05), V(T, 1.5),
            [0.52, 0.86, 0.44], [0.36, 0.66, 0.3], UV.sand);
        for (let k = 0; k < 2; k++) {
            const off = -0.55 + k * 0.75;
            const c = frameAt(sm, u, 0.09);
            b.boxBasis([c[0] + T[0] * off, c[1] + T[1] * off, c[2] + T[2] * off],
                V(R, 0.62), V(U, 0.05), V(T, 0.16), [1.35, 1.4, 1.1], [1.35, 1.4, 1.1], UV.sand);
        }
    }

    // checkpoint obelisks
    for (const cp of level.checkpoints) {
        const sm = sampleAt(level, cp.s);
        for (const side of [-1, 1]) {
            const c = frameAt(sm, side * (sm.w + 0.55), 0);
            b.prism(c[0], c[1] - 0.4, c[2], 0.34, 0.34, 0.2, 0.2, 3.1, GOLD, GOLD_DARK, UV.sand);
            b.prism(c[0], c[1] + 2.7, c[2], 0.2, 0.2, 0.02, 0.02, 0.55, GOLD, GOLD, UV.gold);
        }
    }

    // finish gate
    const fm = sampleAt(level, level.finishS);
    for (const side of [-1, 1]) {
        const c = frameAt(fm, side * (fm.w + 0.5), 0);
        b.prism(c[0], c[1] - 0.6, c[2], 0.62, 0.62, 0.42, 0.42, 5.6, GOLD, GOLD_DARK, UV.sand);
        b.prism(c[0], c[1] + 5.0, c[2], 0.42, 0.42, 0.06, 0.06, 0.9, GOLD, GOLD, UV.gold);
    }
    b.boxBasis(frameAt(fm, 0, 5.35), V(Rv(fm), fm.w + 0.9), [0, 0.62, 0], V(Tv(fm), 0.55), GOLD, GOLD_DARK, UV.gold);
    b.boxBasis(frameAt(fm, 0, 4.55), V(Rv(fm), fm.w + 0.2), [0, 0.32, 0], V(Tv(fm), 0.12),
        [0.75, 0.55, 0.3], [0.55, 0.38, 0.2], UV.glyph);

    // floating sand islands with palms, beside the road
    const islands = 14;
    for (let i = 0; i < islands; i++) {
        const s = 30 + rnd() * (level.length - 60);
        const sm = sampleAt(level, s);
        const side = rnd() < 0.5 ? -1 : 1;
        const dist = sm.w + 4 + rnd() * 14;
        const u = side * dist;
        const px = sm.x + sm.rx * u, pz = sm.z + sm.rz * u;
        const py = sm.y - 3 - rnd() * 4;
        const size = 2.2 + rnd() * 2.4;
        b.prism(px, py, pz, size, size * 0.9, size * 0.85, size * 0.8, 0.7, SAND, SAND_DARK, UV.sand, rnd() * 3);
        b.prism(px, py + 0.6, pz, size * 0.8, size * 0.7, 0.05, 0.05, 2.6 + rnd() * 1.4, SAND_DARK, [0.72, 0.6, 0.44], UV.sand, rnd() * 3);
        if (rnd() < 0.8) {
            const th = 2.4 + rnd() * 1.6;
            b.prism(px, py + 3.0, pz, 0.16, 0.16, 0.11, 0.11, th, [0.6, 0.45, 0.3], [0.5, 0.37, 0.24], UV.wood, rnd() * 3);
            for (let k = 0; k < 6; k++) {
                const a = (k / 6) * Math.PI * 2 + rnd() * 0.3;
                const reach = 1.5 + rnd() * 0.7;
                const tipX = px + Math.cos(a) * reach;
                const tipZ = pz + Math.sin(a) * reach;
                const midX = (px + tipX) / 2, midZ = (pz + tipZ) / 2;
                b.boxBasis([midX, py + 3.0 + th + 0.12, midZ],
                    [(tipX - px) / 2 * 0.98, 0.34, (tipZ - pz) / 2 * 0.98],
                    [0, 0.07, 0], [-(tipZ - pz) / 2 * 0.28, 0, (tipX - px) / 2 * 0.28],
                    LEAF, LEAF_DARK, UV.sand);
            }
        } else {
            b.prism(px, py + 1.1, pz, 0.36, 0.36, 0.16, 0.16, 2.6, GOLD, GOLD_DARK, UV.sand);
            b.prism(px, py + 3.6, pz, 0.16, 0.16, 0.02, 0.02, 0.5, GOLD, GOLD, UV.gold);
        }
    }

    // distant pyramids on the desert
    for (let i = 0; i < 6; i++) {
        const s = (i / 6) * level.length + rnd() * 40;
        const sm = sampleAt(level, clamp(s, 0, level.length));
        const side = i % 2 === 0 ? 1 : -1;
        const dist = 95 + rnd() * 120;
        const px = sm.x + sm.rx * side * dist;
        const pz = sm.z + sm.rz * side * dist;
        const size = 44 + rnd() * 30;
        b.prism(px, GROUND_Y, pz, size, size, 0.4, 0.4, size * 1.15, [1.02, 0.94, 0.8], [0.86, 0.76, 0.6], UV.sand, rnd() * 1.5);
    }

    // clouds
    for (let i = 0; i < 16; i++) {
        const s = rnd() * level.length;
        const sm = sampleAt(level, s);
        const side = rnd() < 0.5 ? -1 : 1;
        const dist = 45 + rnd() * 90;
        const px = sm.x + sm.rx * side * dist;
        const pz = sm.z + sm.rz * side * dist;
        const py = sm.y + 12 + rnd() * 26;
        const scale = 4 + rnd() * 5;
        for (let k = 0; k < 3; k++) {
            b.sphere(px + (k - 1) * scale * 0.8, py + (k === 1 ? scale * 0.25 : 0), pz + (k === 1 ? scale * 0.3 : 0),
                scale * (k === 1 ? 0.9 : 0.65), 9, 6, [1.0, 0.99, 0.96], UV.sand);
        }
    }

    // low clouds drifting under the track
    for (let i = 0; i < 18; i++) {
        const s = rnd() * level.length;
        const sm = sampleAt(level, s);
        const side = rnd() < 0.5 ? -1 : 1;
        const dist = 8 + rnd() * 60;
        const px = sm.x + sm.rx * side * dist;
        const pz = sm.z + sm.rz * side * dist;
        const py = sm.y - 9 - rnd() * 16;
        const scale = 5 + rnd() * 6;
        for (let k2 = 0; k2 < 3; k2++) {
            b.sphere(px + (k2 - 1) * scale * 0.8, py + (k2 === 1 ? scale * 0.2 : 0), pz + (k2 === 1 ? scale * 0.3 : 0),
                scale * (k2 === 1 ? 0.9 : 0.65), 9, 6, [1.0, 0.99, 0.96], UV.sand);
        }
    }

    return b;
}

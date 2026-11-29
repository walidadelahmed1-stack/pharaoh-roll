// The game: an original 3D rolling-ball runner. Steering keeps the ball on a
// floating plank road; the road is a generated path with gaps, hazards and coins.

import { createRenderer, Builder, UV } from './gl.js';
import { buildLevel, sampleAt, frameAt } from './level.js';
import {
    clamp, lerp, damp, mat4, mat4Identity, mat4FromAxes, mat4FromRotation,
    mat3Identity, mat3RotateAxis,
} from './math.js';

const BALL_R = 0.56;
const GRAVITY = 26;
const JUMP_V = 7.0;

const SKINS = {
    gold: { uv: 'gold', tint: [1.16, 1.02, 0.78] },
    lapis: { uv: 'glyph', tint: [1.0, 1.0, 1.0] },
    sand: { uv: 'sand', tint: [1.05, 0.96, 0.86] },
    ruby: { uv: 'gold', tint: [1.35, 0.42, 0.42] },
    emerald: { uv: 'gold', tint: [0.5, 1.15, 0.62] },
    obsidian: { uv: 'glyph', tint: [0.38, 0.38, 0.46] },
};
const TRAILS = {
    'tr-sand': { tint: [1.1, 0.95, 0.72], size: 0.34 },
    'tr-gold': { tint: [1.5, 1.2, 0.55], size: 0.3 },
    'tr-nile': { tint: [0.35, 0.85, 1.6], size: 0.34 },
    'tr-flame': { tint: [1.8, 0.62, 0.18], size: 0.4 },
};

function makeAudio() {
    let ctx = null;
    let muted = false;
    function ensure() {
        if (typeof window === 'undefined') return null;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        if (!ctx) {
            try { ctx = new AC(); } catch (e) { return null; }
        }
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        return ctx;
    }
    function tone(freq, dur, type, gain, slideTo) {
        if (muted) return;
        const c = ensure();
        if (!c) return;
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = type || 'sine';
        const t0 = c.currentTime;
        osc.frequency.setValueAtTime(freq, t0);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t0 + dur);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(gain || 0.12, t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(g);
        g.connect(c.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.02);
    }
    return {
        resume: ensure,
        setMuted(v) { muted = !!v; },
        coin() { tone(880, 0.09, 'triangle', 0.09, 1320); },
        jump() { tone(300, 0.14, 'sine', 0.1, 620); },
        boost() { tone(520, 0.2, 'sawtooth', 0.07, 1100); },
        hit() { tone(180, 0.22, 'square', 0.09, 80); },
        checkpoint() { tone(660, 0.16, 'triangle', 0.1, 990); },
        fall() { tone(420, 0.4, 'sine', 0.09, 90); },
        win() {
            tone(660, 0.14, 'triangle', 0.1, 660);
            setTimeout(() => tone(880, 0.16, 'triangle', 0.1, 880), 130);
            setTimeout(() => tone(1180, 0.26, 'triangle', 0.1, 1180), 270);
        },
        fail() {
            tone(320, 0.2, 'sine', 0.1, 240);
            setTimeout(() => tone(220, 0.4, 'sine', 0.1, 120), 180);
        },
    };
}

export function createGame(container, options) {
    const opts = options || {};
    const onState = opts.onState || function () {};
    const onFinish = opts.onFinish || function () {};
    const onEvent = opts.onEvent || function () {};
    const autoLoop = opts.autoLoop !== false;

    const canvas = document.createElement('canvas');
    canvas.className = 'pr-canvas';
    canvas.setAttribute('aria-label', 'لعبة الكرة الفرعونية');
    container.appendChild(canvas);

    const renderer = createRenderer(canvas);
    const audio = makeAudio();

    // ---- shared unit geometries ----
    const ballMeshes = {};
    for (const key of Object.keys(SKINS)) {
        const b = new Builder();
        b.sphere(0, 0, 0, 1, 22, 14, SKINS[key].tint, UV[SKINS[key].uv]);
        ballMeshes[key] = renderer.mesh(b);
    }
    const trailMeshes = {};
    for (const key of Object.keys(TRAILS)) {
        const b = new Builder();
        b.sphere(0, 0, 0, 1, 10, 7, TRAILS[key].tint, UV.gold);
        trailMeshes[key] = renderer.mesh(b);
    }
    let trail = 'none';
    const trailPts = [];
    const coinB = new Builder();
    coinB.cylinder(0, 0, 0, 1, 0.16, 18, [1.2, 1.05, 0.75], UV.gold, [1.25, 1.1, 0.8]);
    const coinMesh = renderer.mesh(coinB);

    const crateB = new Builder();
    crateB.box(0, 0, 0, 1, 1, 1, [1.05, 0.98, 0.9], [0.9, 0.85, 0.8], UV.glyph);
    const crateMesh = renderer.mesh(crateB);

    const spikeB = new Builder();
    spikeB.sphere(0, 0, 0, 0.86, 12, 9, [0.72, 0.4, 0.3], UV.gold);
    const spikeDirs = [
        [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
        [0.6, 0.6, 0.6], [-0.6, 0.6, 0.6], [0.6, -0.6, 0.6], [-0.6, -0.6, 0.6],
        [0.6, 0.6, -0.6], [-0.6, 0.6, -0.6], [0.6, -0.6, -0.6], [-0.6, -0.6, -0.6],
    ];
    for (const d of spikeDirs) {
        const l = Math.hypot(d[0], d[1], d[2]);
        spikeB.cone(d[0] / l * 0.7, d[1] / l * 0.7, d[2] / l * 0.7, d[0], d[1], d[2], 0.3, 0.62, 5, [0.8, 0.5, 0.36], UV.gold);
    }
    const spikeMesh = renderer.mesh(spikeB);

    const barB = new Builder();
    barB.box(0, 0, 0, 1, 1, 1, [1.15, 0.95, 0.7], [1.0, 0.82, 0.55], UV.gold);
    const barMesh = renderer.mesh(barB);

    const shadowB = new Builder();
    shadowB.cylinder(0, 0, 0, 1, 0.02, 18, [0.25, 0.18, 0.12], UV.sand);
    const shadowMesh = renderer.mesh(shadowB);

    // ---- state ----
    let level = null;
    let staticMesh = null;
    let mode = 'idle';
    let time = 0;
    let skin = 'gold';
    let shake = 0;
    let hudTimer = 0;
    let lastMode = '';
    let fallTimer = 0;
    let disposed = false;

    const P = {
        s: 0, u: 0, h: 0, vy: 0,
        steer: 0, steerTarget: 0,
        speed: 0, speedMul: 1, throttle: 0, boost: 0, slow: 0, invuln: 0,
        hearts: 3, coins: 0, respawnS: 0,
        roll: mat3Identity(new Float32Array(9)),
        rollFwd: 0, rollLat: 0,
    };

    const cam = {
        pos: [0, 5, -10],
        look: [0, 0, 0],
        up: [0, 1, 0],
    };

    const model = mat4();
    const tmpModel = mat4();

    // ---- level lifecycle ----
    function setupLevel(num) {
        if (staticMesh) renderer.deleteMesh(staticMesh);
        level = buildLevel(num);
        staticMesh = renderer.mesh(level.staticBuilder);
        level.staticBuilder = null;
        P.s = 0.5;
        P.u = 0;
        P.h = 0;
        P.vy = 0;
        P.steer = 0;
        P.steerTarget = 0;
        P.throttle = 0;
        P.speed = 0;
        P.boost = 0;
        P.slow = 0;
        P.invuln = 0;
        P.hearts = 3;
        P.coins = 0;
        P.respawnS = 0;
        mat3Identity(P.roll);
        P.rollFwd = 0;
        P.rollLat = 0;
        shake = 0;
        fallTimer = 0;
        trailPts.length = 0;
        // place the camera behind the start immediately
        const c0 = sampleAt(level, 1.5);
        cam.pos = [c0.x - c0.tx * 8, c0.y + 4.2, c0.z - c0.tz * 8];
        cam.up = [0, 1, 0];
        const l0 = sampleAt(level, 16);
        cam.look = [l0.x, l0.y + 1.2, l0.z];
        report();
    }

    function startLevel(num) {
        audio.resume();
        setupLevel(num);
        mode = 'running';
        report();
    }

    function restartLevel() {
        if (!level) return;
        startLevel(level.num);
    }

    function startFall() {
        if (mode !== 'running') return;
        mode = 'falling';
        fallTimer = 0;
        audio.fall();
        onEvent({ type: 'fall' });
    }

    function finishLevel() {
        mode = 'done';
        audio.win();
        onFinish({ level: level.num, coins: P.coins, failed: false });
        report();
    }

    function failLevel() {
        mode = 'failed';
        audio.fail();
        onFinish({ level: level.num, coins: P.coins, failed: true });
        report();
    }

    function report() {
        onState({
            mode,
            level: level ? level.num : 1,
            coins: P.coins,
            hearts: P.hearts,
            progress: level ? clamp(P.s / level.finishS, 0, 1) : 0,
            speed: P.speed,
            speedMul: P.speedMul,
            throttle: P.throttle,
            boost: P.boost > 0,
            length: level ? level.length : 0,
        });
    }

    // ---- simulation ----
    function step(dt) {
        if (disposed) return;
        time += dt;
        shake = Math.max(0, shake - dt * 1.6);

        if (mode === 'running' && level) {
            updateRunning(dt);
        } else if (mode === 'falling' && level) {
            updateFalling(dt);
        }
        updateCamera(dt);

        hudTimer += dt;
        if (hudTimer > 0.08) {
            hudTimer = 0;
            report();
        }
        if (mode !== lastMode) {
            lastMode = mode;
            report();
        }
    }

    function updateRunning(dt) {
        const base = (8.2 + Math.min(level.num, 42) * 0.3) * P.speedMul;
        let target = base * P.throttle;
        if (P.throttle < 0) target *= 0.55;
        if (P.boost > 0) target = Math.max(target * 1.55, base);
        else if (P.slow > 0) target *= 0.5;
        const rate = Math.abs(P.throttle) > 0.02 ? 9 : 2.8;
        P.speed = damp(P.speed, target, rate, dt);
        P.s = Math.max(0.6, P.s + P.speed * dt);
        P.boost = Math.max(0, P.boost - dt);
        P.slow = Math.max(0, P.slow - dt);
        P.invuln = Math.max(0, P.invuln - dt);

        const prevU = P.u;
        P.steer = damp(P.steer, P.steerTarget, 22, dt);
        const lateral = 7.2 + P.speed * 0.3;
        P.u += P.steer * lateral * dt;

        const sm = sampleAt(level, P.s);
        P.u = clamp(P.u, -sm.w - 0.55, sm.w + 0.55);

        // vertical: only used while falling
        const overGap = !sm.deck;
        if (P.h > 0.001 || P.vy > 0) {
            P.h += P.vy * dt;
            P.vy -= GRAVITY * dt;
            if (P.h <= 0 && !overGap) {
                P.h = 0;
                P.vy = 0;
                shake = Math.max(shake, 0.06);
            }
        } else if (overGap) {
            P.vy -= GRAVITY * dt;
            P.h += P.vy * dt;
        }

        // roll the ball for the look of it
        const du = P.u - prevU;
        P.rollFwd += (P.speed * dt) / BALL_R;
        P.rollLat += du / BALL_R;
        mat3RotateAxis(P.roll, sm.rx, sm.ry, sm.rz, (P.speed * dt) / BALL_R);
        mat3RotateAxis(P.roll, sm.tx, sm.ty, sm.tz, -du / BALL_R);

        if (P.h < -0.8) { startFall(); return; }
        if (Math.abs(P.u) > sm.w + 0.34 || (sm.sp > 0.5 && Math.abs(P.u) < sm.sp - 0.3)) { startFall(); return; }

        // coins
        for (let i = 0; i < level.coins.length; i++) {
            const c = level.coins[i];
            if (c.taken) continue;
            if (Math.abs(c.s - P.s) < 0.85 && Math.abs(c.u - P.u) < 0.95 && P.h < 1.25) {
                c.taken = true;
                P.coins += 1;
                audio.coin();
                onEvent({ type: 'coin' });
            }
        }
        // boost pads
        for (const b of level.boosts) {
            if (b.used) continue;
            if (Math.abs(b.s - P.s) < 1.5 && Math.abs(b.u - P.u) < 1.0) {
                b.used = true;
                P.boost = 1.5;
                audio.boost();
                onEvent({ type: 'boost' });
            }
        }
        // checkpoints
        for (const cp of level.checkpoints) {
            if (cp.hit) continue;
            if (P.s >= cp.s) {
                cp.hit = true;
                P.respawnS = cp.s;
                audio.checkpoint();
                onEvent({ type: 'checkpoint' });
            }
        }
        // hazards
        if (P.invuln <= 0 && P.h < 1.15) {
            for (const o of level.obstacles) {
                if (Math.abs(o.s - P.s) > 2.2) continue;
                let hit = false;
                if (o.type === 'crate') {
                    hit = Math.abs(o.s - P.s) < 0.85 && Math.abs(o.u - P.u) < 1.05;
                } else if (o.type === 'spike') {
                    const uPos = o.u + Math.sin(time * o.speed + o.phase) * o.amp;
                    hit = Math.abs(o.s - P.s) < 1.0 && Math.abs(uPos - P.u) < 1.1;
                } else if (o.type === 'bar') {
                    const ang = time * o.speed + o.phase;
                    const dirS = Math.sin(ang), dirU = Math.cos(ang);
                    const dS = P.s - o.s, dU = P.u - o.u;
                    const t = clamp(dS * dirS + dU * dirU, -o.half, o.half);
                    const closeS = dS - dirS * t, closeU = dU - dirU * t;
                    hit = Math.hypot(closeS, closeU) < 0.95;
                } else if (o.type === 'gate') {
                    hit = Math.abs(o.s - P.s) < 0.8 && Math.abs(P.u - o.u) > o.gapHalf * 0.82;
                }
                if (hit) {
                    P.invuln = 1.1;
                    P.slow = 0.8;
                    shake = 0.4;
                    P.u += Math.sign(P.u - o.u || 1) * 0.35;
                    audio.hit();
                    onEvent({ type: 'hit' });
                    break;
                }
            }
        }
        // finish
        if (P.s >= level.finishS) finishLevel();
    }

    function updateFalling(dt) {
        fallTimer += dt;
        P.h -= 6 * dt;
        P.vy -= GRAVITY * dt;
        P.h += P.vy * dt * 0.6;
        if (fallTimer > 0.85) {
            P.hearts -= 1;
            if (P.hearts <= 0) {
                failLevel();
                return;
            }
            P.s = Math.max(0.5, P.respawnS);
            P.u = 0;
            P.h = 0.4;
            P.vy = 0;
            P.speed = 4;
            P.invuln = 1.4;
            P.steer = 0;
            P.steerTarget = 0;
            P.throttle = 0;
            mode = 'running';
            audio.checkpoint();
            report();
        }
    }

    function updateCamera(dt) {
        if (!level) return;
        const inLoop = sampleAt(level, P.s).loop || sampleAt(level, P.s + 8).loop || sampleAt(level, P.s - 6).loop;
        cam.lk = damp(cam.lk || 0, inLoop ? 1 : 0, 3, dt);
        const back = lerp(7.2, 6.2, cam.lk) + (P.boost > 0 ? 1.1 : 0);
        const height = lerp(4.0, 2.2, cam.lk);
        // keep a constant trailing distance even before the track starts, so the ball
        // is always in frame when the player is standing still at the beginning
        const cs = P.s - back;
        let sb;
        if (cs >= 0) {
            sb = sampleAt(level, cs);
        } else {
            const s0 = sampleAt(level, 0.01);
            const d = -cs;
            sb = Object.assign({}, s0, { x: s0.x - s0.tx * d, y: s0.y - s0.ty * d, z: s0.z - s0.tz * d });
        }
        const sa = sampleAt(level, P.s + lerp(9, 4.5, cam.lk));
        const shakeX = (Math.random() - 0.5) * shake * 0.9;
        const shakeY = (Math.random() - 0.5) * shake * 0.9;
        const pb = frameAt(sb, P.u * 0.55, height);
        const wantPos = [pb[0] + shakeX, pb[1] + P.h * 0.35 + shakeY, pb[2]];
        const pa = frameAt(sa, P.u * 0.85, 1.0);
        const wantLook = [pa[0], pa[1] + P.h * 0.2, pa[2]];
        const wantUp = [sb.ux * 0.7 + sa.ux * 0.3, sb.uy * 0.7 + sa.uy * 0.3, sb.uz * 0.7 + sa.uz * 0.3];
        if (!cam.up) cam.up = [0, 1, 0];
        const k = mode === 'idle' ? 3 : 9;
        for (let i = 0; i < 3; i++) {
            cam.pos[i] = damp(cam.pos[i], wantPos[i], k, dt);
            cam.look[i] = damp(cam.look[i], wantLook[i], k, dt);
            cam.up[i] = damp(cam.up[i], wantUp[i], 6, dt);
        }
        // keep the camera's up axis from drifting off the road's: shake and damping lag stay small
        const ul = Math.hypot(cam.up[0], cam.up[1], cam.up[2]) || 1;
        cam.up[0] /= ul; cam.up[1] /= ul; cam.up[2] /= ul;
    }

    // ---- rendering ----
    function render() {
        if (!level || disposed) return;
        const fog = [0.93, 0.85, 0.70, 34, 210];
        renderer.begin(cam.pos, cam.look, 62, 0.35, 420, fog, cam.up);

        mat4Identity(model);
        renderer.draw(staticMesh, model, 1);

        const near = P.s;

        // coins
        for (const c of level.coins) {
            if (c.taken) continue;
            if (Math.abs(c.s - near) > 70) continue;
            const sm = sampleAt(level, c.s);
            const cp = frameAt(sm, c.u, 1.0 + Math.sin(time * 2.2 + c.ph) * 0.08);
            const a = time * 2.6 + c.ph;
            const ca = Math.cos(a), sa2 = Math.sin(a);
            // coin faces spin about the road's up axis
            mat4FromAxes(tmpModel, cp[0], cp[1], cp[2],
                sm.ux * 0.34, sm.uy * 0.34, sm.uz * 0.34,
                (sm.rx * ca + sm.tx * sa2) * 0.9, (sm.ry * ca + sm.ty * sa2) * 0.9, (sm.rz * ca + sm.tz * sa2) * 0.9,
                (sm.rx * sa2 - sm.tx * ca) * 0.34, (sm.ry * sa2 - sm.ty * ca) * 0.34, (sm.rz * sa2 - sm.tz * ca) * 0.34);
            renderer.draw(coinMesh, tmpModel, 1);
        }

        // hazards
        for (const o of level.obstacles) {
            if (Math.abs(o.s - near) > 75) continue;
            const sm = sampleAt(level, o.s);
            if (o.type === 'crate') {
                const sz = o.size;
                const cp = frameAt(sm, o.u, sz / 2);
                mat4FromAxes(tmpModel, cp[0], cp[1], cp[2],
                    sm.rx * sz / 2, sm.ry * sz / 2, sm.rz * sz / 2,
                    sm.ux * sz / 2, sm.uy * sz / 2, sm.uz * sz / 2,
                    sm.tx * sz / 2, sm.ty * sz / 2, sm.tz * sz / 2);
                renderer.draw(crateMesh, tmpModel, 1);
            } else if (o.type === 'spike') {
                const uPos = o.u + Math.sin(time * o.speed + o.phase) * o.amp;
                const cp = frameAt(sm, uPos, o.r);
                mat4FromAxes(tmpModel, cp[0], cp[1], cp[2],
                    o.r, 0, 0,
                    0, o.r, 0,
                    0, 0, o.r);
                renderer.draw(spikeMesh, tmpModel, 1);
            } else if (o.type === 'bar') {
                const ang = time * o.speed + o.phase;
                const dirS = Math.sin(ang), dirU = Math.cos(ang);
                const cp = frameAt(sm, 0, 0.55);
                mat4FromAxes(tmpModel, cp[0], cp[1], cp[2],
                    (sm.rx * dirU + sm.tx * dirS) * o.half, (sm.ry * dirU + sm.ty * dirS) * o.half, (sm.rz * dirU + sm.tz * dirS) * o.half,
                    sm.ux * 0.16, sm.uy * 0.16, sm.uz * 0.16,
                    (sm.tx * dirU - sm.rx * dirS) * o.half, (sm.ty * dirU - sm.ry * dirS) * o.half, (sm.tz * dirU - sm.rz * dirS) * o.half);
                renderer.draw(barMesh, tmpModel, 1);
            } else if (o.type === 'gate') {
                for (const side of [-1, 1]) {
                    const inner = o.u + side * o.gapHalf;
                    const outer = side * (o.w + 0.05);
                    const half = Math.abs(outer - inner) / 2;
                    if (half < 0.12) continue;
                    const cu = (inner + outer) / 2;
                    const cp = frameAt(sm, cu, 0.7);
                    mat4FromAxes(tmpModel, cp[0], cp[1], cp[2],
                        sm.rx * half, sm.ry * half, sm.rz * half,
                        sm.ux * 0.7, sm.uy * 0.7, sm.uz * 0.7,
                        sm.tx * 0.34, sm.ty * 0.34, sm.tz * 0.34);
                    renderer.draw(crateMesh, tmpModel, 1);
                }
            }
        }

        // shadow + ball
        const sm = sampleAt(level, P.s);
        const shadowScale = clamp(1 - P.h * 0.3, 0.35, 1) * 0.62;
        const sp0 = frameAt(sm, P.u, 0.02);
        mat4FromAxes(tmpModel, sp0[0], sp0[1], sp0[2],
            sm.rx * shadowScale, sm.ry * shadowScale, sm.rz * shadowScale,
            sm.ux, sm.uy, sm.uz,
            sm.tx * shadowScale, sm.ty * shadowScale, sm.tz * shadowScale);
        renderer.draw(shadowMesh, tmpModel, 0.26);

        const bp = frameAt(sm, P.u, BALL_R);
        mat4FromRotation(tmpModel, bp[0], bp[1] + Math.max(P.h, -3), bp[2], P.roll, BALL_R);
        renderer.draw(ballMeshes[skin], tmpModel, 1);

        // ball trail (cosmetic, bought in the store): puffs that drift up and sideways behind the ball
        if (trail !== 'none' && trailMeshes[trail]) {
            const by = bp[1] + Math.max(P.h, -3);
            const lp = trailPts[trailPts.length - 1];
            if (mode === 'running' && (!lp || Math.hypot(lp[0] - bp[0], lp[1] - by, lp[2] - bp[2]) > 0.45)) {
                trailPts.push([bp[0], by, bp[2], (Math.random() - 0.5) * 1.1, sm.rx, sm.ry, sm.rz]);
                if (trailPts.length > 11) trailPts.shift();
            }
            const T = TRAILS[trail];
            for (let i = 0; i < trailPts.length - 1; i++) {
                const f = (i + 1) / trailPts.length;
                const q = trailPts[i];
                const age = 1 - f;
                const px = q[0] + q[4] * q[3] * (0.4 + age) , py = q[1] + age * 0.9 + 0.05, pz = q[2] + q[6] * q[3] * (0.4 + age);
                mat4FromRotation(tmpModel, px + q[5] * q[3] * age, py, pz, P.roll, T.size * 0.36 * (0.5 + f * 0.9));
                renderer.draw(trailMeshes[trail], tmpModel, 0.25 + f * 0.65);
            }
        }
    }

    // ---- input ----
    // one pointer drives the ball: up/down sets the throttle (forward / backward),
    // left/right steers. Lifting it coasts the ball to a stop.
    let pointerId = null;
    let downX = 0, downY = 0, downT = 0;

    function onPointerDown(e) {
        if (mode !== 'running') return;
        if (pointerId === null) {
            pointerId = e.pointerId;
            downX = e.clientX;
            downY = e.clientY;
            downT = performance.now();
            if (canvas.setPointerCapture) {
                try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
            }
        }
        audio.resume();
        e.preventDefault();
    }

    function onPointerMove(e) {
        if (e.pointerId !== pointerId) return;
        const w = canvas.clientWidth || 1;
        const h = canvas.clientHeight || 1;
        const dx = e.clientX - downX;
        const dy = e.clientY - downY;
        // +u renders on the left of the screen, so a rightward drag must give a negative target
        P.steerTarget = clamp(-dx / (w * 0.07), -1, 1);
        // dragging up runs forward, dragging down backs up; distance is the speed
        P.throttle = clamp(-dy / (h * 0.13), -1, 1);
        e.preventDefault();
    }

    function onPointerUp(e) {
        if (e.pointerId === pointerId) {
            const dx = Math.abs(e.clientX - downX);
            const dy = Math.abs(e.clientY - downY);
            const dt = performance.now() - downT;
            pointerId = null;
            P.steerTarget = 0;
            P.throttle = 0;
        }
        e.preventDefault();
    }

    function onKeyDown(e) {
        if (mode !== 'running') return;
        if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { P.steerTarget = 1; e.preventDefault(); }
        else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { P.steerTarget = -1; e.preventDefault(); }
        else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') { P.throttle = 1; e.preventDefault(); }
        else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') { P.throttle = -1; e.preventDefault(); }
    }

    function onKeyUp(e) {
        if (['ArrowLeft', 'a', 'A', 'ArrowRight', 'd', 'D'].indexOf(e.key) >= 0) P.steerTarget = 0;
        if (['ArrowUp', 'w', 'W', 'ArrowDown', 's', 'S'].indexOf(e.key) >= 0) P.throttle = 0;
    }

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    // ---- sizing ----
    function resize() {
        const w = container.clientWidth || 360;
        const h = container.clientHeight || 480;
        const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
        renderer.resize(w, h, dpr);
    }
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(resize);
        ro.observe(container);
    } else {
        window.addEventListener('resize', resize);
    }
    resize();

    // ---- loop ----
    let raf = 0;
    let last = 0;
    // quality fallback: if the phone cannot hold about 40 fps, step shading and pixel ratio down
    let quality = 2;
    try {
        const nav = typeof navigator !== 'undefined' ? navigator : {};
        if ((nav.hardwareConcurrency && nav.hardwareConcurrency <= 4) || (nav.deviceMemory && nav.deviceMemory <= 3)) quality = 1;
        if (typeof window !== 'undefined' && typeof window.__pharaohQuality === 'number') quality = window.__pharaohQuality;
    } catch (e) { /* ignore */ }
    renderer.setQuality(quality);
    resize();
    let slowSum = 0, slowN = 0, warm = 0;
    function watchPerf(dtRaw) {
        if (mode !== 'running' || dtRaw <= 0 || dtRaw > 0.5) { slowSum = 0; slowN = 0; return; }
        warm += 1;
        if (warm < 60) return;
        slowSum += dtRaw; slowN += 1;
        if (slowN >= 90) {
            const avg = slowSum / slowN;
            slowSum = 0; slowN = 0;
            if (avg > 1 / 40 && quality > 0 && !(typeof window !== 'undefined' && typeof window.__pharaohQuality === 'number')) {
                quality -= 1;
                renderer.setQuality(quality);
                resize();
                warm = 30;
            }
        }
    }
    function frame(ts) {
        if (disposed) return;
        raf = requestAnimationFrame(frame);
        const now = ts / 1000;
        let dt = last ? now - last : 0;
        last = now;
        watchPerf(dt);
        if (dt > 0.06) dt = 0.06;
        if (dt < 0) dt = 0;
        step(dt);
        render();
    }

    // idle preview before the first start
    setupLevel(1);
    mode = 'idle';
    if (autoLoop) raf = requestAnimationFrame(frame);

    return {
        startLevel,
        restartLevel,
        step,
        render,
        resize,
        setTrail(id) { trail = TRAILS[id] ? id : 'none'; trailPts.length = 0; },
        setSkin(id) { if (ballMeshes[id]) skin = id; },
        setSkinAndRender(id) { if (ballMeshes[id]) { skin = id; render(); } },
        setMuted(v) { audio.setMuted(v); },
        setSteer(v) {
            const n = Number(v);
            if (!isFinite(n)) return;
            P.steerTarget = clamp(n, -1, 1);
        },
        setThrottle(v) {
            const n = Number(v);
            if (!isFinite(n)) return;
            P.throttle = clamp(n, -1, 1);
            report();
        },
        setSpeedMul(v) {
            const n = Number(v);
            if (!isFinite(n)) return;
            P.speedMul = clamp(n, 0.5, 1.8);
            report();
        },
        getState() {
            return {
                mode,
                level: level ? level.num : 1,
                coins: P.coins,
                hearts: P.hearts,
                progress: level ? clamp(P.s / level.finishS, 0, 1) : 0,
                speed: P.speed,
                speedMul: P.speedMul,
                throttle: P.throttle,
                s: P.s,
                u: P.u,
            };
        },
        debugInfo() {
            return {
                length: level ? level.length : 0,
                verts: staticMesh ? staticMesh.count : 0,
                coins: level ? level.coins.length : 0,
                obstacles: level ? level.obstacles.map(function (o) { return { t: o.type, s: Math.round(o.s), u: Math.round(o.u * 100) / 100, gap: o.gapHalf ? Math.round(o.gapHalf * 100) / 100 : 0, w: o.w ? Math.round(o.w * 100) / 100 : 0 }; }) : [],
                boosts: level ? level.boosts.map(function (b) { return Math.round(b.s); }) : [],
                checkpoints: level ? level.checkpoints.map(function (c) { return Math.round(c.s); }) : [],
                gaps: level ? level.spans.filter(function (sp, i, arr) { return i < arr.length - 1 || sp[1] < level.length - 0.1; }).map(function (sp) { return [Math.round(sp[0]), Math.round(sp[1])]; }) : [],
            };
        },
        debugSeek(s, u) {
            if (!level) return;
            P.s = s;
            P.u = u || 0;
            P.h = 0;
            P.vy = 0;
            P.speed = 8.5;
        },
        dispose() {
            disposed = true;
            cancelAnimationFrame(raf);
            if (ro) ro.disconnect();
            else window.removeEventListener('resize', resize);
            canvas.removeEventListener('pointerdown', onPointerDown);
            canvas.removeEventListener('pointermove', onPointerMove);
            canvas.removeEventListener('pointerup', onPointerUp);
            canvas.removeEventListener('pointercancel', onPointerUp);
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('keyup', onKeyUp);
            if (staticMesh) renderer.deleteMesh(staticMesh);
            Object.keys(ballMeshes).forEach((k) => renderer.deleteMesh(ballMeshes[k]));
            renderer.deleteMesh(coinMesh);
            renderer.deleteMesh(crateMesh);
            renderer.deleteMesh(spikeMesh);
            renderer.deleteMesh(barMesh);
            renderer.deleteMesh(shadowMesh);
            renderer.dispose();
            if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
        },
    };
}

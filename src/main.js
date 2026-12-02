import { createGame } from './game/game.js';
import { SKINS, TRAILS, MAX_LEVEL, load, save, merge } from './store.js';
import * as cloud from './cloud.js';
import * as ads from './ads.js';

const root = document.getElementById('app');
root.innerHTML = `
<div class="stage" id="stage"></div>
<div class="hud" id="hud" hidden>
  <div class="progress"><span id="progFill"></span></div>
  <div class="hud-row"><span class="chip" id="hudLevel"></span><span class="chip coins" id="hudCoins"></span><span class="chip hearts" id="hudHearts"></span></div>
</div>
<div class="throttle" id="throttle" hidden><span class="t-track"><span class="t-fill" id="tFill"></span><span class="t-mid"></span></span><span id="tText" class="t-text"></span></div>
<div class="hint" id="hint" hidden>اسحب لفوق عشان تجري</div>
<div class="overlay" id="overlay"></div>
<div class="toast" id="toast" hidden></div>`;
const $ = (id) => document.getElementById(id);

let data = load();
let user = null;
let syncing = '';
let result = null;
let view = 'menu';
let mode = 'idle';
let curLevel = 1;
let hintOn = true;
let game = null;
let pushTimer = 0;
let toastTimer = 0;

const HEARTS = (n) => '♥'.repeat(Math.max(0, n)) + '♡'.repeat(Math.max(0, 3 - n));
const AR = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}

function persist() {
    data.updatedAt = Date.now();
    save(data);
    if (user) {
        clearTimeout(pushTimer);
        pushTimer = setTimeout(async () => {
            try { syncing = 'ok'; await cloud.push(user.uid, data); } catch (e) { syncing = 'err'; }
            if (!result && mode === 'idle') renderOverlay();
        }, 1500);
    }
}

// ---------- overlay ----------
function accountBlock() {
    if (user) {
        const st = syncing === 'err' ? '<span class="sync err">تعذرت المزامنة</span>' : syncing === 'busy' ? '<span class="sync">بيتزامن...</span>' : '<span class="sync ok">متحفوظ على السحابة</span>';
        return `<div class="acct"><div class="acct-name">${esc(user.name || 'حسابك')}</div>${st}<button class="link" data-act="logout">خروج</button></div>`;
    }
    return `<button class="btn google" data-act="login"><span class="g-badge">G</span> سجّل دخول بجوجل واحفظ تقدمك</button>`;
}

function menuHtml() {
    const lv = data.maxLevel;
    const grid = Array.from({ length: Math.max(MAX_LEVEL, data.maxLevel + 5) }, (_, i) => {
        const n = i + 1;
        const locked = n > data.maxLevel;
        return `<button class="lvl${locked ? ' locked' : ''}${n === lv ? ' cur' : ''}" data-lvl="${n}" ${locked ? 'disabled' : ''}>${locked ? '🔒' : AR(n)}</button>`;
    }).join('');
    return `<div class="panel menu">
      <h1 class="title">الكرة الفرعونية</h1>
      <p class="sub">كرة ذهبية بتجري على مسارات خشب طايرة فوق الصحرا</p>
      <div class="bank">رصيدك: <b>${AR(data.coins)}</b> 🪙</div>
      <button class="btn primary" data-lvl="${lv}">${lv > 1 ? 'كمّل من المستوى ' + AR(lv) : 'ابدأ اللعب'}</button>
      <div class="sec">المستويات</div>
      <div class="grid">${grid}</div>
      <button class="btn gold" data-act="store">🛒 المتجر: كور وآثار</button>
      <div class="sec">الحساب</div>
      ${accountBlock()}
      <p class="how">اسحب صباعك لفوق عشان تجري وتحت عشان ترجع لورا، ولف يمين وشمال. قد ما تبعد صباعك السرعة تزيد، ولما تشيله الكورة بتقف.</p>
      <div class="foot"><a href="privacy.html" target="_blank" rel="noopener">سياسة الخصوصية</a>${ads.adsAvailable() ? ' · <button class="link" data-act="adprivacy">خيارات الإعلانات</button>' : ''}</div>
    </div>`;
}

function storeHtml() {
    const skins = SKINS.map((s) => {
        const own = data.owned.indexOf(s.id) >= 0;
        const act = data.skin === s.id;
        return `<button class="skin${act ? ' active' : ''}" data-skin="${s.id}"><span class="swatch sw-${s.id}"></span><span class="sk-name">${s.name}</span><span class="sk-cost">${own ? (act ? 'مختارة' : 'متاحة') : AR(s.cost) + ' 🪙'}</span></button>`;
    }).join('');
    const trails = TRAILS.map((t) => {
        const own = t.id === 'none' || data.owned.indexOf(t.id) >= 0;
        const act = data.trail === t.id;
        return `<button class="skin${act ? ' active' : ''}" data-trail="${t.id}"><span class="swatch tr-${t.id}"></span><span class="sk-name">${t.name}</span><span class="sk-cost">${own ? (act ? 'مختار' : 'متاح') : AR(t.cost) + ' 🪙'}</span></button>`;
    }).join('');
    const earn = ads.adsAvailable() ? `<button class="btn gold" data-act="earn">🎬 شوف إعلان واكسب ${AR(50)} عملة</button>` : '';
    return `<div class="panel menu">
      <h1 class="title">المتجر</h1>
      <div class="bank">رصيدك: <b>${AR(data.coins)}</b> 🪙</div>
      <p class="sub">العملات بتجمعها وانت بتلعب. مفيش دفع بفلوس حقيقية.</p>
      ${earn}
      <div class="sec">الكور</div>
      <div class="skins">${skins}</div>
      <div class="sec">الآثار ورا الكورة</div>
      <div class="skins">${trails}</div>
      <button class="btn primary" data-act="menu">رجوع</button>
    </div>`;
}

function resultHtml() {
    const r = result;
    if (!r.failed) {
        const last = false;
        const dbl = ads.adsAvailable() && !r.doubled && r.coins > 0
            ? `<button class="btn gold" data-act="double">ضاعف العملات (شوف إعلان) 🎬</button>` : '';
        return `<div class="panel"><h2 class="title">${last ? 'خلصت اللعبة كلها! 🏆' : 'خلصت المستوى ' + AR(r.level)}</h2>
        <p class="sub">جمعت ${AR(r.coins)} عملة${r.doubled ? ' (مضاعفة)' : ''}. المستويات مالهاش نهاية، وكل مستوى أصعب.</p>
        ${last ? '' : `<button class="btn primary" data-lvl="${r.level + 1}">المستوى ${AR(r.level + 1)}</button>`}
        ${dbl}
        <button class="btn" data-act="menu">القائمة</button></div>`;
    }
    return `<div class="panel"><h2 class="title">خسرت القلوب التلاتة</h2>
      <p class="sub">جمعت ${AR(r.coins)} عملة في المستوى ${AR(r.level)}. جرّب تاني، أنت قريب.</p>
      <button class="btn primary" data-lvl="${r.level}">جرّب المستوى تاني</button>
      <button class="btn" data-act="menu">القائمة</button></div>`;
}

function renderOverlay() {
    const o = $('overlay');
    if (mode === 'running' || mode === 'falling') { o.hidden = true; o.innerHTML = ''; return; }
    o.hidden = false;
    const scroll = o.querySelector('.panel') ? o.querySelector('.panel').scrollTop : 0;
    o.innerHTML = result ? resultHtml() : view === 'store' ? storeHtml() : menuHtml();
    const p = o.querySelector('.panel');
    if (p && scroll) p.scrollTop = scroll;
}

function start(lv) {
    result = null;
    view = 'menu';
    hintOn = true;
    curLevel = lv;
    ads.hideBanner();
    game.startLevel(lv);
}

function toMenu() {
    result = null;
    view = 'menu';
    mode = 'idle';
    renderOverlay();
    ads.showBanner();
}

async function login() {
    try {
        await cloud.signIn();
    } catch (e) {
        if (String(e && e.message) === 'cancelled') return;
        if (String(e && e.message) === 'domain') toast('الدومين ده لسه مش مضاف لتسجيل الدخول في Firebase');
        else toast('تعذر تسجيل الدخول. جرّب تاني.');
    }
}

async function afterLogin(u) {
    syncing = 'busy';
    renderOverlay();
    try {
        const remote = await cloud.pull(u.uid);
        data = remote ? merge(data, remote) : data;
        data.updatedAt = Date.now();
        save(data);
        await cloud.push(u.uid, data);
        syncing = 'ok';
        if (game) { game.setSkin(data.skin); game.setTrail(data.trail); }
        toast('تم تسجيل الدخول وتحميل تقدمك');
    } catch (e) {
        syncing = 'err';
        toast('دخلت، بس المزامنة فشلت. هنحاول تاني.');
    }
    renderOverlay();
}

root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.lvl) { start(parseInt(b.dataset.lvl, 10)); return; }
    if (b.dataset.skin) {
        const s = SKINS.find((x) => x.id === b.dataset.skin);
        if (!s) return;
        if (data.owned.indexOf(s.id) < 0) {
            if (data.coins < s.cost) { toast('رصيدك مش كفاية'); return; }
            data.coins -= s.cost;
            data.owned.push(s.id);
        }
        data.skin = s.id;
        game.setSkinAndRender(s.id);
        persist();
        renderOverlay();
        return;
    }
    if (b.dataset.trail) {
        const t = TRAILS.find((x) => x.id === b.dataset.trail);
        if (!t) return;
        if (t.id !== 'none' && data.owned.indexOf(t.id) < 0) {
            if (data.coins < t.cost) { toast('رصيدك مش كفاية'); return; }
            data.coins -= t.cost;
            data.owned.push(t.id);
        }
        data.trail = t.id;
        game.setTrail(t.id);
        persist();
        renderOverlay();
        return;
    }
    const act = b.dataset.act;
    if (act === 'store') { view = 'store'; renderOverlay(); return; }
    if (act === 'earn') {
        b.disabled = true;
        const ok = await ads.showRewarded();
        if (ok) { data.coins += 50; persist(); toast('اتضاف ٥٠ عملة'); } else toast('الإعلان مش جاهز دلوقتي');
        renderOverlay();
        return;
    }
    if (act === 'login') login();
    else if (act === 'logout') { await cloud.logout(); toast('خرجت من الحساب. تقدمك لسه على الجهاز.'); }
    else if (act === 'menu') toMenu();
    else if (act === 'adprivacy') ads.privacyOptions();
    else if (act === 'double') {
        b.disabled = true;
        const ok = await ads.showRewarded();
        if (ok && result && !result.doubled) {
            data.coins += result.coins;
            result.doubled = true;
            persist();
            toast('اتضاعفت العملات');
        } else if (!ok) toast('الإعلان مش جاهز دلوقتي');
        renderOverlay();
    }
});

// ---------- game ----------
function setup() {
    try {
        game = createGame($('stage'), {
            autoLoop: !/[?&]manual/.test(location.search),
            onState: (s) => {
                const prev = mode;
                mode = s.mode;
                const playing = mode === 'running' || mode === 'falling';
                $('hud').hidden = !playing;
                $('throttle').hidden = !playing;
                $('hint').hidden = !(playing && hintOn);
                if (playing) {
                    $('progFill').style.width = Math.round(s.progress * 100) + '%';
                    $('hudLevel').textContent = 'المستوى ' + AR(s.level) + '';
                    $('hudCoins').textContent = '🪙 ' + AR(s.coins);
                    $('hudHearts').textContent = HEARTS(s.hearts);
                    const t = s.throttle || 0;
                    const f = $('tFill');
                    f.style.left = t >= 0 ? '50%' : (50 - Math.abs(t) * 50) + '%';
                    f.style.width = Math.abs(t) * 50 + '%';
                    $('tText').textContent = Math.abs(t) < 0.02 ? 'واقف' : t > 0 ? 'قدّام' : 'ورا';
                }
                if (mode !== prev) renderOverlay();
            },
            onFinish: (r) => {
                result = { level: r.level, coins: r.coins, failed: !!r.failed };
                if (r.failed && r.coins > 1) { data.coins += Math.floor(r.coins / 2); persist(); }
                if (!r.failed) {
                    data.coins += r.coins;
                    data.maxLevel = Math.max(data.maxLevel, r.level + 1);
                    persist();
                    ads.maybeInterstitial();
                }
                renderOverlay();
                ads.showBanner();
            },
            onEvent: (ev) => { if (ev.type === 'coin' && hintOn) { hintOn = false; $('hint').hidden = true; } },
        });
        game.setSkin(data.skin);
        game.setTrail(data.trail);
        window.__game = game;
    } catch (e) {
        $('overlay').hidden = false;
        $('overlay').innerHTML = '<div class="panel"><p class="sub">المتصفح مش قادر يشغل اللعبة. جرّب متصفح تاني.</p></div>';
    }
}

setup();
renderOverlay();
ads.initAds().then(() => { if (mode === 'idle') ads.showBanner(); });
document.addEventListener('resume', () => ads.retryAds());
document.addEventListener('visibilitychange', () => { if (!document.hidden) ads.retryAds(); });
cloud.finishRedirect();
cloud.onUser((u) => {
    const was = user;
    user = u;
    if (u && (!was || was.uid !== u.uid)) afterLogin(u);
    else renderOverlay();
});

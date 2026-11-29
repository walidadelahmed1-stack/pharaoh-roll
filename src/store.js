// Local save (works on the web page and inside the app). Cloud sync lives in cloud.js.
const KEY = 'pharaohRoll.v1';
export const SKINS = [
    { id: 'gold', name: 'ذهبية', cost: 0 },
    { id: 'lapis', name: 'لازورد', cost: 40 },
    { id: 'sand', name: 'حجر رملي', cost: 90 },
    { id: 'ruby', name: 'ياقوت', cost: 180 },
    { id: 'emerald', name: 'زمرد', cost: 320 },
    { id: 'obsidian', name: 'سج أسود', cost: 520 },
];
export const TRAILS = [
    { id: 'none', name: 'من غير أثر', cost: 0 },
    { id: 'tr-sand', name: 'غبار الصحرا', cost: 60 },
    { id: 'tr-gold', name: 'نجوم دهب', cost: 150 },
    { id: 'tr-nile', name: 'مية النيل', cost: 260 },
    { id: 'tr-flame', name: 'نار الشمس', cost: 420 },
];
// the cloud document keeps the old field names: the trail rides inside "skin" as "skin|trail"
export function packSkin(d) { return d.trail && d.trail !== 'none' ? d.skin + '|' + d.trail : d.skin; }
export const MAX_LEVEL = 20;

export function blank() {
    return { coins: 0, maxLevel: 1, skin: 'gold', trail: 'none', owned: ['gold'], updatedAt: 0 };
}

export function clean(raw) {
    const b = blank();
    if (!raw || typeof raw !== 'object') return b;
    const ids = SKINS.map((s) => s.id).concat(TRAILS.map((t) => t.id));
    let rawSkin = String(raw.skin || 'gold'), rawTrail = raw.trail;
    if (rawSkin.indexOf('|') >= 0) { const p = rawSkin.split('|'); rawSkin = p[0]; rawTrail = p[1]; }
    const owned = Array.isArray(raw.owned) ? raw.owned.filter((x) => ids.indexOf(x) >= 0) : [];
    if (owned.indexOf('gold') < 0) owned.unshift('gold');
    const skin = owned.indexOf(rawSkin) >= 0 ? rawSkin : 'gold';
    const trail = rawTrail === 'none' || owned.indexOf(rawTrail) >= 0 ? (rawTrail || 'none') : 'none';
    return {
        coins: Math.max(0, Math.min(1000000, Math.floor(Number(raw.coins) || 0))),
        maxLevel: Math.max(1, Math.min(100000, Math.floor(Number(raw.maxLevel) || 1))),
        skin,
        trail,
        owned,
        updatedAt: Number(raw.updatedAt) || 0,
    };
}

export function load() {
    try {
        const t = window.localStorage.getItem(KEY);
        return clean(t ? JSON.parse(t) : null);
    } catch (e) {
        return blank();
    }
}

export function save(data) {
    try {
        window.localStorage.setItem(KEY, JSON.stringify(data));
    } catch (e) { /* private mode: keep playing without saving */ }
}

export function merge(local, cloud) {
    const a = clean(local), b = clean(cloud);
    const newer = a.updatedAt >= b.updatedAt ? a : b;
    const owned = Array.from(new Set(a.owned.concat(b.owned)));
    const skin = owned.indexOf(newer.skin) >= 0 ? newer.skin : 'gold';
    const trail = owned.indexOf(newer.trail) >= 0 ? newer.trail : 'none';
    return clean({
        coins: newer.coins,
        maxLevel: Math.max(a.maxLevel, b.maxLevel),
        skin,
        trail,
        owned,
        updatedAt: Math.max(a.updatedAt, b.updatedAt),
    });
}

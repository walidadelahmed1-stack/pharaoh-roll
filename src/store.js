// Local save (works on the web page and inside the app). Cloud sync lives in cloud.js.
const KEY = 'pharaohRoll.v1';
export const SKINS = [
    { id: 'gold', name: 'ذهبية', cost: 0 },
    { id: 'lapis', name: 'لازورد', cost: 40 },
    { id: 'sand', name: 'حجر رملي', cost: 90 },
];
export const MAX_LEVEL = 20;

export function blank() {
    return { coins: 0, maxLevel: 1, skin: 'gold', owned: ['gold'], updatedAt: 0 };
}

export function clean(raw) {
    const b = blank();
    if (!raw || typeof raw !== 'object') return b;
    const ids = SKINS.map((s) => s.id);
    const owned = Array.isArray(raw.owned) ? raw.owned.filter((x) => ids.indexOf(x) >= 0) : [];
    if (owned.indexOf('gold') < 0) owned.unshift('gold');
    const skin = owned.indexOf(raw.skin) >= 0 ? raw.skin : 'gold';
    return {
        coins: Math.max(0, Math.min(1000000, Math.floor(Number(raw.coins) || 0))),
        maxLevel: Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(raw.maxLevel) || 1))),
        skin,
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
    return clean({
        coins: newer.coins,
        maxLevel: Math.max(a.maxLevel, b.maxLevel),
        skin,
        owned,
        updatedAt: Math.max(a.updatedAt, b.updatedAt),
    });
}

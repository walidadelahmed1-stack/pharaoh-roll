// Ads work only inside the Android app (AdMob has no web version). On the web page every call is a no-op
// and the UI hides ad buttons, so nothing fake is ever shown.
import { Capacitor } from '@capacitor/core';
import { ADS } from './ads-config.js';

const native = Capacitor.isNativePlatform();
const ids = ADS.live && ADS.real.banner ? ADS.real : ADS.test;
const testing = !(ADS.live && ADS.real.banner);
const MIN_GAP_MS = 3 * 60 * 1000;
const EVERY_N = 3;

// A new ad unit often answers "no fill" for a while. Instead of leaving the slot empty until the
// player asks again, retry the load on a widening backoff so a real ad is ready next time.
const PRELOAD_BACKOFF = [5000, 15000, 45000, 120000];
const BANNER_BACKOFF = [4000, 15000, 60000, 180000];
const REWARD_WAIT_MS = 7000;

let last = 0, chances = 0, ready = false, bannerOn = false, plugin = null, initP = null;
let preloadTimer = null, preloadStep = 0, bannerTimer = null, bannerStep = 0, rewardedBusy = false;

async function mod() {
    if (!native) return null;
    if (!plugin) {
        try { plugin = await import('@capacitor-community/admob'); } catch (e) { plugin = null; }
    }
    return plugin;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (fn()) return true; await wait(250); }
    return !!fn();
}

export function adsAvailable() { return native; }

/** Retries ad setup after the app returns to the foreground, and puts the banner back. */
export function retryAds() {
    if (!native) return;
    if (!ready) {
        initP = null;
        initAds().then(() => { if (ready) showBanner(); }).catch(() => {});
        return;
    }
    preload();
    if (!bannerOn) showBanner();
}

export function initAds() {
    if (!native) return Promise.resolve();
    if (initP) return initP;
    initP = (async () => {
        try {
            const m = await mod();
            if (!m) return;
            // Only a *thrown* consent call is tolerated (fresh install / offline first run).
            // A real "ads not allowed" answer still stops us.
            let info = null;
            try {
                info = await m.AdMob.requestConsentInfo();
                if (info.isConsentFormAvailable && info.status === m.AdmobConsentStatus.REQUIRED) info = await m.AdMob.showConsentForm();
            } catch (consentErr) {
                console.warn('Consent info unavailable, continuing:', consentErr);
            }
            if (info && !info.canRequestAds) return;
            await m.AdMob.initialize({ initializeForTesting: testing });
            ready = true;
            preload();
        } catch (e) { initP = null; }
    })();
    return initP;
}

export async function privacyOptions() {
    const m = await mod();
    if (!m) return false;
    try {
        const info = await m.AdMob.requestConsentInfo();
        if (info.privacyOptionsRequirementStatus === 'REQUIRED') { await m.AdMob.showPrivacyOptionsForm(); return true; }
    } catch (e) { /* ignore */ }
    return false;
}

let rewardedReady = false, interReady = false;

function schedulePreload() {
    if (!native || !ready || preloadTimer) return;
    const delay = PRELOAD_BACKOFF[Math.min(preloadStep, PRELOAD_BACKOFF.length - 1)];
    preloadStep += 1;
    preloadTimer = setTimeout(() => { preloadTimer = null; preload(); }, delay);
}

async function preload() {
    const m = await mod();
    if (!m || !ready) return;
    if (!rewardedReady) {
        m.AdMob.prepareRewardVideoAd({ adId: ids.rewarded, isTesting: testing })
            .then(() => { rewardedReady = true; preloadStep = 0; })
            .catch(() => schedulePreload());
    }
    if (!interReady) {
        m.AdMob.prepareInterstitial({ adId: ids.interstitial, isTesting: testing })
            .then(() => { interReady = true; })
            .catch(() => schedulePreload());
    }
}

function scheduleBanner() {
    if (!native || !ready || bannerOn || bannerTimer) return;
    const delay = BANNER_BACKOFF[Math.min(bannerStep, BANNER_BACKOFF.length - 1)];
    bannerStep += 1;
    bannerTimer = setTimeout(() => { bannerTimer = null; showBanner(); }, delay);
}

export async function showBanner() {
    if (!ready || bannerOn) return;
    const m = await mod();
    if (!m) return;
    try {
        await m.AdMob.showBanner({ adId: ids.banner, adSize: m.BannerAdSize.ADAPTIVE_BANNER, position: m.BannerAdPosition.BOTTOM_CENTER, margin: 0, isTesting: testing });
        bannerOn = true;
        bannerStep = 0;
    } catch (e) {
        scheduleBanner();
    }
}

export async function hideBanner() {
    if (!bannerOn) return;
    const m = await mod();
    if (!m) return;
    try { await m.AdMob.hideBanner(); bannerOn = false; } catch (e) { /* ignore */ }
}

// After a finished level: at most one every 3 minutes and only every 3rd chance.
export async function maybeInterstitial() {
    if (!ready) return;
    chances += 1;
    if (chances % EVERY_N !== 0 || Date.now() - last < MIN_GAP_MS) return;
    if (!interReady) { preload(); return; }
    const m = await mod();
    if (!m) return;
    try {
        interReady = false;
        last = Date.now();
        await m.AdMob.showInterstitial();
    } catch (e) { /* ignore */ }
    preload();
}

// Resolves true only when the player really earned the reward.
// If the ad is still loading, waits for it instead of failing the tap.
export async function showRewarded() {
    if (!native) return false;
    if (!ready) {
        initAds();
        await until(() => ready, 4000);
    }
    if (!ready) return false;
    if (!rewardedReady) {
        preload();
        await until(() => rewardedReady, REWARD_WAIT_MS);
    }
    if (!rewardedReady) {
        const mm = await mod();
        if (!mm) return false;
        try { await mm.AdMob.prepareRewardVideoAd({ adId: ids.rewarded, isTesting: testing }); rewardedReady = true; }
        catch (e) { schedulePreload(); return false; }
    }
    if (rewardedBusy) return false;
    const m = await mod();
    if (!m) return false;
    let earned = false;
    let h = null;
    rewardedBusy = true;
    try {
        h = await m.AdMob.addListener(m.RewardAdPluginEvents.Rewarded, () => { earned = true; });
        rewardedReady = false;
        await m.AdMob.showRewardVideoAd();
    } catch (e) { /* ignore */ }
    rewardedBusy = false;
    if (h && h.remove) h.remove();
    preload();
    return earned;
}

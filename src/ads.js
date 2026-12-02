// Ads work only inside the Android app (AdMob has no web version). On the web page every call is a no-op
// and the UI hides ad buttons, so nothing fake is ever shown.
import { Capacitor } from '@capacitor/core';
import { ADS } from './ads-config.js';

const native = Capacitor.isNativePlatform();
const ids = ADS.live && ADS.real.banner ? ADS.real : ADS.test;
const testing = !(ADS.live && ADS.real.banner);
const MIN_GAP_MS = 3 * 60 * 1000;
const EVERY_N = 3;
let last = 0, chances = 0, ready = false, bannerOn = false, plugin = null, initP = null;

async function mod() {
    if (!native) return null;
    if (!plugin) {
        try { plugin = await import('@capacitor-community/admob'); } catch (e) { plugin = null; }
    }
    return plugin;
}

export function adsAvailable() { return native; }

/** Retries ad setup after the app returns to the foreground, when it never succeeded. */
export function retryAds() {
    if (!native || ready) return;
    initP = null;
    initAds().then(() => { if (ready) showBanner(); }).catch(() => {});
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
async function preload() {
    const m = await mod();
    if (!m || !ready) return;
    if (!rewardedReady) m.AdMob.prepareRewardVideoAd({ adId: ids.rewarded, isTesting: testing }).then(() => { rewardedReady = true; }).catch(() => {});
    if (!interReady) m.AdMob.prepareInterstitial({ adId: ids.interstitial, isTesting: testing }).then(() => { interReady = true; }).catch(() => {});
}

export async function showBanner() {
    if (!ready || bannerOn) return;
    const m = await mod();
    if (!m) return;
    try {
        await m.AdMob.showBanner({ adId: ids.banner, adSize: m.BannerAdSize.ADAPTIVE_BANNER, position: m.BannerAdPosition.BOTTOM_CENTER, margin: 0, isTesting: testing });
        bannerOn = true;
    } catch (e) { /* ignore */ }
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
    if (chances % EVERY_N !== 0 || Date.now() - last < MIN_GAP_MS || !interReady) return;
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
export async function showRewarded() {
    if (!ready || !rewardedReady) { initAds(); preload(); return false; }
    const m = await mod();
    if (!m) return false;
    let earned = false;
    let h = null;
    try {
        h = await m.AdMob.addListener(m.RewardAdPluginEvents.Rewarded, () => { earned = true; });
        rewardedReady = false;
        await m.AdMob.showRewardVideoAd();
    } catch (e) { /* ignore */ }
    if (h && h.remove) h.remove();
    preload();
    return earned;
}

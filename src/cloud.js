// Google sign-in and cloud save through Firebase (the same project as the rope game).
import { initializeApp } from 'firebase/app';
import {
    getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
    onAuthStateChanged, signOut, signInWithCredential,
} from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { clean, packSkin } from './store.js';

const firebaseConfig = {
    projectId: 'untangling-the-threads',
    appId: '1:626485862117:web:50d2af8a09981ee4347e0c',
    apiKey: 'AIzaSyB7ZwKGgrHCSGHQ7UFIy65d15gYpZyE6Ys',
    authDomain: 'untangling-the-threads.firebaseapp.com',
    storageBucket: 'untangling-the-threads.firebasestorage.app',
    messagingSenderId: '626485862117',
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const COLLECTION = 'pharaohRoll';

export function onUser(cb) {
    return onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, name: u.displayName || u.email || '', photo: u.photoURL || '' } : null));
}

export async function signIn() {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
        if (Capacitor.isNativePlatform()) {
            const res = await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true });
            const cred = GoogleAuthProvider.credential(res.credential && res.credential.idToken || undefined, res.credential && res.credential.accessToken || undefined);
            await signInWithCredential(auth, cred);
            return;
        }
        await signInWithPopup(auth, provider);
    } catch (e) {
        const code = e && e.code || '';
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
            await signInWithRedirect(auth, provider);
            return;
        }
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') throw new Error('cancelled');
        if (code === 'auth/unauthorized-domain') throw new Error('domain');
        throw e;
    }
}

export function finishRedirect() {
    return getRedirectResult(auth).catch(() => null);
}

export function logout() {
    return signOut(auth);
}

export async function pull(uid) {
    const snap = await getDoc(doc(db, COLLECTION, uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    const ts = d.updatedAt && d.updatedAt.toMillis ? d.updatedAt.toMillis() : 0;
    return clean({ coins: d.coins, maxLevel: d.maxLevel, skin: d.skin, owned: d.owned, updatedAt: ts });
}

const LIDO_API = 'https://lido-points.walid-adel-ahmed1.workers.dev';
async function reportLevel(level) {
    try {
        const u = auth.currentUser;
        if (!u) return;
        const t = await u.getIdToken();
        await fetch(LIDO_API + '/level', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ game: 'com.walidadel.pharaohroll', level }) });
    } catch (e) { /* the store is optional */ }
}

export async function push(uid, data) {
    const d = clean(data);
    await setDoc(doc(db, COLLECTION, uid), {
        coins: d.coins,
        maxLevel: d.maxLevel,
        skin: packSkin(d),
        owned: d.owned,
        updatedAt: serverTimestamp(),
    });
    reportLevel(d.maxLevel);
}

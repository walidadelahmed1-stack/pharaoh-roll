# Runs in GitHub Actions after npx cap add android. Sets AdMob app id, icon, signing.
import base64, json, os, re, shutil, sys

root = os.getcwd()
raw = json.load(open('admob.json'))
cfg = raw['live'] if raw.get('mode') == 'live' else raw['test']
app = 'android/app'

# 1) AdMob app id in the manifest
mp = app + '/src/main/AndroidManifest.xml'
m = open(mp, encoding='utf-8').read()
if 'com.google.android.gms.ads.APPLICATION_ID' not in m:
    meta = '<meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="%s"/>\n    </application>' % cfg['appId']
    m = m.replace('</application>', meta, 1)
if 'AD_ID' not in m:
    m = m.replace('</manifest>', '    <uses-permission android:name="com.google.android.gms.permission.AD_ID" />\n</manifest>')
open(mp, 'w', encoding='utf-8').write(m)

# 1b) Google sign-in: google-services.json + plugin flag
if os.path.exists('google-services.json'):
    shutil.copy('google-services.json', app + '/google-services.json')
vp = 'android/variables.gradle'
v = open(vp).read()
if 'rgcfaIncludeGoogle' not in v:
    v = v.replace('ext {', 'ext {\n    rgcfaIncludeGoogle = true', 1)
    open(vp, 'w').write(v)

# 2) launcher icon (replace default, drop adaptive xml so our full icon is used)
from PIL import Image
icon = Image.open('assets/icon.png').convert('RGBA')
res = app + '/src/main/res'
shutil.rmtree(res + '/mipmap-anydpi-v26', ignore_errors=True)
for d, px in [('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)]:
    p = '%s/mipmap-%s' % (res, d)
    os.makedirs(p, exist_ok=True)
    im = icon.resize((px, px), Image.LANCZOS)
    for n in ('ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png'):
        im.save(p + '/' + n)

# 3) signing: private release keystore from GitHub Actions secrets (never stored in the repo).
# Without the secrets it falls back to the old sideload key so a build never breaks.
import base64 as _b64
import shutil as _sh
gp = app + '/build.gradle'
g = open(gp, encoding='utf-8').read()
ks_b64 = os.environ.get('ANDROID_KEYSTORE_B64', '').strip()
if ks_b64 and os.environ.get('ANDROID_KEYSTORE_PASSWORD'):
    open(app + '/pharaoh.keystore', 'wb').write(_b64.b64decode(ks_b64))
    store_pw = "System.getenv('ANDROID_KEYSTORE_PASSWORD')"
    key_alias = "'pharaoh-release'"
    print('signing with the private release keystore')
else:
    _sh.copy('pharaoh-sideload.keystore', app + '/pharaoh.keystore')
    store_pw = "'pharaoh-sideload'"
    key_alias = "'pharaoh'"
    print('WARNING: release secrets missing, signing with the sideload keystore')
if 'pharaohSign' not in g:
    g += """

android {
    signingConfigs {
        pharaohSign {
            storeFile file('pharaoh.keystore')
            storePassword %s
            keyAlias %s
            keyPassword %s
        }
    }
    buildTypes {
        release { signingConfig signingConfigs.pharaohSign }
    }
}
""" % (store_pw, key_alias, store_pw)
    open(gp, 'w', encoding='utf-8').write(g)

# 4) version from the run number so each build can update the previous one
vc = os.environ.get('GITHUB_RUN_NUMBER', '1')
g = open(gp, encoding='utf-8').read()
g = re.sub(r'versionCode \d+', 'versionCode ' + vc, g)
g = re.sub(r'versionName "[^"]*"', 'versionName "1.0.' + vc + '"', g)
open(gp, 'w', encoding='utf-8').write(g)
print('android project patched, build', vc)


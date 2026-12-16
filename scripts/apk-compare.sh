#!/bin/sh
# مقارنة الـAPK الجديد بخط أساس 0.4.23 — ملف بملف.
# الاستخدام: sh scripts/apk-compare.sh 0.4.24
set -eu
VER="${1:?استخدم: sh scripts/apk-compare.sh 0.4.24}"
BASE=/downloads/apk23
BASE_MANIFEST=/workspace/apk23-manifest.txt
NEW="/downloads/apk-$VER"
NEW_APK="/downloads/apk-$VER.apk"
REL="https://github.com/abdallah5555/zewoo-build/releases/download/apk-$VER"

if [ ! -f "$NEW_APK" ]; then
  echo "▶ تنزيل zewoo-$VER.apk…"
  curl -sL -o "$NEW_APK" "$REL/zewoo-$VER.apk"
fi
echo "▶ sha256 للـAPK:"
sha256sum "$NEW_APK"

echo "▶ apk-runtime.json المنشور:"
curl -sL "$REL/apk-runtime.json" | tee /tmp/apk-runtime-$VER.json
echo

WANT=$(python3 -c "import json;print(json.load(open('/tmp/apk-runtime-$VER.json'))['sha256'])")
GOT=$(sha256sum "$NEW_APK" | cut -d' ' -f1)
if [ "$WANT" != "$GOT" ]; then
  echo "✗ الـsha256 مش مطابق للمنشور — وقف."
  exit 1
fi
echo "✓ sha256 مطابق للمنشور"

rm -rf "$NEW" && mkdir -p "$NEW" && cd "$NEW" && unzip -qo "$NEW_APK"

echo
echo "▶ versionName/versionCode/runtimeVersion من assets/app.config:"
python3 - <<'PY'
import json
d = json.load(open('assets/app.config'))
print('version      ', d.get('version'))
print('runtimeVersion', d.get('runtimeVersion'))
print('android      ', json.dumps(d.get('android', {}).get('versionCode'), ensure_ascii=False))
PY

echo
echo "▶ مقارنة lib/ (الجزء الأصلي):"
find lib -name '*.so' | sort | xargs sha256sum > /tmp/new-lib.txt
grep -E ' lib/' "$BASE_MANIFEST" > /tmp/base-lib.txt || true
if diff -q /tmp/base-lib.txt /tmp/new-lib.txt >/dev/null; then
  echo "  ✓ نفس القائمة ونفس الـsha256 لكل ملف .so ($(wc -l < /tmp/new-lib.txt) ملف)"
else
  echo "  ✗ فرق في lib:"
  diff /tmp/base-lib.txt /tmp/new-lib.txt | head -20
fi

echo
echo "▶ classes.dex:"
ls -l classes*.dex 2>/dev/null | awk '{print "  ", $9, $5, "بايت"}'
BASE_DEX=$(grep ' classes.dex$' "$BASE_MANIFEST" | cut -d' ' -f1)
NEW_DEX=$(sha256sum classes.dex | cut -d' ' -f1)
[ "$BASE_DEX" = "$NEW_DEX" ] && echo "  ✓ نفس الـdex بالبايت" || echo "  • الـdex اتغيّر (متوقع لو تغيّر كود جافا/كوتلن)"

echo
echo "▶ res/ (المصادر):"
find res -type f | sort | xargs sha256sum > /tmp/new-res.txt
grep -E ' res/' "$BASE_MANIFEST" > /tmp/base-res.txt || true
CHANGED=$(diff /tmp/base-res.txt /tmp/new-res.txt | grep -c '^[<>]' || true)
echo "  ملفات اتغيّرت: $CHANGED من $(wc -l < /tmp/new-res.txt)"
[ "$CHANGED" -gt 0 ] && diff /tmp/base-res.txt /tmp/new-res.txt | head -10 || true

echo
echo "▶ assets/:"
find assets -type f | sort | xargs sha256sum > /tmp/new-assets.txt
grep -E ' assets/' "$BASE_MANIFEST" > /tmp/base-assets.txt || true
diff /tmp/base-assets.txt /tmp/new-assets.txt | head -12 || true

echo
echo "▶ نصوص شغل النهاردة جوه حزمة الـJS:"
BUNDLE=$(find assets -name 'index.android.bundle' | head -1)
# الحزمة متجمّعة بـHermes، والنصوص متخزنة UTF-16 مش UTF-8 — البحث بـgrep على UTF-8
# بيقول «مش موجود» وهو موجود. بنبحث بالترميزين.
BUNDLE="$BUNDLE" python3 - <<'PYEOF'
import os
data = open(os.environ['BUNDLE'], 'rb').read()
for s in ['أغلى سعر 100,000 جنيه', 'اسحب الدبوس على المكان', 'مش عارفين لو مفتوح دلوقتي', 'السعر لازم يكون رقم']:
    hit = s.encode('utf-8') in data or s.encode('utf-16-le') in data
    print(('  ✓ ' if hit else '  ✗ مش موجود: ') + s)
PYEOF

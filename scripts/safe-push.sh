#!/bin/sh
# دفعة آمنة: لازم تقول الرقم اللي متوقع إنه يتبني، وإلا مفيش دفع.
#
#   scripts/safe-push.sh 0.4.21
#
# ليه: الفحص اللي بيقارن «اللي هيتدفع» بـ«اللي متوقع» هو الفحص الوحيد اللي
# بيمسك غلطة «دفعت وأنا فاكر رقم تاني». الفحص بتاع «أعلى من آخر إصدار» موجود
# في الـCI (version_guard) وبيمنع النشر الغلط، بس مش بيمسك إن الرقم مش اللي
# انت قاصده.
set -e
EXPECT="${1:-}"
if [ -z "$EXPECT" ]; then
  echo "✗ مفيش دفع من غير رقم متوقع."
  echo "  الاستخدام: scripts/safe-push.sh 0.4.21"
  exit 1
fi
shift || true
ROOT="$(git rev-parse --show-toplevel)"
git fetch --quiet origin main || true
node "$ROOT/scripts/prepush-version-check.mjs" --expect "$EXPECT"

# فحص الأنواع لو الـtypescript موجود محليًا. في الساندبوكس الحالي التحميل
# الكامل مش بيكمل (أمر واحد بيتقطع عند دقيقتين)، فالفحص ده بيشتغل لوحده أول
# ما التحميل ينجح — مش شرط للدفع النهاردة، وبيبقى إجباري من غير ما حد يفتكر.
if [ -x "$ROOT/node_modules/.bin/tsc" ]; then
  echo "▶ tsc --noEmit (محلي)…"
  if ! ( cd "$ROOT" && ./node_modules/.bin/tsc --noEmit ); then
    echo "✗ الدفع مرفوض: tsc فشل. صلّح الأنواع الأول — البناء كان هيفشل في أول دقيقة."
    exit 1
  fi
  echo "✓ tsc عدّى."
else
  echo "• مفيش typescript محلي — الفحص هيتعمل في الـCI (بيفشل في أول دقيقة)."
fi
GIT_SSH_COMMAND='ssh -i ~/.ssh/id_ed25519 -o StrictHostKeyChecking=no' git push origin HEAD:main "$@"

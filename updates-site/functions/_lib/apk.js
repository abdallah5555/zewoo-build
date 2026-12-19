// لينك ثابت لأحدث APK.
//
// الراوتين /apk و /apk-latest بيقروا apk.json اللي جوه نفس الموقع (ملف ثابت،
// بيتحدّث بسطر واحد كل ما ينشر APK جديد) وبيحوّلوا عليه بـ302.
//
// الهدف بيتفحص قبل التحويل: لازم يكون على نفس الريبو العام وباسم zewoo.apk،
// عشان الملف ميقدرش يودّي حد على أي عنوان تاني.
const ALLOWED = /^https:\/\/github\.com\/abdallah5555\/zewoo-build\/releases\/download\/[A-Za-z0-9._-]+\/zewoo\.apk$/;

export async function handleApk(context) {
  const { request, env } = context;
  const url = new URL(request.url);

  const ptrRes = await env.ASSETS.fetch(
    new Request(new URL('/apk.json', url.origin).toString(), { headers: { accept: 'application/json' } })
  );
  if (!ptrRes.ok) {
    return new Response('no apk pointer', { status: 503, headers: { 'cache-control': 'no-store' } });
  }

  let target = '';
  try {
    target = String((await ptrRes.json()).url || '');
  } catch {
    target = '';
  }
  if (!ALLOWED.test(target)) {
    return new Response('bad apk pointer', { status: 500, headers: { 'cache-control': 'no-store' } });
  }

  return new Response(null, { status: 302, headers: { location: target, 'cache-control': 'no-store' } });
}

// سيرفر التحديثات بتاع دليفري.
//
// التطبيق بيسأل على العنوان ده بالظبط، وبيبعت في الهيدرز:
//   expo-channel-name      القناة (preview)
//   expo-runtime-version   نسخة التشغيل اللي التطبيق بيقبلها (0.1.0)
//   expo-platform          android
// هنا بنقرا التلاتة وبنرجّع المانيفست اللي بيتطابق معاهم، أو 204 لو مفيش.
//
// 204 معناها "مفيش تحديث"، والتطبيق بيفضل على النسخة اللي عنده. عشان كده
// لو حصل غلط في أي حاجة، أسوأ اللي بيحصل إن التحديث ما يوصلش، مش إن التطبيق يقع.

// نسخ ممنوع عليها أي تحديث. 0.4.2 و 0.4.0 اتركّبوا على الموبايل والتطبيق
// بيتقفل قبل ما يفتح، وعشان نعرف إذا كان السبب الحزمة اللي بتنزل من هنا ولا
// الهيكل الأصلي نفسه، بنرجّع 204 لهم: التطبيق يشتغل بالحزمة اللي جواه بالظبط.
// القايمة دي مؤقتة وبتتشال أول ما السبب يبان.
// 0.4.5 اتضاف ٢٠٢٦-١٢-١٥ ٠٦:٤٥: البناء الجديد (شاشة البداية والصوت والمنيو)
// لسه محدش شغّله. القفلة بتتشال بعد ما يتأكد إنه بيفتح، وبعدها بس تتنشر التحديثات.
// 0.4.3 اتضاف ٢٠٢٦-١٢-١٥: حزمة اتنشرت من كوميت 6953d46 قبل ما حد يشغّلها
// مرة واحدة. القاعدة اللي اتفقنا عليها: مفيش حزمة توصل تليفون قبل ما تتجرّب.
// القفلة دي بتخلّي التطبيق اللي نسخته 0.4.3 يشتغل بالحزمة اللي جواه بالظبط،
// وبتتشال أول ما الحزمة تتجرّب على جهاز.
const BLOCKED_RUNTIMES = new Set(['0.4.0', '0.4.2', '0.4.3', '0.4.5', '0.4.6', '0.4.7', '0.4.8', '0.4.9', '0.4.10', '0.4.11', '0.4.12']);

const JSON_HEADERS = (protocol) => ({
  'content-type': 'application/expo+json',
  'expo-protocol-version': protocol,
  'expo-sfv-version': '0',
  'cache-control': 'no-store, max-age=0',
});

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);

  // لينك ثابت لأحدث APK: /apk (و /apk-latest) بيحوّلوا على اللي مكتوب في
  // apk.json جوه نفس الموقع. الهدف بيتفحص قبل التحويل: لازم يكون على نفس
  // الريبو العام وباسم الملف zewoo.apk، عشان الملف ميقدرش يودّي حد على أي
  // حاجة تانية. تحديث الرابط = تعديل سطر واحد في apk.json.
  if (url.pathname === '/apk' || url.pathname === '/apk-latest') {
    const ptrUrl = new URL('/apk.json', url.origin);
    const ptrRes = await env.ASSETS.fetch(new Request(ptrUrl.toString(), { headers: { accept: 'application/json' } }));
    if (!ptrRes.ok) {
      return new Response('no apk pointer', { status: 503, headers: { 'cache-control': 'no-store' } });
    }
    let target = '';
    try {
      target = String((await ptrRes.json()).url || '');
    } catch {
      target = '';
    }
    if (!/^https:\/\/github\.com\/abdallah5555\/zewoo-build\/releases\/download\/[A-Za-z0-9._-]+\/zewoo\.apk$/.test(target)) {
      return new Response('bad apk pointer', { status: 500, headers: { 'cache-control': 'no-store' } });
    }
    return new Response(null, { status: 302, headers: { location: target, 'cache-control': 'no-store' } });
  }

  const channel = (request.headers.get('expo-channel-name') || 'preview').trim();
  const runtime = (request.headers.get('expo-runtime-version') || '').trim();
  const protocol = (request.headers.get('expo-protocol-version') || '1').trim();

  // مسار مباشر للتشخيص: /manifest?channel=preview&runtime=0.1.0
  const wantChannel = url.searchParams.get('channel') || channel;
  const wantRuntime = url.searchParams.get('runtime') || runtime;

  if (!/^[A-Za-z0-9._-]+$/.test(wantChannel) || !/^[A-Za-z0-9._-]+$/.test(wantRuntime)) {
    return new Response('bad channel or runtime', { status: 400 });
  }

  // نسخة ممنوعة: «مفيش تحديث» على طول، والتطبيق يشتغل بالحزمة اللي جواه.
  if (BLOCKED_RUNTIMES.has(wantRuntime)) {
    return new Response(null, { status: 204, headers: { 'expo-protocol-version': protocol } });
  }

  const assetUrl = new URL(`/manifests/${wantChannel}/${wantRuntime}.json`, url.origin);
  const found = await env.ASSETS.fetch(new Request(assetUrl.toString(), { headers: { accept: 'application/json' } }));
  if (!found.ok) {
    // مفيش تحديث للقناة/النسخة دي: التطبيق يفضل زي ما هو.
    return new Response(null, { status: 204, headers: { 'expo-protocol-version': protocol } });
  }

  const body = await found.text();
  const headers = JSON_HEADERS(protocol);

  // لو التطبيق بيطلب توقيع (expo-expect-signature) لازم نرجّع توقيع المانيفست
  // بالظبط زي ما اتنشر. لو مفيش توقيع محفوظ، بنرجّع 204 بدل ما نبعت مانيفست
  // من غير توقيع، لأن التطبيق هيرفضه والتحديث مش هيوصل.
  // التطبيقات القديمة (اللي مش بتطلب توقيع) بتاخد المانيفست زي الأول بالظبط.
  const wantsSignature = request.headers.get('expo-expect-signature');
  if (wantsSignature) {
    const sigUrl = new URL(`/manifests/${wantChannel}/${wantRuntime}.sig`, url.origin);
    const sigFound = await env.ASSETS.fetch(new Request(sigUrl.toString(), { headers: { accept: 'text/plain' } }));
    if (!sigFound.ok) {
      return new Response(null, { status: 204, headers: { 'expo-protocol-version': protocol } });
    }
    headers['expo-signature'] = (await sigFound.text()).trim();
  }

  return new Response(body, { status: 200, headers });
}

export async function onRequest(context) {
  return onRequestGet(context);
}

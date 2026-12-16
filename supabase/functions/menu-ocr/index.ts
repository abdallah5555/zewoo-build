// قراية صورة المنيو: هيكل بس، **مش منشور** ومش موصّل بأي شاشة.
//
// ليه هيكل ومش تنفيذ: القياس (docs/menu-ocr.md) بيقول إن صفحة منيو كاملة بتاخد
// 3.9 ثانية CPU وسقف Edge Functions ثانيتين. فالطلب الواحد بياخد **جزء** من
// الصفحة، والعميل هو اللي بيقسّم ويبعت ٤–٦ طلبات ويجمّع.
//
// الحدود اللي بتحكم التصميم:
//   - CPU 2s لكل worker  → كل طلب لازم يخلص تحته.
//   - ذاكرة 256MB        → الصورة لازم تتصغّر قبل ما تدخل.
//   - Web Worker API مش متاح → مفيش tesseract.js العادي؛ لازم نسخة single-threaded.
//
// اللي ناقص قبل ما يشتغل فعلًا:
//   1. اختيار محرك OCR بيشتغل جوه Deno من غير Web Workers (tesseract-wasm أو بديله).
//   2. تجربة على صورة منيو حقيقية من محل، مش على PDF مطبوع.
//   3. قرار Main على التقسيم.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Body = {
  /** صورة جزء من المنيو، base64 من غير بادئة data: */
  image_base64?: string;
  /** رقم الجزء وعدد الأجزاء، للربط في الشاشة بعدين. */
  part?: number;
  parts?: number;
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  if (req.method !== 'POST') {
    return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  }

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: 'BAD_JSON' }, 400);
  }

  if (!body.image_base64) return json({ ok: false, error: 'NO_IMAGE' }, 400);

  // TODO(محرك): هنا بيتشغّل الـOCR على الجزء الواحد. مفيش تنفيذ لسه.
  // الشكل المتفق عليه للخروج: سطور خام، مش أصناف جاهزة — الاستخراج لشاشة المراجعة
  // هو اللي بيحوّلها لأصناف، و**ما ينشرش لوحده أبدًا**.
  return json(
    {
      ok: false,
      error: 'NOT_IMPLEMENTED',
      part: body.part ?? null,
      parts: body.parts ?? null,
      limits: { cpu_seconds: 2, memory_mb: 256 },
    },
    501,
  );
});

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

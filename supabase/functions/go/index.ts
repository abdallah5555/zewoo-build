// لينك واحد في إشعار تليجرام.
// https://<project>.supabase.co/functions/v1/go?p=<رقم العميل>
// بيجرّب يفتح التطبيق، ولو التطبيق مش متسطّب بيروح لشاشة الأوبس على الويب.

const WEB = 'https://zewoo.pages.dev';
const SCHEME = 'delivery';

const page = (digits: string) => `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>فتح المحادثة…</title>
<style>
  :root { color-scheme: light dark; }
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
         font-family: system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif;
         background:#0f1115; color:#f4f5f7; }
  .card { max-width: 22rem; padding: 1.75rem 1.5rem; text-align:center; }
  h1 { font-size: 1.15rem; margin: 0 0 .6rem; font-weight: 600; }
  p { font-size: .9rem; line-height: 1.7; color:#a9afbb; margin: 0 0 1.25rem; }
  a.btn { display:block; padding:.85rem 1rem; border-radius:.75rem; text-decoration:none;
          font-size:.95rem; font-weight:600; background:#2f6bff; color:#fff; }
  a.ghost { background:transparent; color:#a9afbb; border:1px solid #2a2f3a; margin-top:.6rem; }
</style>
</head>
<body>
<div class="card">
  <h1>بنجهّز المحادثة…</h1>
  <p>لو التطبيق متسطّب على الموبايل هيفتح لوحده، ولو مش متسطّب هتفتح في المتصفح.</p>
  <a class="btn" id="app" href="${SCHEME}:///admin/whatsapp/${digits}">افتح في التطبيق</a>
  <a class="btn ghost" href="${WEB}/admin/whatsapp/${digits}">افتح في المتصفح</a>
</div>
<script>
  (function () {
    var digits = ${JSON.stringify(digits)};
    var web = ${JSON.stringify(`${WEB}/admin/whatsapp/`) } + digits;
    var left = false;
    document.addEventListener('visibilitychange', function () { if (document.hidden) left = true; });
    setTimeout(function () { try { location.href = ${JSON.stringify(`${SCHEME}:///admin/whatsapp/`)} + digits; } catch (e) {} }, 80);
    setTimeout(function () { if (!left) location.replace(web); }, 1400);
  })();
</script>
</body>
</html>`;

Deno.serve((request: Request) => {
  const url = new URL(request.url);
  const digits = (url.searchParams.get('p') ?? '').replace(/[^0-9]/g, '').slice(0, 15);
  if (!digits) {
    return new Response(
      '<!DOCTYPE html><html lang="ar" dir="rtl"><meta charset="utf-8"><body style="font-family:system-ui;padding:2rem">اللينك ناقص: مفيش رقم العميل.</body></html>',
      { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  }
  return new Response(page(digits), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
});

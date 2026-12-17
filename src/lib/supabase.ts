import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

import { env } from './env';

/**
 * Client-side Supabase client. It only ever holds the publishable (anon) key,
 * so every read and write goes through the RLS policies in the database.
 * Server-side work (service role) must not live in this app.
 */
/**
 * فشل الاستعلام لازم يوصل `app_errors`، مش يفضل في الكونسول.
 *
 * اللي حصل النهاردة: `57014 statement_timeout` كان بيحصل عند عميل، ومحدش
 * عندنا شافه — لا في `app_errors` ولا في أي تقرير. الـQA هو اللي لقاه.
 * الحل هنا: أي رد من السيرفر بـ5xx أو فيه كود خطأ زي `57014` أو كلمة timeout
 * بيتبعت تلقائيًا لنفس مسار التقارير اللي الشاشات بتستخدمه.
 *
 * الحمايات: (١) علامة `reporting` بتمنع أي تكرار لا نهائي لو الكتابة نفسها
 * فشلت، (٢) الرد بيتقرا من `clone()` فالطللب الأصلي ما بيتأثرش، (٣) أي فشل
 * في الإبلاغ نفسه بيتبلع بهدوء — التقارير ما تعطّلش التطبيق أبدًا.
 */
let reporting = false;

async function reportHttpFailure(status: number, body: string): Promise<void> {
  if (reporting) return;
  const code = /"code"\s*:\s*"([A-Za-z0-9_]+)"/.exec(body)?.[1] ?? '';
  const timedOut = code === '57014' || /timeout|timed out/i.test(body);
  if (!(status >= 500 || timedOut)) return;
  reporting = true;
  try {
    const mod = await import('./errorReport');
    mod.reportHandled(`http ${status}${code ? ` ${code}` : ''}`, new Error(`HTTP ${status} ${code || 'error'}: ${body.slice(0, 300)}`));
  } catch {
    // الإبلاغ نفسه فشل: مفيش حاجة تانية نعملها من غير ما نعمل لوب.
  } finally {
    reporting = false;
  }
}

const baseFetch = typeof fetch === 'function' ? fetch.bind(globalThis) : null;

async function reportingFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (!baseFetch) throw new Error('NO_FETCH');
  const response = await baseFetch(input, init);
  if (response.status >= 400) {
    void response
      .clone()
      .text()
      .then((body) => reportHttpFailure(response.status, body))
      .catch(() => undefined);
  }
  return response;
}

export const supabase = createClient(env.supabaseUrl, env.supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
  global: baseFetch ? { fetch: reportingFetch } : undefined,
});

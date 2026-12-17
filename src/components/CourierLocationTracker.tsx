import { useEffect, useState } from 'react';

import { Btn, Note } from './ui';
import { sendCourierFixNow, sinceLabel, startCourierTracking, type TrackingState } from '../lib/location';
import { startBackgroundTracking, stopBackgroundTracking } from '../lib/backgroundLocation';
import { backgroundState, readConfirmed, type BackgroundState, type Confirmed } from '../lib/keepAlive';

/**
 * متابعة موقع المندوب في مكوّن لوحده.
 * السبب: كل الهوكس هنا، فالشاشة اللي بيعرضها مفيش فيها هوك بعد return بدري.
 * (الخطأ اللي حصل مرة: هوك اتحط تحت شرط، وReact رماها برقم 310.)
 */
export function CourierLocationTracker({ online }: { online: boolean }) {
  const [lastSent, setLastSent] = useState<Date | null>(null);
  // حالة إذن الموقع: لو مرفوض أو مقفول، المندوب بيشوف السبب وزرار يسمح تاني.
  const [tracking, setTracking] = useState<TrackingState | null>(null);
  const [asking, setAsking] = useState(false);
  const [again, setAgain] = useState(0);
  const [background, setBackground] = useState<'running' | 'no-permission' | 'unavailable' | null>(null);
  const [permission, setPermission] = useState<BackgroundState>('undetermined');
  const [confirmed, setConfirmed] = useState<Confirmed>({ battery: false, autostart: false, at: null });

  useEffect(() => {
    if (!online) {
      setLastSent(null);
      setBackground(null);
      stopBackgroundTracking();
      return;
    }
    // قدامك: كل ٣٠ ثانية. وفي الخلفية: كل دقيقة أو ١٠٠ متر بخدمة ظاهرة.
    startBackgroundTracking().then(setBackground);
    backgroundState().then(setPermission);
    readConfirmed().then(setConfirmed);
    return startCourierTracking(
      (at) => setLastSent(at),
      (state) => setTracking(state),
    );
  }, [online, again]);

  const allow = async () => {
    setAsking(true);
    try {
      const state = await sendCourierFixNow();
      setTracking(state);
      if (state === 'granted') {
        setLastSent(new Date());
        setAgain((n) => n + 1);
      }
    } finally {
      setAsking(false);
    }
  };

  if (!online) return null;

  // اللي ناقص بالاسم، مش «مفيش إذن» وخلاص: الإذن الدايم، البطارية، التشغيل التلقائي.
  const missing: string[] = [];
  if (permission !== 'granted') missing.push('الموقع دايمًا');
  if (!confirmed.battery) missing.push('البطارية بدون قيود');
  if (!confirmed.autostart) missing.push('التشغيل التلقائي');

  // الإذن مرفوض أو مقفول: مفيش سكوت. سبب بالمصري وزرار يفتح طلب الإذن تاني.
  if (!lastSent && (tracking === 'denied' || tracking === 'blocked' || tracking === 'failed')) {
    return (
      <>
        <Note tone="warn">
          {tracking === 'blocked'
            ? 'الموقع مقفول من إعدادات المتصفح أو الجهاز. افتحه للتطبيق وبعدين دوس «جرّب تاني» — من غير الموقع المحل والعميل مش هيشوفوك على الخريطة.'
            : tracking === 'failed'
              ? 'المتصفح رفض يقرا موقعك دلوقتي. دوس «جرّب تاني»، ولو كرر، اتأكد إن الموقع مسموح للتطبيق من إعدادات الجهاز.'
              : 'محتاجين إذن الموقع عشان المحل والعميل يشوفوك، والسلات تترتب بالمسافة.'}
        </Note>
        <Btn label={asking ? 'بنجرّب…' : 'اسمح بالموقع / جرّب تاني'} kind="secondary" onPress={allow} />
      </>
    );
  }

  return (
    <Note tone={lastSent ? 'ok' : 'warn'}>
      {lastSent
        ? `موقعك بيتحدّث وانت شغال · آخر تحديث ${sinceLabel(lastSent.toISOString())}${
            background === 'running' ? ' · وبيتبعت كمان والتطبيق في الخلفية' : ''
          }`
        : 'موقعك لسه ما اتسجّلش. اسمح بالموقع عشان المحل والعميل يشوفوك على الخريطة — السلات بتظهر سواء الموقع اتسجل أو لأ، الموقع بيرتبها بالمسافة بس.'}
      {missing.length > 0 ? ` · ناقص: ${missing.join(' · ')}` : ' · الإعدادات كاملة'}
    </Note>
  );
}

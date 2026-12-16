import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';

import { Btn, Card, Field, H1, H2, Loading, Note, P, Screen } from '../../src/components/ui';
import { DocumentList, VehiclePicker } from '../../src/components/Onboarding';
import { useAuth } from '../../src/lib/auth';
import { ltrText } from '../../src/lib/format';
import { reported } from '../../src/lib/errorReport';
import {
  docLabel as sharedDocLabel,
  myReviewState,
  saveCourierIdentity,
  VEHICLES,
  type ReviewState,
} from '../../src/lib/review';
import {
  myCourierApplication,
  startCourierApplication,
  submitCourierApplication,
  type MyCourierApplication,
} from '../../src/lib/courierApply';

/**
 * مسودة الطلب محليًا. قبل «احفظ وكممّل» مفيش أي صف في الداتابيز، فقبل كده كان
 * reload على شبكة ضعيفة بيضيّع الاسم والبطاقة وأرقام الرخص كلهم. المحل عنده
 * نفس الحفظ ده في start.tsx؛ المندوب كان لسه من غير حماية، وهو اللي بيكتب
 * بيانات أكتر من المحل (سبع خانات).
 */
const APPLY_DRAFT_KEY = 'zewoo.courier.apply.draft';

type ApplyDraft = {
  vehicle?: string;
  area?: string;
  firstName?: string;
  lastName?: string;
  nationalId?: string;
  drivingNo?: string;
  drivingExp?: string;
  motoNo?: string;
  motoExp?: string;
};

/** اللي جاي من السيرفر بيكسب لو مش فاضي، والمسودة بتكمّل الفراغ بس. */
function pickText(server: string | null | undefined, fallback: string | undefined): string {
  const fromServer = (server ?? '').trim();
  return fromServer || (fallback ?? '').trim();
}

async function readDraft(): Promise<ApplyDraft> {
  try {
    const raw = await AsyncStorage.getItem(APPLY_DRAFT_KEY);
    return raw ? (JSON.parse(raw) as ApplyDraft) : {};
  } catch {
    return {};
  }
}

async function clearDraft(): Promise<void> {
  try {
    await AsyncStorage.removeItem(APPLY_DRAFT_KEY);
  } catch {
    undefined;
  }
}
/**
 * عميل عايز يشتغل مندوب. نفس الحساب، مفيش تسجيل تاني: الطلب بيبعت للإدارة،
 * ولو اتقبل الحساب بيبقى مندوب وواجهة العميل وأوردراته بتفضل معاه.
 */
export default function JoinCourierScreen() {
  const { profile } = useAuth();
  const [app, setApp] = useState<MyCourierApplication | null>(null);
  const [review, setReview] = useState<ReviewState | null>(null);
  const [vehicle, setVehicle] = useState('bicycle');
  const [area, setArea] = useState('');
  // البيانات المكتوبة: الاسم بحتّين ورقم البطاقة والرخص. الجدول محجوب عن أي حد
  // غير المندوب نفسه والأوبس، فالبيانات دي مش بتظهر لحد تاني.
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [drivingNo, setDrivingNo] = useState('');
  const [drivingExp, setDrivingExp] = useState('');
  const [motoNo, setMotoNo] = useState('');
  const [motoExp, setMotoExp] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const next = await myCourierApplication();
      setApp(next);
      const draft = await readDraft();
      setVehicle((prev) => next.vehicle_type || prev || draft.vehicle || 'bicycle');
      setArea(pickText(next.area, draft.area));
      const id = (next.identity ?? {}) as Record<string, string | null>;
      setFirstName(pickText(id.first_name, draft.firstName));
      setLastName(pickText(id.last_name, draft.lastName));
      setNationalId(pickText(id.national_id_number, draft.nationalId));
      setDrivingNo(pickText(id.driving_licence_number, draft.drivingNo));
      setDrivingExp(pickText(id.driving_licence_expiry, draft.drivingExp).slice(0, 10));
      setMotoNo(pickText(id.motorcycle_licence_number, draft.motoNo));
      setMotoExp(pickText(id.motorcycle_licence_expiry, draft.motoExp).slice(0, 10));
      setReview(await myReviewState());
    } catch (caught) {
      setError(reported('courier application load', caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // بنحفظ الخانات محليًا كل ما حقل يتغير، مش بعد «احفظ» بس: اللي بيكتب اسمه
  // ورقم بطاقته على شبكة ضعيفة مش المفروض يبدأ من الأول لو الصفحة عملت reload.
  useEffect(() => {
    if (loading) return;
    const typed = [area, firstName, lastName, nationalId, drivingNo, drivingExp, motoNo, motoExp].some(
      (value) => value.trim() !== '',
    );
    if (!typed) return;
    const draft: ApplyDraft = {
      vehicle,
      area,
      firstName,
      lastName,
      nationalId,
      drivingNo,
      drivingExp,
      motoNo,
      motoExp,
    };
    AsyncStorage.setItem(APPLY_DRAFT_KEY, JSON.stringify(draft)).catch(() => undefined);
  }, [loading, vehicle, area, firstName, lastName, nationalId, drivingNo, drivingExp, motoNo, motoExp]);

  if (loading) return <Loading />;

  const status = app?.status ?? 'none';
  const vehicleLabel =
    VEHICLES.find((v) => v.id === (app?.vehicle_type ?? vehicle))?.ar ?? app?.vehicle_type ?? vehicle;

  function docLabel(kind: string): string {
    return sharedDocLabel(kind, true);
  }

  const dateOk = (value: string) => value.trim() === '' || /^\d{4}-\d{2}-\d{2}$/.test(value.trim());

  async function save() {
    setBusy(true);
    setError(null);
    try {
      // الترتيب مهم: الطلب الأول عشان صف المندوب يبقى موجود، وبعدها بياناته.
      await startCourierApplication(vehicle, area);
      if (!firstName.trim() || !lastName.trim()) {
        setError('اكتب اسمك الأول واسمك الأخير. ده اللي بيتقال للعميل على الباب.');
        await load();
        return;
      }
      if (nationalId.trim() && !/^[0-9]{14}$/.test(nationalId.trim())) {
        setError('رقم البطاقة ١٤ رقم.');
        await load();
        return;
      }
      if (!dateOk(drivingExp) || !dateOk(motoExp)) {
        setError('تاريخ انتهاء الرخصة بالشكل ده: 2028-05-01');
        await load();
        return;
      }
      await saveCourierIdentity({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        national_id_number: nationalId.trim() || null,
        driving_licence_number: drivingNo.trim() || null,
        driving_licence_expiry: drivingExp.trim() || null,
        motorcycle_licence_number: motoNo.trim() || null,
        motorcycle_licence_expiry: motoExp.trim() || null,
      });
      // اتحفظ على السيرفر خلاص، فالمسودة المحلية مالهاش لزمة. لو الحفظ فشل
      // بنسيبها زي ما هي، عشان اللي كتبه ما يضيعش.
      await clearDraft();
      await load();
    } catch (caught) {
      setError(reported('courier application save', caught));
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const result = await submitCourierApplication();
      if (!result.ok) {
        if (result.reason === 'MISSING_DOCUMENTS') {
          setError(`ناقص مستندات: ${(result.missing ?? []).map(docLabel).join(' · ')}`);
        } else if (result.reason === 'NUMBER_NOT_CONFIRMED') {
          setError('لازم تأكد رقمك الأول من صفحة حسابك، وبعدها ابعت الطلب.');
        } else {
          setError('الطلب مش كامل، كممّل اللي ناقص وجرب تاني.');
        }
        await load();
        return;
      }
      await load();
    } catch (caught) {
      setError(reported('courier application submit', caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Btn label="رجوع" kind="ghost" small onPress={() => router.back()} />
      <H1>اشتغل معانا مندوب</H1>
      <P muted>
        نفس حسابك، مفيش تسجيل جديد. لو اتقبلت، بتفضل عميل وعندك واجهة مندوب كمان، وتقدر تتنقل بينهم من هنا.
      </P>
      {error ? <Note tone="danger">{error}</Note> : null}

      {app?.is_courier ? (
        <Card>
          <H2>انت مندوب معانا</H2>
          <P muted>حسابك فيه الواجهتين: العميل زي ما هو، والمندوب جاهز يستلم أوردرات.</P>
          <Btn label="روح لواجهة المندوب" onPress={() => router.replace('/courier' as any)} />
          <Btn label="روح لواجهة العميل" kind="ghost" onPress={() => router.replace('/customer' as any)} />
        </Card>
      ) : null}

      {status === 'pending' ? (
        <Card>
          <H2>طلبك في المراجعة</H2>
          <P muted>
            الوسيلة: {vehicleLabel}
            {app?.area ? ` · المنطقة: ${app.area}` : ''}
          </P>
          <P muted>هنبلغك أول ما الإدارة تراجعه. مستنداتك محفوظة ومش محتاج تبعتها تاني.</P>
        </Card>
      ) : null}

      {status === 'rejected' ? (
        <Note tone="danger">
          طلبك اترفض{app?.note ? `: ${app.note}` : '.'} تقدر تعدّل بياناتك وتبعته تاني.
        </Note>
      ) : null}

      {!app?.is_courier && status !== 'pending' ? (
        <Card>
          <H2>بيانات الطلب</H2>
          <VehiclePicker value={vehicle} onChange={setVehicle} />
          <Field
            label="المنطقة اللي هتشتغل فيها"
            value={area}
            onChangeText={setArea}
            placeholder="سرياقوس، الخانكة..."
          />
          <Field label="الاسم الأول" value={firstName} onChangeText={setFirstName} placeholder="أحمد" />
          <Field label="الاسم الأخير" value={lastName} onChangeText={setLastName} placeholder="سيد" />
          <Field
            label="رقم البطاقة"
            value={nationalId}
            onChangeText={setNationalId}
            placeholder="14 رقم"
            keyboardType="number-pad"
          />
          <Field
            label="رقم رخصة القيادة"
            value={drivingNo}
            onChangeText={setDrivingNo}
            placeholder="زي ما هو مكتوب في الرخصة"
          />
          <Field
            label="رخصة القيادة تنتهي في"
            value={drivingExp}
            onChangeText={setDrivingExp}
            placeholder="2028-05-01"
          />
          <Field
            label="رقم رخصة الموتوسيكل"
            value={motoNo}
            onChangeText={setMotoNo}
            placeholder="زي ما هو مكتوب في الرخصة"
          />
          <Field
            label="رخصة الموتوسيكل تنتهي في"
            value={motoExp}
            onChangeText={setMotoExp}
            placeholder="2027-09-15"
          />
          <P muted>الرقم: {ltrText(profile?.phone ?? '—')}</P>
          {profile?.number_confirmed === false ? (
            <Note tone="warn">رقمك لسه مش متأكد. أكده من صفحة حسابك الأول عشان الطلب يتبعت.</Note>
          ) : null}
          <Btn label={status === 'draft' ? 'احفظ التعديل' : 'احفظ وكممّل'} busy={busy} onPress={save} />
        </Card>
      ) : null}

      {/* المستندات بتفضل ظاهرة للطلب المرفوض كمان: السيرفر بيقبل إعادة الإرسال
          من «مرفوض»، بس الكارت ده كان بيختفي مع الرفض، فاللي مستند واحد منه
          اترفض ما كانش عنده أي مكان يرفعه تاني ولا يعرف إنه ناقصه حاجة. */}
      {!app?.is_courier && (status === 'draft' || status === 'rejected') ? (
        <Card>
          <H2>مستنداتك</H2>
          <P muted>
            العجلة: صورة شخصية والبطاقة. الموتوسيكل: وكمان رخصة القيادة ورخصة الموتوسيكل.
          </P>
          <DocumentList role="courier" vehicle={app?.vehicle_type ?? vehicle} state={review} onChanged={load} />
          <Btn label="ابعت الطلب للمراجعة" busy={busy} onPress={send} />
        </Card>
      ) : null}
    </Screen>
  );
}

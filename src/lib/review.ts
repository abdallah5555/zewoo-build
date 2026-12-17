import { supabase } from './supabase';
import { shared } from './memo';

export type ReviewDoc = { kind: string; status: string; path?: string | null; note?: string | null };

/** One thing the review looks at, on its own: a document, with its own verdict. */
export type ReviewItem = {
  kind: string;
  status: 'missing' | 'pending' | 'approved' | 'rejected';
  note: string | null;
  declined: boolean;
};

export type ReviewState = {
  role: string;
  status: 'pending' | 'approved' | 'rejected' | 'none';
  note: string | null;
  number_confirmed: boolean;
  documents: ReviewDoc[];
  items: ReviewItem[];
  needs_documents: boolean;
  details_done: boolean;
  submitted: boolean;
  missing_documents: string[];
  vehicle_model?: string | null;
  can_work: boolean;
  /** مطبخ البيت: مهلة الشهادة الصحية. بتيجي من role_can_work ومن my_review_state. */
  health?: HealthState | null;
};

export type HealthState = {
  required: boolean;
  has_certificate: boolean;
  refused?: boolean;
  certificate_note?: string | null;
  certificate_status?: string | null;
  grace_ends_on?: string | null;
  days_left?: number | null;
  expired?: boolean;
  warning?: boolean;
  accepts_orders?: boolean;
};

export const VEHICLES = [
  { id: 'bicycle', ar: 'عجلة', en: 'Bicycle' },
  { id: 'motorcycle', ar: 'موتوسيكل', en: 'Motorcycle' },
] as const;

export const SHOP_CATEGORIES = [
  { id: 'restaurant', ar: 'مطعم', en: 'Restaurant' },
  { id: 'grocery', ar: 'بقالة', en: 'Grocery' },
  { id: 'pharmacy', ar: 'صيدلية', en: 'Pharmacy' },
  { id: 'bakery', ar: 'فرن', en: 'Bakery' },
  { id: 'butcher', ar: 'جزار', en: 'Butcher' },
  { id: 'vegetables', ar: 'خضار وفاكهة', en: 'Fruit and vegetables' },
  { id: 'sweets', ar: 'حلويات', en: 'Sweets' },
  { id: 'drinks', ar: 'مشروبات', en: 'Drinks' },
  { id: 'home_food', ar: 'أكل بيتي', en: 'Home food' },
  { id: 'other', ar: 'حاجة تانية', en: 'Something else' },
] as const;

export type DocRow = { kind: string; ar: string; en: string; licence?: boolean; hint?: string };

/**
 * كل صورة ليها مكانها، والمكان ده بيقول عايز إيه. المندوب بيسجّل في الشارع على
 * تليفونه، فالسطر اللي بيقول «صوّر وش البطاقة لوحده في الصورة» أنفع من اسم
 * المستند لوحده. ونفس الترتيب بيظهر للمراجع في شاشة المراجعة.
 */
export type DocGroup = { title: string; note?: string; docs: DocRow[] };

const ID_FRONT: DocRow = {
  kind: 'national_id_front',
  ar: 'البطاقة (الوش)',
  en: 'National ID, front',
  hint: 'صوّر وش البطاقة لوحده، وكل البيانات باينة.',
};
const ID_BACK: DocRow = {
  kind: 'national_id_back',
  ar: 'البطاقة (الضهر)',
  en: 'National ID, back',
  hint: 'صوّر ضهر البطاقة لوحده.',
};
const DRIVING_FRONT: DocRow = {
  kind: 'driving_licence_front',
  ar: 'رخصة القيادة (الوش)',
  en: 'Driving licence, front',
  licence: true,
  hint: 'صوّر وش رخصة القيادة، والاسم والصورة باينين.',
};
const DRIVING_BACK: DocRow = {
  kind: 'driving_licence_back',
  ar: 'رخصة القيادة (الضهر)',
  en: 'Driving licence, back',
  licence: true,
  hint: 'صوّر ضهر رخصة القيادة.',
};
const MOTO_FRONT: DocRow = {
  kind: 'motorcycle_licence_front',
  ar: 'رخصة الموتوسيكل (الوش)',
  en: 'Motorcycle licence, front',
  licence: true,
  hint: 'صوّر وش رخصة الموتوسيكل.',
};
const MOTO_BACK: DocRow = {
  kind: 'motorcycle_licence_back',
  ar: 'رخصة الموتوسيكل (الضهر)',
  en: 'Motorcycle licence, back',
  licence: true,
  hint: 'صوّر ضهر رخصة الموتوسيكل.',
};
const BIKE_PLATE: DocRow = {
  kind: 'bike_plate',
  ar: 'لوحة الموتوسيكل',
  en: 'Motorcycle plate',
  hint: 'صوّر اللوحة وهي متثبتة، والأرقام والحروف باينة.',
};
const BIKE_FRONT: DocRow = { kind: 'bike_front', ar: 'الموتوسيكل من قدام', en: 'Motorcycle, front', hint: 'قف قدام الموتوسيكل وصوّره كله.' };
const BIKE_BACK: DocRow = { kind: 'bike_back', ar: 'الموتوسيكل من ورا', en: 'Motorcycle, back', hint: 'قف ورا الموتوسيكل وصوّره كله.' };
const BIKE_RIGHT: DocRow = { kind: 'bike_right', ar: 'الموتوسيكل من اليمين', en: 'Motorcycle, right', hint: 'قف على يمين الموتوسيكل وصوّره كله.' };
const BIKE_LEFT: DocRow = { kind: 'bike_left', ar: 'الموتوسيكل من الشمال', en: 'Motorcycle, left', hint: 'قف على شمال الموتوسيكل وصوّره كله.' };
const PHOTO: DocRow = {
  kind: 'personal_photo',
  ar: 'صورة شخصية',
  en: 'Personal photo',
  hint: 'صورة لوشك، من غير كاب ولا نظارة.',
};

/** الأقسام بترتيبها: هوية، رخص، موتوسيكل، صورة شخصية. */
export function courierDocGroups(vehicle: string): DocGroup[] {
  const identity: DocGroup = { title: 'البطاقة', docs: [ID_FRONT, ID_BACK] };
  const person: DocGroup = { title: 'الصورة الشخصية', docs: [PHOTO] };
  if (vehicle !== 'motorcycle') {
    // العجلة مالهاش رخصة ولا صور موتوسيكل: مانقولهوش إنه ناقصه حاجة مش بتاعته.
    return [identity, person];
  }
  return [
    identity,
    { title: 'الرخص', note: 'الوش والضهر لكل رخصة، كل واحدة في صورة.', docs: [DRIVING_FRONT, DRIVING_BACK, MOTO_FRONT, MOTO_BACK] },
    { title: 'الموتوسيكل', note: 'صورة اللوحة، وبعدها أربع صور للموتوسيكل نفسه من كل ناحية.', docs: [BIKE_PLATE, BIKE_FRONT, BIKE_BACK, BIKE_RIGHT, BIKE_LEFT] },
    person,
  ];
}

/** نفس القايمة مسطّحة، للشاشات اللي بتعدّ أو بتدوّر بالصنف. */
export function courierDocs(vehicle: string): DocRow[] {
  return courierDocGroups(vehicle).flatMap((group) => group.docs);
}

export const SHOP_DOCS: DocRow[] = [
  { kind: 'owner_id', ar: 'بطاقة صاحب المحل', en: 'Owner ID', hint: 'صوّر وش البطاقة.' },
];

/**
 * صور المحل الاختيارية: بتتعرض وتترفع، ومش بتعدّ في الناقص ولا في البوابات.
 * واجهة المحل بقت اختيارية بقراره، وصورة وش صاحب المحل اتشالت من تسجيل
 * المحلات خالص — ناس كتير بتتضايق منها، خصوصاً الستات.
 */
/**
 * الشهادة الصحية — مطبخ البيت بس. مش في قايمة المطلوب بتاعة السيرفر عشان
 * المهلة (شهرين من الموافقة) هي اللي بتحكم، مش وجود الصورة.
 */
export const HEALTH_DOC: DocRow = {
  kind: 'health_certificate',
  ar: 'الشهادة الصحية',
  en: 'Health certificate',
  hint: 'صوّر الشهادة الصحية سارية، والاسم والتاريخ باينين.',
};

export const SHOP_OPTIONAL_DOCS: DocRow[] = [
  { kind: 'shopfront', ar: 'واجهة المحل (اختياري)', en: 'Shopfront (optional)', hint: 'لو حبيت، صوّر واجهة المحل من الشارع واللافتة باينة. مش شرط للقبول.' },
];

/**
 * الاسم بالعربي لمستند بأي صنف، ومنها الأصناف القديمة (صورة واحدة للرخصة).
 * كان في كل شاشة قاموس لوحدها، فلما زادت الأصناف طلعت أسماء زي
 * «motorcycle_licence» على شاشة المندوب وعلى سطر «ناقص».
 */
const LEGACY_DOCS: DocRow[] = [
  { kind: 'motorcycle_licence', ar: 'رخصة الموتوسيكل (صورة واحدة)', en: 'Motorcycle licence (one photo)' },
  { kind: 'driving_licence', ar: 'رخصة القيادة (صورة واحدة)', en: 'Driving licence (one photo)' },
  // البوابة لسه بتطلب رخصة المحل لحد ما 0171 تنزل، والصف ده كان بيطلع
  // بالحروف اللاتيني على كارت المحل.
  { kind: 'shop_permit', ar: 'رخصة المحل', en: 'Shop permit' },
];

/** صف كامل (اسم + تنبيه) لأي صنف، عشان الشاشة تعرضه من غير قاموس تاني. */
export function docRow(kind: string, ar: boolean): DocRow {
  const all = [...courierDocs('motorcycle'), ...SHOP_DOCS, ...SHOP_OPTIONAL_DOCS, HEALTH_DOC, ...LEGACY_DOCS];
  const row = all.find((doc) => doc.kind === kind);
  if (!row) return { kind, ar: kind, en: kind };
  return ar ? row : { ...row, ar: row.en };
}

export function docLabel(kind: string, ar: boolean): string {
  const all = [...courierDocs('motorcycle'), ...SHOP_DOCS, ...SHOP_OPTIONAL_DOCS, HEALTH_DOC, ...LEGACY_DOCS];
  const row = all.find((doc) => doc.kind === kind);
  if (!row) return kind;
  return ar ? row.ar : row.en;
}

/** A document the person says they do not have. Kept on record, not a blank. */
export const DECLINED = 'declined';

export async function declineDocument(kind: string): Promise<void> {
  const { error } = await supabase.rpc('save_my_document', { p_kind: kind, p_path: DECLINED });
  if (error) throw error;
}

export async function setVehicleModel(model: string): Promise<void> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  const userId = userData.user?.id;
  if (!userId) throw new Error('NOT_SIGNED_IN');
  const { error } = await supabase
    .from('couriers')
    .update({ vehicle_model: model.trim() || null })
    .eq('profile_id', userId);
  if (error) throw error;
}

/**
 * رقم اللوحة بيتكتب بإيد المندوب، فبيتظبط قبل الحفظ: أرقام عربية بتتحول
 * لأرقام إنجليزي، والمسافات الزايدة بتتشال. مش بنرفض شكل، لأن لوحات مصر
 * بتختلف، وأي pattern صارم هيرفض لوحة حقيقية.
 */
export function cleanPlate(raw: string): string {
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  const latin = '0123456789';
  let out = '';
  for (const ch of raw.trim()) {
    const index = arabic.indexOf(ch);
    out += index >= 0 ? latin[index] : ch;
  }
  return out.replace(/\s+/g, ' ').toUpperCase().trim().slice(0, 20);
}

/** اللوحة المصرية عادة ٣ حروف و٣ أو ٤ أرقام. ده تنبيه، مش رفض. */
export function plateLooksOdd(value: string): boolean {
  const cleaned = cleanPlate(value);
  return cleaned.length > 0 && (cleaned.length < 4 || cleaned.length > 12);
}

export type MyCourierDetails = {
  vehicle_type: string | null;
  vehicle_model: string | null;
  plate_number: string | null;
  /** العمود موجود على السيرفر ولا لسه؟ بنقرا العمود نفسه قبل ما نعرض الحقل،
   *  عشان ما نعرضش خانة المندوب بيكتب فيها رقم ومبيتحفظش. */
  plate_supported: boolean;
};

export async function myCourierDetails(): Promise<MyCourierDetails> {
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  const empty: MyCourierDetails = { vehicle_type: null, vehicle_model: null, plate_number: null, plate_supported: false };
  if (!userId) return empty;
  const withPlate = await supabase
    .from('couriers')
    .select('vehicle_type, vehicle_model, plate_number')
    .eq('profile_id', userId)
    .maybeSingle();
  if (!withPlate.error) {
    const row = (withPlate.data ?? {}) as Record<string, unknown>;
    return {
      vehicle_type: (row.vehicle_type as string) ?? null,
      vehicle_model: (row.vehicle_model as string) ?? null,
      plate_number: (row.plate_number as string) ?? null,
      plate_supported: true,
    };
  }
  const plain = await supabase
    .from('couriers')
    .select('vehicle_type, vehicle_model')
    .eq('profile_id', userId)
    .maybeSingle();
  const row = (plain.data ?? {}) as Record<string, unknown>;
  return {
    vehicle_type: (row.vehicle_type as string) ?? null,
    vehicle_model: (row.vehicle_model as string) ?? null,
    plate_number: null,
    plate_supported: false,
  };
}

export function myReviewState(): Promise<ReviewState> {
  return shared('review', myReviewStateNow);
}

async function myReviewStateNow(): Promise<ReviewState> {
  const { data, error } = await supabase.rpc('my_review_state');
  if (error) throw error;
  // الـRPC بترجع null لحساب لسه مالوش صف مراجعة، و«state.documents» على null
  // بتقع بـTypeError وتخلي شاشة المندوب تفضل على «بنجهّز الشاشة…». الحالة
  // الفاضية هي حالة عادية مش خطأ.
  const state = (data ?? {}) as ReviewState & { documents?: { kind: string; status: string; path?: string | null }[] };
  return {
    ...state,
    documents: (state.documents ?? []).map((doc) => ({
      kind: doc.kind,
      status: doc.path === DECLINED ? DECLINED : doc.status,
    })),
    items: state.items ?? [],
  } as ReviewState;
}

/** Uploads one document into the private bucket and records it against the profile. */
export async function uploadDocument(
  kind: string,
  uri: string,
  mimeType?: string | null,
  file?: Blob | null,
): Promise<void> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  const userId = userData.user?.id;
  if (!userId) throw new Error('NOT_SIGNED_IN');

  // على الويب بناخد الملف نفسه من الـpicker. قبل كده كنا بنقرا blob: URL
  // وبعد ما بيتلغي الملف بيضيع (ERR_FILE_NOT_FOUND و«Failed to fetch»).
  let blob: Blob;
  if (file) {
    blob = file;
  } else {
    const response = await fetch(uri);
    if (!response.ok && response.status !== 0) throw new Error('UPLOAD_READ_FAILED');
    blob = await response.blob();
    if (blob.size === 0) throw new Error('UPLOAD_READ_FAILED');
  }
  const type = mimeType ?? blob.type ?? 'image/jpeg';
  const ext = type.includes('pdf') ? 'pdf' : type.includes('png') ? 'png' : 'jpg';
  const path = `${userId}/${kind}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from('documents')
    .upload(path, blob, { upsert: true, contentType: type });
  if (uploadError) {
    // أي فشل رفع لازم يطلع للمستخدم بجملة عربية على نفس الخانة، مش صامت.
    // الحجم أكبر من حد الباكت (١٠ ميجا) له رسالته، والباقي «جرّب تاني».
    const detail = String(uploadError.message ?? '');
    if (/exceeded the maximum allowed size|too large|payload|413/i.test(detail)) {
      throw new Error('UPLOAD_TOO_LARGE');
    }
    throw new Error(`UPLOAD_FAILED ${detail}`.trim());
  }

  // قبل ما نكتب الصف: نتأكد إن الملف موجود فعلًا في التخزين. صف مستند من غير
  // ملف بيطمّن المندوب ويخلّي المراجع يكتشف إن مفيش حاجة — ده أسوأ من رسالة
  // فشل. بنفشل بس لما نعرف يقينًا إن الملف مش موجود: لو التخزين رفض القراءة
  // نفسها، بنكمّل زي الأول.
  const { data: listed, error: listError } = await supabase.storage
    .from('documents')
    .list(userId, { limit: 100, search: `${kind}.` });
  if (!listError && Array.isArray(listed)) {
    const name = `${kind}.${ext}`;
    if (!listed.some((row) => row.name === name)) {
      throw new Error('UPLOAD_FAILED الملف مش في التخزين بعد الرفع');
    }
  }

  const { error } = await supabase.rpc('save_my_document', { p_kind: kind, p_path: path });
  if (error) throw error;
}

/** الحفظ الوحيد المتاح للمندوب على صفه. الكتابة المباشرة على couriers محجوبة
 *  بالRLS — PostgREST بيرجّع 204 وهو مالمسش صف، فالتطبيق كان بيقول تم ومفيش
 *  حاجة اتكتبت. الدالة دي بتكتب العمودين وdetails_at، وبترمي لو مالمستش صف. */
export async function saveCourierDetails(
  vehicleType: string,
  vehicleModel?: string | null,
  plateNumber?: string | null,
  plateSupported?: boolean,
): Promise<void> {
  const args: Record<string, unknown> = {
    p_vehicle_type: vehicleType,
    p_vehicle_model: vehicleModel ?? null,
  };
  if (plateSupported) args.p_plate_number = cleanPlate(plateNumber ?? '') || null;
  const { error } = await supabase.rpc('courier_save_my_details', args);
  if (!error) return;
  // العمود لسه مجاش: منرميش الرقم ولا نكسر الحفظ، بنحفظ الوسيلة والموديل زي الأول.
  if (plateSupported && /p_plate_number|plate_number/i.test(error.message ?? '')) {
    const retry = await supabase.rpc('courier_save_my_details', {
      p_vehicle_type: vehicleType,
      p_vehicle_model: vehicleModel ?? null,
    });
    if (retry.error) throw retry.error;
    return;
  }
  throw error;
}

/** بيانات المندوب المكتوبة: الاسم بحتّين، رقم البطاقة، وأرقام الرخص وتواريخها.
 *  الجدول محجوب عن أي حد غير صاحبه والأوبس، والكتابة من الدالة دي بس. */
export type CourierIdentity = {
  first_name?: string | null;
  last_name?: string | null;
  national_id_number?: string | null;
  driving_licence_number?: string | null;
  driving_licence_expiry?: string | null;
  motorcycle_licence_number?: string | null;
  motorcycle_licence_expiry?: string | null;
};

export async function saveCourierIdentity(identity: CourierIdentity): Promise<void> {
  const { error } = await supabase.rpc('courier_save_my_identity', { p: identity });
  if (error) throw error;
}

export async function setVehicleType(vehicle: string): Promise<void> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  const userId = userData.user?.id;
  if (!userId) throw new Error('NOT_SIGNED_IN');
  const { error } = await supabase.from('couriers').update({ vehicle_type: vehicle }).eq('profile_id', userId);
  if (error) throw error;
}

export async function setShopCategory(shopId: string, category: string): Promise<void> {
  const { error } = await supabase.from('shops').update({ category }).eq('id', shopId);
  if (error) throw error;
}

export async function requestPasswordReset(phone: string): Promise<void> {
  const { error } = await supabase.rpc('request_password_reset', { p_phone: phone });
  // The refusal ("that number is not registered", "you already asked today") has
  // to reach the screen as a sentence, not as a generic failure.
  if (error) throw new Error(error.message);
}

export type ApproveBlockers = { missingDocs: string[]; needsNumber: boolean; declinedDocs: string[]; needsCategory?: boolean };

/** What still stands between this account and approval. Declined licences count as missing. */
export function approveBlockers(
  required: DocRow[],
  documents: { kind: string; status: string }[],
  numberConfirmed: boolean,
  /** فئة المحل: محل من غير فئة بيطلع كارت ناقص في وش صاحبه. */
  category?: string | null,
): ApproveBlockers {
  const byKind = new Map(documents.map((d) => [d.kind, d.status]));
  const missingDocs: string[] = [];
  const declinedDocs: string[] = [];
  for (const doc of required) {
    const status = byKind.get(doc.kind);
    if (status === 'declined') declinedDocs.push(doc.kind);
    else if (status !== 'pending' && status !== 'approved') missingDocs.push(doc.kind);
  }
  return {
    missingDocs,
    declinedDocs,
    needsNumber: !numberConfirmed,
    needsCategory: category === undefined ? false : !String(category ?? '').trim(),
  };
}

/** Step 2 of sign-up is done: the details that step collects are saved. */
export async function markMyDetailsDone(role: 'shop' | 'courier', shopId?: string): Promise<void> {
  const now = new Date().toISOString();
  if (role === 'shop') {
    if (!shopId) throw new Error('NO_SHOP');
    const { error } = await supabase.from('shops').update({ details_at: now }).eq('id', shopId);
    if (error) throw error;
    return;
  }
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  const userId = userData.user?.id;
  if (!userId) throw new Error('NOT_SIGNED_IN');
  const { error } = await supabase.from('couriers').update({ details_at: now }).eq('profile_id', userId);
  if (error) throw error;
}

/** The only way into the review queue: the last step of sign-up. */
export async function submitApplication(): Promise<{ ok: boolean; reason?: string; missing?: string[] }> {
  const { data, error } = await supabase.rpc('submit_my_application');
  if (error) throw new Error(error.message);
  return (data ?? { ok: false }) as { ok: boolean; reason?: string; missing?: string[] };
}

/** How the account's items stand, counted rather than guessed at. */
export function reviewCounts(state: ReviewState | null) {
  const items = state?.items ?? [];
  const rejected = items.filter((item) => item.status === 'rejected').length;
  const missing = items.filter((item) => item.status === 'missing').length;
  const waiting = items.filter((item) => item.status === 'pending').length;
  const approved = items.filter((item) => item.status === 'approved').length;
  return { total: items.length, rejected, missing, waiting, approved };
}

/** The document rows for one role, so a screen can name every item it is missing. */
export function requiredDocs(role: 'shop' | 'courier', vehicle?: string): DocRow[] {
  // المحل مالوش مستند إجباري: بطاقة صاحب المحل اختيارية وبتدّي شارة «موثّق»
  // بس (0245). أي مكان بيعرض «ناقصك N» لازم يقرا من هنا، وإلا رقمين بيتناقضوا
  // على نفس الشاشة زي ما حصل في شاشة تجهيز المحل.
  if (role === 'courier') return courierDocs(vehicle ?? 'motorcycle');
  return [];
}

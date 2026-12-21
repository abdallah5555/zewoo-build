import { supabase } from './supabase';

export type DistributorEarnings = {
  distributor_id: string;
  code: string;
  people: number;
  /** نصيبنا على أوردرات ناسه: ١٠٪ مشوار + ١٠٪ أكل بيتي. */
  platform_share_cents: number;
  orders_share_cents: number;
  subscription_share_cents: number;
  earned_cents: number;
  paid_cents: number;
  /** اللي لسه عليه: المستحق ناقص المدفوع. */
  due_cents: number;
  total_cents: number;
  payable: boolean;
  note: string | null;
};

export type OpsDistributor = {
  id: string;
  code: string;
  display_name: string | null;
  profile_phone: string | null;
  is_active: boolean;
  order_share_bps: number;
  subscription_share_bps: number;
  people: number;
  people_names: string[];
  earnings: DistributorEarnings | null;
  paid_total_cents: number;
  last_paid_at: string | null;
  last_paid_cents: number | null;
};

export type DistributorPerson = {
  id: string;
  name: string | null;
  phone: string | null;
  role: string | null;
  is_test: boolean;
  joined_at: string;
};

export type DistributorPanel = {
  code: string;
  display_name: string | null;
  earnings: DistributorEarnings;
  people: DistributorPerson[];
  orders: { delivered: number; cancelled: number; gmv_cents: number };
};

export type TeamMember = {
  profile_id: string;
  name: string | null;
  phone: string | null;
  is_assistant: boolean;
  can_view_shops: boolean;
  can_approve_shops: boolean;
  can_view_couriers: boolean;
  can_view_orders: boolean;
  can_view_money: boolean;
};

export async function opsDistributors(): Promise<OpsDistributor[]> {
  const { data, error } = await supabase.rpc('ops_distributors');
  if (error) throw new Error(error.message);
  return (data ?? []) as OpsDistributor[];
}

export async function opsMarkDistributorPaid(id: string, amountCents: number, note: string): Promise<void> {
  const { error } = await supabase.rpc('ops_mark_distributor_paid', {
    p_distributor_id: id,
    p_amount_cents: amountCents,
    p_note: note,
  });
  if (error) throw new Error(error.message);
}

/** تعديل الموزّع: الاسم والكود والنسبتين والحالة. أي خانة سايبها فاضية بتفضل زي ما هي. */
export async function opsUpdateDistributor(
  id: string,
  patch: { name?: string; code?: string; orderShareBps?: number; subscriptionShareBps?: number; isActive?: boolean },
): Promise<void> {
  const { error } = await supabase.rpc('ops_update_distributor', {
    p_distributor_id: id,
    p_display_name: patch.name ?? null,
    p_code: patch.code ?? null,
    p_order_share_bps: patch.orderShareBps ?? null,
    p_subscription_share_bps: patch.subscriptionShareBps ?? null,
    p_is_active: patch.isActive ?? null,
  });
  if (error) throw new Error(error.message);
}

/** اسم الموزّع من الكود — بيستخدمها سطر «جيت عن طريق» في التسجيل. */
export async function distributorNameByCode(code: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('distributor_name_by_code', { p_code: code });
  if (error) throw new Error(error.message);
  return (data as string | null) ?? null;
}

/** الكود اللي الشخص جه بيه: بيتقفل وقت التسجيل ومش بيتغير. */
export async function claimDistributorCode(code: string): Promise<{ distributor_id: string | null }> {
  const { data, error } = await supabase.rpc('claim_distributor_code', { p_code: code });
  if (error) throw new Error(error.message);
  return (data ?? { distributor_id: null }) as { distributor_id: string | null };
}

/**
 * `null` معناها «الحساب ده مش موزّع» — حالة عادية، مش خطأ. الدالة في الداتابيز
 * بترمي `NOT_A_DISTRIBUTOR`، وكانت الشاشة بتعرضها كباند أحمر «حصلت مشكلة»
 * فوق كارت «الشاشة دي للموزّعين بس» — رسالتين متناقضتين على نفس الشاشة.
 */
export async function distributorMyPanel(): Promise<DistributorPanel | null> {
  const { data, error } = await supabase.rpc('distributor_my_panel');
  if (error) {
    if (/NOT_A_DISTRIBUTOR/.test(error.message)) return null;
    throw new Error(error.message);
  }
  return data as DistributorPanel;
}

export async function distributorTeamList(distributorId?: string): Promise<TeamMember[]> {
  const { data, error } = await supabase.rpc('distributor_team_list', { p_distributor_id: distributorId ?? null });
  if (error) throw new Error(error.message);
  return (data ?? []) as TeamMember[];
}

/** الأوبس بتحوّل حساب موجود لموزّع برقم موبايله. */
export async function opsDistributorAddByPhone(phone: string, displayName?: string): Promise<{ distributor_id: string; code: string }> {
  const { data, error } = await supabase.rpc('ops_distributor_add_by_phone', {
    p_phone: phone,
    p_display_name: displayName ?? null,
  });
  if (error) throw new Error(error.message);
  return data as { distributor_id: string; code: string };
}

export type DistributorPhoneLookup = {
  found: boolean;
  profile_id?: string;
  full_name?: string | null;
  phone?: string | null;
  role?: string | null;
  is_distributor?: boolean;
  distributor_name?: string | null;
  distributor_code?: string | null;
  distributor_active?: boolean;
};

/** صاحب الرقم ده مين، وهل هو موزّع خلاص — قبل أي تحويل. */
export async function opsDistributorLookupPhone(phone: string): Promise<DistributorPhoneLookup> {
  const { data, error } = await supabase.rpc('ops_distributor_lookup_phone', { p_phone: phone });
  if (error) throw new Error(error.message);
  return data as DistributorPhoneLookup;
}

/** الموزّع بيضيف مساعده برقمه ويعلّم له الصلاحيات. */
export async function distributorAddAssistant(
  phone: string,
  flags: { orders?: boolean; shops?: boolean; approveShops?: boolean; couriers?: boolean; money?: boolean },
): Promise<void> {
  const { error } = await supabase.rpc('distributor_add_assistant', {
    p_phone: phone,
    p_can_view_orders: flags.orders ?? false,
    p_can_view_shops: flags.shops ?? false,
    p_can_approve_shops: flags.approveShops ?? false,
    p_can_view_couriers: flags.couriers ?? false,
    p_can_view_money: flags.money ?? false,
  });
  if (error) throw new Error(error.message);
}

/** تعديل صلاحيات مساعد موجود من غير ما نضيفه من جديد. */
export async function distributorUpdateAssistant(
  profileId: string,
  flags: { orders?: boolean; shops?: boolean; approveShops?: boolean; couriers?: boolean; money?: boolean },
): Promise<void> {
  const { error } = await supabase.rpc('distributor_update_assistant', {
    p_profile_id: profileId,
    p_can_view_orders: flags.orders ?? false,
    p_can_view_shops: flags.shops ?? false,
    p_can_approve_shops: flags.approveShops ?? false,
    p_can_view_couriers: flags.couriers ?? false,
    p_can_view_money: flags.money ?? false,
  });
  if (error) throw new Error(error.message);
}

/** شيل المساعد من فريقك. حسابه بيفضل موجود، بس بيخرج من فريقك انت بس. */
export async function distributorRemoveAssistant(profileId: string): Promise<void> {
  const { error } = await supabase.rpc('distributor_remove_assistant', { p_profile_id: profileId });
  if (error) throw new Error(error.message);
}

export type MyFlags = {
  is_assistant: boolean;
  can_view_shops: boolean;
  can_approve_shops: boolean;
  can_view_couriers: boolean;
  can_view_orders: boolean;
  can_view_money: boolean;
  distributor_id?: string;
};

export async function distributorMyFlags(): Promise<MyFlags> {
  const { data, error } = await supabase.rpc('distributor_my_flags');
  if (error) throw new Error(error.message);
  return data as MyFlags;
}

/**
 * لينك الدخول اللي الموزّع بيبعته لناسه. الصيغة مكتوبة في مكان واحد بس،
 * فلو اتغيّرت يوم ما، بتتغيّر لكل الشاشات مع بعض.
 */
export function joinLink(code: string): string {
  return `https://zewoo.pages.dev/join?code=${encodeURIComponent(code)}`;
}

/**
 * نص الرسالة اللي بتتبعت مع اللينك. الموزّع بيدوس زرار واحد ويبعتها،
 * مش بيكتب الصيغة بإيده ولا بيفكر فيها.
 */
export function joinInviteText(code: string): string {
  return `دي لينك تطبيق زيو دليفري. نزّله وسجل بنفس رقمك، واكتب الكود ${code} في أول شاشة:\n${joinLink(code)}`;
}

// نشر OTA: تشغيل بعد ما اتأكدنا إن release 0.4.38 شايل apk-runtime.json (كان ده سبب فشل النشر).

import { supabase } from './supabase';

export type CourierRating = {
  order_id: string;
  courier_id: string;
  stars: number;
  note: string | null;
  created_at: string;
};

/**
 * The rating the customer left for the courier on this order, if any. The row
 * is unique per order, so one delivery gets one rating.
 */
export async function myCourierRating(orderId: string): Promise<CourierRating | null> {
  const { data, error } = await supabase
    .from('courier_ratings')
    .select('order_id, courier_id, stars, note, created_at')
    .eq('order_id', orderId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as CourierRating | null) ?? null;
}

/** Only the order's own customer can rate, and only after it was delivered. */
export async function rateCourier(
  orderId: string,
  courierId: string,
  stars: number,
  note?: string | null,
): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  const customerId = auth.user?.id;
  if (!customerId) throw new Error('NOT_AUTHENTICATED');
  const { error } = await supabase.from('courier_ratings').insert({
    order_id: orderId,
    courier_id: courierId,
    customer_id: customerId,
    stars,
    note: note?.trim() ? note.trim() : null,
  });
  if (error) throw new Error(error.message);
}

export type ShopRating = {
  order_id: string;
  shop_id: string;
  stars: number;
  note: string | null;
  created_at: string;
};

export type CustomerRating = {
  order_id: string;
  customer_id: string;
  rater_role: 'courier' | 'shop';
  shop_id: string | null;
  stars: number;
  note: string | null;
  created_at: string;
};

/** The customer's own ratings for the shops on one order, keyed by shop id. */
export async function myShopRatings(orderId: string): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from('shop_ratings')
    .select('shop_id, stars')
    .eq('order_id', orderId);
  if (error) throw new Error(error.message);
  const out: Record<string, number> = {};
  for (const row of (data ?? []) as { shop_id: string; stars: number }[]) out[row.shop_id] = row.stars;
  return out;
}

/** One rating per shop per order, and only the order's customer after delivery. */
export async function rateShop(
  orderId: string,
  shopId: string,
  stars: number,
  note?: string | null,
): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  const customerId = auth.user?.id;
  if (!customerId) throw new Error('NOT_AUTHENTICATED');
  const { error } = await supabase.from('shop_ratings').insert({
    order_id: orderId,
    shop_id: shopId,
    customer_id: customerId,
    stars,
    note: note?.trim() ? note.trim() : null,
  });
  if (error) throw new Error(error.message);
}

/** What this rater already said about the customers on these orders, by order id. */
export async function myCustomerRatings(
  orderIds: string[],
  role: 'courier' | 'shop',
): Promise<Record<string, number>> {
  if (orderIds.length === 0) return {};
  const { data, error } = await supabase
    .from('customer_ratings')
    .select('order_id, stars')
    .eq('rater_role', role)
    .in('order_id', orderIds);
  if (error) throw new Error(error.message);
  const out: Record<string, number> = {};
  for (const row of (data ?? []) as { order_id: string; stars: number }[]) out[row.order_id] = row.stars;
  return out;
}

/** The courier or the shop rates the customer once the order was delivered. */
export async function rateCustomer(
  orderId: string,
  customerId: string,
  role: 'courier' | 'shop',
  shopId: string | null,
  stars: number,
  note?: string | null,
): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  const raterId = auth.user?.id;
  if (!raterId) throw new Error('NOT_AUTHENTICATED');
  const { error } = await supabase.from('customer_ratings').insert({
    order_id: orderId,
    customer_id: customerId,
    rater_id: raterId,
    rater_role: role,
    shop_id: role === 'shop' ? shopId : null,
    stars,
    note: note?.trim() ? note.trim() : null,
  });
  if (error) throw new Error(error.message);
}

/** One line in the "what people said about me" list. */
export type RatingAboutMe = {
  id: string;
  stars: number;
  note: string | null;
  created_at: string;
  /** Who said it, when the rater's side matters (the customer sees courier or shop). */
  from: 'courier' | 'shop' | null;
};

/**
 * The ratings the signed-in person received. A rating is only ever shown to the
 * person it is about and to the person who wrote it, which is what the read
 * rules on both tables say.
 */
export async function ratingsAboutMe(
  role: 'customer' | 'courier' | 'shop',
  shopId?: string | null,
): Promise<RatingAboutMe[]> {
  const { data: auth } = await supabase.auth.getUser();
  const me = auth.user?.id;
  if (!me) return [];
  if (role === 'customer') {
    const { data, error } = await supabase
      .from('customer_ratings')
      .select('id, stars, note, created_at, rater_role')
      .eq('customer_id', me)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return ((data ?? []) as { id: string; stars: number; note: string | null; created_at: string; rater_role: 'courier' | 'shop' }[]).map(
      (row) => ({ ...row, from: row.rater_role }),
    );
  }
  if (role === 'courier') {
    const { data, error } = await supabase
      .from('courier_ratings')
      .select('id, stars, note, created_at')
      .eq('courier_id', me)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return ((data ?? []) as Omit<RatingAboutMe, 'from'>[]).map((row) => ({ ...row, from: null }));
  }
  if (!shopId) return [];
  const { data, error } = await supabase
    .from('shop_ratings')
    .select('id, stars, note, created_at')
    .eq('shop_id', shopId)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Omit<RatingAboutMe, 'from'>[]).map((row) => ({ ...row, from: null }));
}

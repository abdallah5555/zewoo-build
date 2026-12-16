import { supabase } from './supabase';

export type SavedAddress = {
  id: string;
  label: string;
  address_text: string;
  lat: number;
  lng: number;
  is_default: boolean;
  created_at: string;
};

/** The customer's own saved addresses, newest first, default first. */
export async function myAddresses(): Promise<SavedAddress[]> {
  const { data, error } = await supabase
    .from('customer_addresses')
    .select('id, label, address_text, lat, lng, is_default, created_at')
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return (data ?? []) as SavedAddress[];
}

/** Saves a label + pinned point. The first address becomes the default. */
export async function saveAddress(
  label: string,
  addressText: string,
  lat: number,
  lng: number,
  makeDefault = false,
): Promise<string> {
  const { data, error } = await supabase.rpc('save_my_address', {
    p_label: label,
    p_address_text: addressText,
    p_lat: lat,
    p_lng: lng,
    p_make_default: makeDefault,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

export async function setDefaultAddress(id: string): Promise<void> {
  const { error } = await supabase.rpc('set_default_address', { p_id: id });
  if (error) throw new Error(error.message);
}

export async function deleteAddress(id: string): Promise<void> {
  const { error } = await supabase.rpc('delete_my_address', { p_id: id });
  if (error) throw new Error(error.message);
}

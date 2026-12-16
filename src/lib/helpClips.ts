import { supabase } from './supabase';

// The videos live with the help library in the database (help_clips), so a new
// recording is a row, not a deploy.
export type HelpClip = {
  slug: string;
  step: number;
  title: string;
  url: string;
  caption: string;
};

export async function fullShopVideo(): Promise<HelpClip | null> {
  const { data, error } = await supabase
    .from('help_clips')
    .select('slug, step, title, url, caption')
    .eq('slug', 'shop-full')
    .eq('is_active', true)
    .maybeSingle();
  if (error) return null;
  return (data as HelpClip) ?? null;
}

export async function stepClips(role: 'shop' | 'courier' | 'customer'): Promise<HelpClip[]> {
  const { data, error } = await supabase
    .from('help_clips')
    .select('slug, step, title, url, caption')
    .eq('role', role)
    .gt('step', 0)
    .eq('is_active', true)
    .order('step');
  if (error) return [];
  return (data as HelpClip[]) ?? [];
}

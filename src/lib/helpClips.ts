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

/** سؤال حر في صفحة المساعدة: الإجابة بتيجي من السيرفر كنص جاهز. */
export async function helpAnswer(text: string): Promise<unknown> {
  const { data, error } = await supabase.rpc('help_answer', { p_text: text });
  if (error) throw error;
  return data;
}

/** مقالات المساعدة النشطة، مرتبة زي ما الصفحة بتعرضها. */
export async function helpArticles<T>(): Promise<T[]> {
  const { data } = await supabase
    .from('help_articles')
    .select('slug, category, question, answer, section_title, number, sort')
    .eq('is_active', true)
    .order('sort');
  return (data ?? []) as T[];
}

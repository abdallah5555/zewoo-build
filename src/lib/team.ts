import { supabase } from './supabase';

/** شغلة واحدة في صفحة «الفريق»: اسمها، مين عليها، حالتها، ونتيجتها. */
export type TeamItem = {
  id: string;
  title: string;
  owner: string | null;
  status: 'active' | 'waiting' | 'done';
  result: string | null;
  /** الدليل: كوميت أو رقم نشر أو رقم مقاس. الحالة من غيره مش مقبولة. */
  evidence: string | null;
  updated_at: string;
};

export const TEAM_STATUS_LABEL: Record<TeamItem['status'], string> = {
  active: 'شغالة',
  waiting: 'مستنية',
  done: 'خلصت',
};

/** قراية بس: الجدول مقفول، والقراية من الدالة اللي بتتحقق إن اللي بيسأل أوبس. */
export async function opsTeamItems(): Promise<TeamItem[]> {
  const { data, error } = await supabase.rpc('ops_team_items');
  if (error) throw new Error(error.message);
  return (data ?? []) as TeamItem[];
}

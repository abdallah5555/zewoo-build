import { useCallback, useState } from 'react';
import { Platform, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell, Kpi } from '../../../src/components/admin/AdminShell';
import { readableDbError } from '../../../src/lib/messages';
import { Badge, Btn, Card, Note } from '../../../src/components/ui';
import { color } from '../../../src/design/tokens';
import { opsWaitlist, type WaitlistRow } from '../../../src/lib/waitlist';
import { Text } from '../../../src/components/Text';

const SOURCE_AR: Record<string, string> = { site: 'الموقع', account: 'من داخل حسابه' };

function when(iso: string): string {
  return new Date(iso).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' });
}

export default function AdminWaitlist() {
  const [rows, setRows] = useState<WaitlistRow[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const data = await opsWaitlist();
      setRows(data.rows);
      setCount(data.count);
    } catch (e: any) {
      setError(readableDbError(e?.message ?? 'مش قادر أحممّل القائمة'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const numbers = rows.map((row) => row.phone).join('\n');

  async function copyAll() {
    setCopied(false);
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(numbers);
        setCopied(true);
      }
    } catch {
      setCopied(false);
    }
  }

  return (
    <AdminShell
      title="قائمة الانتظار"
      subtitle={`${count} رقم`}
      actions={<Btn label="تحديث" kind="secondary" small onPress={load} />}
    >
      {error ? <Note tone="danger">{error}</Note> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="أرقام مستنية" value={String(count)} hint="رقم واحد لكل شخص" />
        <Kpi label="من الموقع" value={String(rows.filter((r) => r.source === 'site').length)} hint="سابوا رقمهم برة" />
        <Kpi label="من جوه حسابه" value={String(rows.filter((r) => r.source !== 'site').length)} hint="سجلوا في التطبيق" />
      </View>

      <Card>
        <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted, lineHeight: 21 }}>
          أرقام الناس اللي عايزة التطبيق أول ما ينزل. رقم واحد لكل شخص.
        </Text>
        <Btn label={copied ? 'اتنسخ ✓' : 'انسخ كل الأرقام'} kind="secondary" onPress={copyAll} />
        {copied ? <Note tone="ok">الأرقام اتنسخت، تقدر تلصقها في واتساب أو أي رسايل.</Note> : null}
      </Card>

      {rows.length === 0 && !loading ? <Note>مفيش أرقام لسه.</Note> : null}

      {rows.map((row) => (
        <Card key={row.phone}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <Text style={{ fontSize: 14.5, fontWeight: '800', color: color.ink, writingDirection: 'ltr' }}>{row.phone}</Text>
            <Badge label={SOURCE_AR[row.source] ?? row.source} tone="chip" />
          </View>
          <Text style={{ fontSize: 11.5, fontWeight: '600', color: color.faint }}>{when(row.created_at)}</Text>
        </Card>
      ))}
    </AdminShell>
  );
}

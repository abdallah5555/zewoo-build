import { useCallback, useState } from 'react';
import { Platform, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { AdminShell } from '../../../src/components/admin/AdminShell';
import { Badge, Btn, Card, Empty, Field, Note, Row } from '../../../src/components/ui';
import { Text } from '../../../src/components/Text';
import { color } from '../../../src/design/tokens';
import { archiveDownloadUrl, archiveKinds, listArchiveFiles, type ArchiveFile } from '../../../src/lib/archive';
import { readableDbError } from '../../../src/lib/messages';

const KIND_AR: Record<string, string> = {
  document: 'مستند',
  image: 'صورة',
  spreadsheet: 'شيت',
  pdf: 'PDF',
  archive: 'ضغط',
  other: 'ملف',
};

function sizeText(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} كيلو`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} ميجا`;
}

function dayText(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** فلتر التاريخ: آخر يوم / آخر أسبوع / آخر شهر / كله. */
const RANGES = [
  ['day', 'آخر يوم'],
  ['week', 'آخر أسبوع'],
  ['month', 'آخر شهر'],
  ['all', 'كله'],
] as const;

function sinceFor(range: string): string | null {
  if (range === 'all') return null;
  const days = range === 'day' ? 1 : range === 'week' ? 7 : 30;
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * أرشيف الشركة: كل ملف وصل للبوت، باسمه ونوعه وحجمه وتاريخه ومين بعته.
 * القراية من `archive_files` (RLS: ops بس)، والتحميل بلينك موقّع مؤقت.
 */
export default function AdminArchive() {
  const [rows, setRows] = useState<ArchiveFile[]>([]);
  const [kinds, setKinds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<string | null>(null);
  const [range, setRange] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (next?: { search?: string; kind?: string | null; range?: string }) => {
    const q = {
      search: next?.search ?? search,
      kind: next?.kind === undefined ? kind : next.kind,
      range: next?.range ?? range,
    };
    try {
      setError(null);
      const [list, allKinds] = await Promise.all([
        listArchiveFiles({ search: q.search, kind: q.kind, since: sinceFor(q.range) }),
        archiveKinds(),
      ]);
      setRows(list);
      setKinds(allKinds);
    } catch (caught) {
      setError(readableDbError((caught as Error).message));
    } finally {
      setLoading(false);
    }
  }, [search, kind, range]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function download(file: ArchiveFile) {
    if (!file.storage_path) {
      setNote('الملف ده مسجل من غير مسار تخزين، فمفيش حاجة تتحمّل.');
      return;
    }
    setBusy(file.id);
    setNote(null);
    try {
      const url = await archiveDownloadUrl(file.storage_path);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.open(url, '_blank');
      }
      setNote('اللينك اتولد — صالح لدقيقة واحدة.');
    } catch (caught) {
      // بنقول السبب بنصّه: لو الـstorage مالوش صلاحية للـops، ده اللي هيظهر.
      setNote(`مش قادر أفتح الملف: ${(caught as Error).message}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <AdminShell title="الأرشيف" subtitle={`${rows.length} ملف`}>
      <Field
        label="ابحث"
        value={search}
        onChangeText={(next) => { setSearch(next); load({ search: next }); }}
        placeholder="اسم الملف أو عنوانه أو وسمه"
      />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Btn label="كل الأنواع" small kind={kind ? 'secondary' : 'primary'} onPress={() => { setKind(null); load({ kind: null }); }} />
        {kinds.map((item) => (
          <Btn
            key={item}
            label={KIND_AR[item] ?? item}
            small
            kind={kind === item ? 'primary' : 'secondary'}
            onPress={() => { setKind(item); load({ kind: item }); }}
          />
        ))}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {RANGES.map(([key, label]) => (
          <Btn
            key={key}
            label={label}
            small
            kind={range === key ? 'primary' : 'secondary'}
            onPress={() => { setRange(key); load({ range: key }); }}
          />
        ))}
      </View>

      {error ? <Note tone="danger">{error}</Note> : null}
      {note ? <Note tone="warn">{note}</Note> : null}

      {!loading && rows.length === 0 ? (
        <Empty icon="info" title="مفيش ملفات بالفلتر ده" body="جرّب تشيل الفلتر أو تدوّر باسم تاني." />
      ) : null}

      {rows.map((file) => (
        <Card key={file.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ flex: 1, fontSize: 14.5, fontWeight: '700', color: color.ink }} numberOfLines={2}>
              {file.title?.trim() || file.original_name || 'ملف من غير اسم'}
            </Text>
            <Badge label={KIND_AR[file.kind ?? ''] ?? file.kind ?? 'ملف'} tone="chip" />
          </View>
          {file.summary ? (
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: color.muted }} numberOfLines={2}>
              {file.summary}
            </Text>
          ) : null}
          <Row label="الحجم" value={sizeText(file.byte_size) || 'مش معروف'} />
          <Row label="وصل" value={dayText(file.arrived_at ?? file.created_at)} />
          {file.sender || file.filed_by ? (
            <Row label="من" value={file.sender || file.filed_by || ''} />
          ) : null}
          <Btn
            label="حمّله"
            small
            kind="secondary"
            busy={busy === file.id}
            onPress={() => download(file)}
          />
        </Card>
      ))}
    </AdminShell>
  );
}

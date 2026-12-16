import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Btn, Field, H2, Note, P } from './ui';
import { useI18n } from '../lib/i18n';
import { readableDbError } from '../lib/messages';

/**
 * Five stars and an optional note. It shows the rating that was already sent
 * instead of the form, because a rating is written once and never edited.
 */
export function RatingCard({
  title,
  body,
  thanks,
  current,
  onSubmit,
  submitLabel,
}: {
  title: string;
  body: string;
  /** The line shown once the rating is in, with the stars in it. */
  thanks: (stars: number) => string;
  /** What the send button says, when two rating cards sit on the same screen. */
  submitLabel?: string;
  current: number | null;
  onSubmit: (stars: number, note: string) => Promise<void>;
}) {
  const { t, text, row: dirRow } = useI18n();
  const [stars, setStars] = useState(0);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(current);

  useEffect(() => setSaved(current), [current]);

  if (saved != null) {
    return (
      <View style={{ gap: 6 }}>
        <H2 style={text}>{title}</H2>
        <P muted style={text}>
          {thanks(saved)}
        </P>
      </View>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      <H2 style={text}>{title}</H2>
      <P muted style={text}>
        {body}
      </P>
      {error ? <Note tone="danger">{error}</Note> : null}
      <View style={[dirRow, { gap: 6, justifyContent: 'space-between' }]}>
        {[1, 2, 3, 4, 5].map((value) => (
          <View key={value} style={{ flex: 1 }}>
            <Btn
              label={`${value} ★`}
              small
              kind={stars === value ? 'ok' : 'ghost'}
              onPress={() => setStars(value)}
            />
          </View>
        ))}
      </View>
      <Field label={t('transferNoteLabel')} value={note} onChangeText={setNote} />
      <Btn
        label={submitLabel ?? t('rateSubmit')}
        busy={busy}
        disabled={stars === 0}
        onPress={async () => {
          setError(null);
          setBusy(true);
          try {
            await onSubmit(stars, note);
            setSaved(stars);
            setStars(0);
            setNote('');
          } catch (caught) {
            setError(readableDbError((caught as Error).message));
          } finally {
            setBusy(false);
          }
        }}
      />
    </View>
  );
}

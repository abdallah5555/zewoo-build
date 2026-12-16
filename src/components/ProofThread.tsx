import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';

import { Btn, P } from './ui';
import { useI18n } from '../lib/i18n';
import { proofUrl, type ProofMessage } from '../lib/proof';
import { color } from '../design/tokens';

function ProofImage({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    proofUrl(path).then((found) => {
      if (alive) setUrl(found);
    });
    return () => {
      alive = false;
    };
  }, [path]);

  if (!url) return <P muted>…</P>;
  return (
    <Image
      source={{ uri: url }}
      style={{ width: '100%', height: 280, borderRadius: 12, backgroundColor: color.line }}
      resizeMode="contain"
    />
  );
}

export function ProofThread({
  messages,
  title,
  onDelete,
}: {
  messages: ProofMessage[];
  title?: string;
  onDelete?: (message: ProofMessage) => void;
}) {
  const { t, text } = useI18n();
  if (!messages.length) return null;

  return (
    <View style={{ gap: 12 }}>
      <P muted style={text}>
        {title ?? t('proofThreadTitle')}
      </P>
      {messages.map((message) => (
        <View key={message.id} style={{ gap: 6 }}>
          <P muted style={text}>
            {message.author_role === 'customer'
              ? t('proofFromCustomer')
              : message.author_role === 'courier'
                ? t('proofFromCourier')
                : t('proofFromShop')}
          </P>
          {message.image_path ? <ProofImage path={message.image_path} /> : null}
          {message.body ? <P style={text}>{message.body}</P> : null}
          {onDelete && message.author_role === 'customer' ? (
            <Btn label={t('proofDelete')} kind="ghost" small onPress={() => onDelete(message)} />
          ) : null}
        </View>
      ))}
    </View>
  );
}

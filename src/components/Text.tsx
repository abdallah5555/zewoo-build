/**
 * بديل Text/TextInput بيلبس الخط الموحّد. كل الشاشات بتستورد من هنا،
 * فمفيش شاشة بتفلت من الخط ولا من اتجاه النص.
 */
import {
  StyleSheet,
  Text as RNText,
  TextInput as RNTextInput,
  type TextProps,
  type TextInputProps,
} from 'react-native';
import { familyFor } from '../design/fonts';

function fontStyle(style: TextProps['style'] | TextInputProps['style']) {
  const flat = StyleSheet.flatten(style as never) as { fontWeight?: string | number } | undefined;
  const family = familyFor(flat?.fontWeight);
  return family ? { fontFamily: family, fontWeight: 'normal' as const } : undefined;
}

export function Text({ style, ...rest }: TextProps) {
  return <RNText {...rest} style={[style, fontStyle(style)]} />;
}

export function TextInput({ style, ...rest }: TextInputProps) {
  return <RNTextInput {...rest} style={[style, fontStyle(style)]} />;
}

import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { colors } from '../theme';

export default function PrimaryButton({ title, onPress, loading = false, disabled = false, variant = 'primary' }) {
  const inactive = disabled || loading;
  const secondary = variant === 'secondary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={[styles.button, secondary && styles.buttonSecondary, inactive && styles.inactive]}
    >
      {loading
        ? <ActivityIndicator color={secondary ? colors.ink : '#fff'} />
        : <Text style={[styles.text, secondary && styles.textSecondary]}>{title}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { backgroundColor: colors.ink, borderRadius: 6, paddingVertical: 16, alignItems: 'center', marginVertical: 12 },
  buttonSecondary: { backgroundColor: colors.background, borderWidth: 1, borderColor: colors.ink },
  inactive: { opacity: 0.55 },
  text: { color: '#fff', fontSize: 16, fontWeight: '700' },
  textSecondary: { color: colors.ink },
});

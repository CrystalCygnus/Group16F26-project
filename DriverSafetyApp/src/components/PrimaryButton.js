import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { colors } from '../theme';

export default function PrimaryButton({ title, onPress, loading = false, disabled = false }) {
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={[styles.button, inactive && styles.inactive]}
    >
      {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.text}>{title}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { backgroundColor: colors.ink, borderRadius: 6, paddingVertical: 16, alignItems: 'center', marginVertical: 12 },
  inactive: { opacity: 0.55 },
  text: { color: '#fff', fontSize: 16, fontWeight: '700' },
});

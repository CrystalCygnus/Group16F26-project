import { StyleSheet, Text, TextInput, View } from 'react-native';
import { colors } from '../theme';

// hint: optional help line under the input (replaced by the error message when there is one).
export default function FormField({ label, error, hint, ...inputProps }) {
  return (
    <View style={styles.wrapper}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={[styles.input, error && styles.inputError]}
        {...inputProps}
      />
      {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>
        : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { marginBottom: 16 },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink, marginBottom: 6 },
  input: {
    borderWidth: 1, borderColor: colors.border, borderRadius: 6, backgroundColor: colors.background,
    paddingHorizontal: 12, paddingVertical: 12, fontSize: 16, color: colors.ink,
  },
  inputError: { borderColor: colors.error },
  error: { marginTop: 6, fontSize: 13, color: colors.error },
  hint: { marginTop: 6, fontSize: 13, color: colors.muted },
});

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

// One selectable card per role, rendered from the `roles` list so adding a role to
// lib/roles.js adds it here automatically.
export default function RolePicker({ roles, value, onChange, error }) {
  return (
    <View style={styles.wrapper}>
      <Text style={styles.label}>I am a…</Text>
      <View accessibilityRole="radiogroup" style={styles.group}>
        {roles.map((role) => {
          const selected = role.value === value;
          return (
            <Pressable
              key={role.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`${role.label}. ${role.description}`}
              onPress={() => onChange(role.value)}
              style={[styles.card, selected && styles.cardSelected]}
            >
              <View style={[styles.radio, selected && styles.radioSelected]}>
                {selected ? <View style={styles.radioDot} /> : null}
              </View>
              <View style={styles.cardText}>
                <Text style={styles.cardTitle}>{role.label}</Text>
                <Text style={styles.cardDescription}>{role.description}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { marginBottom: 16 },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink, marginBottom: 6 },
  group: { gap: 10 },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14,
    borderWidth: 1, borderColor: colors.border, borderRadius: 6, backgroundColor: colors.box,
  },
  cardSelected: { borderColor: colors.ink, borderWidth: 2 },
  radio: {
    width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background,
  },
  radioSelected: { borderColor: colors.ink },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.ink },
  cardText: { flex: 1 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  cardDescription: { fontSize: 13, color: colors.text, marginTop: 2 },
  error: { marginTop: 6, fontSize: 13, color: colors.error },
});

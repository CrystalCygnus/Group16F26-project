import { StyleSheet, Text, View } from 'react-native';
import { PARENT_EMPTY_STATE } from '../../lib/parentHome';
import { colors } from '../../theme';

// Parent home. Linked drivers will be listed here once an API exposes them;
// until then every Parent sees the empty state.
export default function ParentHome() {
  return (
    <View style={styles.screen}>
      <Text accessibilityRole="header" style={styles.hello}>Hello, Parent</Text>
      <Text style={styles.section}>Linked Drivers</Text>
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>{PARENT_EMPTY_STATE.title}</Text>
        <Text style={styles.emptyMessage}>{PARENT_EMPTY_STATE.message}</Text>
      </View>
    </View>
  );
}

// Layout values match the Driver home screen so the two feel like one app.
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, paddingTop: 64, paddingHorizontal: 20, paddingBottom: 32 },
  hello: { fontSize: 24, fontWeight: '600', color: colors.ink, marginBottom: 16 },
  section: { fontSize: 15, fontWeight: '600', color: colors.ink, marginTop: 8, marginBottom: 8 },
  empty: {
    backgroundColor: colors.box, borderRadius: 6, alignItems: 'center', justifyContent: 'center',
    paddingVertical: 40, paddingHorizontal: 20,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.ink, marginBottom: 6, textAlign: 'center' },
  emptyMessage: { fontSize: 13, color: colors.text, textAlign: 'center' },
});

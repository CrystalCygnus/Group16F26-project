import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

// Modal dialog with a title, a message and one or more buttons. It is a React Native
// Modal rather than Alert.alert so that it looks and behaves the same on every platform.
//   actions: [{ label, onPress, destructive? }], laid out side by side in the order given
//   onRequestClose: Android back button / escape; usually the same as the cancel action
export default function Dialog({ visible, title, message, actions, onRequestClose }) {
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onRequestClose} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View role="alertdialog" accessibilityViewIsModal accessibilityLabel={title} style={styles.card}>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>
          <View style={styles.actions}>
            {actions.map((action) => (
              <Pressable
                key={action.label}
                accessibilityRole="button"
                onPress={action.onPress}
                style={[styles.button, action.destructive ? styles.buttonDestructive : styles.buttonNeutral]}
              >
                <Text style={[styles.buttonText, action.destructive ? styles.textDestructive : styles.textNeutral]}>
                  {action.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 360, backgroundColor: colors.background, borderRadius: 8, padding: 20 },
  title: { fontSize: 18, fontWeight: '700', color: colors.ink, marginBottom: 8 },
  message: { fontSize: 14, lineHeight: 20, color: colors.text, marginBottom: 20 },
  actions: { flexDirection: 'row', gap: 10 },
  button: { flex: 1, borderRadius: 6, paddingVertical: 12, alignItems: 'center', borderWidth: 1 },
  buttonNeutral: { backgroundColor: colors.background, borderColor: colors.ink },
  buttonDestructive: { backgroundColor: colors.error, borderColor: colors.error },
  buttonText: { fontSize: 15, fontWeight: '700' },
  textNeutral: { color: colors.ink },
  textDestructive: { color: '#fff' },
});

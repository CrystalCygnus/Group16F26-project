import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import PrimaryButton from '../../components/PrimaryButton';
import { useAuth } from '../../lib/AuthContext';
import { ROLES } from '../../lib/roles';
import { colors } from '../../theme';

function Row({ label, value }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text selectable style={styles.value}>{value}</Text>
    </View>
  );
}

// The signed-in person's details, for both roles. Only the account menu opens it, and the route
// guard in app/_layout.js keeps it out of reach when signed out.
export default function Profile() {
  const router = useRouter();
  const { user } = useAuth();
  const { saved } = useLocalSearchParams();
  if (!user) return null; // the guard is about to send a signed-out person to the login screen

  const roleLabel = ROLES.find((role) => role.value === user.role)?.label ?? user.role;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
      {saved ? (
        <View accessibilityRole="alert" style={styles.notice}>
          <Text style={styles.noticeText}>Profile updated.</Text>
        </View>
      ) : null}
      <Row label="Full name" value={user.fullName} />
      <Row label="Email" value={user.email} />
      <Row label="Role" value={roleLabel} />
      <PrimaryButton title="Edit profile" onPress={() => router.push('/profile/edit')} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingBottom: 40 },
  notice: { backgroundColor: colors.successBackground, borderRadius: 6, padding: 12, marginBottom: 16 },
  noticeText: { color: colors.success, fontSize: 14 },
  row: { borderBottomWidth: 1, borderBottomColor: colors.box, paddingVertical: 14 },
  label: { fontSize: 13, color: colors.muted, marginBottom: 4 },
  value: { fontSize: 17, color: colors.ink },
});

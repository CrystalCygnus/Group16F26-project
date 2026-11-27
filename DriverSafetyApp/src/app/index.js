import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import PrimaryButton from '../components/PrimaryButton';
import { colors } from '../theme';

// Welcome screen: the entry point of the app.
export default function Welcome() {
  const router = useRouter();
  return (
    <View style={styles.screen}>
      <View style={styles.hero}>
        <Text accessibilityRole="header" style={styles.title}>Driver Safety</Text>
        <Text style={styles.subtitle}>Safer trips, shared with the people who care.</Text>
      </View>
      <PrimaryButton title="Log In" onPress={() => router.push('/login')} />
      <PrimaryButton title="Create account" variant="secondary" onPress={() => router.push('/register')} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, paddingHorizontal: 20, paddingBottom: 32, justifyContent: 'center' },
  hero: { marginBottom: 32 },
  title: { fontSize: 32, fontWeight: '700', color: colors.ink, marginBottom: 8 },
  subtitle: { fontSize: 16, color: colors.text },
});

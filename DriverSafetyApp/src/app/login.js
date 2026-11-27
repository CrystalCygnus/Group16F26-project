import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import FormField from '../components/FormField';
import PrimaryButton from '../components/PrimaryButton';
import { API_BASE_URL } from '../config';
import { useAuth } from '../lib/AuthContext';
import { homeRouteForRole } from '../lib/roles';
import { submitLogin, validateLoginForm } from '../lib/login';
import { colors } from '../theme';

export default function Login() {
  const { signIn } = useAuth();
  // Set by the registration screen after a successful sign-up.
  const { registered } = useLocalSearchParams();
  const [values, setValues] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function update(field, value) {
    setValues((previous) => ({ ...previous, [field]: value }));
    // Clear a field's message as soon as the person edits it.
    setErrors((previous) => (previous[field] ? { ...previous, [field]: undefined } : previous));
    setFormError('');
  }

  async function onSubmit() {
    if (submitting) return;
    const clientErrors = validateLoginForm(values);
    if (Object.keys(clientErrors).length) {
      setErrors(clientErrors);
      return;
    }
    setSubmitting(true);
    setFormError('');
    const result = await submitLogin(values, { baseUrl: API_BASE_URL });
    setSubmitting(false);
    if (result.ok) {
      if (homeRouteForRole(result.user.role) === null) {
        // Roles are free text in the database; only Driver and Parent have screens.
        setFormError('This account type cannot use the app yet.');
        return;
      }
      try {
        // Keeps the session on the device and in memory. The route guards in app/_layout.js
        // then take the person off this screen and on to the home screen for their role.
        await signIn({ token: result.token, user: result.user });
      } catch {
        setFormError('The server sent an unexpected answer. Please try again.');
      }
      return;
    }
    setErrors(result.fields);
    setFormError(Object.keys(result.fields).length ? '' : result.message);
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.flex} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled">
        {registered && !formError ? (
          <View accessibilityRole="alert" style={styles.notice}>
            <Text style={styles.noticeText}>Account created. Log in to continue.</Text>
          </View>
        ) : null}
        {formError ? (
          <View accessibilityRole="alert" style={styles.banner}>
            <Text style={styles.bannerText}>{formError}</Text>
          </View>
        ) : null}

        <FormField
          label="Email" value={values.email} error={errors.email}
          onChangeText={(text) => update('email', text)}
          autoCapitalize="none" autoCorrect={false} keyboardType="email-address"
          autoComplete="email" textContentType="emailAddress" returnKeyType="next"
        />
        <FormField
          label="Password" value={values.password} error={errors.password}
          onChangeText={(text) => update('password', text)}
          secureTextEntry autoCapitalize="none" autoCorrect={false}
          autoComplete="current-password" textContentType="password" returnKeyType="done"
          onSubmitEditing={onSubmit}
        />
        <PrimaryButton title="Log In" onPress={onSubmit} loading={submitting} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingBottom: 40 },
  banner: { backgroundColor: colors.errorBackground, borderRadius: 6, padding: 12, marginBottom: 16 },
  bannerText: { color: colors.error, fontSize: 14 },
  notice: { backgroundColor: colors.successBackground, borderRadius: 6, padding: 12, marginBottom: 16 },
  noticeText: { color: colors.success, fontSize: 14 },
});

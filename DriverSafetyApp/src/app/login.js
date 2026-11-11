import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import FormField from '../components/FormField';
import PrimaryButton from '../components/PrimaryButton';
import { API_BASE_URL } from '../config';
import { homeRouteForRole } from '../lib/roles';
import { submitLogin, validateLoginForm } from '../lib/login';
import { colors } from '../theme';

export default function Login() {
  const router = useRouter();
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
      // replace, not push: Back must not return to the login form.
      router.replace(homeRouteForRole(result.user.role) ?? '/');
      return;
    }
    setErrors(result.fields);
    setFormError(Object.keys(result.fields).length ? '' : result.message);
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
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
});

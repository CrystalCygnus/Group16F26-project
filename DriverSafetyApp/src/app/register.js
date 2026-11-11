import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import FormField from '../components/FormField';
import PrimaryButton from '../components/PrimaryButton';
import RolePicker from '../components/RolePicker';
import { API_BASE_URL } from '../config';
import { ROLES, homeRouteForRole } from '../lib/roles';
import { submitRegistration, validateRegistrationForm } from '../lib/registration';
import { setCurrentUser } from '../lib/session';
import { colors } from '../theme';

export default function Register() {
  const router = useRouter();
  const [values, setValues] = useState({ fullName: '', email: '', password: '', role: '' });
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
    const clientErrors = validateRegistrationForm(values);
    if (Object.keys(clientErrors).length) {
      setErrors(clientErrors);
      return;
    }
    setSubmitting(true);
    setFormError('');
    const result = await submitRegistration(values, { baseUrl: API_BASE_URL });
    setSubmitting(false);
    if (result.ok) {
      setCurrentUser(result.user); // remembered for this session (e.g. saving consent)
      // replace, not push: Back must not return to a filled-in registration form.
      router.replace(homeRouteForRole(result.user.role) ?? '/');
      return;
    }
    setErrors(result.fields);
    setFormError(Object.keys(result.fields).length ? '' : result.message);
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic" // keep the form below the iOS header
      >
        {formError ? (
          <View accessibilityRole="alert" style={styles.banner}>
            <Text style={styles.bannerText}>{formError}</Text>
          </View>
        ) : null}

        <RolePicker roles={ROLES} value={values.role} onChange={(role) => update('role', role)} error={errors.role} />
        <FormField
          label="Full name" value={values.fullName} error={errors.fullName}
          onChangeText={(text) => update('fullName', text)}
          autoCapitalize="words" autoComplete="name" textContentType="name" returnKeyType="next"
        />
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
          autoComplete="new-password" textContentType="newPassword" returnKeyType="done"
          onSubmitEditing={onSubmit} placeholder="At least 8 characters"
        />
        <PrimaryButton title="Create account" onPress={onSubmit} loading={submitting} />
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

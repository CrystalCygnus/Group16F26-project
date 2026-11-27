import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import FormField from '../../components/FormField';
import PrimaryButton from '../../components/PrimaryButton';
import { API_BASE_URL } from '../../config';
import { useAuth } from '../../lib/AuthContext';
import { prepareProfileUpdate, submitProfileUpdate } from '../../lib/profile';
import { colors } from '../../theme';

const EMPTY_PASSWORDS = { currentPassword: '', newPassword: '', confirmPassword: '' };

// The edit form. It starts from the saved details and sends only what changed. The role is
// not editable here: it decides which screens the person can open.
export default function EditProfile() {
  const router = useRouter();
  const { user, session, updateUser, signOut } = useAuth();
  const [values, setValues] = useState(() => ({ fullName: user?.fullName ?? '', email: user?.email ?? '', ...EMPTY_PASSWORDS }));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  if (!user) return null; // the guard is about to send a signed-out person to the login screen

  const prepared = prepareProfileUpdate(values, user);
  // Save is offered once something differs; problems are shown when it is pressed.
  const hasChanges = !prepared.ok || Object.keys(prepared.changes).length > 0;

  function update(field, value) {
    setValues((previous) => ({ ...previous, [field]: value }));
    // Clear a field's message as soon as the person edits it.
    setErrors((previous) => (previous[field] ? { ...previous, [field]: undefined } : previous));
    setFormError('');
  }

  async function onSubmit() {
    if (submitting) return;
    if (!prepared.ok) {
      setErrors(prepared.fields);
      return;
    }
    if (!Object.keys(prepared.changes).length) return;

    setSubmitting(true);
    setFormError('');
    const result = await submitProfileUpdate(prepared.changes, { token: session.token, baseUrl: API_BASE_URL });
    if (result.ok) {
      try {
        await updateUser(result.user);
      } catch {
        setSubmitting(false);
        setFormError('Saved, but the response was not understood. Restart the app to see the new details.');
        return;
      }
      setSubmitting(false);
      // Back to the profile that is already in the stack, with a notice, so Back does not
      // return to a filled-in form.
      router.dismissTo({ pathname: '/profile', params: { saved: '1' } });
      return;
    }
    setSubmitting(false);
    if (result.unauthorized) {
      await signOut(); // the route guards then move the person to the login screen
      return;
    }
    // A wrong current password must not stay typed in.
    if (result.fields.currentPassword) setValues((previous) => ({ ...previous, currentPassword: '' }));
    setErrors(result.fields);
    setFormError(Object.keys(result.fields).length ? '' : result.message);
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.flex} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled">
        {formError ? (
          <View accessibilityRole="alert" style={styles.banner}>
            <Text style={styles.bannerText}>{formError}</Text>
          </View>
        ) : null}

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

        <Text accessibilityRole="header" style={styles.section}>Change email or password</Text>
        <FormField
          label="Current password" value={values.currentPassword} error={errors.currentPassword}
          hint="Needed only to change your email or password."
          onChangeText={(text) => update('currentPassword', text)}
          secureTextEntry autoCapitalize="none" autoCorrect={false}
          autoComplete="current-password" textContentType="password" returnKeyType="next"
        />
        <FormField
          label="New password" value={values.newPassword} error={errors.newPassword}
          onChangeText={(text) => update('newPassword', text)}
          secureTextEntry autoCapitalize="none" autoCorrect={false}
          autoComplete="new-password" textContentType="newPassword" returnKeyType="next"
          placeholder="Leave empty to keep your password"
        />
        <FormField
          label="Confirm new password" value={values.confirmPassword} error={errors.confirmPassword}
          onChangeText={(text) => update('confirmPassword', text)}
          secureTextEntry autoCapitalize="none" autoCorrect={false}
          autoComplete="new-password" textContentType="newPassword" returnKeyType="done"
          onSubmitEditing={onSubmit}
        />

        <PrimaryButton title="Save changes" onPress={onSubmit} loading={submitting} disabled={!hasChanges} />
        <PrimaryButton title="Cancel" variant="secondary" onPress={() => router.back()} disabled={submitting} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingBottom: 40 },
  banner: { backgroundColor: colors.errorBackground, borderRadius: 6, padding: 12, marginBottom: 16 },
  bannerText: { color: colors.error, fontSize: 14 },
  section: { fontSize: 15, fontWeight: '700', color: colors.ink, marginTop: 8, marginBottom: 12 },
});

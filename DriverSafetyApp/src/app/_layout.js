import { useEffect } from 'react';
import { View } from 'react-native';
import { SplashScreen, Stack } from 'expo-router';
import AccountMenu from '../components/AccountMenu';
import { AuthProvider, useAuth } from '../lib/AuthContext';
import { homeRouteForRole } from '../lib/roles';

// Keep the splash screen up until the stored session has been read, so the person never
// sees a flash of the wrong screen.
SplashScreen.preventAutoHideAsync();

function SplashScreenController() {
  const { status } = useAuth();
  useEffect(() => {
    if (status !== 'loading') SplashScreen.hide();
  }, [status]);
  return null;
}

// Route guards (Expo Router Stack.Protected). A guard that turns false takes its screens
// out of reach: someone on them is sent to its redirectTo and their history is removed.
//   signed out -> Welcome, Log in, Create account
//   Driver     -> the Driver home only
//   Parent     -> the Parent home only
//   either role -> also the Profile screens
// So a successful login lands on the role's own home, opening the app with a stored
// session skips the Welcome screen, a Driver cannot open the Parent screen (or the
// reverse), and losing the session always ends on the login screen.
// Every guard names its destination instead of relying on "the first available screen".
// Guards only steer the UI: the server must still check the token and role (backend/auth.js).
function RootNavigator() {
  const { status, role } = useAuth();
  // null without a session, and for a role the app has no home screen for.
  const home = homeRouteForRole(role);
  const signedIn = status === 'signedIn' && home !== null;
  const elsewhere = home ?? '/login'; // where someone without access to a signed-in screen goes

  return (
    <View style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={!signedIn} redirectTo={home ?? '/'}>
          <Stack.Screen name="index" />
          <Stack.Screen name="login" options={{ headerShown: true, title: 'Log in' }} />
          <Stack.Screen name="register" options={{ headerShown: true, title: 'Create account' }} />
        </Stack.Protected>

        <Stack.Protected guard={signedIn && role === 'Driver'} redirectTo={elsewhere}>
          <Stack.Screen name="driver/index" />
          <Stack.Screen name="driver/trips" options={{ headerShown: true, title: 'Trip History', headerBackTitle: 'Back' }} />
          <Stack.Screen name="driver/trip/[tripId]" options={{ headerShown: true, title: 'Trip Details', headerBackTitle: 'Back' }} />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && role === 'Parent'} redirectTo={elsewhere}>
          <Stack.Screen name="parent/index" />
          {/* Read-only Trip History and Trip Details of the linked drivers (same screens as the Driver's). */}
          <Stack.Screen name="parent/trips" options={{ headerShown: true, title: 'Trip History', headerBackTitle: 'Back' }} />
          <Stack.Screen name="parent/trip/[tripId]" options={{ headerShown: true, title: 'Trip Details', headerBackTitle: 'Back' }} />
        </Stack.Protected>
        {/* Both roles: opened from the account menu. */}
        <Stack.Protected guard={signedIn} redirectTo={elsewhere}>
          <Stack.Screen name="profile/index" options={{ headerShown: true, title: 'Profile' }} />
          <Stack.Screen name="profile/edit" options={{ headerShown: true, title: 'Edit profile' }} />
        </Stack.Protected>
      </Stack>

      {/* Account menu (Log Out) on every signed-in screen, above the navigator. */}
      {signedIn ? <AccountMenu /> : null}
    </View>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <SplashScreenController />
      <RootNavigator />
    </AuthProvider>
  );
}

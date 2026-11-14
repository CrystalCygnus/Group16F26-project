import { useAuth } from './AuthContext';

// What happens when the person confirms "Log Out" in the account menu.
// This is the one place for it: signOut() (AuthContext) clears the saved session and local data,
// signs the app out and asks the server to revoke the token. The route guards in app/_layout.js
// then send the person to the login screen, so no navigation call is needed here.
export function useLogOut() {
  const { signOut } = useAuth();
  return signOut;
}

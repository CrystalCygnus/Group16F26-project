// What happens when the person confirms "Log Out" in the account menu.
// This is the one place for it. For now confirming only closes the dialog; clearing the
// session token and local data and returning to the login screen are the next task.
export function useLogOut() {
  return async function logOut() {};
}

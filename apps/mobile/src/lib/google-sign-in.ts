import { isRunningInExpoGo } from 'expo';
import { Platform, TurboModuleRegistry } from 'react-native';

/**
 * Native Google Sign-In. It needs a development build: Expo Go does not include the native
 * module, so the library is only loaded (and configured) when it can actually run.
 *
 * - EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID (required): the *Web* OAuth client. Google issues the ID
 *   token for this audience, and the API must list it in GOOGLE_CLIENT_IDS.
 * - EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID (iOS only): the iOS OAuth client.
 * Android is matched by package name + signing certificate SHA-1 in Google Cloud; no ID needed here.
 */
const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

export type GoogleAvailability =
  /** Ready to sign in. */
  | 'available'
  /** Running in Expo Go, which cannot include Google's native code. */
  | 'expo-go'
  /** A native build made before the Google package was added (or web): it must be rebuilt. */
  | 'not-in-build'
  /** EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID is missing from this bundle. */
  | 'not-configured';

/**
 * Asks the runtime directly whether Google's native module is present, instead of inferring it
 * from how the app was launched: importing the library without it throws at load time.
 */
export function googleSignInAvailability(): GoogleAvailability {
  const hasNativeModule = Platform.OS !== 'web' && TurboModuleRegistry.get('RNGoogleSignin') != null;
  if (!hasNativeModule) return isRunningInExpoGo() ? 'expo-go' : 'not-in-build';
  if (!webClientId) return 'not-configured';
  return 'available';
}

/** A Google problem with a message that is safe and useful to show the user. */
export class GoogleSignInError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GoogleSignInError';
  }
}

type GoogleSignInModule = typeof import('@react-native-google-signin/google-signin');
let googleModule: Promise<GoogleSignInModule> | null = null;

function loadGoogle(): Promise<GoogleSignInModule> {
  googleModule ??= import('@react-native-google-signin/google-signin').then((module) => {
    module.GoogleSignin.configure({ webClientId, iosClientId });
    return module;
  });
  return googleModule;
}

/**
 * Shows Google's account picker and returns an ID token for the API, or `null` when the user
 * cancels. Throws `GoogleSignInError` for problems the user can act on.
 */
export async function getGoogleIdToken(): Promise<string | null> {
  const { GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes } = await loadGoogle();
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (!isSuccessResponse(response)) {
      return null;
    }
    const idToken = response.data.idToken ?? (await GoogleSignin.getTokens()).idToken;
    if (!idToken) {
      throw new GoogleSignInError('Google did not return a sign-in token. Please try again.');
    }
    return idToken;
  } catch (error) {
    if (isErrorWithCode(error)) {
      switch (error.code) {
        case statusCodes.SIGN_IN_CANCELLED:
        case statusCodes.IN_PROGRESS:
          return null;
        case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
          throw new GoogleSignInError('Google sign-in needs Google Play services. Update them and try again.');
      }
    }
    throw error;
  }
}

/**
 * Forgets the Google account on this device, so the next "Continue with Google" shows the
 * account picker instead of silently reusing the last account.
 */
export async function signOutOfGoogle(): Promise<void> {
  if (googleSignInAvailability() !== 'available') return;
  try {
    const { GoogleSignin } = await loadGoogle();
    await GoogleSignin.signOut();
  } catch {
    // Signing out of Nexora must not fail because of Google.
  }
}

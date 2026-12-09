import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Extends app.json. Google Sign-In's config plugin only adds the iOS URL scheme (Android needs
 * nothing from it) and refuses to run without one, so it is enabled once
 * EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is set.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  // The URL scheme is the iOS client ID reversed: 123-abc.apps.googleusercontent.com
  // becomes com.googleusercontent.apps.123-abc.
  const iosUrlScheme = iosClientId
    ? `com.googleusercontent.apps.${iosClientId.replace(/\.apps\.googleusercontent\.com$/, '')}`
    : undefined;

  return {
    ...config,
    name: config.name ?? 'nexora',
    slug: config.slug ?? 'nexora',
    plugins: [
      ...(config.plugins ?? []),
      ...(iosUrlScheme ? [['@react-native-google-signin/google-signin', { iosUrlScheme }] as [string, unknown]] : []),
    ],
  };
};

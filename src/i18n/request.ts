import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';

import { isSupportedLocale, LOCALE_COOKIE } from './locales';

export default getRequestConfig(async () => {
  // A user's pick (Settings → Appearance cookie) wins over the deploy-wide
  // NEXT_PUBLIC_APP_LOCALE. An invalid value must not be returned alongside
  // the English fallback: next-intl uses the locale for formatting as well
  // as dictionary lookup.
  let cookieLocale: string | undefined;
  try {
    cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  } catch {
    // Outside a request (build-time prerender): no cookie.
  }
  const requested = isSupportedLocale(cookieLocale) ? cookieLocale : process.env.NEXT_PUBLIC_APP_LOCALE;
  const locale = isSupportedLocale(requested) ? requested : 'en';

  let messages;
  try {
    messages = (await import(`../../messages/${locale}.json`)).default;
  } catch {
    // Fallback to English if a supported dictionary is unavailable.
    messages = (await import(`../../messages/en.json`)).default;
  }

  return {
    locale,
    messages,
  };
});

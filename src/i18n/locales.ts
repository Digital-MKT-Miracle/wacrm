/** Every catalogue in messages/. */
export const SUPPORTED_LOCALES = ['en', 'pt', 'es', 'ko', 'id'] as const;
export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

/** Languages offered in Settings → Appearance; the choice is kept in this cookie. */
export const PICKER_LOCALES: { code: AppLocale; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'id', label: 'Bahasa Indonesia' },
];
export const LOCALE_COOKIE = 'NEXT_LOCALE';

export function isSupportedLocale(value: string | undefined | null): value is AppLocale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value ?? '');
}

/** Persist the user's pick (read by src/i18n/request.ts) and reload so every server component re-renders. */
export function switchLocale(code: AppLocale) {
  document.cookie = `${LOCALE_COOKIE}=${code}; path=/; max-age=31536000; samesite=lax`;
  window.location.reload();
}

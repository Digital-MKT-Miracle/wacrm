/** Session cookies travel over HTTPS only; local dev runs on plain http. */
export const SESSION_COOKIE_OPTIONS = {
  secure: process.env.NODE_ENV === 'production',
}

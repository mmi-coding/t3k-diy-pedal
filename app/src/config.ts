// Trailing slashes stripped: a double slash 308-redirects and loses CORS headers.
export const T3K_API = (
  (import.meta.env.VITE_T3K_API_DOMAIN as string | undefined) ?? 'https://www.tone3000.com'
).replace(/\/+$/, '');

// A key entered in the app (kept in this browser) wins over the build's VITE_PUBLISHABLE_KEY.
// Read once at load: saving a new one reloads the page.
export const KEY_PREFIX = 't3k_pub_';
const KEY_STORAGE = 't3k_publishable_key';
const envKey = (import.meta.env.VITE_PUBLISHABLE_KEY as string | undefined) ?? '';
export const storedKey = localStorage.getItem(KEY_STORAGE) ?? '';
export const PUBLISHABLE_KEY = storedKey || (envKey === 't3k_pub_your_key_here' ? '' : envKey);
/** Empty removes the stored key. */
export const storeKey = (key: string) =>
  key ? localStorage.setItem(KEY_STORAGE, key) : localStorage.removeItem(KEY_STORAGE);

// Where the OAuth redirect returns to: this page. Must be registered on the
// publishable key (http://localhost:3001 in dev, https://www.tone3000.com/diy-pedal/app
// for the hosted build). The base path is kept, the trailing slash dropped.
export const REDIRECT_URI =
  (import.meta.env.VITE_REDIRECT_URI as string | undefined) ??
  `${window.location.origin}${import.meta.env.BASE_URL}`.replace(/\/+$/, '');

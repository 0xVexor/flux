declare const __FLUX_STORE_BUILD__: boolean | undefined;

/**
 * True only when building the Chrome Web Store package (`npm run build:store`),
 * allowing bundler dead-code elimination of YouTube / yt-dlp strings and handlers.
 */
export const IS_STORE_BUILD: boolean =
  typeof __FLUX_STORE_BUILD__ !== 'undefined' && __FLUX_STORE_BUILD__ === true;

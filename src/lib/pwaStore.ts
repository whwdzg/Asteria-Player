import { isPwaStandalone } from './pwaLibrary';

export const MICROSOFT_STORE_WEB_URL = 'https://apps.microsoft.com/detail/9NVNZ4FPH67L';
export const MICROSOFT_STORE_PROTOCOL_URL = 'ms-windows-store://pdp/?productid=9NVNZ4FPH67L';

export function isWindowsPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const navigatorWithUaData = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const platform = navigatorWithUaData.userAgentData?.platform ?? navigator.userAgent;
  return /windows/i.test(platform);
}

/**
 * A Store install is more durable than a browser install on Windows: the
 * browser may evict site data, while the packaged app keeps the playlist in
 * its own app container. Only recommend it in a normal browser window.
 */
export function isMicrosoftStoreRecommended(): boolean {
  return isWindowsPlatform() && !isPwaStandalone();
}

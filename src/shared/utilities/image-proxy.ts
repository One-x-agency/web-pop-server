/**
 * Wraps an insecure HTTP image URL in an HTTPS-capable image proxy (weserv.nl).
 * This is used to resolve Mixed Content errors when the frontend is on HTTPS
 * but the backend is still on HTTP.
 * 
 * @param url - The source image URL
 * @returns The proxied HTTPS URL or the original if already secure/empty
 */
export function wrapInHttpsProxy(url: string | null | undefined): string | null {
    if (!url) return null;
    
    // If it's already HTTPS or a data URI, leave it alone
    if (url.startsWith('https:') || url.startsWith('data:')) return url;
    
    // If it's a relative path, we can't proxy it without the base URL
    if (url.startsWith('/')) return url;

    // Use images.weserv.nl as an HTTPS bridge for HTTP images
    return `https://images.weserv.nl/?url=${encodeURIComponent(url)}&default=${encodeURIComponent(url)}`;
}

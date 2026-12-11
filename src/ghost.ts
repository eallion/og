import type { GhostPost } from "./types";

const API_VERSION = "v6.0";
const PAGE_SIZE = 100;
const TIMEOUT_MS = 10000;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const FEATURE_WIDTH = 1200;

export interface GhostConfig {
    url: string;
    key: string;
}

/**
 * Fetches every published post from the Ghost Content API. The build script
 * renders one OG image per post, so pagination is handled here.
 */
export async function fetchAllPosts(config: GhostConfig): Promise<GhostPost[]> {
    const posts: GhostPost[] = [];
    let page = 1;
    let totalPages = 1;

    do {
        const url = new URL("/ghost/api/content/posts/", config.url);
        url.searchParams.set("key", config.key);
        url.searchParams.set("limit", String(PAGE_SIZE));
        url.searchParams.set("page", String(page));
        url.searchParams.set("fields", "title,slug,feature_image,updated_at");

        const response = await fetch(url, {
            headers: { "Accept-Version": API_VERSION },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        if (!response.ok) {
            throw new Error(`Ghost API returned ${response.status} on page ${page}`);
        }

        const data = (await response.json()) as {
            posts?: GhostPost[];
            meta?: { pagination?: { pages?: number } };
        };

        posts.push(...(data.posts ?? []));
        totalPages = data.meta?.pagination?.pages ?? totalPages;
        page += 1;
    } while (page <= totalPages);

    return posts;
}

/**
 * Fetches and validates a post feature image. Returns null when the image is
 * missing, too large, not an image, or the request fails. The build script
 * falls back to the bundled background in that case.
 */
export async function fetchFeatureImage(featureImage: string): Promise<ArrayBuffer | null> {
    const response = await fetch(resizeUrl(featureImage), {
        signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch(() => null);

    if (!response?.ok) {
        return null;
    }

    const mime = response.headers.get("content-type")?.split(";")[0].trim() ?? "";

    if (!mime.startsWith("image/")) {
        return null;
    }

    const bytes = await response.arrayBuffer();

    if (bytes.byteLength > MAX_IMAGE_BYTES) {
        return null;
    }

    return bytes;
}

/**
 * Ghost generates resized derivatives from the path, e.g.
 * /content/images/2026/01/photo.jpg -> /content/images/size/w1200/2026/01/photo.jpg
 * Images on an external storage adapter keep their original URL.
 */
function resizeUrl(featureImage: string): string {
    const url = new URL(featureImage);

    if (url.pathname.startsWith("/content/images/") && !url.pathname.startsWith("/content/images/size/")) {
        url.pathname = url.pathname.replace("/content/images/", `/content/images/size/w${FEATURE_WIDTH}/`);
    }

    return url.toString();
}

import { normalizeTitle } from "./title";
import type { Env, OgManifest } from "./types";

const MANIFEST_PATH = "/og-manifest.json";

let manifestPromise: Promise<OgManifest> | undefined;

function loadManifest(env: Env, origin: string): Promise<OgManifest> {
    if (!manifestPromise) {
        manifestPromise = env.ASSETS.fetch(new URL(MANIFEST_PATH, origin))
            .then(async (response) => {
                if (!response.ok) {
                    throw new Error(`Manifest returned ${response.status}`);
                }

                return (await response.json()) as OgManifest;
            })
            .catch((error) => {
                manifestPromise = undefined;
                throw error;
            });
    }

    return manifestPromise;
}

function imageHeaders(): Headers {
    return new Headers({
        "Content-Type": "image/jpeg",
        "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800",
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
    });
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const url = new URL(request.url);
        const path = url.pathname.replace(/\/+$/, "") || "/";

        if (path !== "/api/og") {
            return env.ASSETS.fetch(request);
        }

        if (request.method !== "GET" && request.method !== "HEAD") {
            return new Response("Method Not Allowed", {
                status: 405,
                headers: { Allow: "GET, HEAD" },
            });
        }

        if (request.method === "HEAD") {
            return new Response(null, { status: 200, headers: imageHeaders() });
        }

        const manifest = await loadManifest(env, url.origin).catch(() => null);

        if (!manifest) {
            return new Response("OG images are not built", {
                status: 503,
                headers: { "Cache-Control": "no-store" },
            });
        }

        const slug = (url.searchParams.get("slug") ?? "").trim().slice(0, 200);
        const rawTitle = url.searchParams.get("title");
        const title = rawTitle ? normalizeTitle(rawTitle) : "";

        // Title wins, then slug. An unknown title falls back to the default
        // image; an unknown slug is a 404, matching the old API behavior.
        let assetPath = title ? manifest.titles[title] : undefined;

        if (!assetPath && slug) {
            assetPath = manifest.slugs[slug];
        }

        if (!assetPath && slug) {
            return new Response("Post not found", {
                status: 404,
                headers: { "Cache-Control": "no-store" },
            });
        }

        assetPath ??= manifest.default;

        const asset = await env.ASSETS.fetch(new URL(assetPath, url.origin));

        if (!asset.ok) {
            return new Response("OG image not found", {
                status: 500,
                headers: { "Cache-Control": "no-store" },
            });
        }

        const headers = new Headers(asset.headers);
        headers.set("Content-Type", "image/jpeg");
        headers.set("Cache-Control", "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800");
        headers.set("Access-Control-Allow-Origin", "*");
        headers.set("X-Content-Type-Options", "nosniff");

        return new Response(asset.body, {
            status: 200,
            headers,
        });
    },
};

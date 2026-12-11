export interface Env {
    ASSETS: Fetcher;
}

export interface GhostPost {
    title: string;
    slug: string;
    feature_image: string | null;
    updated_at?: string;
}

export interface OgManifest {
    version: string;
    default: string;
    slugs: Record<string, string>;
    titles: Record<string, string>;
}

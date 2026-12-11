import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CustomFont, render } from "@cf-wasm/og/node";
import React from "react";
import sharp from "sharp";
import { Card } from "../src/card";
import { fetchAllPosts, fetchFeatureImage } from "../src/ghost";
import { normalizeTitle, titleFontSize } from "../src/title";
import type { GhostPost, OgManifest } from "../src/types";

const CARD_VERSION = "1";
const CONCURRENCY = 4;

const ROOT = process.cwd();
const ASSET_DIR = join(ROOT, "scripts", "assets");
const OUT_DIR = join(ROOT, "public", "og");
const MANIFEST_PATH = join(ROOT, "public", "og-manifest.json");

if (existsSync(join(ROOT, ".dev.vars"))) {
    process.loadEnvFile(join(ROOT, ".dev.vars"));
}

function sha256(input: string): string {
    return createHash("sha256").update(input).digest("hex");
}

function toDataUrl(bytes: Buffer, mime: string): string {
    return `data:${mime};base64,${bytes.toString("base64")}`;
}

function safeSlug(slug: string): string {
    return slug.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 200) || "post";
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
    const results = new Array<R>(items.length);
    let next = 0;

    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (true) {
                const index = next++;
                if (index >= items.length) return;
                results[index] = await fn(items[index], index);
            }
        }),
    );

    return results;
}

async function main(): Promise<void> {
    const ghostUrl = process.env.GHOST_URL?.trim();
    const ghostKey = process.env.GHOST_CONTENT_API_KEY?.trim();

    if (!ghostUrl || !ghostKey) {
        throw new Error("GHOST_URL and GHOST_CONTENT_API_KEY must be set for the build");
    }

    console.log(`Fetching posts from ${ghostUrl}`);
    const posts = (await fetchAllPosts({ url: ghostUrl, key: ghostKey })).filter((post) => post.slug && post.title);

    if (posts.length === 0) {
        throw new Error("Ghost returned no published posts");
    }

    console.log(`Fetching ${posts.length} posts; rendering with concurrency ${CONCURRENCY}`);

    const fontBuffer = await readFile(join(ASSET_DIR, "SmileySans-Oblique.ttf"));
    const fontData = fontBuffer.buffer.slice(fontBuffer.byteOffset, fontBuffer.byteOffset + fontBuffer.byteLength);
    const avatar = toDataUrl(await readFile(join(ASSET_DIR, "eallion.png")), "image/png");

    const defaultBackground = toDataUrl(
        await sharp(await readFile(join(ASSET_DIR, "featured.jpg")))
            .resize(1200, 630, { fit: "cover" })
            .jpeg({ quality: 80, mozjpeg: true })
            .toBuffer(),
        "image/jpeg",
    );

    const backgroundCache = new Map<string, Promise<string>>();

    function backgroundFor(featureImage: string | null): Promise<string> {
        if (!featureImage) return Promise.resolve(defaultBackground);

        let promise = backgroundCache.get(featureImage);

        if (!promise) {
            promise = (async () => {
                const bytes = await fetchFeatureImage(featureImage);

                if (!bytes) return defaultBackground;

                const jpeg = await sharp(Buffer.from(bytes))
                    .resize(1200, 630, { fit: "cover" })
                    .jpeg({ quality: 80, mozjpeg: true })
                    .toBuffer();

                return toDataUrl(jpeg, "image/jpeg");
            })().catch((error) => {
                console.warn(`Background failed for ${featureImage}: ${String(error)}`);
                return defaultBackground;
            });

            backgroundCache.set(featureImage, promise);
        }

        return promise;
    }

    async function renderCard(title: string, background: string, hashInput: string) {
        const hash = sha256(hashInput).slice(0, 8);
        const svg = await render(
            <Card title={title} fontSize={titleFontSize(title)} background={background} avatar={avatar} />,
            {
                width: 1200,
                height: 630,
                defaultFont: { data: fontData },
                fonts: [new CustomFont("Smiley Sans", fontData, { weight: 400, style: "normal" })],
            },
        ).asSvg();

        return {
            hash,
            jpeg: await sharp(Buffer.from(svg.image)).jpeg({ quality: 82, mozjpeg: true }).toBuffer(),
        };
    }

    await rm(OUT_DIR, { recursive: true, force: true });
    await mkdir(OUT_DIR, { recursive: true });

    const started = performance.now();
    let completed = 0;

    const entries = await mapLimit(posts, CONCURRENCY, async (post: GhostPost) => {
        const title = normalizeTitle(post.title);
        const background = await backgroundFor(post.feature_image);
        const { hash, jpeg } = await renderCard(
            title,
            background,
            `${CARD_VERSION}\n${title}\n${post.feature_image ?? ""}\n${post.updated_at ?? ""}`,
        );
        const filename = `${safeSlug(post.slug)}-${hash}.jpg`;

        await writeFile(join(OUT_DIR, filename), jpeg);

        completed += 1;

        if (completed % 50 === 0 || completed === posts.length) {
            console.log(`  ${completed}/${posts.length}`);
        }

        return {
            slug: post.slug,
            title,
            path: `/og/${filename}`,
            bytes: jpeg.length,
        };
    });

    const defaultTitle = normalizeTitle(null);
    const defaultRender = await renderCard(
        defaultTitle,
        defaultBackground,
        `${CARD_VERSION}\ndefault\n${defaultTitle}`,
    );
    const defaultPath = `/og/default-${defaultRender.hash}.jpg`;

    await writeFile(join(OUT_DIR, `default-${defaultRender.hash}.jpg`), defaultRender.jpeg);

    const manifest: OgManifest = {
        version: CARD_VERSION,
        default: defaultPath,
        slugs: {},
        titles: {},
    };

    for (const entry of entries) {
        manifest.slugs[entry.slug] = entry.path;

        if (!manifest.titles[entry.title]) {
            manifest.titles[entry.title] = entry.path;
        } else if (manifest.titles[entry.title] !== entry.path) {
            console.warn(`Duplicate title: ${entry.title}`);
        }
    }

    await writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);

    const totalBytes = entries.reduce((sum, entry) => sum + entry.bytes, 0) + defaultRender.jpeg.length;
    const seconds = ((performance.now() - started) / 1000).toFixed(1);

    console.log(
        `Done: ${entries.length} articles + 1 default image, ${(totalBytes / 1024 / 1024).toFixed(1)} MiB, ${seconds}s`,
    );
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

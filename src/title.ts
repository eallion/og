const MAX_TITLE_CHARS = 60;

const FALLBACK = "My Blog";

/**
 * Normalizes user input: strips control characters, collapses whitespace and
 * truncates by code points (never in the middle of a surrogate pair).
 */
export function normalizeTitle(input: string | null | undefined): string {
    const cleaned = (input ?? "")
        .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    const title = cleaned || FALLBACK;
    const chars = Array.from(title);

    if (chars.length <= MAX_TITLE_CHARS) {
        return title;
    }

    return `${chars.slice(0, MAX_TITLE_CHARS).join("")}…`;
}

/**
 * Picks a font size from a width-weighted length: CJK glyphs count as two
 * Latin characters. The card keeps four lines of text at every size.
 */
export function titleFontSize(title: string): number {
    let width = 0;

    for (const char of title) {
        width += /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(char) ? 2 : 1;
    }

    if (width <= 16) return 96;
    if (width <= 28) return 84;
    if (width <= 44) return 72;
    if (width <= 64) return 60;
    return 52;
}

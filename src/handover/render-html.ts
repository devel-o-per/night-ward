import { headlineOf, healRateLines, sectionsOf, timeLine, titleOf, type Night, type Section } from "./render-md.ts";

const STYLE = [
    "body{font-family:system-ui,sans-serif;max-width:52rem;margin:2rem auto;padding:0 1rem;line-height:1.5;color:#1d2328;background:#fbfbf8}",
    "h1{font-size:1.5rem}",
    "h2{font-size:1.15rem;border-bottom:1px solid #d0d7de;padding-bottom:.25rem;margin-top:2rem}",
    "h3{font-size:1rem;margin-bottom:.25rem}",
    "ul{padding-left:1.25rem}",
    ".headline{font-weight:600}",
].join("");

export function escapeHtml(value: string): string {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function inline(text: string): string {
    return escapeHtml(text);
}

/** Turns a section's lines into HTML blocks: "### " sub-headings, "- " lists, everything else paragraphs. */
function blocksOf(lines: readonly string[]): string[] {
    const out: string[] = [];
    let open = false;
    for (const line of lines) {
        const isItem = line.startsWith("- ");
        if (open && !isItem) {
            out.push("</ul>");
            open = false;
        }
        if (isItem && !open) {
            out.push("<ul>");
            open = true;
        }
        out.push(blockFor(line, isItem));
    }
    if (open) out.push("</ul>");
    return out;
}

function blockFor(line: string, isItem: boolean): string {
    if (isItem) return `<li>${inline(line.slice(2))}</li>`;
    if (line.startsWith("### ")) return `<h3>${inline(line.slice(4))}</h3>`;
    return `<p>${inline(line)}</p>`;
}

function sectionHtml(section: Section): string {
    return `<section>\n<h2>${inline(section.title)}</h2>\n${blocksOf(section.lines).join("\n")}\n</section>`;
}

function linkify(html: string): string {
    return html.replace(/\[([^[\]]+)\]\(([^()\s]+)\)/g, '<a href="$2">$1</a>');
}

/** The morning report: "## " lines are headings, the rest go through the section blocks; links are escaped first, then made anchors. */
function morningHtml(text: string): string {
    const out: string[] = [];
    let run: string[] = [];
    const flush = (): void => {
        out.push(...blocksOf(run.filter((line) => line !== "")));
        run = [];
    };
    for (const line of text.split("\n")) {
        if (line.startsWith("## ")) {
            flush();
            out.push(`<h2>${inline(line.slice(3))}</h2>`);
        } else {
            run.push(line);
        }
    }
    flush();
    return `<div class="morning">\n${linkify(out.join("\n"))}\n</div>`;
}

export function renderHtml(night: Night, morning?: string): string {
    const title = titleOf(night);
    const body = sectionsOf(night).map(sectionHtml).join("\n");
    return [
        "<!DOCTYPE html>",
        '<html lang="en">',
        "<head>",
        '<meta charset="utf-8">',
        `<title>${inline(title)}</title>`,
        `<style>${STYLE}</style>`,
        "</head>",
        "<body>",
        `<h1>${inline(title)}</h1>`,
        ...(morning === undefined ? [] : [morningHtml(morning), "<h2>Full report</h2>"]),
        `<p class="headline">${inline(headlineOf(night))}</p>`,
        `<p class="time">${inline(timeLine(night))}</p>`,
        ...healRateLines(night).map((line) => `<p>${inline(line)}</p>`),
        body,
        "</body>",
        "</html>",
        "",
    ].join("\n");
}

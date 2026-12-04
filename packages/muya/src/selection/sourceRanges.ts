// Mapping from source (markdown) offsets to rendered DOM Ranges.
//
// `Muya.setCursorByOffset` already resolves a source position onto the block
// tree, but it does that by injecting sentinels into the markdown and parsing
// it — once per call. The Markdown comment layer needs the geometry of every
// saved comment on each repaint, so doing that per comment would re-parse the
// whole document dozens of times.
//
// Instead we walk the rendered content blocks in document order and locate each
// block's verbatim text in the serialized markdown with a running cursor. Block
// text is exactly what the serializer emits for that block, so the alignment
// holds even though syntax markers (which are hidden in the DOM) also occupy
// source positions — we map block-local offsets, never raw DOM text offsets.

import type Content from '../block/base/content';
import type { Muya } from '../muya';
import { getNodeAndOffset } from './dom';

/** A half-open `[start, end)` offset pair into the normalized markdown. */
export interface ISourceOffsetRange {
    start: number;
    end: number;
}

interface IContentSpan {
    block: Content;
    start: number;
    end: number;
}

function collectContentSpans(muya: Muya): IContentSpan[] {
    const scrollPage = muya.editor.scrollPage;
    if (!scrollPage)
        return [];

    const blocks: Content[] = [];
    scrollPage.depthFirstTraverse((node) => {
        if (node.isContent())
            blocks.push(node as Content);
    });

    const markdown = muya.getMarkdown();
    const spans: IContentSpan[] = [];
    let cursor = 0;

    for (const block of blocks) {
        const text = block.text;
        if (!text)
            continue;

        const start = markdown.indexOf(text, cursor);
        if (start === -1)
            continue;

        spans.push({ block, start, end: start + text.length });
        cursor = start + text.length;
    }

    return spans;
}

function rangeWithin(block: Content, from: number, to: number): Range | null {
    const dom = block.domNode;
    if (!dom)
        return null;

    const length = block.text.length;
    const start = Math.min(Math.max(from, 0), length);
    const end = Math.min(Math.max(to, 0), length);
    if (end <= start)
        return null;

    const anchor = getNodeAndOffset(dom, start);
    const focus = getNodeAndOffset(dom, end);
    if (!anchor.node || !focus.node)
        return null;

    try {
        const range = document.createRange();
        range.setStart(anchor.node, anchor.offset);
        range.setEnd(focus.node, focus.offset);

        return range;
    }
    catch {
        return null;
    }
}

/**
 * Resolve offset ranges against the current document, returning one list of
 * Ranges per input range (a range spanning blocks yields one Range per block,
 * which is what the CSS Custom Highlight API needs in order to paint it).
 *
 * Only geometry is produced — the DOM and the document state are untouched, so
 * callers can repaint on every keystroke without disturbing the caret.
 */
export function resolveSourceRanges(
    muya: Muya,
    ranges: ISourceOffsetRange[],
): Range[][] {
    if (!ranges.length || typeof document === 'undefined')
        return [];

    const spans = collectContentSpans(muya);
    if (!spans.length)
        return ranges.map(() => []);

    return ranges.map(({ start, end }) => {
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
            return [];

        const result: Range[] = [];
        for (const span of spans) {
            if (span.end <= start)
                continue;
            if (span.start >= end)
                break;

            const range = rangeWithin(
                span.block,
                Math.max(start, span.start) - span.start,
                Math.min(end, span.end) - span.start,
            );
            if (range)
                result.push(range);
        }

        return result;
    });
}

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Muya } from '../../muya';

// The Markdown comment layer paints saved comment anchors onto the rendered
// document. It can only do that if a normalized markdown offset range can be
// resolved back to one or more DOM Ranges, including ranges that cross blocks
// and ranges that fall inside a table cell (whose state-tree path differs from
// its block-tree path).

const bootedHosts: HTMLElement[] = [];
let originalVersion: string | undefined;
let hadVersion = false;

beforeEach(() => {
    hadVersion = 'MUYA_VERSION' in window;
    originalVersion = window.MUYA_VERSION;
    window.MUYA_VERSION = 'test';
});

afterEach(() => {
    while (bootedHosts.length) {
        const host = bootedHosts.pop()!;
        host.remove();
    }
    if (hadVersion)
        window.MUYA_VERSION = originalVersion as string;
    else
        delete (window as Partial<Window>).MUYA_VERSION;
});

function bootMuya(markdown: string): Muya {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const muya = new Muya(host, { markdown, frontMatter: true, texMathDollars: true, gfmTable: true } as ConstructorParameters<typeof Muya>[1]);
    muya.init();
    bootedHosts.push(muya.domNode);
    return muya;
}

function offsetRangeOf(muya: Muya, quote: string) {
    const start = muya.getMarkdown().indexOf(quote);
    expect(start).toBeGreaterThanOrEqual(0);
    return { start, end: start + quote.length };
}

function textOf(ranges: Range[]): string {
    return ranges.map(range => range.toString()).join('\n');
}

describe('muya.getRenderedRanges()', () => {
    it('resolves an offset range inside a single paragraph', () => {
        const muya = bootMuya('first para\n\nsecond para here\n');
        const quote = 'second para';
        const [ranges] = muya.getRenderedRanges([offsetRangeOf(muya, quote)]);

        expect(ranges).toHaveLength(1);
        expect(ranges![0].toString()).toBe(quote);
    });

    it('splits a range that spans two paragraphs into one range per block', () => {
        const muya = bootMuya('first para\n\nsecond para\n');
        const [ranges] = muya.getRenderedRanges([offsetRangeOf(muya, 'para\n\nsecond')]);

        expect(ranges).toHaveLength(2);
        expect(ranges![0].toString()).toBe('para');
        expect(ranges![1].toString()).toBe('second');
    });

    it('resolves an offset range inside a table cell', () => {
        const muya = bootMuya('| a | b |\n| --- | --- |\n| cell one | cell two |\n');
        const quote = 'cell two';
        const [ranges] = muya.getRenderedRanges([offsetRangeOf(muya, quote)]);

        expect(ranges).toHaveLength(1);
        expect(ranges![0].toString()).toBe(quote);
    });

    it('keeps input order when several ranges are requested at once', () => {
        const muya = bootMuya('alpha\n\nbeta\n\ngamma\n');
        const resolved = muya.getRenderedRanges([
            offsetRangeOf(muya, 'gamma'),
            offsetRangeOf(muya, 'alpha'),
        ]);

        expect(resolved).toHaveLength(2);
        expect(resolved[0]![0].toString()).toBe('gamma');
        expect(resolved[1]![0].toString()).toBe('alpha');
    });

    it('returns an empty range list for an empty selection', () => {
        const muya = bootMuya('alpha\n\nbeta\n');
        const { start } = offsetRangeOf(muya, 'alpha');
        const [ranges] = muya.getRenderedRanges([{ start, end: start }]);

        expect(ranges).toEqual([]);
    });

    it('does not modify the document while resolving ranges', () => {
        const muya = bootMuya('alpha\n\nbeta\n');
        const before = muya.getMarkdown();
        textOf(muya.getRenderedRanges([offsetRangeOf(muya, 'alpha')])[0] ?? []);

        expect(muya.getMarkdown()).toBe(before);
    });
});

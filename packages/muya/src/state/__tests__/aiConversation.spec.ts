// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { conversationMarkdown } from '../../utils/marked/extensions/aiConversation';
import { getSanitizeClipboardHtml } from '../../utils/marked/getClipboardHtml';
import HtmlToMarkdown from '../htmlToMarkdown';
import { MarkdownToState } from '../markdownToState';
import { renderToStaticHTML } from '../renderToStaticHTML';
import ExportMarkdown from '../stateToMarkdown';

const parse = (markdown: string) => new MarkdownToState().generate(markdown);
const serialize = (markdown: string) => new ExportMarkdown().generate(parse(markdown));
const example = '::: user\n请解释 **Markdown**。\n:::\n\n::: assistant\n## 回答\n\n- 可以写列表\n- 可以写 `代码`\n\n```js\nconsole.log(1)\n```\n:::\n';

describe('aI conversation Markdown', () => {
    it('creates two editable containers with ordinary Markdown children', () => {
        const state = parse(example);
        expect(state).toHaveLength(2);
        expect(state[0]).toMatchObject({ name: 'block-quote', meta: { conversationRole: 'user' }, children: [{ name: 'paragraph', text: '请解释 **Markdown**。' }] });
        expect(state[1]).toMatchObject({ name: 'block-quote', meta: { conversationRole: 'assistant' }, children: [{ name: 'atx-heading' }, { name: 'bullet-list' }, { name: 'code-block' }] });
    });

    it('preserves roles, block content and order through repeated round trips', () => {
        const normalized = serialize(example);
        expect(parse(normalized)).toEqual(parse(example));
        expect(serialize(normalized)).toBe(normalized);
        expect(normalized).toContain('::: user\n');
        expect(normalized).toContain('::: assistant\n');
    });

    it('recognizes Windows CRLF messages without consuming following text', () => {
        const source = '::: user\r\nQuestion\r\n:::\r\n\r\nAfter';
        expect(parse(source)).toMatchObject([{ meta: { conversationRole: 'user' }, children: [{ text: 'Question' }] }, { text: 'After' }]);
    });

    it('keeps empty messages editable', () => {
        expect(parse('::: user\n:::\n')).toEqual([{ name: 'block-quote', meta: { conversationRole: 'user' }, children: [{ name: 'paragraph', text: '' }] }]);
    });

    it('does not consume closing markers in backtick or tilde code examples', () => {
        for (const fence of ['```', '~~~~']) {
            const markdown = `::: assistant\n${fence}text\n::: user\nexample\n:::\n${fence}\n\nEnd\n:::\n`;
            expect(parse(markdown)).toHaveLength(1);
            expect(parse(serialize(markdown))).toEqual(parse(markdown));
        }
    });

    it('chooses a longer outer fence for nested or literal colon markers', () => {
        const inner = '::: user\nNested\n:::\n';
        const markdown = conversationMarkdown('assistant', inner);
        expect(markdown).toMatch(/^:::: assistant\n/);
        expect(parse(markdown)).toMatchObject([{ meta: { conversationRole: 'assistant' }, children: [{ meta: { conversationRole: 'user' } }] }]);
        expect(parse(serialize(markdown))).toEqual(parse(markdown));
    });

    it('does not interpret incomplete messages, unknown roles or code contents', () => {
        for (const markdown of ['::: user\nunfinished', '::: admin\nhello\n:::', '```text\n::: user\nhello\n:::\n```']) {
            expect(parse(markdown).some(state => state.name === 'block-quote')).toBe(false);
        }
    });

    it('allows ordinary Markdown before and after adjacent messages', () => {
        const states = parse(`Before\n\n${example}\nAfter`);
        expect(states).toHaveLength(4);
        expect(states[0]).toMatchObject({ name: 'paragraph', text: 'Before' });
        expect(states[3]).toMatchObject({ name: 'paragraph', text: 'After' });
    });

    it('renders roles and Markdown content in HTML and strips executable input', () => {
        const html = renderToStaticHTML(`${example}\n::: assistant\n<img src="x" onerror="alert(1)">\n<script>alert(1)</script>\n:::`);
        expect(html).toContain('mu-ai-message-user');
        expect(html).toContain('mu-ai-message-assistant');
        expect(html).toContain('<strong>Markdown</strong>');
        expect(html).toContain('<h2>回答</h2>');
        expect(html).not.toContain('onerror');
        expect(html).not.toContain('<script');
    });

    it('preserves conversation roles when HTML is copied and pasted', () => {
        const html = getSanitizeClipboardHtml(example);
        const markdown = new HtmlToMarkdown().generate(html);
        expect(markdown).toContain('::: user');
        expect(markdown).toContain('::: assistant');
        expect(markdown).not.toContain('\n用户\n');
        expect(parse(markdown)).toHaveLength(2);
    });

    it('supports tables, formulas and block quotes inside an answer', () => {
        const states = parse('::: assistant\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n$$\nx^2\n$$\n\n> quoted\n:::');
        expect(states).toMatchObject([{ children: [{ name: 'table' }, { name: 'math-block' }, { name: 'block-quote', children: [{ text: 'quoted' }] }] }]);
    });
});

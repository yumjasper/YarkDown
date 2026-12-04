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
const example = '::: question\n请解释 **Markdown**。\n:::\n\n::: answer\n## 回答\n\n- 可以写列表\n- 可以写 `代码`\n\n```js\nconsole.log(1)\n```\n:::\n';

describe('q&A conversation Markdown', () => {
    it('creates two editable containers with ordinary Markdown children', () => {
        const state = parse(example);
        expect(state).toHaveLength(2);
        expect(state[0]).toMatchObject({ name: 'block-quote', meta: { conversationRole: 'question' }, children: [{ name: 'paragraph', text: '请解释 **Markdown**。' }] });
        expect(state[1]).toMatchObject({ name: 'block-quote', meta: { conversationRole: 'answer' }, children: [{ name: 'atx-heading' }, { name: 'bullet-list' }, { name: 'code-block' }] });
    });

    it('preserves roles, block content and order through repeated round trips', () => {
        const normalized = serialize(example);
        expect(parse(normalized)).toEqual(parse(example));
        expect(serialize(normalized)).toBe(normalized);
        expect(normalized).toContain('::: question\n');
        expect(normalized).toContain('::: answer\n');
    });

    it('reads legacy user/assistant fences but writes neutral roles', () => {
        const legacy = '::: user\n问题\n:::\n\n::: assistant\n回答\n:::\n';
        const state = parse(legacy);
        expect(state).toMatchObject([{ meta: { conversationRole: 'question' } }, { meta: { conversationRole: 'answer' } }]);
        expect(serialize(legacy)).toContain('::: question\n');
        expect(serialize(legacy)).toContain('::: answer\n');
    });

    it('recognizes Windows CRLF messages without consuming following text', () => {
        const source = '::: question\r\nQuestion\r\n:::\r\n\r\nAfter';
        expect(parse(source)).toMatchObject([{ meta: { conversationRole: 'question' }, children: [{ text: 'Question' }] }, { text: 'After' }]);
    });

    it('keeps empty messages editable', () => {
        expect(parse('::: question\n:::\n')).toEqual([{ name: 'block-quote', meta: { conversationRole: 'question' }, children: [{ name: 'paragraph', text: '' }] }]);
    });

    it('does not consume closing markers in backtick or tilde code examples', () => {
        for (const fence of ['```', '~~~~']) {
            const markdown = `::: answer\n${fence}text\n::: question\nexample\n:::\n${fence}\n\nEnd\n:::\n`;
            expect(parse(markdown)).toHaveLength(1);
            expect(parse(serialize(markdown))).toEqual(parse(markdown));
        }
    });

    it('chooses a longer outer fence for nested or literal colon markers', () => {
        const inner = '::: question\nNested\n:::\n';
        const markdown = conversationMarkdown('answer', inner);
        expect(markdown).toMatch(/^:::: answer\n/);
        expect(parse(markdown)).toMatchObject([{ meta: { conversationRole: 'answer' }, children: [{ meta: { conversationRole: 'question' } }] }]);
        expect(parse(serialize(markdown))).toEqual(parse(markdown));
    });

    it('does not interpret incomplete messages, unknown roles or code contents', () => {
        for (const markdown of ['::: question\nunfinished', '::: admin\nhello\n:::', '```text\n::: question\nhello\n:::\n```']) {
            expect(parse(markdown).some(state => state.name === 'block-quote')).toBe(false);
        }
    });

    it('allows ordinary Markdown before and after adjacent messages', () => {
        const states = parse(`Before\n\n${example}\nAfter`);
        expect(states).toHaveLength(4);
        expect(states[0]).toMatchObject({ name: 'paragraph', text: 'Before' });
        expect(states[3]).toMatchObject({ name: 'paragraph', text: 'After' });
    });

    it('renders roles and Markdown content in HTML, without a visible caption, and strips executable input', () => {
        const html = renderToStaticHTML(`${example}\n::: answer\n<img src="x" onerror="alert(1)">\n<script>alert(1)</script>\n:::`);
        expect(html).toContain('mu-ai-message-user');
        expect(html).toContain('mu-ai-message-assistant');
        expect(html).toContain('data-ai-role="question"');
        expect(html).toContain('data-ai-role="answer"');
        expect(html).not.toContain('mu-ai-message-label');
        expect(html).not.toContain('>用户<');
        expect(html).not.toContain('>AI<');
        expect(html).toContain('<strong>Markdown</strong>');
        expect(html).toContain('<h2>回答</h2>');
        expect(html).not.toContain('onerror');
        expect(html).not.toContain('<script');
    });

    it('preserves conversation roles when HTML is copied and pasted', () => {
        const html = getSanitizeClipboardHtml(example);
        expect(html).not.toContain('mu-ai-message-label');
        const markdown = new HtmlToMarkdown().generate(html);
        expect(markdown).toContain('::: question');
        expect(markdown).toContain('::: answer');
        expect(parse(markdown)).toHaveLength(2);
    });

    it('supports tables, formulas and block quotes inside an answer', () => {
        const states = parse('::: answer\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n$$\nx^2\n$$\n\n> quoted\n:::');
        expect(states).toMatchObject([{ children: [{ name: 'table' }, { name: 'math-block' }, { name: 'block-quote', children: [{ text: 'quoted' }] }] }]);
    });
});

// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { MarkdownToHtml } from '../markdownToHtml';

const conversation = '::: user\n问题 **内容**\n:::\n\n::: assistant\n## 答案\n\n1. 第一项\n2. 第二项\n:::\n';

describe('aI conversation styled export', () => {
    it('includes shared conversation styling in the HTML consumed by PDF export', async () => {
        const html = await new MarkdownToHtml(conversation).renderHtml();
        expect(html).toContain('<style>');
        expect(html).toContain('.mu-ai-message-user');
        expect(html).toMatch(/width:\s*78%/);
        expect(html).toContain('mu-ai-message-assistant');
        expect(html).toContain('<strong>内容</strong>');
        expect(html).toContain('<ol>');
        expect(html).not.toContain('::: assistant');
    });

    it('preserves the conversation in a standalone exported HTML document', async () => {
        const html = await new MarkdownToHtml(conversation).generate({ title: 'AI 对话', inlineStyles: false });
        expect(html).toContain('<!DOCTYPE html>');
        expect(html).toContain('mu-ai-message-user');
        expect(html).toContain('mu-ai-message-assistant');
        expect(html).toContain('AI 对话');
    });

    it('does not inject conversation styles into ordinary documents', async () => {
        const html = await new MarkdownToHtml('# Ordinary\n\nBody').renderHtml();
        expect(html).not.toContain('mu-ai-message');
        expect(html).not.toContain('<style>');
    });
});

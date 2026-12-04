import type { MarkedExtension, Tokens } from 'marked';

export type TConversationRole = 'user' | 'assistant';

export interface IConversationToken {
    type: 'aiConversation';
    raw: string;
    text: string;
    role: TConversationRole;
    tokens: Tokens.Generic[];
}

export function conversationFence(text: string): string {
    const runs = text.match(/^:{3}[^\n]*$/gm) ?? [];
    return ':'.repeat(Math.max(3, ...runs.map(line => /^:+/.exec(line)![0].length + 1)));
}

export function conversationMarkdown(role: TConversationRole, text: string): string {
    const fence = conversationFence(text);
    return `${fence} ${role}\n${text.replace(/\n+$/, '')}\n${fence}\n`;
}

function readConversation(src: string) {
    const opening = /^(:{3,})[ \t]+(user|assistant)[ \t]*\r?\n/.exec(src);
    if (!opening)
        return;

    const fenceLength = opening[1].length;
    let codeFence: { char: string; length: number } | undefined;
    let offset = opening[0].length;
    for (const line of src.slice(offset).split('\n')) {
        // A literal closing marker inside a code example belongs to that code,
        // not to the enclosing conversation. Longer colon fences allow nesting.
        if (codeFence) {
            const closing = /^ {0,3}(`+|~+)[ \t\r]*$/.exec(line);
            if (closing && closing[1][0] === codeFence.char && closing[1].length >= codeFence.length)
                codeFence = undefined;
        }
        else {
            const closing = /^(:{3,})[ \t\r]*$/.exec(line);
            if (closing && closing[1].length === fenceLength) {
                const end = offset + line.length + (src[offset + line.length] === '\n' ? 1 : 0);
                return {
                    raw: src.slice(0, end),
                    text: src.slice(opening[0].length, offset).replace(/\r\n?/g, '\n').replace(/\n$/, ''),
                    role: opening[2] as TConversationRole,
                };
            }
            const code = /^ {0,3}(`{3,}|~{3,})/.exec(line);
            if (code && !(code[1][0] === '`' && line.slice(code[0].length).includes('`')))
                codeFence = { char: code[1][0], length: code[1].length };
        }
        offset += line.length + 1;
    }
}

export default function aiConversationExtension(): MarkedExtension {
    return {
        extensions: [{
            name: 'aiConversation',
            level: 'block',
            start(src) {
                const match = /(?:^|\n):{3,}[ \t]+(?:user|assistant)[ \t]*\r?\n/.exec(src);
                return match ? match.index + (match[0].startsWith('\n') ? 1 : 0) : undefined;
            },
            tokenizer(src) {
                const conversation = readConversation(src);
                if (!conversation)
                    return;
                return {
                    type: 'aiConversation',
                    ...conversation,
                    tokens: this.lexer.blockTokens(conversation.text, []),
                };
            },
            renderer(token) {
                const conversation = token as IConversationToken;
                const label = conversation.role === 'user' ? '用户' : 'AI';
                return `<section class="mu-ai-message mu-ai-message-${conversation.role}" data-ai-role="${conversation.role}"><div class="mu-ai-message-label">${label}</div>\n${this.parser.parse(conversation.tokens)}</section>\n`;
            },
        }],
    };
}

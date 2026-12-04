import type { Muya } from '../../../muya';
import type { IBlockQuoteState } from '../../../state/types';
import { mixins } from '../../../utils';
import { cssRole } from '../../../utils/marked/extensions/aiConversation';
import Parent from '../../base/parent';
import IContainerQueryBlock from '../../mixins/containerQueryBlock';
import { ScrollPage } from '../../scrollPage';

@mixins(IContainerQueryBlock)
class BlockQuote extends Parent {
    static override blockName = 'block-quote';

    private _meta?: IBlockQuoteState['meta'];

    static create(muya: Muya, state: IBlockQuoteState) {
        const blockQuote = new BlockQuote(muya);
        blockQuote._meta = state.meta;
        if (state.meta?.conversationRole) {
            const role = state.meta.conversationRole;
            const css = cssRole(role);
            blockQuote.domNode!.classList.add('mu-ai-message', `mu-ai-message-${css}`);
            blockQuote.domNode!.setAttribute('data-ai-role', role);
            // No visible caption: messages may hold self-answers or multi-party
            // replies, so a role word in the UI would be misleading.
            blockQuote.domNode!.setAttribute('aria-label', role === 'question' ? '提问' : '回答');
        }

        for (const child of state.children)
            blockQuote.append(ScrollPage.loadBlock(child.name).create(muya, child));

        return blockQuote;
    }

    override get path() {
        const { path: pPath } = this.parent!;
        const offset = this.parent!.offset(this);

        return [...pPath, offset, 'children'];
    }

    constructor(muya: Muya) {
        super(muya);
        this.tagName = 'blockquote';
        this.classList = ['mu-block-quote'];
        this.createDomNode();
    }

    override getState(): IBlockQuoteState {
        const state: IBlockQuoteState = {
            name: 'block-quote',
            children: this.children.map(child => (child as Parent).getState()),
        };

        if (this._meta)
            state.meta = this._meta;

        return state;
    }
}

export default BlockQuote;

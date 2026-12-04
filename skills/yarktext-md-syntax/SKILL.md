---
name: yarktext-md-syntax
description: YarkText 的 Markdown 语法规范，重点是标准 Markdown 之外的扩展写法。为 YarkText 写作、插入或改写图片时使用，尤其是需要图注（图片 title 渲染为图片下方说明文字）、高亮、行内 diff、脚注、TeX 分隔符、多行引用、[TOC]、mermaid/PlantUML/Vega-Lite 围栏、emoji、上下标与原始 HTML 的场景；也用于把这些文档转换或降级为通用 Markdown 时判断哪些写法会失效。
---

# YarkText Markdown 语法

## 使用原则

- 标准 CommonMark / GFM 写法优先。扩展语法只是增强，换一个渲染器就可能失效。
- 扩展语法在 YarkText 里默认开关不一致（见下表）。不要因为某个写法在 YarkText 中能渲染，就认为它也出现在 GitHub、GitLab 或静态站点生成器里。
- 改写用户原文时，保留已有的扩展写法；不要擅自删除图片 title、把图注搬进正文，或把 `<figure>` 改写成普通段落。
- 无法确认目标平台是否支持时，明确说明“这是 YarkText 扩展”，不要声称所有 Markdown 渲染器都支持。

## 图片图注

YarkText 把 Markdown 图片的 title 渲染成图片下方居中的可见图注。这是最常用、也最容易在转换中丢失的扩展。

```markdown
![流程图](assets/flow.png '登录流程：三个校验分支')
```

- title 才会成为图注；alt 只作为替代文本，不生成图注。
- 引用式图片同样生效：

```markdown
![架构图][arch]

[arch]: assets/arch.png '服务端由网关与两个业务域组成'
```

- 行内图片（图片与文字同一段）也会显示图注。
- 原始 HTML `<img title="...">` 在编辑器中同样生成图注。
- 图片加载失败时图注不显示；图注不能替代 alt，给图片补 alt 仍然必要。
- 图注文本按纯文本呈现，不解析 Markdown。不要在 title 里写 `**加粗**` 或链接。
- title 用双引号包裹（也可用 `'...'` 或 `(...)`）。内容本身带双引号时用反斜杠转义：`![a](b "他说 \"好\"")`。写 `&quot;` 不会解码，会原样显示。
- 括号型 title 中不能出现未转义的 `(`。
- 一张图只写一句图注，不要图注写完再补一行 `*说明文字*`，那会产生重复描述。

导出行为：

- DOCX 导出会把独立成段的图片 title 追加为独立的“图注”段落（居中、灰色、与图片保持同页）。这是图注在导出侧的原生支持。
- HTML / PDF 导出走标准 Markdown 渲染，title 只作为悬停提示，不产生可见图注。需要导出后也能看到可见说明时，改用原始 HTML：

```markdown
<figure>
  <img src="assets/flow.png" alt="流程图" />
  <figcaption>登录流程：三个校验分支</figcaption>
</figure>
```

`figure` / `figcaption` 在 YarkText 编辑器、HTML 导出和 DOCX 导出中都能正常呈现，是跨端最稳的写法。注意整块之间不要留空行，否则 HTML 块会按空行断开，`figcaption` 会掉到块外。

## 扩展语法与默认开关

| 写法                                                                                        | 渲染结果                    | YarkText 默认                | 注意                                                                                   |
| ------------------------------------------------------------------------------------------- | --------------------------- | ---------------------------- | -------------------------------------------------------------------------------------- |
| `==文本==`                                                                                  | `<mark>` 高亮               | 关闭                         | 需在 Preferences → Markdown 打开 Highlight；关闭时按字面显示                           |
| `{+ 新增 +}` `[+ 新增 +]` `{- 删除 -}` `[- 删除 -]`                                         | `<ins>` / `<del>` 行内 diff | 关闭                         | 开闭括号必须同类型配对；内容按字面渲染，内部 Markdown 与代码不解析；空内容保持字面     |
| `[^id]` 与 `[^id]: 说明`                                                                    | 脚注引用 + 文末脚注区       | 关闭                         | 编号由渲染器生成，不要手写序号                                                         |
| `$...$`、`$$...$$`                                                                          | 行内 / 块级公式             | 开启                         | 块级公式独占段落时居中显示；与正文同行则按行内处理                                     |
| `\(...\)`、`\[...\]`                                                                        | 行内 / 块级公式             | 关闭                         | 与 Pandoc、KaTeX auto-render 一致；开启后会与方括号转义冲突，`- \[TODO\]` 会被当成公式 |
| `\\(...\\)`、`\\[...\\]`                                                                    | 行内 / 块级公式             | 关闭                         | 可与单反斜杠写法同时开启，两种开头不会冲突                                             |
| 围栏 ` ```math `、行内 ``$`...`$``                                                          | 公式                        | 关闭                         | 属 GFM 数学扩展，需单独打开                                                            |
| `>>>` 包裹的段落                                                                            | 多行引用块                  | 关闭                         | 关闭时按字面文本显示，不要用它写普通引用                                               |
| 单独一行 `[TOC]`                                                                            | 实时目录大纲                | 开启                         | 必须独占一行，Markdown 中保留原样；`[[TOC]]`、`{{TOC}}` 不被识别                       |
| 围栏 `mermaid` / `plantuml` / `vega-lite` / `flowchart` / `sequence` / `echarts`            | 图表                        | 开启                         | PlantUML 默认走 `https://www.plantuml.com/plantuml`，涉密内容不要用它渲染              |
| `:emoji_name:`                                                                              | emoji                       | 开启                         | 名字必须合法，否则原样输出                                                             |
| `<kbd>` `<mark>` `<u>` `<sup>` `<sub>` `<ruby><rt>` `<span style="color:…">` `<a name="…">` | 原始 HTML 呈现              | 开启（`disableHtml: false`） | 也是跨端降级时最可靠的写法                                                             |
| `- [ ]` / `- [x]`                                                                           | 任务列表                    | 开启                         | 勾选状态写回 Markdown，不要靠字符模拟                                                  |
| `^文本^` / `~文本~`                                                                         | 上标 / 下标                 | 取决于 Preferences           | 桌面端默认关闭；不确定时用 `<sup>` / `<sub>` 更稳                                      |

## 给 Agent 的写作与转换规范

1. 为 YarkText 写文档时，图片一律用 `![alt](src "图注")` 提供图注，alt 写客观描述，两者不要重复同一句话。
2. 需要导出 HTML/PDF 且图注必须可见时，用 `<figure>` + `<figcaption>`，不要指望 title。
3. 不确定对方环境是否开启扩展时，避开高亮、行内 diff、脚注、多行引用来承载关键信息，或改写为 `<mark>`、`<ins>`、`<del>`、正文说明、普通引用块。
4. 转换成通用 Markdown 时按此降级：图注 → `<figure>` 或紧随其后的说明段落；`==x==` → `<mark>x</mark>` 或 `**x**`；`{+…+}`/`{-…-}` → `<ins>` / `<del>`；脚注 → 文末手动编号的说明；`[TOC]` → 删除或换成目标平台的目录语法。
5. 公式统一用 `$...$` / `$$...$$`；只有在确认环境支持时才用 `\(...\)`。
6. 修改他人文档时保持最小改动：只动被要求的部分，保留原有 title、HTML 块与围栏语言标识。

## 参考位置

- 用户文档：`packages/website/content/docs/end-user/MARKDOWN_SYNTAX.md`
- 偏好项默认值：`packages/website/content/docs/end-user/PREFERENCES.md`
- Word 导出图注实现：`docs/WORD_EXPORT.md`、`packages/desktop/src/main/utils/wordDom.ts`
- 引擎扩展开关：`packages/muya/src/config/index.ts`

import { marked, type Token, type Tokens } from 'marked';
import { Fragment, memo, type ReactNode } from 'react';

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': '\u00A0',
};
const decode = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity] ?? entity);

function Link({ href, children }: { href: string; children: ReactNode }) {
  // 主进程只会用浏览器打开网页地址，其他的点了没有反应，所以只显示文字。
  if (!/^https?:\/\//i.test(href)) return <span title={href}>{children}</span>;
  return (
    <a href={href} title={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

function Cells({ row, tag: Tag }: { row: Tokens.TableCell[]; tag: 'th' | 'td' }) {
  return (
    <tr>
      {row.map((cell, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 解析结果没有稳定的 id。
        <Tag key={index} style={{ textAlign: cell.align ?? undefined }}>
          {render(cell.tokens)}
        </Tag>
      ))}
    </tr>
  );
}

function renderOne(token: Token): ReactNode {
  // 库里的 Token 混进了允许任意字段的类型，所以按种类分别指明。
  const inner = () => render((token as { tokens?: Token[] }).tokens);
  switch (token.type) {
    case 'space':
    case 'def':
      return null;
    case 'heading': {
      // 页面标题已经用了 h1 和 h2。
      const { depth } = token as Tokens.Heading;
      const Tag = `h${Math.min(depth + 2, 6)}` as 'h3';
      return <Tag className={`md-h${Math.min(depth, 4)}`}>{inner()}</Tag>;
    }
    case 'paragraph':
      return <p>{inner()}</p>;
    case 'strong':
      return <strong>{inner()}</strong>;
    case 'em':
      return <em>{inner()}</em>;
    case 'del':
      return <del>{inner()}</del>;
    case 'br':
      return <br />;
    case 'hr':
      return <hr />;
    case 'blockquote':
      return <blockquote>{inner()}</blockquote>;
    case 'codespan':
      return <code>{(token as Tokens.Codespan).text}</code>;
    case 'code':
      return (
        <pre>
          <code>{(token as Tokens.Code).text}</code>
        </pre>
      );
    case 'link':
      return <Link href={(token as Tokens.Link).href}>{inner()}</Link>;
    case 'image': {
      // 不加载图片：地址由模型给出，一加载就可能把内容带到外面。
      const { href, text } = token as Tokens.Image;
      return <Link href={href}>图片：{text || href}</Link>;
    }
    case 'checkbox':
      return (token as Tokens.Checkbox).checked ? '☑ ' : '☐ ';
    case 'list': {
      const { ordered, start, items } = token as Tokens.List;
      const children = items.map((item, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 解析结果没有稳定的 id。
        <li key={index} className={item.task ? 'md-task' : undefined}>
          {render(item.tokens)}
        </li>
      ));
      return ordered ? <ol start={start || 1}>{children}</ol> : <ul>{children}</ul>;
    }
    case 'table': {
      const { header, rows } = token as Tokens.Table;
      return (
        <div className="md-table">
          <table>
            <thead>
              <Cells row={header} tag="th" />
            </thead>
            <tbody>
              {rows.map((row, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: 解析结果没有稳定的 id。
                <Cells key={index} row={row} tag="td" />
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    case 'text': {
      const { tokens, text } = token as Tokens.Text;
      return tokens ? render(tokens) : decode(text);
    }
    default:
      // 包括 HTML：原样显示成文字，不执行。
      return 'text' in token ? String(token.text) : token.raw;
  }
}

function render(tokens: Token[] = []): ReactNode {
  return tokens.map((token, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: 解析结果没有稳定的 id。
    <Fragment key={index}>{renderOne(token)}</Fragment>
  ));
}

/** 显示 Bot 写的 Markdown。只画成 React 元素，不使用 innerHTML。 */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return <div className="markdown">{render(marked.lexer(text, { gfm: true, breaks: true }))}</div>;
});

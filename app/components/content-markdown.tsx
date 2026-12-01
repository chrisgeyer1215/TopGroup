import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';

/** Shared renderer for published discussions and the editor preview. */
export default function ContentMarkdown({children}: {children: string}) {
  return (
    <div className="content-markdown">
      <Markdown remarkPlugins={[remarkGfm, remarkBreaks]}>
        {children}
      </Markdown>
    </div>
  );
}

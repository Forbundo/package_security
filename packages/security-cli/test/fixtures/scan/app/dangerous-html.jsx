export function HtmlBlob({ html }) {
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}

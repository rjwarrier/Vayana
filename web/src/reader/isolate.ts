/**
 * Makes a book section inert before it becomes a blob: document (DESIGN.md 4.4).
 *
 * Elements are neutralised, never removed or added in the body: a CFI counts elements, so taking a <script> out would
 * move every highlight after it. For the same reason a missing <head> is not created, as that would renumber <body>.
 */
const ScriptTypes = /^(?:text|application)\/(?:x-)?(?:java|ecma)script$/i
const SectionPolicy = "script-src 'none'; object-src 'none'"
const XHTML = 'http://www.w3.org/1999/xhtml'
const UrlAttributes = new Set(['href', 'src', 'action', 'formaction', 'data', 'to', 'from', 'values', 'by'])

/** Control characters and spaces are ignored by the URL parser, so `java\nscript:` counts too. */
const isScriptUrl = (value: string) => /(?:^|;)(?:java|vb)script:/i.test(value.replace(/[\u0000-\u0020]+/g, ''))

/** How the browser would show a file of this type as a document, or null when it would not. */
function documentType(type: string): DOMParserSupportedType | null {
  if (type === 'text/html') return type
  if (type === 'application/xhtml+xml' || type === 'image/svg+xml') return type
  return /[/+]xml$/.test(type) ? 'application/xml' : null
}

/**
 * [type] is a bare lower-case media type. Anything that is neither a document nor script is returned as it is. [css] is
 * for every document with a head, after the styles of the book.
 */
export function isolateSection(type: string, text: string, css = ''): string {
  if (ScriptTypes.test(type)) return ''
  const mime = documentType(type)
  if (!mime) return text
  const doc = new DOMParser().parseFromString(text, mime)
  neutralise(doc)
  const head = doc.querySelector('head')
  if (head) {
    const policy = doc.createElementNS(XHTML, 'meta')
    policy.setAttribute('http-equiv', 'Content-Security-Policy')
    policy.setAttribute('content', SectionPolicy)
    head.prepend(policy)
    const style = doc.createElementNS(XHTML, 'style')
    style.textContent = css
    head.append(style)
  }
  if (mime !== 'text/html') return new XMLSerializer().serializeToString(doc)
  return (doc.doctype ? new XMLSerializer().serializeToString(doc.doctype) : '') + doc.documentElement.outerHTML
}

function neutralise(root: Document | DocumentFragment): void {
  for (const element of root.querySelectorAll('*')) {
    const name = element.localName.toLowerCase()
    if (name === 'script') {
      for (const attribute of [...element.attributes]) element.removeAttributeNode(attribute)
      element.setAttribute('type', 'text/plain')
      element.textContent = ''
      continue
    }
    // A refresh or a second policy in the book must not act on the reader.
    if (name === 'meta' && element.hasAttribute('http-equiv')) element.removeAttribute('http-equiv')
    if (name === 'base') element.removeAttribute('href')
    for (const attribute of [...element.attributes]) {
      const attributeName = attribute.localName.toLowerCase()
      if (attributeName.startsWith('on') || attributeName === 'srcdoc' ||
        (UrlAttributes.has(attributeName) && isScriptUrl(attribute.value))) {
        element.removeAttributeNode(attribute)
      }
    }
    if (element instanceof HTMLTemplateElement) neutralise(element.content)
  }
}

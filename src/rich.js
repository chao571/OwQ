import { closeHistory } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import Paragraph from '@tiptap/extension-paragraph'
import { Plugin } from '@tiptap/pm/state'
import { readShare } from '../shared/share.js'
import { Editor, Node } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import Image from '@tiptap/extension-image'
import { TableKit } from '@tiptap/extension-table'
import { TaskList, TaskItem } from '@tiptap/extension-list'

// Keep the durable attachment reference in the document, even during undo.
// The local object URL belongs only to the DOM and never to saved Markdown.
export function createEditor(element, content, source, update, refresh, mount) {
  // The stock Markdown parser lifts a lone image out of its paragraph.
  // With inline images that creates an invalid document and typing replaces the image.
  const BodyParagraph = Paragraph.extend({
    parseMarkdown(token, helpers) {
      if (token.tokens?.length === 1 && token.tokens[0].type === 'image')
        return helpers.createNode('paragraph', undefined, helpers.parseInline(token.tokens))
      return Paragraph.config.parseMarkdown(token, helpers)
    },
  })
  const Preview = Node.create({
    name: 'urlCard',
    inline: true,
    group: 'inline',
    atom: true,
    addAttributes() {
      return { url: { default: '' } }
    },
    renderHTML({ node }) {
      return ['a', { href: node.attrs.url }, node.attrs.url]
    },
    renderText({ node }) {
      return node.attrs.url
    },
    renderMarkdown(node, helpers, { previousNode }) {
      return (previousNode?.type === 'urlCard' ? '\n\n' : '') + node.attrs.url
    },
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement('span')
        dom.className = 'draft-links'
        dom.contentEditable = 'false'
        return { dom, destroy: mount(dom, node.attrs.url) }
      }
    },
    addProseMirrorPlugins() {
      return [
        new Plugin({
          appendTransaction(transactions, old, state) {
            if (!transactions.some((t) => t.docChanged || t.getMeta('preview'))) return
            const tr = state.tr
            const typing = state.doc.content.size - old.doc.content.size === 1
            let count = 0
            state.doc.descendants((n, pos, parent) => {
              if (n.type.name === 'urlCard') {
                count++
                return
              }
              if (count >= 8 || (typing && state.selection.from === pos + n.nodeSize)) return
              if (!n.isText || parent.type.spec.code || n.marks.some((m) => m.type.name === 'code'))
                return
              const url = n.text.trim()
              if (
                !/^https:\/\/\S+$/i.test(url) ||
                !readShare(url) ||
                n.marks.some((m) => m.type.name === 'link' && m.attrs.href !== url)
              )
                return
              if (parent.childCount !== 1 && !n.marks.some((m) => m.type.name === 'link')) return
              count++
              const start = tr.mapping.map(pos)
              tr.replaceWith(start, start + n.nodeSize, state.schema.nodes.urlCard.create({ url }))
            })
            if (tr.docChanged) return tr
          },
        }),
      ]
    },
  })
  const Picture = Image.extend({
    selectable: false,
    addNodeView() {
      return ({ node, view, getPos }) => {
        const dom = document.createElement('img')
        dom.alt = node.attrs.alt || ''
        dom.referrerPolicy = 'no-referrer'
        if (node.attrs.src?.startsWith('attachment:')) dom.dataset.attachment = node.attrs.src
        const url = source(node.attrs.src)
        if (url) dom.src = url
        else dom.dataset.missing = 'true'
        dom.draggable = false
        dom.onpointerdown = (e) => {
          if (e.button !== 0 || e.shiftKey) return
          e.preventDefault()
          dom.setPointerCapture(e.pointerId)
          const x = e.clientX,
            y = e.clientY
          let ghost
          dom.onpointermove = (ev) => {
            if (!ghost && Math.hypot(ev.clientX - x, ev.clientY - y) > 6) {
              ghost = dom.cloneNode()
              ghost.removeAttribute('data-attachment')
              ghost.style.cssText =
                'position:fixed;z-index:1000;width:80px;max-height:80px;object-fit:contain;pointer-events:none;opacity:.8;transform:translate(-50%,-50%)'
              view.dom.closest('.writing').append(ghost)
            }
            if (ghost) {
              ghost.style.left = ev.clientX + 'px'
              ghost.style.top = ev.clientY + 'px'
            }
          }
          dom.onlostpointercapture = () => {
            ghost?.remove()
            dom.onpointermove = null
          }
          dom.onpointerup = (ev) => {
            dom.onlostpointercapture()
            const from = getPos()
            if (from == null) return
            const moved = Math.hypot(ev.clientX - x, ev.clientY - y) > 6
            const dest = moved && view.posAtCoords({ left: ev.clientX, top: ev.clientY })?.pos
            const tr = view.state.tr
            let caret = from + 1
            if (
              dest !== false &&
              dest != null &&
              dest !== from &&
              dest !== caret &&
              tr.doc
                .resolve(dest)
                .parent.canReplaceWith(
                  tr.doc.resolve(dest).index(),
                  tr.doc.resolve(dest).index(),
                  node.type,
                )
            ) {
              // Undoing a drag should never remove adjacent typing.
              closeHistory(tr)
              tr.delete(from, from + 1)
              const at = tr.mapping.map(dest)
              tr.insert(at, node)
              caret = at + 1
            }
            view.dispatch(tr.setSelection(TextSelection.create(tr.doc, caret)))
            if (tr.docChanged) view.dispatch(closeHistory(view.state.tr))
            view.focus()
          }
        }
        return { dom }
      }
    },
  })
  const editor = new Editor({
    element,
    content,
    contentType: 'markdown',
    injectCSS: false,
    extensions: [
      StarterKit.configure({
        paragraph: false,
        underline: false,
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        link: { openOnClick: false, defaultProtocol: 'https', autolink: false },
      }),
      Preview,
      BodyParagraph,
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit,
      Picture.configure({ inline: true }),
      Markdown.configure({ markedOptions: { gfm: true, breaks: true } }),
    ],
    editorProps: {
      attributes: { class: 'rich-body', role: 'textbox', 'aria-multiline': 'true', spellcheck: 'true' },
      handleKeyDown(view, event) {
        const { selection, doc, tr } = view.state
        if (
          !selection.empty ||
          event.isComposing ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          event.shiftKey ||
          !['Backspace', 'Delete'].includes(event.key)
        )
          return false
        const back = event.key === 'Backspace'
        const pos = selection.$from
        const adjacent = back ? pos.nodeBefore : pos.nodeAfter
        let edge = pos.pos
        if (!adjacent && pos.depth && pos.parent.isTextblock) {
          const boundary = doc.resolve(back ? pos.before() : pos.after())
          const block = back ? boundary.nodeBefore : boundary.nodeAfter
          if (!block?.isTextblock) return false
          edge = boundary.pos + (back ? -1 : 1)
        }
        const cursor = doc.resolve(edge)
        const card = back ? cursor.nodeBefore : cursor.nodeAfter
        if (card?.type.name !== 'urlCard') return false
        const from = back ? edge - card.nodeSize : edge
        if (!adjacent && cursor.parent.childCount === 1) tr.delete(cursor.before(), cursor.after())
        else tr.delete(from, from + card.nodeSize)
        view.dispatch(tr.scrollIntoView())
        return true
      },
      handleClickOn(view, pos, node, nodePos, event, direct) {
        if (!direct || node.type.name !== 'image' || event.shiftKey) return false
        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(view.state.doc, nodePos + node.nodeSize)),
        )
        view.focus()
        return true
      },
      handlePaste(view, event) {
        const text = event.clipboardData?.getData('text/plain')
        const urls = text
          ?.trim()
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
        if (
          urls?.length > 1 &&
          urls.length <= 8 &&
          !view.state.selection.$from.parent.type.spec.code &&
          urls.every((url) => /^https:\/\/\S+$/i.test(url) && readShare(url))
        ) {
          return editor.commands.insertContent(
            urls.map((url) => ({ type: 'paragraph', content: [{ type: 'urlCard', attrs: { url } }] })),
          )
        }
        if (
          text &&
          !view.state.selection.$from.parent.type.spec.code &&
          /^https:\/\/\S+$/i.test(text.trim()) &&
          readShare(text.trim())
        ) {
          view.dispatch(
            view.state.tr.replaceSelectionWith(
              view.state.schema.nodes.urlCard.create({ url: text.trim() }),
              false,
            ),
          )
          return true
        }
        if (
          !text ||
          view.state.selection.$from.parent.type.spec.code ||
          event.clipboardData.types.includes('text/html')
        )
          return false
        if (/^(?:#{1,6} |[-*+] |\d+\. |> |\x60{3})/m.test(text) || /\*\*[^*]+\*\*/.test(text))
          return editor.commands.insertContent(text, { contentType: 'markdown' }) || false
        return false
      },
    },
    onTransaction: refresh,
    onUpdate({ editor }) {
      update(editor.isEmpty ? '' : editor.getMarkdown())
    },
  })
  editor.view.dispatch(editor.state.tr.setMeta('preview', true).setMeta('addToHistory', false))
  return editor
}

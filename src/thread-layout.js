import { useLayoutEffect, useState } from 'react'

const desktop = '(min-width: 1000px)'

// Measure unstretched cards. The first response panel is the active tab
// until the layout splits, then it always contains works.
export function useThreadLayout(ref, selected, discussion, postId) {
  const [side, setSide] = useState(null)
  useLayoutEffect(() => {
    const media = matchMedia(desktop)
    const thread = ref.current
    if (selected) {
      setSide(null)
      return
    }
    const brief = thread.querySelector(':scope > .brief')
    const works = thread.querySelector(':scope > .thread-responses')
    const replies = thread.querySelector(':scope > .discussion-panel')
    const cards = [brief, works, replies].filter(Boolean)
    let following
    function follow(card, height) {
      if (following && following !== card) {
        following.style.removeProperty('--follow-top')
        following.removeAttribute('data-follow')
      }
      following = card
      // If the card itself is tall, let its last lines scroll into view first.
      if (!card) return
      card.style.setProperty('--follow-top', Math.min(20, innerHeight - height - 20) + 'px')
      card.toggleAttribute('data-follow', true)
    }
    function clearStack() {
      thread.removeAttribute('data-follow-stack')
      for (const key of ['--upper-size', '--discussion-size', '--stack-gap'])
        thread.style.removeProperty(key)
    }
    function place() {
      if (thread.querySelector(':scope > [data-arriving]')) return
      clearStack()
      if (!media.matches) {
        follow(null)
        setSide(null)
        return
      }
      thread.setAttribute('data-measuring', '')
      const left = brief.offsetHeight
      const right = works.offsetHeight
      const delta = right - left
      const gap = parseFloat(getComputedStyle(thread).rowGap)
      const stacked = (replies?.offsetHeight ?? 0) + gap
      const threshold = Math.max(240, Math.min(360, brief.offsetWidth * 0.42))
      thread.removeAttribute('data-measuring')

      // The discussion tab can grow after an image loads. Keep its DOM
      // mounted and put works below the request when discussion dominates.
      const tabDiscussion = discussion && !side
      const discussionHeight = tabDiscussion ? right : stacked - gap
      const worksHeight = tabDiscussion ? 0 : right
      const cutoff = threshold - (side ? 64 : 0)
      const tallDiscussion =
        discussionHeight - left >= cutoff &&
        discussionHeight >= worksHeight + (side === 'works-left' ? -48 : 0)
      const next = tallDiscussion
        ? 'works-left'
        : tabDiscussion || Math.abs(delta) < cutoff
          ? null
          : delta > 0
            ? 'left'
            : 'right'
      if (tabDiscussion && !next) {
        follow(left - right > Math.max(480, innerHeight * 0.85) ? works : null, right)
        return
      }
      if (next !== side) {
        // Don't unmount a search field or editor under the user's cursor.
        if (thread.querySelector('.thread-responses :is(input, textarea, [contenteditable]):focus'))
          return
        setSide(next)
        return
      }
      if (side === 'works-left') {
        const remaining = discussionHeight - left - gap
        follow(remaining > Math.max(right, innerHeight - 40) ? works : null, right)
        return
      }
      const slack = Math.abs(delta) - stacked
      // Reserve the full visible column, but never squeeze real content.
      const available = innerHeight - 40
      const upper = side === 'left' ? left : right
      const long = side === 'left' ? right : left
      if (side && replies && long > available && upper + stacked <= available) {
        follow(null)
        const extra = (available - upper - stacked) / 2
        thread.style.setProperty('--upper-size', upper + extra + 'px')
        thread.style.setProperty('--discussion-size', stacked - gap + extra + 'px')
        thread.style.setProperty('--stack-gap', gap + 'px')
        thread.setAttribute('data-follow-stack', side)
        return
      }
      if (!replies || Math.abs(slack) <= Math.max(480, innerHeight * 0.85)) follow(null)
      else if (slack > 0) follow(replies, stacked - gap)
      else follow(delta > 0 ? works : brief, Math.max(left, right))
    }

    const observer = new ResizeObserver(place)
    // A card stretched by the grid may not resize when its contents change.
    const watch = () => {
      observer.disconnect()
      for (const card of cards) {
        observer.observe(card)
        for (const child of card.children) observer.observe(child)
      }
    }
    const changes = new MutationObserver(watch)
    for (const card of cards) changes.observe(card, { childList: true })
    watch()
    place()
    window.addEventListener('resize', place)
    thread.addEventListener('arrived', place)
    thread.addEventListener('focusout', place)
    return () => {
      observer.disconnect()
      changes.disconnect()
      clearStack()
      window.removeEventListener('resize', place)
      thread.removeEventListener('arrived', place)
      thread.removeEventListener('focusout', place)
      follow(null)
    }
  }, [ref, selected, discussion, postId, side])
  return selected ? null : side
}

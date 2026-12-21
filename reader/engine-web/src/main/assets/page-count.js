// Count real layouts one chapter at a time without navigating the visible reader.
export async function measureBookPages(renderer, sections, isCancelled, yieldWork, prepareDocument = () => {}) {
    if (isCancelled()) return null
    await yieldWork()
    if (isCancelled()) return null
    const counter = renderer.createPageCounter()
    const counts = new Map()
    try {
        for (let index = 0; index < sections.length; index++) {
            if (isCancelled()) return null
            if (sections[index].linear === 'no') continue
            await counter.goTo({ index })
            if (isCancelled()) return null
            const content = counter.getContents()[0]
            if (content?.index !== index || !content.doc) return null
            prepareDocument(content.doc)
            await content.doc.fonts.ready
            if (isCancelled()) return null
            await yieldWork()
            if (isCancelled()) return null
            // render() lays out synchronously, so pages is current without another yield.
            counter.render()
            const pages = counter.pages - 2
            if (!Number.isFinite(pages) || pages < 1) return null
            counts.set(index, pages)
        }
        return counts
    } finally {
        counter.destroy()
        counter.remove()
    }
}

// Everything that changes how many pages a chapter takes. Colours never do, so a theme switch keeps its counts:
// colour declarations go, and with them the rules a dark theme adds only to recolour text and backgrounds.
export const DEFAULT_BLOCK_MARGIN = 48

// blockMargins: [top, bottom] in CSS px. At the default (48, 48) the key is the one saved before
// top and bottom margins could change, so counts measured then still apply.
export function pageLayoutKey(css, sideMargin, width, height, bionic, blockMargins) {
    const layoutCss = String(css ?? '')
        .replace(/(?<=^|[{;])\s*(?:color|background|background-color)\s*:[^;}]*;?/gi, '')
        .replace(/[^{}]*\{\s*\}/g, '')
    const key = [layoutCss, sideMargin, width, height, Boolean(bionic)]
    const [top = DEFAULT_BLOCK_MARGIN, bottom = DEFAULT_BLOCK_MARGIN] = blockMargins ?? []
    if (top !== DEFAULT_BLOCK_MARGIN || bottom !== DEFAULT_BLOCK_MARGIN) key.push(top, bottom)
    return JSON.stringify(key)
}

// Counts saved for this layout, or a fresh measurement that is saved under it. `measured` says which.
export async function layoutPageCounts(cache, layout, measure) {
    const saved = cache.get(layout)
    if (saved) return { counts: saved, measured: false }
    const counts = await measure()
    if (counts) cache.set(layout, counts)
    return { counts, measured: Boolean(counts) }
}

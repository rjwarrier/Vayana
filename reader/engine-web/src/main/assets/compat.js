// Features newer than the WebViews still shipped on some Android 8+ and E-Ink devices.
// Load before the reader's modules; pdf.js's legacy worker has its own compatibility bundle.
if (!Object.groupBy) Object.defineProperty(Object, 'groupBy', { configurable: true, writable: true,
    value(items, callback) {
        const groups = Object.create(null)
        let index = 0
        for (const item of items) {
            const key = callback(item, index++)
            ;(groups[key] ??= []).push(item)
        }
        return groups
    },
})
if (!Map.groupBy) Object.defineProperty(Map, 'groupBy', { configurable: true, writable: true,
    value(items, callback) {
        const groups = new Map()
        let index = 0
        for (const item of items) {
            const key = callback(item, index++)
            if (!groups.has(key)) groups.set(key, [])
            groups.get(key).push(item)
        }
        return groups
    },
})
if (!Promise.withResolvers) Object.defineProperty(Promise, 'withResolvers', { configurable: true, writable: true,
    value() {
        let resolve, reject
        const promise = new this((yes, no) => { resolve = yes; reject = no })
        return { promise, resolve, reject }
    },
})

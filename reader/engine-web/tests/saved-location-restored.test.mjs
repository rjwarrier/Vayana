import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { test } from 'node:test'

const cfiSource = await readFile(new URL('../src/main/assets/foliate/epubcfi.js', import.meta.url), 'utf8')
const CFI = await import(`data:text/javascript;base64,${Buffer.from(cfiSource).toString('base64')}`)
const bridge = await readFile(new URL('../src/main/assets/bridge.js', import.meta.url), 'utf8')
const source = bridge.slice(bridge.indexOf('let restoredLocation = null'), bridge.indexOf('async function goToPage('))

function fixture() {
    const sections = Array.from({ length: 30 }, () => ({ createDocument: async () => ({}) }))
    const view = {
        book: { sections },
        resolveNavigation: target => ({ index: CFI.fake.toIndex((CFI.parse(target).parent ?? CFI.parse(target)).shift()), anchor: () => ({}) }),
        goTo: async () => {},
    }
    const context = vm.createContext({ view, fixedLayout: false, Number, Math, String, post() {}, goToFraction() {},
        collapseCFI: CFI.collapse, compareCFI: CFI.compare })
    vm.runInContext(source, context)
    return context
}

test('the restored page reports restored until the reader leaves it', async () => {
    const c = fixture()
    await c.goToSavedLocation('epubcfi(/6/22!/4[text]/2[ch_5]/4/144/1:251)', 0.27, true)
    // The page holding the Kindle position, as foliate reports it (a range CFI).
    assert.equal(c.showsRestoredLocation('epubcfi(/6/22!/4/2/4,/140/1:0,/146/1:30)'), true)
    // A re-layout that still shows it.
    assert.equal(c.showsRestoredLocation('epubcfi(/6/22!/4/2/4,/144/1:0,/150/1:10)'), true)
    // The next page: a new position, and the restore is over for good.
    assert.equal(c.showsRestoredLocation('epubcfi(/6/22!/4/2/4,/146/1:30,/152/1:0)'), false)
    assert.equal(c.showsRestoredLocation('epubcfi(/6/22!/4/2/4,/140/1:0,/146/1:30)'), false)
})

test('ordinary jumps never report restored', async () => {
    const c = fixture()
    await c.goToSavedLocation('epubcfi(/6/22!/4/2/4/144/1:251)', 0.27)
    assert.equal(c.showsRestoredLocation('epubcfi(/6/22!/4/2/4,/140/1:0,/146/1:30)'), false)
})

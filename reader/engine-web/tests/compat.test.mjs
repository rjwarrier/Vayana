import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { test } from 'node:test'

const source = await readFile(new URL('../src/main/assets/compat.js', import.meta.url), 'utf8')
test('older WebViews group EPUB metadata without prototype collisions and resolve PDF promises', async () => {
    const context = vm.createContext({})
    vm.runInContext('delete Object.groupBy; delete Map.groupBy; delete Promise.withResolvers', context)
    vm.runInContext(source, context)
    assert.equal(vm.runInContext('Object.getPrototypeOf(Object.groupBy([], x => x)) === null', context), true)
    assert.equal(vm.runInContext('Object.groupBy([1, 2], () => "__proto__").__proto__.length', context), 2)
    assert.equal(vm.runInContext('Map.groupBy([1, 2, 3], x => x % 2).get(1).join(",")', context), '1,3')
    const pending = vm.runInContext('Promise.withResolvers()', context)
    pending.resolve(42)
    assert.equal(await pending.promise, 42)
    const rejected = vm.runInContext('Promise.withResolvers()', context)
    const failure = assert.rejects(rejected.promise, /test failure/)
    rejected.reject(new Error('test failure'))
    await failure
})
test('compatibility layer preserves existing browser implementations', () => {
    const context = vm.createContext({})
    vm.runInContext('const sentinel = () => 42; Object.groupBy = Map.groupBy = Promise.withResolvers = sentinel', context)
    vm.runInContext(source, context)
    assert.equal(vm.runInContext('Object.groupBy === sentinel && Map.groupBy === sentinel && Promise.withResolvers === sentinel', context), true)
})

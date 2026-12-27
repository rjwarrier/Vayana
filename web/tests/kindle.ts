import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

/** The Kindle plugin's own Lua modules in an interpreter. [call] runs one of their functions on plain values. */
export function kindle(modules: Record<string, string>): (name: string, ...values: unknown[]) => unknown {
  const { lua, lauxlib, lualib, to_luastring, to_jsstring } = createRequire(import.meta.url)('fengari')
  const L = lauxlib.luaL_newstate()
  lualib.luaL_openlibs(L)
  const quote = (value: string) => `"${[...new TextEncoder().encode(value)].map(byte => `\\${String(byte).padStart(3, '0')}`).join('')}"`
  const literal = (value: unknown): string => {
    if (value === null || value === undefined) return 'nil'
    if (typeof value === 'string') return quote(value)
    if (typeof value === 'number') return Number.isInteger(value) ? `${value}.0` : String(value)
    if (Array.isArray(value)) return `{${value.map(literal).join(',')}}`
    if (typeof value === 'object') return `{${Object.entries(value).map(([key, item]) => `[${quote(key)}]=${literal(item)}`).join(',')}}`
    return String(value)
  }
  const run = (source: string): string => {
    const status = lauxlib.luaL_loadstring(L, to_luastring(source)) || lua.lua_pcall(L, 0, 1, 0)
    if (status !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1)))
    const result = lua.lua_isstring(L, -1) ? to_jsstring(lua.lua_tostring(L, -1)) : ''
    lua.lua_settop(L, 0)
    return result
  }
  for (const [name, file] of Object.entries(modules)) {
    run(`${name}=(function() ${readFileSync(new URL(`../../kindle/vayana.koplugin/${file}`, import.meta.url), 'utf8')}\nend)()`)
  }
  run(`function encode(value)
      if type(value)=="string" then return '"'..value:gsub('[%c"\\\\\\128-\\255]',function(c)return string.format("\\\\u%04x",c:byte())end)..'"' end
      if type(value)~="table" then return type(value)=="number" and string.format("%.17g",value) or tostring(value) end
      local parts={}
      if value[1]~=nil then for _,item in ipairs(value)do parts[#parts+1]=encode(item)end return "["..table.concat(parts,",").."]" end
      for key,item in pairs(value)do parts[#parts+1]=encode(key)..":"..encode(item)end
      return "{"..table.concat(parts,",").."}"
    end`)
  return (name, ...values) => {
    const result = run(`return encode((${name}(${values.map(literal).join(',')})))`)
    // Lua strings are bytes: each was escaped on its own, so put the UTF-8 back together.
    return result === 'nil' ? null : JSON.parse(result, (_, value) => typeof value === 'string'
      ? new TextDecoder().decode(Uint8Array.from(value, character => character.charCodeAt(0))) : value)
  }
}

/** Android writes a cleared field as null, Lua drops it. Both mean "none". */
export const withoutNulls = <T extends object>(records: readonly T[]) =>
  records.map(record => Object.fromEntries(Object.entries(record).filter(([, value]) => value !== null)))

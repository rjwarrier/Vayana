const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const dependencies = path.join(root, 'build/kindle/js-test/node_modules');
const parse = require(path.join(dependencies, 'luaparse'));
const { lua, lauxlib, lualib, to_luastring, to_jsstring } = require(path.join(dependencies, 'fengari'));
const plugin = path.join(root, 'kindle/vayana.koplugin');
for (const name of fs.readdirSync(plugin).filter(n => n.endsWith('.lua'))) {
  parse.parse(fs.readFileSync(path.join(plugin, name), 'utf8'), { luaVersion: '5.1' });
}
const L = lauxlib.luaL_newstate(); lualib.luaL_openlibs(L);
function execute(file, resultName) {
  const source = fs.readFileSync(file, 'utf8');
  let status = lauxlib.luaL_loadbuffer(L, to_luastring(source), null, to_luastring("@" + file));
  if (status === lua.LUA_OK) status = lua.lua_pcall(L, 0, resultName ? 1 : 0, 0);
  if (status !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1)));
  if (resultName) lua.lua_setglobal(L, to_luastring(resultName));
}
function code(source) {
  let status = lauxlib.luaL_loadstring(L, to_luastring(source));
  if (status === lua.LUA_OK) status = lua.lua_pcall(L, 0, 0, 0);
  if (status !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1)));
}
// KOReader's LuaJIT uses doubles for epoch arithmetic. Fengari's Lua 5.3 integers are
// 32-bit, so an unmodified os.time() * 1000 wraps depending on the host's current date.
code('local native_time=os.time; os.time=function(...) return native_time(...)+0.0 end');
execute(path.join(plugin, 'protocol.lua'), 'Protocol');
execute(path.join(plugin, 'cfi.lua'), 'CFI');
execute(path.join(__dirname, 'protocol_test.lua'));
code(`
package.preload['json']=function()return {encode=function()return 'encoded' end,decode=function()return {} end}end
package.preload['mime']=function()return {b64=function(s)return s end}end
package.preload['ltn12']=function()return {source={string=function(s)return function()return s end end}}end
package.preload['socketutil']=function()return {set_timeout=function()end,reset_timeout=function()end}end
package.preload['ssl.https']=function()return {request=function(request)
 LastRequest=request
 local ok,reason=request.sink(MockResponseBody)
 if not ok then return nil,reason end
 return 1,MockResponseCode,{}
end}end
`);
execute(path.join(plugin, 'github.lua'), 'GitHub');
execute(path.join(__dirname, 'github_test.lua'));
execute(path.join(plugin, 'selftest.lua'), 'RunSelfTest');
execute(path.join(__dirname, 'selftest_contract_test.lua'));
execute(path.join(plugin, 'readingtime.lua'), 'ReadingTime');
execute(path.join(plugin, 'deskhistory.lua'), 'DeskHistory');
execute(path.join(__dirname, 'deskhistory_test.lua'));
execute(path.join(plugin, 'battery.lua'), 'Battery');
execute(path.join(__dirname, 'battery_test.lua'));
execute(path.join(plugin, 'readingstyle.lua'), 'ReadingStyle');
execute(path.join(__dirname, 'readingstyle_test.lua'));
execute(path.join(plugin, 'wordlookup.lua'), 'WordLookup');
execute(path.join(__dirname, 'wordlookup_test.lua'));
execute(path.join(plugin, 'dictionaries.lua'), 'Dictionaries');
execute(path.join(plugin, 'malayalamfonts.lua'), 'MalayalamFonts');
execute(path.join(__dirname, 'malayalamfonts_test.lua'));
execute(path.join(plugin, 'pinlock.lua'), 'PinLock');
execute(path.join(plugin, 'readingstats.lua'), 'ReadingStats');
execute(path.join(__dirname, 'readingstats_test.lua'));
execute(path.join(__dirname, 'dictionaries_test.lua'));
execute(path.join(plugin, 'highlights.lua'), 'Highlights');
execute(path.join(plugin, 'placement.lua'), 'Placement');
execute(path.join(__dirname, 'highlights_test.lua'));
execute(path.join(__dirname, 'placement_test.lua'));
execute(path.join(__dirname, 'github_annotations_test.lua'));
execute(path.join(__dirname, 'readingtime_test.lua'));
execute(path.join(plugin, 'goal.lua'), 'Goal');
execute(path.join(__dirname, 'goal_test.lua'));
execute(path.join(plugin, 'highlightlist.lua'), 'HighlightList');
execute(path.join(__dirname, 'highlightlist_test.lua'));
execute(path.join(__dirname, 'github_time_test.lua'));
execute(path.join(plugin, 'covers.lua'), 'Covers');
execute(path.join(__dirname, 'covers_test.lua'));
execute(path.join(plugin, 'bulk.lua'), 'Bulk');
execute(path.join(__dirname, 'bulk_test.lua'));
execute(path.join(plugin, 'autosync.lua'), 'AutoSync');
execute(path.join(__dirname, 'autosync_test.lua'));
execute(path.join(plugin, 'about.lua'), 'About');
execute(path.join(__dirname, 'about_test.lua'));
code("function LoadAboutView()\n" + fs.readFileSync(path.join(plugin, 'aboutview.lua'), 'utf8') + "\nend");
execute(path.join(__dirname, 'aboutview_test.lua'));
execute(path.join(plugin, 'library.lua'), 'Library');
execute(path.join(__dirname, 'library_test.lua'));
execute(path.join(plugin, 'bookpage.lua'), 'BookPage');
execute(path.join(__dirname, 'bookpage_test.lua'));
const connectionSource = fs.readFileSync(path.join(plugin, 'connection.lua'), 'utf8');
code("function LoadConnection()\n" + connectionSource + "\nend");
execute(path.join(__dirname, 'connection_test.lua'));
code(`function LoadHome() return require('home_for_test') end`);
const homeSource = fs.readFileSync(path.join(plugin, 'home.lua'), 'utf8');
code("package.preload['home_for_test']=function()\n" + homeSource + "\nend");
execute(path.join(__dirname, 'home_test.lua'));
code("function LoadDesk()\n" + fs.readFileSync(path.join(plugin, 'desk.lua'), 'utf8') + "\nend");
execute(path.join(__dirname, 'desk_test.lua'));
code("function LoadDeskChart()\n" + fs.readFileSync(path.join(plugin, 'deskchart.lua'), 'utf8') + "\nend");
execute(path.join(__dirname, 'deskchart_test.lua'));
code("function LoadRedesign()\n" + fs.readFileSync(path.join(plugin, 'redesign.lua'), 'utf8') + "\nend");
execute(path.join(__dirname, 'redesign_test.lua'));
code("function LoadFullScreen()" + String.fromCharCode(10) + fs.readFileSync(path.join(plugin, 'fullscreen.lua'), 'utf8') + String.fromCharCode(10) + "end");
execute(path.join(__dirname, 'fullscreen_test.lua'));
code("function LoadCoverCard()\n" + fs.readFileSync(path.join(plugin, 'covercard.lua'), 'utf8') + "\nend");
execute(path.join(__dirname, 'covercard_test.lua'));
code("function LoadMain() return require('main_for_test') end");
const mainSource = fs.readFileSync(path.join(plugin, 'main.lua'), 'utf8');
// Give debug.getinfo a file-shaped source name while loading through the test module.
code("package.preload['main_for_test']=assert(load(" + JSON.stringify(mainSource) + ", '@plugin/main.lua'))");
// fengari has no file I/O: plugin start-up reads of absent files (the tile's launch flag) find none.
code("io.open = io.open or function() return nil end");
execute(path.join(__dirname, 'autosync_lifecycle_test.lua'));
execute(path.join(__dirname, 'launch_test.lua'));
execute(path.join(__dirname, 'deskstats_test.lua'));
execute(path.join(__dirname, 'deskhistoryfile_test.lua'));
execute(path.join(__dirname, 'connectiondialog_test.lua'));
execute(path.join(__dirname, 'readingstylecontroller_test.lua'));
execute(path.join(__dirname, 'wordcard_test.lua'));
execute(path.join(__dirname, 'bookopen_test.lua'));
execute(path.join(__dirname, 'highlightspage_test.lua'));
execute(path.join(__dirname, 'readershortcuts_test.lua'));
execute(path.join(__dirname, 'statspage_test.lua'));
execute(path.join(__dirname, 'syncsteps_test.lua'));
execute(path.join(__dirname, 'highlightsync_test.lua'));
execute(path.join(__dirname, 'customization_test.lua'));
// Last of the plugin tests: it loads fresh copies of main.lua.
execute(path.join(__dirname, 'pinlock_test.lua'));
const icon = fs.readFileSync(path.join(plugin, 'vayana-icon.svg'), 'utf8');
if (!/^<\?xml[^>]*>\s*(<!--[\s\S]*?-->\s*)?<svg [^>]*viewBox="14 14 80 80"/.test(icon) || !icon.trim().endsWith('</svg>')) {
  throw new Error('vayana-icon.svg is missing or malformed');
}
console.log('PASS: Vayana icon SVG ships with the plugin');
const tile = fs.readFileSync(path.join(root, 'kindle/launcher/Vayana.sh'), 'latin1');
if (tile.includes('\r') || !/^#!\/bin\/sh\n# Name: Vayana\n# Author: [^\n]+\n# Icon: data:image\/png;base64,[A-Za-z0-9+\/=]+\n/.test(tile)
  || !tile.includes('date +%s > /mnt/us/koreader/settings/vayana-open-library') || !tile.includes('kpm launch koreader')) {
  throw new Error('kindle/launcher/Vayana.sh is missing, malformed or has CRLF line endings');
}
console.log('PASS: Vayana home-screen tile script');
console.log('PASS: all companion modules parse as Lua 5.1');

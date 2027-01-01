-- Dictionaries for word lookup: browse the openly licensed ones KOReader knows, install a StarDict
-- archive of your own, or remove one. KOReader does the lookups and the listed downloads.
local D = {}
D.MAX_FILES = 5000
D.RESERVE = 30 * 1024 * 1024 -- space left free for books and KOReader

------------------------------------------------------------------------------------------ Catalogue

-- Only licences that clearly allow sharing: blank, unknown and web-address-only ones are left out.
function D.isOpen(licence)
    if type(licence) ~= "string" then return false end
    local text = licence:upper()
    if text:find("UNKNOWN", 1, true) or text:find("©", 1, true) or text:find("SEE HTTP", 1, true)
        or text:find("%-NC") or text:find("%-ND")
        or text:find("NON%-?COMMERCIAL") or text:find("NO ?%-?DERIV") then return false end
    -- An address may name a licence without granting it.
    text = text:gsub("%a+://%S+", "")
    return text:find("GPL", 1, true) ~= nil or text:find("GNU PUBLIC LICENSE", 1, true) ~= nil
        or text:find("GNU/FDL", 1, true) ~= nil or text:find("GFDL", 1, true) ~= nil
        or text:find("CC[ %-]BY") ~= nil or text:find("CREATIVE COMMONS ATTRIBUTION", 1, true) ~= nil or text:find("CC0", 1, true) ~= nil
        or text:find("PUBLIC DOMAIN", 1, true) ~= nil or text:find("ODBL", 1, true) ~= nil
        or text:find("^MIT%f[%A]") ~= nil or text:find("^CECILL") ~= nil
end

-- English words with meanings in Indian languages. KOReader's list has none of these, so Vayana offers its
-- own copies of open ones, made by kindle/tools/build-dictionaries.py.
local RELEASE = "https://github.com/rjwarrier/Vayana/releases/download/dictionaries-1/"
D.INDIAN = {
    { name = "English-Bengali (Wiktionary)", lang_out = "ben", entries = 36266, license = "CC BY-SA 4.0", url = RELEASE .. "english-bengali.tar.gz" },
    { name = "English-Hindi (FreeDict)", lang_out = "hin", entries = 22869, license = "GPL 2.0 or later", url = RELEASE .. "english-hindi.tar.gz" },
    { name = "English-Kannada (Wiktionary)", lang_out = "kan", entries = 30799, license = "CC BY-SA 4.0", url = RELEASE .. "english-kannada.tar.gz" },
    { name = "English-Malayalam (E.K. Kurup)", lang_out = "mal", entries = 16952, license = "CC BY-SA 4.0", url = RELEASE .. "english-malayalam-kurup.tar.gz" },
    { name = "English-Malayalam (Olam)", lang_out = "mal", entries = 59074, license = "ODbL 1.0", url = RELEASE .. "english-malayalam.tar.gz" },
    { name = "English-Tamil (Wiktionary)", lang_out = "tam", entries = 276232, license = "CC BY-SA 4.0", url = RELEASE .. "english-tamil.tar.gz" },
    { name = "English-Telugu (Wiktionary)", lang_out = "tel", entries = 28361, license = "CC BY-SA 4.0", url = RELEASE .. "english-telugu.tar.gz" },
    { name = "English-Urdu (Wiktionary)", lang_out = "urd", entries = 23359, license = "CC BY-SA 4.0", url = RELEASE .. "english-urdu.tar.gz" },
}
for _, entry in ipairs(D.INDIAN) do entry.lang_in = "eng" end

-- KOReader's list points at the newest release of this project, which no longer holds the files
-- (seen in December 2026). They are still in the last release that did.
local function working(url)
    return (url:gsub("^(https://github%.com/xxyzz/wiktionary_stardict/releases/)latest/download/", "%1download/20261128/"))
end

-- Copies of the entries that can be offered. KOReader's own download menu rewrites the language
-- fields of its shared table, so they are never changed here, and may already be language names.
function D.catalogue(entries, languages)
    local list = {}
    for _, entry in ipairs(entries or {}) do
        if D.isOpen(entry.license) and type(entry.url) == "string" and entry.url:find("^https://") then
            local copy = {}
            for key, value in pairs(entry) do copy[key] = value end
            copy.url = working(entry.url)
            copy.ifo_lang = entry.ifo_lang or (languages:getBCPLanguageTag(entry.lang_in) .. "-" .. languages:getBCPLanguageTag(entry.lang_out))
            copy.from, copy.to = languages:getLocalizedLanguage(entry.lang_in), languages:getLocalizedLanguage(entry.lang_out)
            list[#list + 1] = copy
        end
    end
    return list
end

-- The languages words can be looked up in, by name, each with its dictionaries.
function D.byLanguage(list)
    local groups, order = {}, {}
    for _, entry in ipairs(list) do
        if not groups[entry.from] then groups[entry.from] = {}; order[#order + 1] = entry.from end
        table.insert(groups[entry.from], entry)
    end
    table.sort(order)
    for _, name in ipairs(order) do
        table.sort(groups[name], function(a, b)
            if a.to ~= b.to then return a.to < b.to end
            return a.name < b.name
        end)
    end
    return order, groups
end

------------------------------------------------------------------------------------------ Installed

local function bookname(content)
    if type(content) ~= "string" or not content:find("StarDict's dict ifo file", 1, true) then return end
    local name = content:match("\nbookname=([^\r\n]+)\r?\n")
    return name and name:match("%S") and name or nil
end

function D.installed(root, lfs, read)
    local list = {}
    local function walk(path, depth)
        local ok, iter, state = pcall(lfs.dir, path)
        if not ok then return end
        for name in iter, state do
            if name ~= "." and name ~= ".." and name ~= "res" then
                local full = path .. "/" .. name
                local mode = lfs.attributes(full, "mode")
                if mode == "directory" then if depth < 6 then walk(full, depth + 1) end
                elseif mode == "file" and name:find("%.ifo$") then
                    local title = bookname(read(full))
                    if title then list[#list + 1] = { name = title, ifo = full } end
                end
            end
        end
    end
    walk(root, 0)
    table.sort(list, function(a, b) return a.name < b.name end)
    return list
end

-- What removing a dictionary deletes: its whole folder, or only its own files when it shares one.
function D.removal(root, item, all)
    local inside = item.ifo:sub(1, #root + 1) == root .. "/" and item.ifo:sub(#root + 2)
    if not inside or ("/" .. inside .. "/"):find("/../", 1, true) then return end
    local top = inside:match("^([^/]+)/")
    if top then
        local prefix, shared = root .. "/" .. top .. "/", false
        for _, other in ipairs(all) do
            if other.ifo ~= item.ifo and other.ifo:sub(1, #prefix) == prefix then shared = true end
        end
        if not shared then return { folder = root .. "/" .. top } end
    end
    local files, stem = {}, item.ifo:gsub("%.ifo$", "")
    for _, suffix in ipairs({ ".ifo", ".idx", ".idx.gz", ".idx.oft", ".dict", ".dict.dz", ".syn", ".syn.oft", ".css", ".lua" }) do
        files[#files + 1] = stem .. suffix
    end
    return { files = files }
end

-- KOReader has no Telugu letters and only plain ones for Malayalam, Tamil and Kannada, so Vayana's own
-- dictionaries for these bring a font. It is used only for letters the usual fonts do not have.
local FONT = "vayana-font.ttf"

function D.fonts(root, lfs)
    local list = {}
    local ok, iter, state = pcall(lfs.dir, root)
    if not ok then return list end
    for name in iter, state do
        local path = root .. "/" .. name .. "/" .. FONT
        if name ~= "." and name ~= ".." and lfs.attributes(path, "mode") == "file" then list[#list + 1] = path end
    end
    table.sort(list)
    return list
end

-- Adds the fonts ahead of KOReader's catch-all FreeSans. fonts: KOReader's ui/font.
function D.useFonts(fonts, paths)
    local known, place = {}, #fonts.fallbacks + 1
    for i, name in ipairs(fonts.fallbacks) do
        known[name] = true
        if name == "freefont/FreeSans.ttf" then place = i end
    end
    local added = false
    for _, path in ipairs(paths) do
        -- KOReader's text shaping takes 15 at most.
        if not known[path] and #fonts.fallbacks < 15 and path:find("^%.?/") then
            table.insert(fonts.fallbacks, place, path)
            place, added = place + 1, true
        end
    end
    -- Fonts already in use remember the old list.
    if added then for _, face in pairs(fonts.faces or {}) do face.fallbacks = nil end end
    return added
end

------------------------------------------------------------------------------- Installing an archive

local DATA = { ifo = true, idx = true, dict = true, dz = true, syn = true, css = true }
local PICTURES = { png = true, jpg = true, jpeg = true, gif = true, svg = true, bmp = true, webp = true }

-- The path to extract an entry to, or nil to leave it out. KOReader runs any .lua file it finds beside
-- a dictionary, so only dictionary data, style sheets and pictures are ever unpacked.
function D.entryPath(path)
    if type(path) ~= "string" or path:find("[\1-\31\\]") or path:sub(1, 1) == "/" then error("This archive has unsafe file names.", 0) end
    path = path:gsub("^%./", "")
    for part in path:gmatch("[^/]+") do
        if part == ".." then error("This archive has unsafe file names.", 0) end
        if part:sub(1, 1) == "." or part == "__MACOSX" then return end
    end
    local suffix = (path:match("%.([^./]+)$") or ""):lower()
    if DATA[suffix] or path:lower():find("%.idx%.gz$") then return path end
    if PICTURES[suffix] and ("/" .. path):find("/res/", 1, true) then return path end
end

-- Runs in a subprocess. o: archive, root, tmp, reader, lfs, read, util, ffiutil.
function D.install(o)
    local arc = o.reader:new()
    if not arc:open(o.archive) then error("This file is not an archive KOReader can open.", 0) end
    local stems, seen, total, count = {}, {}, 0, 0
    for entry in arc:iterate() do
        if entry.mode ~= "directory" then
            if entry.mode ~= "file" then error("This archive holds links, which are not allowed.", 0) end
            local path = D.entryPath(entry.path)
            if path then
                if seen[path] then error("This archive holds the same file twice.", 0) end
                seen[path] = true
                count, total = count + 1, total + (tonumber(entry.size) or 0)
                if count > D.MAX_FILES then error("This archive holds too many files.", 0) end
                local stem, kind = path:match("^(.*)%.(ifo)$")
                if not stem then stem, kind = path:match("^(.*)%.(idx)%.gz$") end
                if not stem then stem, kind = path:match("^(.*)%.(idx)$") end
                if not stem then stem, kind = path:match("^(.*)%.(dict)%.dz$") end
                if not stem then stem, kind = path:match("^(.*)%.(dict)$") end
                if stem then stems[stem] = stems[stem] or {}; stems[stem][kind] = true end
            end
        end
    end
    if arc.err then error("This archive is damaged.", 0) end
    local complete = {}
    for stem, has in pairs(stems) do
        if has.ifo then
            if not has.idx or not has.dict then error("This dictionary is incomplete. It needs .ifo, .idx and .dict files.", 0) end
            complete[#complete + 1] = stem
        end
    end
    if not complete[1] then error("No StarDict dictionary found. The archive needs .ifo, .idx and .dict files.", 0) end
    table.sort(complete)
    local available = o.util.diskUsage(o.root).available
    if available and total + D.RESERVE > available then error("Not enough free space on this Kindle.", 0) end

    if o.lfs.attributes(o.tmp, "mode") then o.ffiutil.purgeDir(o.tmp) end
    assert(o.util.makePath(o.tmp))
    for entry in arc:iterate() do
        local path = entry.mode == "file" and D.entryPath(entry.path)
        if path and not arc:extractToPath(entry.path, o.tmp .. "/" .. path) then error("Could not unpack this archive.", 0) end
    end
    if arc.err then error("Could not unpack this archive.", 0) end
    arc:close()

    -- KOReader tells dictionaries apart by name, so two of the same name cannot both be used.
    local taken, names = {}, {}
    for _, item in ipairs(D.installed(o.root, o.lfs, o.read)) do taken[item.name] = true end
    for _, stem in ipairs(complete) do
        local name = bookname(o.read(o.tmp .. "/" .. stem .. ".ifo"))
        if not name then error("This dictionary's .ifo file is not valid.", 0) end
        if taken[name] then error("“" .. name .. "” is already installed. Remove it first to replace it.", 0) end
        taken[name] = true
        names[#names + 1] = name
    end
    local target = o.root .. "/" .. o.util.getSafeFilename(names[1], o.root)
    if o.lfs.attributes(target, "mode") then error("A folder for “" .. names[1] .. "” already exists in koreader/data/dict.", 0) end
    if not os.rename(o.tmp, target) then error("Could not move the dictionary into place.", 0) end
    return { names = names }
end

--------------------------------------------------------------------------------------------- Screens

local function readFile(path)
    local file = io.open(path, "rb")
    if not file then return end
    local content = file:read(64 * 1024)
    file:close()
    return content
end

local function dataDir(vayana)
    local dictionary = vayana.ui and vayana.ui.dictionary
    return dictionary and dictionary.data_dir
end

local function listed(vayana)
    local root = dataDir(vayana)
    if not root then return {} end
    local ok, list = pcall(D.installed, root, require("libs/libkoreader-lfs"), readFile)
    return ok and list or {}
end

-- Before a lookup's result shows, so a dictionary added a moment ago is readable at once.
function D.prepare(vayana)
    local root = dataDir(vayana)
    if root then D.useFonts(require("ui/font"), D.fonts(root, require("libs/libkoreader-lfs"))) end
end

function D.count(vayana)
    local n = #listed(vayana)
    return n == 0 and "None" or n .. " installed"
end

local function offerRestart(text)
    local UIManager = require("ui/uimanager")
    if UIManager.askForRestart and UIManager.event_handlers and UIManager.event_handlers.Restart then
        UIManager:askForRestart(text .. " Restart KOReader to update word lookup.")
    else
        UIManager:show(require("ui/widget/infomessage"):new{ text = text .. " Restart KOReader to update word lookup." })
    end
end

local function menu(title, items)
    local UIManager = require("ui/uimanager")
    local list
    list = require("ui/widget/menu"):new{ title = title, item_table = items, is_borderless = true, is_popout = false,
        covers_fullscreen = true, close_callback = function() UIManager:close(list) end }
    UIManager:show(list)
    return list
end

function D.download(vayana, entry)
    vayana:keepWifi()
    if require("ui/network/manager"):willRerunWhenOnline(function() D.download(vayana, entry) end) then return end
    -- KOReader shows the size and asks before it downloads, then adds the dictionary at once.
    vayana.ui.dictionary:downloadDictionary(entry)
end

local function thousands(n)
    local text = tostring(math.floor(tonumber(n) or 0))
    local changed
    repeat text, changed = text:gsub("^(%d+)(%d%d%d)", "%1,%2") until changed == 0
    return text
end

local function confirm(vayana, entry)
    require("ui/uimanager"):show(require("ui/widget/confirmbox"):new{
        text = entry.name .. "\n\nWords in " .. entry.from .. ", meanings in " .. entry.to .. "\n"
            .. thousands(entry.entries) .. " words\nLicence: " .. entry.license,
        ok_text = "Install", ok_callback = function() D.download(vayana, entry) end })
end

function D.indian(vayana)
    local has_languages, languages = pcall(require, "ui/data/isolanguage")
    local dictionary = vayana.ui and vayana.ui.dictionary
    if not has_languages or not dictionary or not dictionary.downloadDictionary then
        vayana:message("This KOReader version cannot download dictionaries.")
        return
    end
    local have, items = {}, {}
    for _, item in ipairs(listed(vayana)) do have[item.name] = true end
    for _, entry in ipairs(D.catalogue(D.INDIAN, languages)) do
        items[#items + 1] = { text = "English to " .. entry.to .. " · " .. entry.name:match("%((.-)%)"),
            mandatory = have[entry.name] and "Installed" or thousands(entry.entries) .. " words",
            callback = function()
                if have[entry.name] then vayana:message(entry.name .. " is already installed.") else confirm(vayana, entry) end
            end }
    end
    menu("English to Indian languages", items)
end

function D.browse(vayana)
    local ok, entries = pcall(require, "ui/data/dictionaries")
    local has_languages, languages = pcall(require, "ui/data/isolanguage")
    local dictionary = vayana.ui and vayana.ui.dictionary
    if not ok or not has_languages or not dictionary or not dictionary.downloadDictionary then
        vayana:message("This KOReader version has no dictionary list. You can still install one from a file.")
        return
    end
    local all = {}
    for _, list in ipairs({ D.INDIAN, entries }) do for _, entry in ipairs(list) do all[#all + 1] = entry end end
    local order, groups = D.byLanguage(D.catalogue(all, languages))
    local items = {}
    for _, name in ipairs(order) do
        local choices = {}
        for _, entry in ipairs(groups[name]) do
            choices[#choices + 1] = { text = entry.name .. " · meanings in " .. entry.to, mandatory = thousands(entry.entries) .. " words",
                callback = function() confirm(vayana, entry) end }
        end
        -- A sub-list, so closing it goes back to the languages.
        items[#items + 1] = { text = name, mandatory = tostring(#choices), sub_item_table = choices }
    end
    menu("Words in…", items)
end

function D.chooseFile(vayana)
    local UIManager = require("ui/uimanager")
    UIManager:show(require("ui/widget/pathchooser"):new{
        title = "Long-press a StarDict archive (.zip, .tar.gz, .tar.zst …)", path = "/mnt/us",
        select_file = true, select_directory = false, show_unsupported = true,
        onConfirm = function(path)
            local root, tmp = dataDir(vayana), vayana.cache_dir .. "/dictionary-tmp"
            if not root then vayana:message("Word lookup is not available on this KOReader version."); return end
            local lfs, ffiutil = require("libs/libkoreader-lfs"), require("ffi/util")
            vayana:job("Installing dictionary…\nTap to cancel.", function()
                local util = require("util")
                assert(util.makePath(root))
                return D.install{ archive = path, root = root, tmp = tmp, reader = require("ffi/archiver").Reader,
                    lfs = lfs, read = readFile, util = util, ffiutil = ffiutil }
            end, function(result)
                offerRestart("Installed " .. table.concat(result.names, ", ") .. ".")
            end, function()
                -- Left behind by a failed or cancelled install.
                if lfs.attributes(tmp, "mode") == "directory" then ffiutil.purgeDir(tmp) end
            end)
        end,
    })
end

function D.remove(vayana, item, all)
    local plan = D.removal(dataDir(vayana), item, all)
    if not plan then return end
    require("ui/uimanager"):show(require("ui/widget/confirmbox"):new{
        text = "Remove “" .. item.name .. "” from this Kindle?\n\nThis deletes its files. You would need to install it again.",
        ok_text = "Remove", ok_callback = function()
            if plan.folder then require("ffi/util").purgeDir(plan.folder)
            else for _, file in ipairs(plan.files) do os.remove(file) end end
            if require("libs/libkoreader-lfs").attributes(item.ifo, "mode") then
                vayana:message("Could not remove this dictionary.")
            else
                offerRestart("Removed " .. item.name .. ".")
            end
        end })
end

function D.open(vayana)
    local all = listed(vayana)
    local choices = { "indian", "browse", "file" }
    for _, item in ipairs(all) do choices[#choices + 1] = item end
    vayana:settingPicker("Dictionaries", choices, nil, function(value)
        if value == "indian" then return "English to Indian languages" end
        if value == "browse" then return "Browse open dictionaries" end
        if value == "file" then return "Install from a file" end
        return "Remove: " .. value.name
    end, function(value)
        if value == "indian" then D.indian(vayana)
        elseif value == "browse" then D.browse(vayana)
        elseif value == "file" then D.chooseFile(vayana)
        else D.remove(vayana, value, all) end
    end, true)
end

return D

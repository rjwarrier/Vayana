-- Malayalam book fonts to download, all under the SIL Open Font License 1.1. They are saved where Vayana already
-- looks first for custom fonts, so KOReader finds them itself after a restart.
local F = {}
local GOOGLE = "https://raw.githubusercontent.com/google/fonts/4e5f06dbb274a27ebe71ed54ea706b3ee40eabd9/ofl/"
local SMC = "https://gitlab.com/smc/fonts/"

-- Each address names one fixed revision, so its bytes never change. The Android app offers the same files.
-- name is the font's own family name, which is what KOReader and "Font family" use.
F.LIST = {
    { name = "Rachana", about = "Classic book face, traditional script", bytes = 296904,
        url = SMC .. "rachana/-/raw/1eb2feae74a9245afc16e43799be8c8e9a98e609/ttf/Rachana-Regular.ttf",
        sha256 = "b20cde573e9a5cba55492915156f715bd75cff9897fd50d220fbc8d52256e90b" },
    { name = "Meera", about = "Even strokes, traditional script", bytes = 301880,
        url = SMC .. "meera/-/raw/aebe37081332d93e02a83a8649120401967fc379/ttf/Meera.ttf",
        sha256 = "2ed5284289a42168dfac3227dc3d6c8da7169249dc5f822f8b4424fd5731bf67" },
    { name = "Manjari", about = "Rounded and soft", bytes = 151056,
        url = GOOGLE .. "manjari/Manjari-Regular.ttf",
        sha256 = "16460924696bfea2a2f71b4201d8786867c6413b548ecbd22bc6bfe55be90f95" },
    { name = "Noto Serif Malayalam", about = "Serif, like a printed book", bytes = 242048,
        url = GOOGLE .. "notoserifmalayalam/NotoSerifMalayalam%5Bwght%5D.ttf",
        sha256 = "eed354cadb35992df6e8b32fdb7edb399989b165f0f25e7a921009683db26e8e" },
    { name = "Gayathri", about = "Clean and modern", bytes = 162884,
        url = GOOGLE .. "gayathri/Gayathri-Regular.ttf",
        sha256 = "c4fab5d994518247f78d96bf212a7d5b36563b60663136765fbaebd33a74d4f9" },
}

function F.path(dir, font)
    return dir .. "/" .. font.name:gsub(" ", "") .. "-Regular.ttf"
end

function F.installed(dir, font, lfs)
    return lfs.attributes(F.path(dir, font), "mode") == "file"
end

-- Runs in a subprocess. o: dir, lfs, sha256, https, socketutil. Nothing is left behind unless the whole file matches.
function F.install(font, o)
    local chunks, bytes = {}, 0
    -- The first limit also applies to connecting, to each of a host's addresses in turn.
    o.socketutil:set_timeout(10, 120)
    local ok, result, code = pcall(o.https.request, {
        url = font.url, method = "GET", redirect = false, verify = "peer", cafile = "data/ca-bundle.crt",
        headers = { ["User-Agent"] = "Vayana-Kindle", ["Accept-Encoding"] = "identity" },
        sink = function(chunk)
            if chunk then
                bytes = bytes + #chunk
                if bytes > font.bytes then return nil, "too long" end
                chunks[#chunks + 1] = chunk
            end
            return 1
        end,
    })
    o.socketutil:reset_timeout()
    if not ok or not result or code ~= 200 then error("Could not download " .. font.name .. ". Check Wi-Fi and try again.", 0) end
    local data = table.concat(chunks)
    if #data ~= font.bytes or o.sha256(data) ~= font.sha256 then
        error("The download of " .. font.name .. " is not complete. Try again.", 0)
    end
    if o.lfs.attributes(o.dir, "mode") ~= "directory" then o.lfs.mkdir(o.dir) end
    local path = F.path(o.dir, font)
    local part = path .. ".part"
    local file = io.open(part, "wb")
    local saved = file and file:write(data)
    if file then saved = file:close() and saved end
    if not saved or not os.rename(part, path) then
        os.remove(part)
        error("Could not save " .. font.name .. ". Check the free space on this Kindle.", 0)
    end
    return { name = font.name }
end

--------------------------------------------------------------------------------------------- Screens

local function directory()
    local ok, list = pcall(require, "fontlist")
    return ok and type(list.fontdir) == "string" and list.fontdir .. "/vayana" or nil
end

function F.count()
    local dir, n = directory(), 0
    if not dir then return "" end
    local lfs = require("libs/libkoreader-lfs")
    for _, font in ipairs(F.LIST) do if F.installed(dir, font, lfs) then n = n + 1 end end
    return n == 0 and "None" or n .. " installed"
end

local function offerRestart(text)
    local UIManager = require("ui/uimanager")
    if UIManager.askForRestart and UIManager.event_handlers and UIManager.event_handlers.Restart then
        UIManager:askForRestart(text)
    else
        UIManager:show(require("ui/widget/infomessage"):new{ text = text })
    end
end

local function size(font) return math.floor(font.bytes / 1000 + 0.5) .. " KB" end

function F.download(vayana, font, dir, sha256, done)
    vayana:keepWifi()
    if require("ui/network/manager"):willRerunWhenOnline(function() F.download(vayana, font, dir, sha256, done) end) then return end
    vayana:job("Downloading " .. font.name .. "…\nTap to cancel.", function()
        return F.install(font, { dir = dir, sha256 = sha256, lfs = require("libs/libkoreader-lfs"),
            https = require("ssl.https"), socketutil = require("socketutil") })
    end, function()
        done()
        offerRestart(font.name .. " is installed. Restart KOReader, then choose it under Settings → Reading → Font family.")
    end, function() os.remove(F.path(dir, font) .. ".part") end)
end

function F.open(vayana, sha256)
    local dir = directory()
    if not dir then vayana:message("Font list is unavailable on this KOReader version."); return end
    local UIManager = require("ui/uimanager")
    local ConfirmBox = require("ui/widget/confirmbox")
    local lfs = require("libs/libkoreader-lfs")
    local list
    local function close() UIManager:close(list); vayana:refreshSettingsValues() end
    local items = {}
    for _, font in ipairs(F.LIST) do
        local have = F.installed(dir, font, lfs)
        items[#items + 1] = { text = font.name .. " · " .. font.about, mandatory = have and "Installed" or size(font),
            callback = function()
                if have then
                    UIManager:show(ConfirmBox:new{ text = "Remove " .. font.name .. " from this Kindle?\n\nYou can download it again.",
                        ok_text = "Remove", ok_callback = function()
                            if not os.remove(F.path(dir, font)) then vayana:message("Could not remove this font."); return end
                            local style = vayana.settings:readSetting("vayana_reading_style", {})
                            if type(style) == "table" and style.font_face == font.name then vayana:setReadingStyle("font_face", "book") end
                            close()
                            offerRestart(font.name .. " is removed. Restart KOReader to update the font list.")
                        end })
                else
                    UIManager:show(ConfirmBox:new{ text = font.name .. "\n\n" .. font.about .. "\n" .. size(font)
                            .. "\nLicence: SIL Open Font License 1.1",
                        ok_text = "Install", ok_callback = function() F.download(vayana, font, dir, sha256, close) end })
                end
            end }
    end
    list = require("ui/widget/menu"):new{ title = "Malayalam fonts", item_table = items, is_borderless = true,
        is_popout = false, covers_fullscreen = true, close_callback = function() UIManager:close(list) end }
    UIManager:show(list)
end

return F

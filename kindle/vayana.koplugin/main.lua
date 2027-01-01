local WidgetContainer = require("ui/widget/container/widgetcontainer")
local UIManager = require("ui/uimanager")
local InfoMessage = require("ui/widget/infomessage")
local InputDialog = require("ui/widget/inputdialog")
local ConfirmBox = require("ui/widget/confirmbox")
local Menu = require("ui/widget/menu")
local PathChooser = require("ui/widget/pathchooser")
local DataStorage = require("datastorage")
local LuaSettings = require("luasettings")
local NetworkMgr = require("ui/network/manager")
local Trapper = require("ui/trapper")
local Event = require("ui/event")
local json = require("json")
local lfs = require("libs/libkoreader-lfs")

local directory = debug.getinfo(1, "S").source:match("^@(.+)/[^/]+$")
-- A module that is only read from disk and compiled when something in it is first used: most KOReader starts go
-- straight to a book and never open these pages.
local function lazy(name)
    local dofile, loaded = dofile
    return setmetatable({}, { __index = function(_, key)
        loaded = loaded or dofile(directory .. "/" .. name .. ".lua")
        return loaded[key]
    end })
end
local Protocol = dofile(directory .. "/protocol.lua")
local CFI = dofile(directory .. "/cfi.lua")
local VERSION = dofile(directory .. "/_meta.lua").version
local SELFTEST_VERSION = "0.1.0-preview"
local Library = dofile(directory .. "/library.lua")
local Home = lazy("home")
local Desk
local AutoSync = dofile(directory .. "/autosync.lua")
local ReadingTime = dofile(directory .. "/readingtime.lua")
local Goal = dofile(directory .. "/goal.lua")
local ReadingStyle = dofile(directory .. "/readingstyle.lua")
local Dictionaries = lazy("dictionaries")
local MalayalamFonts = lazy("malayalamfonts")
local WordLookup = lazy("wordlookup")
local PinLock = dofile(directory .. "/pinlock.lua")
local ReadingStats = lazy("readingstats")
local HighlightList = lazy("highlightlist")
local DeskHistory = lazy("deskhistory")
local Battery = dofile(directory .. "/battery.lua")
-- The page layouts (redesign.lua), loaded once: parsing it on every page open is slow on a Kindle.
local redesign_module
-- Battery samples, shared by the plugin instances; kept in their own settings file.
local battery_store, battery_samples, battery_task, battery_flushed
local BATTERY_EVERY = 15 * 60
local Connection = dofile(directory .. "/connection.lua")
local Covers = dofile(directory .. "/covers.lua")
local SliceCache = dofile(directory .. "/slicecache.lua")
local About = lazy("about")
local Highlights = dofile(directory .. "/highlights.lua")
local Placement = lazy("placement")
local Bulk = dofile(directory .. "/bulk.lua")
local shared_settings, shared_bindings, position_queue, time_queue
-- Highlight sync state lives in its own settings file: Goodreads quotes make it larger than the rest.
local highlight_store, highlight_books, highlight_queue
local auto_task, auto_worker, active_jobs, last_auto_attempt = nil, nil, 0, 0
-- auto_final: the scheduled upload is the prompt one after closing a book (not the periodic one).
local auto_final = false
-- Set when a book closes with "Wi-Fi off after closing a book" on; cleared by anything that wants Wi-Fi.
local wifi_off_pending = false
local AUTO_MINUTES = { 1, 5, 10, 30 }
local PREFETCH_BOOKS = 3
-- Named background subprocesses (covers, prefetch, foreground downloads); never serialized.
local background = {}
local check_prompted = false
local launch_checked = false
-- The Vayana home-screen tile (Vayana.sh) writes this file with the time it was tapped, then starts
-- KOReader. A flag older than this is left over from a launch that failed and is ignored.
local LAUNCH_FLAG = "vayana-open-library"
local LAUNCH_MAX_AGE = 120
local parts_cleaned = false
-- The synced Desk history (desk-history.json), shared by the plugin instances: { path, history }.
local desk_history_cache
-- The decoded library.json, shared by the plugin instances, while the file is unchanged.
local library_cache
-- Shared in process by the file manager and reader plugin instances; never serialized.
local session, pending_open
-- A highlight to go to once the book opening from the Highlights page is ready: { path, pos0, page }.
local pending_jump
local JUMP_MAX_AGE = 120
local connection_loaded=false
local suspended = false
-- Vayana's PIN, shared by the file manager and reader instances. unlocked lasts until KOReader closes or a
-- sleep ends it; page is the keypad on screen, and unlocks whether it is the one that opens Vayana.
local pin = { loaded = false, record = nil, unlocked = false, page = nil, unlocks = false, run = nil, slept_at = nil,
    paused = false, cover = nil, light = nil }
local position_prompt = false
local crypto, unzip, GitHub
local function modules()
    crypto = crypto or dofile(directory .. "/crypto.lua")
    unzip = unzip or dofile(directory .. "/zip.lua")
    if not GitHub then
        GitHub = dofile(directory .. "/github.lua")
        GitHub.user_agent = "Vayana-Kindle/" .. VERSION
    end
end
local function read(path, maximum)
    local file = assert(io.open(path, "rb"), "Could not open the selected file")
    local content = file:read(maximum + 1)
    file:close()
    assert(content and #content <= maximum, "The selected file exceeds the size limit")
    return content
end
local function mkdir(path)
    if lfs.attributes(path, "mode") ~= "directory" then assert(lfs.mkdir(path), "Could not create the Vayana folder") end
end
-- Writes beside the file, then renames over it: a crash, sleep or full storage mid-write leaves
-- the previous file whole instead of a truncated one.
local function writeAtomic(path, text, failure)
    local temporary = path .. ".tmp"
    local handle = io.open(temporary, "wb")
    if not handle then error(failure, 2) end
    local written = handle:write(text)
    local closed = handle:close()
    if not written or not closed or not os.rename(temporary, path) then
        os.remove(temporary)
        error(failure, 2)
    end
end
-- Size and modification time of a book file: whether it changed since its checksum was last checked.
local function fileStamp(path)
    local attributes = lfs.attributes(path)
    if type(attributes) == "table" and attributes.mode == "file" then
        return { size = attributes.size, modified = attributes.modification }
    end
end
-- In a background process: whether the file still has this checksum, and, when it was hashed now, the stamp to
-- remember so the next check can skip reading the whole file. verified: the parent already knows it is unchanged.
local function checkHash(path, sha256, verified)
    if verified then return true end
    local stamp = fileStamp(path)
    if crypto.fileHash(path) ~= sha256 then return false end
    return true, stamp
end

local Vayana = WidgetContainer:extend{ name = "vayana", is_doc_only = false }

function Vayana:init()
    shared_settings = shared_settings or LuaSettings:open(DataStorage:getSettingsDir() .. "/vayana-companion.lua")
    self.settings = shared_settings
    shared_bindings = shared_bindings or self.settings:readSetting("bindings", {})
    position_queue = position_queue or self.settings:readSetting("position_queue", {})
    time_queue = time_queue or self.settings:readSetting("reading_time_queue", {})
    highlight_store = highlight_store or LuaSettings:open(DataStorage:getSettingsDir() .. "/vayana-highlights.lua")
    highlight_books = highlight_books or highlight_store:readSetting("books", {})
    highlight_queue = highlight_queue or highlight_store:readSetting("queue", {})
    self.bindings = shared_bindings
    self.connection_path=DataStorage:getSettingsDir().."/vayana-connection.json"
    if not connection_loaded then
        connection_loaded=true
        self:restoreConnection()
    end
    self.cache_dir = DataStorage:getSettingsDir() .. "/vayana-cache"
    self.cover_dir=self.cache_dir.."/covers"
    self.cover_failures={}
    self.book_dir = "/mnt/us/documents/Vayana"
    self.ui.menu:registerToMainMenu(self)
    self:onDispatcherRegisterActions()
    pcall(self.installSleepCard,self)
    pcall(self.recordBattery,self)
    if not battery_task then pcall(self.scheduleBattery,self) end
    -- Before the companion check prompt, so the prompt shows on top of the library.
    if self:takeLaunchFlag() then UIManager:nextTick(function() self:showDesk() end) end
    if not self.ui.document then
        self:scheduleAutoSync(false)
        self:removeStaleParts()
        UIManager:nextTick(function() self:promptCompanionCheck() end)
        if self:bulkKind() then UIManager:scheduleIn(10, function() self:runBulk() end) end
    end
end

------------------------------------------------------------------------------- Battery analytics

function Vayana:redesignModule()
    if self.redesign_class then return self.redesign_class end
    if redesign_module==nil then
        local ok,value=pcall(dofile,directory.."/redesign.lua")
        redesign_module=ok and value or false
        if not ok then self:logError("Page layouts failed to load: "..tostring(value)) end
    end
    return redesign_module or nil
end

function Vayana:batterySamples()
    if not battery_samples then
        local ok=pcall(function()
            battery_store=battery_store or LuaSettings:open(DataStorage:getSettingsDir().."/vayana-battery.lua")
            battery_samples=battery_store:readSetting("samples",{})
        end)
        if not ok or type(battery_samples)~="table" then battery_samples={} end
    end
    return battery_samples
end

-- The level now: {p, c, l}, or nil when KOReader cannot read the battery.
function Vayana:batteryNow()
    local loaded,Device=pcall(require,"device")
    if not loaded or type(Device)~="table" or not Device.getPowerDevice then return nil end
    local got,powerd=pcall(Device.getPowerDevice,Device)
    if not got or type(powerd)~="table" then return nil end
    local ok,level=pcall(function()
        if powerd.getCapacityHW then return powerd:getCapacityHW() end
        return powerd:getCapacity()
    end)
    level=ok and tonumber(level) or nil
    if not level or level<0 or level>100 then return nil end
    local charging=false
    pcall(function() charging=powerd:isCharging()==true end)
    local light
    pcall(function() if powerd:isFrontlightOn() then light=powerd:frontlightIntensity() end end)
    return {p=math.floor(level+0.5),c=charging,l=light}
end

function Vayana:isSuspended() return suspended end
function Vayana:batteryState()
    if self:isSuspended() then return "asleep" end
    if self.ui and self.ui.document and self.reader_ready and not self.reading_paused then return "reading" end
    return "awake"
end

-- Takes a sample (state: what the Kindle does from now on; defaults to the current state).
function Vayana:recordBattery(state)
    if not self:batteryEnabled() then return end
    local now=self:batteryNow()
    if not now then return end
    local samples=self:batterySamples()
    local sample={t=os.time(),p=now.p,c=now.c or nil,s=state or self:batteryState(),l=now.l}
    if Battery.record(samples,sample,sample.t) and battery_store then
        battery_store:saveSetting("samples",samples)
        -- Writing the file rewrites the whole history: only on sleep, on closing a book, or every
        -- 30 minutes. A crash loses at most that much.
        if sample.s=="asleep" or state=="awake" or os.time()-(battery_flushed or 0)>=1800 then
            battery_flushed=os.time()
            pcall(function() battery_store:flush() end)
        end
    end
end

-- Every 15 minutes while awake, so long reading or idle stretches are measured too.
function Vayana:scheduleBattery()
    if battery_task then UIManager:unschedule(battery_task) end
    battery_task=function()
        battery_task=nil
        if suspended then return end
        self:recordBattery()
        self:scheduleBattery()
    end
    UIManager:scheduleIn(BATTERY_EVERY,battery_task)
end

function Vayana:batteryEnabled()
    return self.settings==nil or self.settings:readSetting("battery_analytics",true)~=false
end

function Vayana:batteryAnalysis()
    return Battery.analyze(self:batterySamples(),os.time(),self:batteryNow())
end

-- The Battery page: level, what is left, drain rates and the last seven days.
function Vayana:batteryPage()
    local Redesign=self:redesignModule()
    local ok=Redesign~=nil
    local a=self:batteryAnalysis()
    local function rate(value,unit) return value and Battery.rateText(value,"") or "–",unit end
    local since=a.since_charge
    local since_value,since_foot="–","No charge seen yet"
    if since and since.charging then since_value,since_foot="Now","Charging"
    elseif since and since.at then
        since_value=Battery.duration(since.seconds)
        local parts={}
        if since.used then parts[#parts+1]=since.used.."% used" end
        if since.reading and since.reading>=60 then parts[#parts+1]=Battery.duration(since.reading).." reading" end
        since_foot=#parts>0 and table.concat(parts," · ") or ("From "..since.from.."%")
    end
    local reading_value=rate(a.reading_rate)
    local asleep_value=rate(a.asleep_rate)
    local days={}
    for i,day in ipairs(a.days)do days[i]={label=day.label,used=day.used,today=i==#a.days}end
    if not ok or not Redesign or self:classicLayout() then
        -- A plain summary where the page cannot be drawn.
        local lines={"Battery "..(a.level and (a.level.."%") or "unknown"),Battery.estimate(a),
            "Reading: "..reading_value.." an hour","Asleep: "..asleep_value.." a day","Since charge: "..since_value.." ("..since_foot..")"}
        local light=Battery.lightText(a)
        if light then lines[#lines+1]=light end
        self:message(table.concat(lines,"\n"))
        return
    end
    if self.vayana_page~="battery" then self.battery_return=self.vayana_page end
    if self.close_desk then self.close_desk() end
    if self.close_settings then self.close_settings() end
    self.vayana_page="battery"
    self:onReadingPaused()
    local panel
    local function close() if panel then UIManager:close(panel);panel=nil end end
    local function goBack()
        if self.battery_return=="desk" then
            self.battery_return=nil
            self:showDesk()
            return
        end
        -- Back to Settings, which still returns to where it was opened from.
        self.vayana_page="settings"
        self:settingsPage("display",1)
    end
    local sync_label=self:librarySyncLabel()
    local function leave(run) return function() close();self.vayana_page=nil;self.battery_return=nil;run() end end
    local model={
        subtitle=self:deviceName().." · "..(a.charging and "Charging" or "On battery"),
        level=a.level,charging=a.charging,estimate=Battery.estimate(a),
        stats={
            {label="READING",value=reading_value,foot=a.reading_rate and "an hour, reading" or "Needs 30 min of reading"},
            {label="ASLEEP",value=asleep_value,foot=a.asleep_rate and "a day, asleep" or "Needs a night asleep"},
            {label="SINCE CHARGE",value=since_value,foot=since_foot},
        },
        days=days,light=Battery.lightText(a),
        note="Vayana notes the battery level when you open or close a book, when the Kindle sleeps or wakes, "
            .."when charging starts or stops, and every 15 minutes while it is awake. It keeps 14 days on this Kindle and never uploads them.",
        on_close=function() close();goBack() end,
        close_callback=function() panel=nil;goBack() end,
        on_clear=function()
            UIManager:show(ConfirmBox:new{text="Clear the battery history on this Kindle? Vayana starts learning again from now.",
                ok_text="Clear",ok_callback=function() self:clearBatteryHistory();close();self:batteryPage() end})
        end,
        tabs={
            {id="desk",label="Desk",icon="desk",callback=leave(function()self:showDesk()end)},
            {id="library",label="Library",icon="library",callback=leave(function()self:browse()end)},
            {id="sync",label=sync_label,icon="sync",busy=sync_label~="Sync",callback=function()self:syncLibrary()end},
            {id="settings",label="Settings",icon="settings",current=true,callback=function() close();goBack() end},
        },
    }
    local page_ref
    model.on_closed=function() if self.live_panel==page_ref then self.live_panel=nil end end
    local built_ok,built=pcall(Redesign.battery,model)
    if not built_ok then
        self:logError("Battery page failed: "..tostring(built))
        self.vayana_page=nil
        return
    end
    panel,page_ref=built,built
    self.close_battery=function() close() end
    self.live_panel=built
    UIManager:show(built)
end

function Vayana:clearBatteryHistory()
    battery_samples={}
    if battery_store then battery_store:saveSetting("samples",battery_samples);pcall(function() battery_store:flush() end) end
end

function Vayana:onCharging() self:recordBattery() end
function Vayana:onNotCharging() self:recordBattery() end

-- "Open Vayana library" as a KOReader action, for gestures and other Dispatcher shortcuts.
function Vayana:onDispatcherRegisterActions()
    local ok, Dispatcher = pcall(require, "dispatcher")
    if not ok or type(Dispatcher) ~= "table" or not Dispatcher.registerAction then return end
    Dispatcher:registerAction("vayana_open_library", { category = "none", event = "ShowVayanaLibrary",
        title = "Open Vayana library", general = true })
    Dispatcher:registerAction("vayana_open_desk", { category = "none", event = "ShowVayanaDesk",
        title = "Open Vayana Desk", general = true })
    Dispatcher:registerAction("vayana_quick_panel", { category = "none", event = "ShowVayanaQuickPanel",
        title = "Vayana quick panel (sync and library)", general = true })
    Dispatcher:registerAction("vayana_sync_now", { category = "none", event = "VayanaSyncNow",
        title = "Sync with Vayana now", general = true })
end

function Vayana:onShowVayanaLibrary()
    self:browse()
    return true
end

function Vayana:onShowVayanaDesk()
    self:showDesk()
    return true
end

function Vayana:onShowVayanaQuickPanel()
    self:quickPanel()
    return true
end

function Vayana:onVayanaSyncNow()
    self:syncNow()
    return true
end

-- Reading-screen shortcuts -------------------------------------------------------------------

-- Holding this corner of the page opens the quick panel, once the reader agrees to it. It is a
-- KOReader gesture (Gesture manager), so it can be moved or removed there like any other.
local CORNER_GESTURE = "hold_top_right_corner"
local READER_MENU_ITEMS = { "vayana_reader_library", "vayana_reader_sync", "----------------------------" }

-- Put "Vayana library" and "Sync with Vayana" at the top of the reader's main (☰) menu tab rather
-- than at its end, where KOReader places plugin items it has no order for.
local function placeReaderMenuItems()
    local ok, order = pcall(require, "ui/elements/reader_menu_order")
    if not ok or type(order) ~= "table" or type(order.main) ~= "table" then return false end
    for _, id in ipairs(order.main) do if id == READER_MENU_ITEMS[1] then return true end end
    for index, id in ipairs(READER_MENU_ITEMS) do table.insert(order.main, index, id) end
    return true
end

function Vayana:gestureManager()
    local gestures = self.ui and self.ui.document and self.ui.gestures
    if type(gestures) == "table" and type(gestures.gestures) == "table" then return gestures end
end

function Vayana:cornerShortcutOn()
    local gestures = self:gestureManager()
    local actions = gestures and gestures.gestures[CORNER_GESTURE]
    return type(actions) == "table" and actions.vayana_quick_panel == true
end

-- Turning it off clears the corner only while it still holds just the Vayana panel.
function Vayana:setCornerShortcut(on)
    local gestures = self:gestureManager()
    if not gestures then return false end
    if on then
        gestures.gestures[CORNER_GESTURE] = { vayana_quick_panel = true }
    elseif self:cornerShortcutOn() then
        gestures.gestures[CORNER_GESTURE] = nil
    else
        return true
    end
    gestures.updated = true
    if gestures.onFlushSettings then pcall(gestures.onFlushSettings, gestures) end
    return true
end

-- Asked once, in a Vayana book, while the corner has no other action.
function Vayana:offerCornerShortcut()
    local gestures = self:gestureManager()
    if self.settings:readSetting("corner_shortcut_offered") or self.awaiting_resume or not self:currentBinding()
        or not gestures or gestures.gestures[CORNER_GESTURE] ~= nil then return false end
    self.settings:saveSetting("corner_shortcut_offered", true)
    self.settings:flush()
    UIManager:show(ConfirmBox:new{
        text = "Open Vayana while reading by holding the top-right corner of the page?\n\n"
            .. "It shows Sync now, the book's contents and bookmarks, Desk, Library, Settings, Screenshot and Exit KOReader. Vayana library and Sync with Vayana are also at the top "
            .. "of the reader's ☰ menu.\n\nChange this later under Vayana → Hold top-right corner opens Vayana.",
        ok_text = "Turn on", cancel_text = "Not now",
        ok_callback = function()
            if self:setCornerShortcut(true) then
                UIManager:show(InfoMessage:new{ text = "Hold the top-right corner to open Vayana.", timeout = 3 })
            end
        end,
    })
    return true
end

function Vayana:lastSyncText()
    local last = math.max(self.settings:readSetting("last_auto_sync") or 0, self.settings:readSetting("last_highlight_sync") or 0,
        self.settings:readSetting("last_library_sync") or 0)
    if last <= 0 then return "Not synced yet" end
    if os.date("%Y%m%d", last) == os.date("%Y%m%d") then return "Last sync " .. os.date("%H:%M", last) end
    return "Last sync " .. os.date("%d %b %H:%M", last)
end

-- Resolve saved source positions against the current layout: font, orientation and view
-- changes can move an EPUB position to a different screen page. Never move the reader.
function Vayana:quickPanelPages(binding)
    local document=self.ui.document
    if not document then return end
    local fixed=document.info and document.info.has_pages or binding and binding.format=="PDF"
    local ok,current=pcall(function()
        if fixed then return tonumber(self.ui.paging:getLastProgress()) end
        return document:getCurrentPage()
    end)
    if not ok or type(current)~="number" or current<1 or current~=current then current=nil end
    local synced
    if binding and binding.last_synced_cfi then
        local resolved,page=pcall(function()
            local count=document:getPageCount()
            if fixed then return CFI.pdfPage(binding.last_synced_cfi,count) end
            return CFI.pageFor(binding.last_synced_cfi,count,function(number)
                return document:getPageEPubCFI(number)
            end)
        end)
        if resolved and type(page)=="number" then synced=page end
    end
    return current,synced
end

function Vayana:quickPanel()
    local ButtonDialog = require("ui/widget/buttondialog")
    local binding = self.ui.document and self:currentBinding()
    local panel
    local reading = self.ui.document ~= nil
    -- Opened over a Vayana page (Desk's sync button): that page stays, and reading stays paused under it.
    local over_page = self.live_panel ~= nil
    if reading then self:onReadingPaused() end
    local function resume() if reading and not over_page then self:onReadingResumed() end end
    local function action(run) return function() UIManager:close(panel); resume(); run() end end
    local lines = { "Vayana" }
    if binding then
        local line = self:lastSyncText()
        local state = self:statusSync()
        if state ~= "" then line = line .. " · " .. state end
        lines[#lines + 1] = line
    elseif reading then
        lines[#lines + 1] = "This book was not opened from the Vayana library."
    end
    if reading then
        local current,synced=self:quickPanelPages(binding)
        if binding then
            lines[#lines+1]="Last synced page: "..(synced and string.format("%.0f",synced)
                or (binding.last_synced_cfi and "Unavailable" or "Not synced yet"))
        end
        lines[#lines+1]="Current page: "..(current and string.format("%.0f",current) or "Unavailable")
    end
    local buttons = {}
    if binding then
        buttons[#buttons + 1] = { { text = "Sync now", callback = action(function() self:syncNow() end) } }
        buttons[#buttons + 1] = {
            { text = "Resume cloud position", callback = action(function() self:pullPosition() end) },
            { text = "Sync status", callback = action(function() self:syncStatus() end) },
        }
    else
        -- In the background: the page underneath (Desk) stays, and its Sync tab shows the progress.
        buttons[#buttons + 1] = { { text = "Sync library", callback = action(function() self:syncLibrary() end) } }
    end
    if reading and not over_page then
        -- KOReader's own book views, so the chapter list and bookmarks no longer need the ☰ menu.
        buttons[#buttons + 1] = {
            { text = "Contents", callback = action(function() self:openReaderView("ShowToc") end) },
            { text = "Bookmarks", callback = action(function() self:openReaderView("ShowBookmark") end) },
        }
        buttons[#buttons + 1] = {
            { text = "Go to page", callback = action(function() self:openReaderView("ShowGotoDialog") end) },
            { text = "Search", callback = action(function() self:openReaderView("ShowFulltextSearchInput") end) },
        }
        if binding and binding.format~="PDF" and not (self.ui.document.info and self.ui.document.info.has_pages) then
            buttons[#buttons+1]={{text="Reading settings",callback=action(function()
                self.vayana_page=nil
                self:settingsPage("reading",1)
            end)}}
        end
    end
    local pages = { { text = "Library", callback = action(function() self:browse() end) } }
    -- Already on Desk: no button back to the same page.
    if not (over_page and self.vayana_page == "desk") then
        table.insert(pages, 1, { text = "Desk", callback = action(function() self:showDesk() end) })
    end
    buttons[#buttons + 1] = pages
    buttons[#buttons + 1] = {
        { text = "Settings", callback = action(function() self:showSettingsMenu() end) },
        { text = "Screenshot", callback = action(function() self:takeScreenshot() end) },
    }
    buttons[#buttons + 1] = {
        { text = self:lightIsOn() and "Light off" or "Light on", callback = action(function() self:toggleLight() end) },
        { text = "Exit KOReader", callback = action(function() self:exitKOReader() end) },
    }
    buttons[#buttons + 1] = { { text = "Close", callback = function() UIManager:close(panel); resume() end } }
    buttons=self:customizeQuickButtons(buttons)
    local card=self:inBookMenu(binding,reading,buttons,resume,function(p) panel=p end)
    if card then return end
    panel = ButtonDialog:new{ vayana_window = true, title = table.concat(lines, "\n"), title_align = "center",
        tap_close_callback = resume, buttons = buttons }
    UIManager:show(panel)
end

local function quickKey(text)return (text=="Light on" or text=="Light off") and "Light" or text end

local MENU_ICONS={["Sync now"]="sync",["Sync library"]="sync",["Resume cloud position"]="download",
    ["Sync status"]="clock",Desk="desk",Library="library",Settings="settings",
    Screenshot="screenshot",["Light off"]="light",["Light on"]="light",["Exit KOReader"]="exit",
    Contents="list",Bookmarks="bookmark",["Go to page"]="goto",Search="search",["Reading settings"]="settings"}
local DEVICE_KEYS={Screenshot=true,["Light off"]=true,["Light on"]=true,["Exit KOReader"]=true}

-- The redesigned in-book menu: the quick panel's buttons, in the order (and with the hidden ones)
-- chosen in Customization, as a card over the book. Returns nil to keep the classic dialog.
function Vayana:inBookMenu(binding,reading,rows,resume,remember)
    if self:classicLayout() then return nil end
    local Redesign=self.redesign_class
    if Redesign==nil then
        if not directory then return nil end
        Redesign=self:redesignModule()
    end
    if not Redesign or not Redesign.inBookMenu then return nil end
    local dialog
    local function close() if dialog then UIManager:close(dialog);dialog=nil end end
    local model={title="Vayana",grid={},device={},on_close=function() close();resume() end,close_callback=resume}
    local book
    if binding then
        for _,entry in ipairs(self:cachedLibrary() or {})do
            if entry.syncId==binding.syncId then book=entry;break end
        end
    end
    if book and type(book.title)=="string" then model.subtitle=book.title
    elseif reading and not binding then model.subtitle="Not opened from the Vayana library" end
    if reading then
        local current,synced=self:quickPanelPages(binding)
        local last=self:lastSyncText()
        model.stats={{label="CURRENT PAGE",value=current and string.format("%.0f",current) or "–"}}
        if binding then
            model.stats[2]={label="SYNCED PAGE",value=synced and string.format("%.0f",synced)
                or (binding.last_synced_cfi and "Unavailable" or "Not synced yet")}
        end
        model.stats[#model.stats+1]={label="LAST SYNC",value=last:gsub("^Last sync ","")}
    end
    local state=self:statusSync()
    if state and state~="" then model.note=state end
    local used={}
    for _,row in ipairs(rows)do
        for _,b in ipairs(row)do
            local key=quickKey(b.text)
            if key~="Close" and b.callback and not used[key] then
                used[key]=true
                local item={id="menu-"..key:lower():gsub("[^%w]+","-"),text=b.text,icon=MENU_ICONS[b.text] or MENU_ICONS[key],
                    -- b.callback closes the panel (this card) and resumes reading before it runs.
                    callback=function() dialog=nil; b.callback() end}
                -- Settings is the full-screen page now; closing it returns to the book.
                if key=="Settings" and self.settingsPage then
                    item.callback=function() close(); resume(); self.vayana_page=nil; self:settingsPage("connection",1) end
                end
                if (key=="Sync now" or key=="Sync library") and not model.primary then model.primary=item
                elseif DEVICE_KEYS[b.text] or DEVICE_KEYS[key] then model.device[#model.device+1]=item
                else model.grid[#model.grid+1]=item end
            end
        end
    end
    local ok,built=pcall(Redesign.inBookMenu,model)
    if not ok then self:logError("In-book menu failed: "..tostring(built));return nil end
    dialog=built
    remember(built)
    UIManager:show(built)
    return built
end

-- Opens one of the reader's own views (table of contents, bookmarks, go to page, search), the same
-- event its ☰ menu sends, once the menu card has gone from the screen.
function Vayana:openReaderView(name)
    UIManager:nextTick(function()
        if self.ui and self.ui.document then self.ui:handleEvent(Event:new(name)) end
    end)
end

-- KOReader's own screenshot, once the panel has gone from the screen; saved where KOReader saves them.
function Vayana:takeScreenshot()
    UIManager:scheduleIn(1, function()
        if self.ui and self.ui.screenshot and self.ui.screenshot.onScreenshot then
            self.ui.screenshot:onScreenshot()
        else
            self.ui:handleEvent(Event:new("Screenshot"))
        end
    end)
end

-- What KOReader's own Exit does (☰ menu → Exit): Vayana saves through its onExit on the way.
function Vayana:exitKOReader()
    UIManager:nextTick(function() UIManager:broadcastEvent(Event:new("Exit")) end)
end

-- Every Vayana setting, as in Tools → Vayana, opened straight from the quick panel. Like that menu it
-- leaves reading alone: KOReader closes the menu after an item runs, so resuming on close would restart
-- the reading timer under the library or a dialog the item just opened.
function Vayana:showSettingsMenu()
    local CenterContainer = require("ui/widget/container/centercontainer")
    local TouchMenu = require("ui/widget/touchmenu")
    local Screen = require("device").screen
    local items = self:settingsItems()
    items.icon = "appbar.tools"
    local container = CenterContainer:new{ vayana_window = true, covers_header = true, ignore = "height", dimen = Screen:getSize() }
    container[1] = TouchMenu:new{ width = Screen:getWidth(), tab_item_table = { items }, show_parent = container,
        close_callback = function() UIManager:close(container); self:refreshSettingsValues() end }
    UIManager:show(container)
end

-- One tap from the reading screen: send this Kindle's position, reading time and highlight changes,
-- and bring in what other devices saved. When another device is ahead, ask which position wins.
-- Outside a Vayana book it refreshes the library instead.
function Vayana:syncNow()
    local binding = self.ui.document and self:currentBinding()
    if not binding then self:syncLibrary(); return end
    if auto_worker or position_prompt then self:message("A Vayana sync is already running. Try again in a moment."); return end
    if not self:selfTestPassed() then
        self:message("Run Vayana → Connection and checks → Check companion before your first sync."); return
    end
    local function highlights(note)
        local highlighting = self:highlightsEnabled()
        if highlighting then self:syncHighlights(true)
        else UIManager:show(InfoMessage:new{ text = note, timeout = 3 }) end
    end
    -- One background step checks and sends; it asks first only when another device is ahead.
    self:sendPosition(false, highlights, true)
end

-- True once per KOReader start when the home-screen tile launched it. The flag is removed either way.
function Vayana:takeLaunchFlag()
    if launch_checked then return false end
    launch_checked = true
    local path = DataStorage:getSettingsDir() .. "/" .. LAUNCH_FLAG
    local file = io.open(path, "rb")
    if not file then return false end
    local content = file:read(64) or ""
    file:close()
    os.remove(path)
    local tapped = tonumber(content:match("%d+"))
    local now = os.time()
    return tapped ~= nil and tapped <= now + 5 and now - tapped <= LAUNCH_MAX_AGE
end

-- Workers killed by sleep, lock or a KOReader exit can leave partial downloads behind. No worker is
-- running yet when the first file manager starts, so anything partial is stale.
function Vayana:removeStaleParts()
    if parts_cleaned or next(background) or auto_worker then return end
    parts_cleaned = true
    for _, folder in ipairs({ self.cache_dir, self.cover_dir }) do
        pcall(function()
            for name in lfs.dir(folder) do
                if name:match("%.part$") or name:match("%.png%.tmp$") or name:match("%.json%.tmp$") then
                    os.remove(folder .. "/" .. name)
                end
            end
        end)
    end
end

-- After an update changes the self-check version, uploads hold until it passes; ask once per start.
function Vayana:promptCompanionCheck()
    if check_prompted or not session or self:selfTestPassed() then return end
    check_prompted = true
    UIManager:show(ConfirmBox:new{
        text = "Vayana for Kindle was installed or updated. Run Check companion now?\n\nReading position and time upload only after it passes; until then they stay queued.",
        ok_text = "Check now", cancel_text = "Later",
        ok_callback = function() self:selfTest() end,
    })
end

function Vayana:message(text)
    UIManager:show(InfoMessage:new{ text = text })
end

local SAVE_DELAY = 30

local function stage(self)
    self.settings:saveSetting("bindings", self.bindings)
    self.settings:saveSetting("position_queue", position_queue)
    self.settings:saveSetting("reading_time_queue", time_queue)
end

function Vayana:save()
    if self.save_task then UIManager:unschedule(self.save_task); self.save_task = nil end
    stage(self)
    self.settings:flush()
end

-- Page turns update the settings at once but write them to flash at most every SAVE_DELAY
-- seconds: one write for many turns, not two per turn. Pausing, closing, sleeping and exiting
-- write at once (savePending), so only a crash can lose that last half minute.
function Vayana:saveSoon()
    stage(self)
    if self.save_task then return end
    self.save_task = function() self.save_task = nil; self:save() end
    UIManager:scheduleIn(SAVE_DELAY, self.save_task)
end

function Vayana:savePending()
    if self.save_task then self:save() end
end

function Vayana:currentBinding()
    return self.ui.document and self.bindings[self.ui.document.file]
end

function Vayana:addToMainMenu(items)
    if self.ui.document then
        placeReaderMenuItems()
        items.vayana_reader_library = { text = "Vayana library", sorting_hint = "main", callback = function() self:browse() end }
        items.vayana_reader_sync = { sorting_hint = "main",
            text_func = function()
                if not self:currentBinding() then return "Sync Vayana library" end
                return "Sync with Vayana (" .. self:lastSyncText():lower() .. ")"
            end,
            callback = function() self:syncNow() end }
    end
    items.vayana = { text = "Vayana", sorting_hint = "tools", sub_item_table_func = function()
        if not self:pinLocked() then return self:settingsItems() end
        return { { text = "Unlock Vayana", callback = function() self:askPin{ run = function() self:showDesk() end } end } }
    end }
end

function Vayana:settingsItems()
    return {
        { text = "Open Vayana Desk", callback = function() self:showDesk() end },
        { text = "Open Vayana library", callback = function() self:browse() end },
        { text = "Sync this book now", enabled_func = function() return self:currentBinding() ~= nil end,
            callback = function() self:syncNow() end },
        { text = "Sync library", callback = function() self:refresh() end },
        { text = "Resume cloud position", enabled_func = function() return self:currentBinding() ~= nil end,
            callback = function() self:pullPosition() end },
        { text = "Send Kindle position", enabled_func = function() return self:currentBinding() ~= nil end,
            callback = function() self:sendPosition(false) end },
        { text = "Sync highlights now", enabled_func = function() return self:currentBinding() ~= nil end,
            callback = function() self:syncHighlights(true) end },
        { text = "Automatic reading sync", checked_func=function()return self:autoEnabled()end,
            callback=function()self:toggleAutoSync()end },
        { text = "Highlight sync", checked_func = function() return self:highlightsEnabled() end,
            callback = function() self:toggleHighlights() end },
        { text = "Goodreads popular highlights", checked_func = function() return self:goodreadsEnabled() end,
            callback = function() self:toggleGoodreads() end },
        { text_func = function() return self:readingLightLabel() end, sub_item_table_func = function() return self:readingLightMenu() end },
        { text = "Status bar", sub_item_table_func = function() return self:statusMenu() end },
        { text = "Customization", sub_item_table_func = function() return self:customizationMenu() end },
        { text = "Hold top-right corner opens Vayana", keep_menu_open = true,
            enabled_func = function() return self:gestureManager() ~= nil end,
            checked_func = function() return self:cornerShortcutOn() end,
            callback = function() self:toggleCornerShortcut() end },
        { text = "Remove finished downloads", callback = function() self:removeFinishedDownloads() end },
        { text = "Wi-Fi off after closing a book", checked_func = function() return self:wifiOffEnabled() end,
            callback = function() self:toggleWifiOff() end },
        { text = "Sync status / pending positions", callback=function()self:syncStatus()end },
        { text = "Device name", callback = function() self:editDeviceName() end },
        { text = "Settings (connection and checks)", callback = function() self:connectionMenu() end },
        { text = "About Vayana for Kindle", callback = function() self:about() end },
    }
end

function Vayana:toggleCornerShortcut(after)
    local gestures = self:gestureManager()
    local taken = gestures and gestures.gestures[CORNER_GESTURE] ~= nil and not self:cornerShortcutOn()
    if taken then
        UIManager:show(ConfirmBox:new{
            text = "Holding the top-right corner already does something else. Replace it with the Vayana quick panel?",
            ok_text = "Replace", ok_callback = function() self:setCornerShortcut(true); if after then after() end end,
        })
    else
        self:setCornerShortcut(not self:cornerShortcutOn())
    end
end

-- A KOReader touch menu for a group of Vayana items (reading light, status bar, customization).
function Vayana:showTouchMenu(items, icon_name)
    local CenterContainer = require("ui/widget/container/centercontainer")
    local TouchMenu = require("ui/widget/touchmenu")
    local Screen = require("device").screen
    items.icon = icon_name or "appbar.settings"
    local container = CenterContainer:new{ vayana_window = true, covers_header = true, ignore = "height", dimen = Screen:getSize() }
    container[1] = TouchMenu:new{ width = Screen:getWidth(), tab_item_table = { items }, show_parent = container,
        close_callback = function() UIManager:close(container) end }
    UIManager:show(container)
end

local SETTINGS_SECTIONS = {
    { "connection", "Connection" }, { "sync", "Sync" }, { "downloads", "Downloads" },
    { "reading", "Reading" }, { "display", "Display" }, { "about", "About" },
}

function Vayana:refreshSettingsValues()
    if self.vayana_page=="settings" and self.live_panel and self.live_panel.refreshValues then
        self.live_panel:refreshValues()
    end
end

-- Pick a value without changing the saved setting until a choice is tapped.
function Vayana:settingPicker(title, choices, current, label, select, single_column)
    local Redesign=not self:classicLayout() and self:redesignModule()
    if Redesign and Redesign.settingPicker then
        local picker=Redesign.settingPicker{title=title,choices=choices,current=current,label=label,
            single_column=single_column,on_select=function(value)
                select(value)
                self:refreshSettingsValues()
            end}
        UIManager:show(picker)
        return
    end
    local ButtonDialog=require("ui/widget/buttondialog")
    local dialog
    local per_page=8
    local pages=math.max(1,math.ceil(#choices/per_page))
    local function showPage(page)
    local rows={}
    local columns=not single_column and #choices>6 and 2 or 1
    local first=(page-1)*per_page+1
    for i=first,math.min(#choices,first+per_page-1)do
        local value=choices[i]
        if (i-first)%columns==0 then rows[#rows+1]={} end
        local row=rows[#rows]
        row[#row+1]={text=(value==current and "✓ " or "")..label(value),callback=function()
            UIManager:close(dialog)
            select(value)
            self:refreshSettingsValues()
        end}
    end
    if pages>1 then
        local nav={}
        if page>1 then nav[#nav+1]={text="Previous",callback=function()UIManager:close(dialog);showPage(page-1)end} end
        if page<pages then nav[#nav+1]={text="Next",callback=function()UIManager:close(dialog);showPage(page+1)end} end
        rows[#rows+1]=nav
    end
    rows[#rows+1]={{text="Cancel",callback=function()UIManager:close(dialog)end}}
    dialog=ButtonDialog:new{vayana_window=true,title=title..(pages>1 and (" · "..page.." / "..pages) or ""),buttons=rows}
    UIManager:show(dialog)
    end
    local page=1
    for i,value in ipairs(choices)do if value==current then page=math.ceil(i/per_page);break end end
    showPage(page)
end

function Vayana:setReadingStyle(key,value)
    if not ReadingStyle.valid(key,value) then return false end
    if ReadingStyle.get(self.settings,key)==value then
        -- KOReader's own controls may have changed this book since the preference was saved.
        ReadingStyle.apply(self,key)
        return true
    end
    local old=self.settings:readSetting("vayana_reading_style",{})
    local saved={}
    if type(old)=="table" then for k,v in pairs(old)do saved[k]=v end end
    saved[key]=value~="book" and value or nil
    self.settings:saveSetting("vayana_reading_style",saved)
    self.settings:flush()
    ReadingStyle.apply(self,key)
    return true
end

function Vayana:chooseReadingStyle(key,title)
    local choices={"book"}
    local custom={}
    if key=="font_face" then
        local ok,fonts=pcall(require,"fontlist")
        if not ok then self:message("Font list is unavailable on this KOReader version.");return end
        local loaded=pcall(fonts.getFontList,fonts)
        if not loaded then self:message("Could not read the font list. Restart KOReader and try again.");return end
        local names
        names,custom=ReadingStyle.fonts(fonts.fontinfo)
        for _,name in ipairs(names)do choices[#choices+1]=name end
    else
        for _,value in ipairs(ReadingStyle.options[key] or {})do choices[#choices+1]=value end
    end
    self:settingPicker(title,choices,ReadingStyle.get(self.settings,key),function(value)
        if value=="book" then return "Keep book setting" end
        if key=="font_face" then return value..(custom[value] and " · custom" or "") end
        return tostring(value)..(key=="line_spacing" and "%" or "")
    end,function(value)self:setReadingStyle(key,value)end,key=="font_face")
end

-- Book cover while asleep ----------------------------------------------------------------------------
-- KOReader draws the sleep screen; this only chooses its "last book's cover", without a message over it,
-- and puts the earlier choice back when turned off.

function Vayana:sleepCoverOn()
    return G_reader_settings~=nil and G_reader_settings:readSetting("screensaver_type")=="cover"
end

function Vayana:toggleSleepCover()
    if not G_reader_settings then return end
    if self:sleepCoverOn() then
        local before=self.settings:readSetting("sleep_screen_before")
        if type(before)~="table" then before={type="disable"} end
        G_reader_settings:saveSetting("screensaver_type",before.type or "disable")
        if before.message~=nil then G_reader_settings:saveSetting("screensaver_show_message",before.message) end
    else
        local ok,device=pcall(require,"device")
        if ok and device.supportsScreensaver and not device:supportsScreensaver() then
            self:message("Amazon's own sleep screen (Special Offers) is on for this Kindle, so KOReader cannot show a cover there.")
            return
        end
        self.settings:saveSetting("sleep_screen_before",{type=G_reader_settings:readSetting("screensaver_type"),
            message=G_reader_settings:readSetting("screensaver_show_message")==true})
        G_reader_settings:saveSetting("screensaver_type","cover")
        G_reader_settings:saveSetting("screensaver_show_message",false)
        self:installSleepCard()
    end
    if G_reader_settings.flush then G_reader_settings:flush() end
    self.settings:flush()
end

-- What to add to the cover: nothing, or a card with one of these.
local SLEEP_DETAILS={none="Cover only",progress="Progress",streak="Reading streak",both="Progress and streak",quote="One of my highlights"}
local SLEEP_CHOICES={"none","progress","streak","both","quote"}
local sleep_controller

function Vayana:sleepDetails()
    local value=self.settings:readSetting("sleep_details","none")
    return SLEEP_DETAILS[value] and value or "none"
end

function Vayana:chooseSleepDetails()
    self:settingPicker("On the sleep screen",SLEEP_CHOICES,self:sleepDetails(),function(value)return SLEEP_DETAILS[value]end,function(value)
        self.settings:saveSetting("sleep_details",value)
        self.settings:flush()
        if value=="none" then return end
        -- The card belongs to the cover: choosing one turns the cover on.
        if not self:sleepCoverOn() then self:toggleSleepCover() end
        self:installSleepCard()
    end,true)
end

-- KOReader builds and shows its sleep screen in one step; the card goes over its picture before it is painted.
-- The picture is also kept for the PIN keypad, which stands on it after waking.
function Vayana:installSleepCard()
    sleep_controller=self
    if self:sleepDetails()=="none" and not self:pinRecord() then return end
    local ok,Screensaver=pcall(require,"ui/screensaver")
    if not ok or type(Screensaver)~="table" or type(Screensaver.show)~="function" or Screensaver.vayana_card then return end
    Screensaver.vayana_card=true
    local original=Screensaver.show
    Screensaver.show=function(saver,...)
        local result=original(saver,...)
        local controller=sleep_controller
        if controller then
            local kept,problem=pcall(controller.keepCover,controller,saver)
            if not kept then pcall(controller.logError,controller,"Cover for the PIN: "..tostring(problem)) end
            local added,reason=pcall(controller.addSleepCard,controller,saver)
            if not added then pcall(controller.logError,controller,"Sleep screen: "..tostring(reason)) end
        end
        return result
    end
end

local function coverFrame(self,saver)
    if not self:sleepCoverOn() then return end
    -- Not the pictures for power off and restart, nor a sleep screen that is not a picture.
    if saver.prefix and saver.prefix~="" then return end
    if saver.screensaver_type~="cover" and saver.screensaver_type~="random_image" then return end
    local widget=saver.screensaver_widget
    local frame=widget and widget[1]
    return frame and frame[1] and frame or nil
end

function Vayana:addSleepCard(saver)
    if self:sleepDetails()=="none" then return end
    local frame=coverFrame(self,saver)
    if not frame then return end
    local Redesign=self:redesignModule()
    local model=Redesign and Redesign.sleepOverlay and self:sleepCardModel()
    if not model then return end
    frame[1]=Redesign.sleepOverlay(frame[1],model)
    if pin.cover then pin.cover.card=model end
end

-- KOReader frees its picture on waking, so the keypad needs a copy: about 1.5 MB, only while a PIN will be asked for.
function Vayana:keepCover(saver)
    pin.cover=nil
    local record=self:pinRecord()
    if not record or record.ask=="start" and pin.unlocked or not self:pinCovers() then return end
    -- Asleep again with the keypad on the cover: it still has its picture.
    if pin.page and pin.page.on_cover then return end
    local frame=coverFrame(self,saver)
    if not frame then return end
    local BB,screen=require("ffi/blitbuffer"),require("device").screen
    local w,h=screen:getWidth(),screen:getHeight()
    local bb=BB.new(w,h,screen.bb:getType())
    bb:fill(BB.COLOR_WHITE)
    frame:paintTo(bb,0,0)
    pin.cover={bb=bb,w=w,h=h}
end

-- Read quickly: the Kindle is about to sleep. Only the book on the cover is looked at, and the library only
-- when it is already in memory.
function Vayana:sleepCardModel()
    local choice=self:sleepDetails()
    local streak=0
    if choice~="quote" then
        -- The pause that counts this session comes only after the sleep screen: count it now, or the first
        -- reading of a day would still show yesterday's streak, and today's minutes would lack it.
        pcall(function()
            if self.reading_timer then self:checkpointReadingTime(false) end
            self:rememberReadingDay(self.settings:readSetting("reading_today"))
        end)
        if choice~="progress" then streak=self:readingStreak(os.time()) end
    end
    if choice=="streak" then return streak>0 and {streak=streak} or nil end
    local document=self.ui and self.ui.document
    local file=document and document.file or G_reader_settings:readSetting("lastfile")
    if not file then return end
    local saved
    local function fromFile(key)
        if saved==nil then
            local ok,value=pcall(function()return require("docsettings"):open(file)end)
            saved=ok and value or false
        end
        return saved and saved:readSetting(key) or nil
    end
    local binding=self.bindings and self.bindings[file]
    local book
    if binding then
        for _,candidate in ipairs(self.state and self.state.library or library_cache and library_cache.books or {})do
            if candidate.syncId==binding.syncId then book=candidate;break end
        end
    end
    local props=document and self.ui.doc_props or fromFile("doc_props") or {}
    local title=book and book.title or props.display_title or props.title or file:match("([^/]+)%.%w+$") or ""
    if choice=="quote" then
        local annotations
        if document then annotations=self.ui.annotation and self.ui.annotation.annotations
        else annotations=fromFile("annotations") end
        local items=HighlightList.items(annotations)
        if #items>0 then
            local turn=(tonumber(self.settings:readSetting("sleep_quote_turn",0)) or 0)+1
            self.settings:saveSetting("sleep_quote_turn",turn)
            return {quote=HighlightList.snippet(items[(turn-1)%#items+1].text,240),title=title}
        end
        -- No highlight in this book yet: its progress instead of an empty card.
    end
    local fraction,left
    if document then
        local page=self:quickPanelPages(binding)
        local ok,count=pcall(function()return document:getPageCount()end)
        if page and ok and type(count)=="number" and count>0 then fraction=math.min(1,page/count) end
        local ok_left,_,seconds=pcall(self.timeLeft,self)
        left=ok_left and seconds or nil
    else
        fraction=tonumber(fromFile("percent_finished"))
        if book then
            local cloud=tonumber(book.readingPercent)
            if cloud and (not fraction or (tonumber(book.lastReadAt) or 0)>(tonumber(binding.local_read_at) or 0)) then fraction=cloud end
            local ok,seconds=pcall(self.bookTimeLeft,self,book)
            left=ok and seconds or nil
        end
    end
    if not fraction then return streak>0 and choice=="both" and {streak=streak} or nil end
    local told,today=pcall(self.todayText,self,os.time())
    return {title=title,today=told and today or nil,percent=math.floor(math.max(0,math.min(1,fraction))*100+0.5),time_left=left and ReadingTime.longLeft(left) or nil,
        streak=choice=="both" and streak>0 and streak or nil}
end

-- Vayana PIN ----------------------------------------------------------------------------------------
-- Asked before any Vayana page, and over a Vayana book or page after sleep. Sync goes on behind it.
-- KOReader itself, and books opened from its file browser that are not Vayana's, are not locked.

function Vayana:pinPath() return DataStorage:getSettingsDir().."/vayana-pin.json" end

function Vayana:pinRecord()
    if not pin.loaded then
        pin.loaded=true
        local file=io.open(self:pinPath(),"rb")
        if file then
            local text=file:read(4096);file:close()
            local ok,record=pcall(json.decode,text or "")
            if ok and PinLock.validRecord(record) then pin.record=record
            else self:logError("The saved Vayana PIN could not be read; Vayana opens without it") end
        end
    end
    return pin.record
end

function Vayana:savePin(record)
    if record then writeAtomic(self:pinPath(),json.encode(record),"Could not save the PIN")
    elseif lfs.attributes(self:pinPath(),"mode")=="file" then assert(os.remove(self:pinPath()),"Could not remove the PIN") end
    pin.loaded,pin.record=true,record
end

function Vayana:pinLocked() return self:pinRecord()~=nil and not pin.unlocked end

function Vayana:checkPin(digits)
    modules()
    local record=self:pinRecord()
    if not record then return true end
    local ok,reason=PinLock.check(record,digits,crypto,os.time())
    -- Wrong tries are kept across a restart of KOReader.
    pcall(self.savePin,self,record)
    return ok,reason
end

-- o: title, detail, message, cancel_text, cover, submit(digits) → ok, reason; done(digits); cancel(); unlocks.
function Vayana:showPinPage(o)
    -- A keypad replacing another one keeps the pause the first one began.
    if pin.page then UIManager:close(pin.page);pin.page=nil end
    if self.reader_ready and not self.reading_paused then self:onReadingPaused();pin.paused=true end
    local page
    local function finish()
        if pin.page==page then pin.page=nil;pin.unlocks=false end
        if pin.paused then pin.paused=false;self:onReadingResumed() end
        -- Later, so that a keypad which follows this one keeps the light.
        UIManager:nextTick(function()self:endPinLight()end)
    end
    local function submit(digits)
        local ran,ok,reason=pcall(o.submit,digits)
        if not ran then self:logError("PIN: "..tostring(ok));return "Could not check the PIN. Try again." end
        if not ok then return reason end
        UIManager:close(page);finish()
        if o.done then o.done(digits) end
        return true
    end
    local function cancel() finish();if o.cancel then o.cancel() end end
    local Redesign=self:redesignModule()
    local built
    if Redesign and Redesign.pinPage then
        built,page=pcall(Redesign.pinPage,{title=o.title,detail=o.detail,message=o.message,cancel_text=o.cancel_text,cover=o.cover,
            on_submit=submit,on_cancel=cancel})
        if not built then self:logError("PIN page: "..tostring(page)) end
    end
    if not built then
        page=InputDialog:new{title=o.title,description=o.message or o.detail,input_type="number",text_type="password",buttons={{
            {text=o.cancel_text or "Cancel",id="close",callback=function()UIManager:close(page);cancel()end},
            {text="OK",is_enter_default=true,callback=function()
                local result=submit(tostring(page:getInputText() or ""))
                if result~=true then self:message(result) end
            end}}}}
    end
    pin.page,pin.unlocks=page,o.unlocks==true
    self:beginPinLight()
    UIManager:show(page)
end

-- Whether a keypad is really on screen, not only remembered.
local function pinShown()
    if not pin.page then return false end
    for _,window in ipairs(UIManager._window_stack or {})do if window.widget==pin.page then return true end end
    return false
end

-- Whether that is the one that opens Vayana.
local function pinAsked()return pin.unlocks and pinShown()end

-- Ask for the PIN, then run. A second request while the keypad is open only changes what runs after it.
function Vayana:askPin(o)
    if pinAsked() then pin.run=o.run or pin.run;return end
    pin.run=o.run
    self:showPinPage{title="Vayana is locked",detail=o.detail or "Enter your Vayana PIN.",cancel_text=o.cancel_text,cover=o.cover,unlocks=true,
        submit=function(digits)return self:checkPin(digits)end,
        done=function()
            pin.unlocked=true
            local run=pin.run;pin.run=nil
            if run then run() end
        end,
        cancel=function()pin.run=nil;if o.cancel then o.cancel() end end}
end

local function vayanaWindows()
    local list={}
    for _,window in ipairs(UIManager._window_stack or {})do
        if window.widget and window.widget.vayana_window then list[#list+1]=window.widget end
    end
    return list
end

-- After waking, or when KOReader opens a Vayana book by itself: the keypad covers what is on screen.
-- Leaving it closes that too, so nothing of Vayana is left to read behind it.
function Vayana:pinCovers()
    local in_book=self.ui.document~=nil and self:currentBinding()~=nil
    return in_book or #vayanaWindows()>0 or pin.page~=nil and not pin.unlocks,in_book
end

function Vayana:coverWithPin()
    local cover=pin.cover
    pin.cover=nil
    if not self:pinLocked() then return end
    local covers,in_book=self:pinCovers()
    if not covers then return end
    local run
    if pinAsked() then
        if pin.page.on_cover then pin.page:showKeypad();return end
        -- A plain keypad was open when the Kindle slept: it moves onto the cover.
        if cover then run=pin.run;UIManager:close(pin.page);pin.page=nil end
    end
    self:askPin{run=run,cover=cover,cancel_text=in_book and "Close book" or "Close Vayana",cancel=function()
        for _,widget in ipairs(vayanaWindows())do UIManager:close(widget) end
        self.close_desk,self.live_panel=nil,nil
        if in_book then self.ui:handleEvent(Event:new("Home"))
        elseif self.reader_ready then self:onReadingResumed() end
    end}
end

-- Called on waking, once KOReader has taken its sleep screen away.
function Vayana:lockAfterSleep(now)
    local record=self:pinRecord()
    if not record or not pin.slept_at then return end
    local asleep=now-pin.slept_at
    pin.slept_at=nil
    if PinLock.asksAfter(record,asleep) then pin.unlocked=false end
    self:coverWithPin()
end

function Vayana:choosePin(message)
    self:showPinPage{title="Choose a Vayana PIN",detail="It is separate from the Kindle's own passcode.",message=message,
        submit=function(digits)return PinLock.valid(digits),"Use 4 to 8 digits."end,
        done=function(first)
            self:showPinPage{title="Enter the PIN again",detail="To make sure it is the one you meant.",
                submit=function()return true end,
                done=function(second)
                    if second~=first then self:choosePin("The two PINs were different. Start again.");return end
                    local old=self:pinRecord()
                    local ok,reason=pcall(function()
                        modules()
                        self:savePin(PinLock.create(first,crypto,old and old.ask))
                        self:installSleepCard()
                    end)
                    if not ok then self:message(self:friendlyError(reason));return end
                    pin.unlocked=true
                    self:refreshSettingsValues()
                    self:message("The Vayana PIN is on.\n\nIf you forget it, connect the Kindle to a computer and delete koreader/settings/vayana-pin.json, then restart KOReader.")
                end}
        end}
end

function Vayana:pinSettings()
    if not self:pinRecord() then self:choosePin();return end
    self:settingPicker("Vayana PIN",{"lock","change","off"},nil,function(value)
        return ({lock="Lock Vayana now",change="Change PIN",off="Turn off PIN"})[value]
    end,function(value)
        if value=="lock" then pin.unlocked=false;self:coverWithPin();return end
        self:showPinPage{title="Enter your current PIN",detail=value=="off" and "To turn it off." or "To change it.",
            submit=function(digits)return self:checkPin(digits)end,
            done=function()
                if value=="change" then self:choosePin();return end
                local ok,reason=pcall(self.savePin,self,nil)
                if ok then pin.unlocked=false end
                self:refreshSettingsValues()
                self:message(ok and "The Vayana PIN is off." or self:friendlyError(reason))
            end}
    end,true)
end

local PIN_ASK={sleep="After every sleep",long="After 15 minutes asleep",start="Only when KOReader starts"}
function Vayana:choosePinAsk()
    local record=self:pinRecord()
    if not record then self:pinSettings();return end
    self:settingPicker("Ask for the PIN",PinLock.ASK,record.ask,function(value)return PIN_ASK[value]end,function(value)
        record.ask=value
        local ok,reason=pcall(self.savePin,self,record)
        if not ok then self:message(self:friendlyError(reason)) end
    end,true)
end

-- Word lookup --------------------------------------------------------------------------------------
-- KOReader searches the dictionaries. In any book its result opens on a plain Vayana card, with
-- KOReader's own window one tap away (Full entry). Anything unusual goes straight to that window.

function Vayana:wordCardOn() return self.settings:readSetting("simple_word_lookup",true)~=false end

function Vayana:toggleWordCard()
    self.settings:saveSetting("simple_word_lookup",not self:wordCardOn())
    self.settings:flush()
end

-- Only this book's dictionary module: Wikipedia results share its class and keep KOReader's window.
function Vayana:installWordCard()
    local dictionary=self.ui and self.ui.dictionary
    if not dictionary or dictionary.vayana_word_card or type(dictionary.showDict)~="function" then return end
    local original=dictionary.showDict
    dictionary.vayana_word_card=true
    dictionary.showDict=function(module,word,results,boxes,link,after)
        pcall(Dictionaries.prepare,self)
        -- Lookups from other windows (the vocabulary builder, a definition) have no selection on the page.
        if module.highlight and self:wordCardOn() and type(results)=="table"
            and results[1] and not results.lookup_cancelled then
            local ok,shown=pcall(self.showWordCard,self,module,original,word,results,boxes,link,after)
            if ok and shown then return end
            if not ok then self:logError("Word card: "..tostring(shown)) end
        end
        return original(module,word,results,boxes,link,after)
    end
end

function Vayana:showWordCard(module,original,word,results,boxes,link,after)
    local Redesign=self:redesignModule()
    if not Redesign or not Redesign.wordCard then return false end
    local decode=require("util").htmlEntitiesToUtf8
    local pages={}
    for i,result in ipairs(results)do pages[i]=WordLookup.page(result,decode) end
    local highlight=module.highlight
    -- As KOReader's window does on closing: the selection stays a moment, so the place is easy to find.
    local function done(save)
        if save then highlight:saveHighlight();highlight:clear()
        else
            local id=highlight:getClearId()
            local delay=G_defaults and G_defaults:readSetting("DELAY_CLEAR_HIGHLIGHT_S") or 0.5
            UIManager:scheduleIn(delay,function()highlight:clear(id)end)
        end
        if after then after() end
    end
    local card=Redesign.wordCard{pages=pages,boxes=boxes,
        on_highlight=function()done(true)end,
        on_wikipedia=function()self.ui:handleEvent(Event:new("LookupWikipedia",word,true,boxes,false))end,
        on_full=function()original(module,word,results,boxes,link,after)end,
        close_callback=function()done(false)end}
    if module.dismissLookupInfo then module:dismissLookupInfo() end
    UIManager:show(card)
    -- As KOReader does after a slow search: taps made while waiting must not close the result.
    pcall(function()
        if require("ui/time").now()-module._lookup_start_time>module.quick_dismiss_before_delay then
            require("device").input:inhibitInputUntil(true)
        end
    end)
    return true
end

function Vayana:chooseAutoMinutes()
    self:settingPicker("Upload interval",AUTO_MINUTES,self:autoMinutes(),
        function(m)return m..(m==1 and " minute" or " minutes")end,
        function(m)self:setAutoMinutes(m)end)
end

function Vayana:chooseDailyGoal()
    self:settingPicker("Daily reading goal",Goal.CHOICES,self:dailyGoal(),
        function(m)return m==0 and "Off" or (m.." minutes")end,
        function(m)self:setDailyGoal(m)end)
end

-- The rows of each Settings section: every option of the old Connection dialog, and the main
-- switches of Tools → Vayana. value() is read again whenever the page repaints.
function Vayana:settingsRows(section)
    local function onOff(get) return function() return get() and "On" or "Off" end end
    if section == "connection" then
        local function status()
            return ({ connected = "Connected", locked = "Locked" })[self:connectionStatus()] or "Not set up"
        end
        return {
            { label = "Device name", detail = "Names this Kindle's reading sessions and positions.",
                value = function() return self:deviceName() end, action = function() self:editDeviceName() end },
            { label = "Import Android sync setup", detail = "Unlock the encrypted export from Android Vayana.",
                value = status, action = function() self:chooseSetup(function() self:refreshSettingsValues() end) end },
            { label = "Check companion", detail = "Checks crypto on this Kindle. Uploads wait until it passes.",
                value = function() return self:selfTestPassed() and "Passed" or "Not run" end,
                action = function() self:selfTest() end },
            { label = "Lock connection for this session", detail = "Stops sync until you unlock or restart KOReader.",
                action = function() self:lockConnection() end, enabled = session ~= nil },
            { label = "Vayana PIN", detail = "Asks for a PIN before Vayana opens. Separate from the Kindle's passcode.",
                value = function() return self:pinRecord() and "On" or "Off" end, action = function() self:pinSettings() end },
            { label = "Ask for the PIN", detail = "When Vayana locks itself again.",
                value = function() local r = self:pinRecord(); return r and (PIN_ASK[r.ask] or PIN_ASK.sleep) or "PIN is off" end,
                action = function() self:choosePinAsk() end },
            { label = "Forget saved connection", detail = "Removes the saved password and token. Books are kept.",
                action = function()
                    UIManager:show(ConfirmBox:new{
                        text = "Forget the saved Vayana connection? You will need the sync password again. Downloaded books are kept.",
                        ok_text = "Forget", ok_callback = function() self:forgetConnection(); self:refreshSettingsValues() end })
                end },
        }
    elseif section == "sync" then
        return {
            { label = "Automatic reading sync", detail = "Sends position, reading time and highlights in the background.",
                kind = "toggle", value = onOff(function() return self:autoEnabled() end), action = function() self:toggleAutoSync() end },
            { label = "Upload interval", detail = "How often automatic sync uploads. Tap to change.",
                value = function() return self:autoMinutes() .. " min" end, action = function() self:chooseAutoMinutes() end },
            { label = "Highlight sync", detail = "Highlights, notes and bookmarks, both ways.",
                kind = "toggle", value = onOff(function() return self:highlightsEnabled() end), action = function() self:toggleHighlights() end },
            { label = "Goodreads popular highlights", detail = "Underlines quotes imported on Android.",
                kind = "toggle", value = onOff(function() return self:goodreadsEnabled() end), action = function() self:toggleGoodreads() end },
            { label = "Queue next in series", detail = "Starting a series book adds the next one to Read next.",
                kind = "toggle", value = onOff(function() return self:seriesQueueEnabled() end), action = function() self:toggleSeriesQueue() end },
            { label = "Wi-Fi off after closing a book", detail = "Sends your changes first, then turns Wi-Fi off.",
                kind = "toggle", value = onOff(function() return self:wifiOffEnabled() end), action = function() self:toggleWifiOff() end },
            { label = "Highlights and notes", detail = "Your passages in the Vayana books on this Kindle.",
                action = function() self:highlightsPage() end },
            { label = "Sync status", detail = "Pending positions, reading time and highlight changes.",
                action = function() self:syncStatus() end },
        }
    elseif section == "downloads" then
        local storage = self:storageUsage()
        local function bulk(kind)
            return function()
                if self:bulkKind() ~= kind then return "Start" end
                return background.bulk and "Running · stop" or "Waiting · stop"
            end
        end
        return {
            { label = "Download books I'm reading", detail = "After Sync, fetches your three latest unfinished books.",
                kind = "toggle", value = onOff(function() return self:prefetchEnabled() end), action = function() self:togglePrefetch() end },
            { label = "Download all covers", detail = "Fetches every missing cover in the background.",
                value = bulk("covers"), action = function() self:bulkAction("covers") end },
            { label = "Download all books", detail = "Everything for offline reading. Asks before starting.",
                value = bulk("books"), action = function() self:bulkAction("books") end },
            { label = "Remove finished downloads", detail = "Frees space. Progress and highlights are kept.",
                action = function() self:removeFinishedDownloads() end },
            { label = "Storage", detail = "Vayana's books and cache on this Kindle.", value = function() return storage end },
        }
    elseif section == "reading" then
        local rows={}
        for _,entry in ipairs({
            {"font_face","Font family","Includes fonts in koreader/fonts/vayana/. Restart KOReader after adding files."},
            {"font_size","Font size","Text size for reflowable Vayana books."},
            {"line_spacing","Line spacing","100% is normal spacing."},
            {"side_margin","Left and right margins","Equal margins, in KOReader's size units."},
            {"vertical_margin","Top and bottom margins","Equal margins, above the footer, in KOReader's size units."},
        })do
            local key,title,detail=entry[1],entry[2],entry[3]
            rows[#rows+1]={label=title,detail=detail,value=function()
                local value=ReadingStyle.get(self.settings,key)
                return value=="book" and "Book setting" or (tostring(value)..(key=="line_spacing" and "%" or ""))
            end,action=function()self:chooseReadingStyle(key,title)end}
        end
        rows[#rows+1]={label="Malayalam fonts",detail="Free book fonts to download: Rachana, Meera, Manjari, Noto Serif and Gayathri.",
            value=function()return MalayalamFonts.count()end,
            action=function()modules();MalayalamFonts.open(self,crypto.sha256)end}
        rows[#rows+1]={label="Dictionaries",detail="Add openly licensed dictionaries, or install your own StarDict archive.",
            value=function()return Dictionaries.count(self)end,action=function()Dictionaries.open(self)end}
        rows[#rows+1]={label="Simple word lookup",detail="Short meanings on a Vayana card. Off uses KOReader's own window.",
            kind="toggle",value=onOff(function()return self:wordCardOn()end),action=function()self:toggleWordCard()end}
        rows[#rows+1]={label="Applies to Vayana books",detail="Saved on this Kindle. Applies now and when a book opens. PDF layout stays unchanged. Keep book setting stops overriding that option."}
        return rows
    elseif section == "display" then
        return {
            { label = "Reading light", detail = "Level on opening a book or waking, and daytime hours.",
                value = function() return (self:readingLightLabel():gsub("^Reading light: ", "")) end,
                action = function() self:showTouchMenu(self:readingLightMenu()) end },
            { label = "Status bar", detail = "Vayana and KOReader items in the top and bottom bars.",
                action = function() self:showTouchMenu(self:statusMenu()) end },
            { label = "Customization", detail = "Labels, separators, sleep buffer, quick panel and presets.",
                action = function() self:showTouchMenu(self:customizationMenu()) end },
            { label = "Hold top-right corner opens Vayana", detail = "The Vayana quick panel while reading.",
                kind = "toggle", value = onOff(function() return self:cornerShortcutOn() end),
                action = function() self:toggleCornerShortcut() end, enabled = self:gestureManager() ~= nil },
            { label = "Daily reading goal", detail = "Minutes a day on all your devices, for Desk and the streak. Tap to change.",
                value = function() local m = self:dailyGoal(); return m > 0 and (m .. " min") or "Off" end,
                action = function() self:chooseDailyGoal() end },
            { label = "Book cover while asleep", detail = "The cover of the book you last opened, as the sleep screen.",
                kind = "toggle", value = onOff(function() return self:sleepCoverOn() end),
                action = function() self:toggleSleepCover() end },
            { label = "On the sleep screen", detail = "A card over the cover: progress and today's reading, streak or a highlight from that book.",
                value = function() return self:sleepCoverOn() and SLEEP_DETAILS[self:sleepDetails()] or "Cover is off" end,
                action = function() self:chooseSleepDetails() end },
            { label = "Reading statistics", detail = "A calendar of your reading, your longest streak and finished books.",
                action = function() self:statsPage() end },
            { label = "Reading time on Desk", detail = "Today, this week and the average: this Kindle, or all your synced devices.",
                value = function() return self:deskTimeScope() == "all" and "All devices" or "This Kindle" end,
                action = function()
                    self:settingPicker("Reading time on Desk", { "kindle", "all" }, self:deskTimeScope(),
                        function(v) return v == "all" and "All devices" or "This Kindle only" end,
                        function(v) self:setDeskTimeScope(v) end)
                end },
            { label = "Battery usage", detail = "Battery left, drain while reading and asleep, the last 7 days.",
                value = function()
                    local now = self:batteryNow()
                    return now and (now.p .. "%" .. (now.c and " · charging" or "")) or "Unknown"
                end, action = function() self:batteryPage() end },
            { label = "Record battery use", detail = "Samples the level on this Kindle for Battery usage.",
                kind = "toggle", value = function() return self:batteryEnabled() and "On" or "Off" end,
                action = function()
                    self.settings:saveSetting("battery_analytics", not self:batteryEnabled())
                    self.settings:flush()
                end },
            { label = "Classic Desk and Library layout", detail = "The 0.9 pages. Applies when you next open Desk or Library.",
                kind = "toggle", value = onOff(function() return self:classicLayout() end), action = function() self:toggleClassicLayout() end },
        }
    end
    return {
        { label = "About Vayana for Kindle", detail = "Status, source code, guide and support.", action = function() self:about() end },
        { label = "Version", value = function() return VERSION end },
        { label = "All Vayana settings", detail = "Every item of Tools → Vayana in KOReader's menu.",
            action = function() self:showSettingsMenu() end },
    }
end

-- Full-screen Settings, opened from the tab bar (or Connection and checks). Closing it returns to
-- the page it was opened from: Desk, Library or the book.
function Vayana:settingsPage(section, page)
    local Redesign
    if section=="reading" or not self:classicLayout() then
        Redesign = self:redesignModule()
    end
    if not Redesign then return self:connectionMenu(true) end
    if self.vayana_page ~= "settings" then self.settings_return = self.vayana_page end
    if self.close_desk then self.close_desk() end
    if self.close_library then self.close_library() end
    if self.close_settings then self.close_settings() end
    if self.close_details then self.close_details() end
    self.vayana_page = "settings"
    self:keepWifi()
    self:onReadingPaused()
    section = section or self.settings_section or "connection"
    self.settings_section = section
    local panel
    local function close() if panel then UIManager:close(panel); panel = nil end end
    local function goBack()
        local back = self.settings_return
        self.settings_return, self.vayana_page = nil, nil
        if back == "desk" then self:showDesk() elseif back == "library" then self:browse() else self:onReadingResumed() end
    end
    local function leave(run) return function() close(); self.settings_return, self.vayana_page = nil, nil; run() end end
    local sections = {}
    for _, entry in ipairs(SETTINGS_SECTIONS) do
        local id = entry[1]
        sections[#sections + 1] = { id = id, label = entry[2], selected = id == section,
            callback = function() close(); self:settingsPage(id, 1) end,
            rows = id == section and self:settingsRows(id) or {} }
    end
    local sync_label = self:librarySyncLabel()
    local model = {
        subtitle = self:deviceName() .. " · " .. (({ connected = "Connected", locked = "Locked" })[self:connectionStatus()] or "Not set up"),
        sections = sections, page = page,
        on_page = function(n) close(); self:settingsPage(section, n) end,
        on_close = function() close(); goBack() end,
        close_callback = function() panel = nil; goBack() end,
        tabs = {
            { id = "desk", label = "Desk", icon = "desk", callback = leave(function() self:showDesk() end) },
            { id = "library", label = "Library", icon = "library", callback = leave(function() self:browse() end) },
            { id = "sync", label = sync_label, icon = "sync", busy = sync_label ~= "Sync", callback = function() self:syncLibrary() end },
            { id = "settings", label = "Settings", icon = "settings", current = true },
        },
    }
    local page_ref
    model.on_closed = function()
        if self.live_panel == page_ref then self.live_panel = nil end
        if self.close_settings == page_ref.close_handle then self.close_settings = nil end
    end
    local ok, built = pcall(Redesign.settings, model)
    if not ok then
        self:logError("Settings page failed: " .. tostring(built))
        self.vayana_page = self.settings_return
        return self:connectionMenu(true)
    end
    panel, page_ref = built, built
    built.close_handle = function() close() end
    self.close_settings = built.close_handle
    self.live_panel = built
    UIManager:show(built)
end

function Vayana:connectionMenu(classic)
    if not classic and not self:classicLayout() and directory and lfs.attributes(directory .. "/redesign.lua", "mode") == "file" then
        return self:settingsPage("connection", 1)
    end
    self:onReadingPaused()
    local ButtonDialog = require("ui/widget/buttondialog")
    local panel
    local return_page=self.vayana_page
    local function returnToPage()
        if return_page=="desk" then self:showDesk()
        elseif return_page=="library" then self:browse()
        else self:onReadingResumed()end
    end
    local function action(run) return function() UIManager:close(panel);self:onReadingResumed();run() end end
    panel=ButtonDialog:new{vayana_window=true,title="Vayana connection\n" .. self:deviceName(),tap_close_callback=returnToPage,buttons={
        {{text="Close",id="close",callback=function()UIManager:close(panel);returnToPage()end}},
        {{text=self:autoEnabled() and "Automatic reading sync: ON" or "Automatic reading sync: OFF",callback=action(function()self:toggleAutoSync()end)}},
        {{text="Upload interval: "..self:autoMinutes().." min",callback=action(function()self:chooseAutoMinutes()end)}},
        {{text=self:highlightsEnabled() and "Highlight sync: ON" or "Highlight sync: OFF",callback=action(function()self:toggleHighlights()end)}},
        {{text=self:goodreadsEnabled() and "Goodreads popular highlights: ON" or "Goodreads popular highlights: OFF",
            callback=action(function()self:toggleGoodreads()end)}},
        {{text=self:prefetchEnabled() and "Download books I'm reading: ON" or "Download books I'm reading: OFF",
            callback=action(function()self:togglePrefetch()end)}},
        {{text=self:bulkButton("covers"),callback=action(function()self:bulkAction("covers")end)}},
        {{text=self:bulkButton("books"),callback=action(function()self:bulkAction("books")end)}},
        {{text="Remove finished downloads",callback=action(function()self:removeFinishedDownloads()end)}},
        {{text="Sync status / pending positions",callback=action(function()self:syncStatus()end)}},
        {{text="Device name",callback=action(function()self:editDeviceName()end)}},
        {{text="Import Android sync setup",callback=action(function()self:chooseSetup(function()self:browse()end)end)}},
        {{text="Check companion",callback=action(function()self:selfTest()end)}},
        {{text="Lock connection for this session",callback=action(function()self:lockConnection()end)}},
        {{text="Forget saved connection",callback=action(function()self:forgetConnection()end)}},
        {{text="About Vayana for Kindle",callback=action(function()self:about()end)}},
        {{text="Back to library",callback=action(function()self:browse()end)}},
    }}
    UIManager:show(panel)
end

-- "connected", "locked" (saved but not unlocked) or "none": cheap, for values read on every repaint.
function Vayana:connectionStatus()
    if session then return "connected" end
    return (self.connection_path and lfs.attributes(self.connection_path,"mode")=="file") and "locked" or "none"
end
function Vayana:aboutInfo()
    local koreader, cfi = "unknown", false
    pcall(function() koreader = require("version"):getShortVersion() end)
    pcall(function() cfi = type(require("document/credocument").getPageEPubCFI) == "function" end)
    local connection = session and "connected"
        or (lfs.attributes(self.connection_path, "mode") == "file" and "locked") or "none"
    return { version = VERSION, koreader = koreader, cfi = cfi, checked = self:selfTestPassed(),
        connection = connection, device = self:deviceName(), interval = self:autoMinutes(),
        auto = self:autoEnabled(), prefetch = self:prefetchEnabled() }
end

-- The redesigned About page. It opens over whatever is on screen (a Vayana page or the book) and
-- closing it shows that again.
function Vayana:aboutPage()
    local Redesign=self:redesignModule()
    if not Redesign or not Redesign.about or self:classicLayout() then return false end
    if self.close_about then self.close_about() end
    local info=self:aboutInfo()
    local model_info=About.model(info)
    local below_panel,below_page=self.live_panel,self.vayana_page
    local panel,page_ref
    local function close() if panel then UIManager:close(panel);panel=nil end end
    local function qr(title,url)
        return function()
            local QRMessage=require("ui/widget/qrmessage")
            UIManager:show(QRMessage:new{text=url})
        end
    end
    -- Leaving for another Vayana page: close About first, then the page that opens closes the rest.
    local function leave(run) return function() close();run() end end
    local sync_label=self:librarySyncLabel()
    local model={
        version=info.version,
        tagline="for Kindle · From the Labs of RJ",
        description="Your Vayana library on Kindle, with reading position and time kept in step with the Android app.",
        status=About.status(info),rows=model_info.rows,details=self.about_details==true,
        on_details=function()
            self.about_details=not self.about_details
            close();self:aboutPage()
        end,
        qr_url=About.WEBSITE,qr_text=About.WEBSITE_TEXT,
        links={{id="about-source",label="Source code",callback=qr("Source code",About.SOURCE)},
            {id="about-guide",label="Kindle guide",callback=qr("Kindle guide",About.GUIDE)},
            {id="about-support",label="Support",callback=qr("Support development",About.SUPPORT)}},
        license="GNU GPL v3 or later · Vibe coded · Made in India",
        on_close=function() close() end,
        tabs={
            {id="desk",label="Desk",icon="desk",callback=leave(function()self:showDesk()end)},
            {id="library",label="Library",icon="library",callback=leave(function()self:browse()end)},
            {id="sync",label=sync_label,icon="sync",busy=sync_label~="Sync",callback=function()self:syncLibrary()end},
            {id="settings",label="Settings",icon="settings",current=true,callback=function()
                -- Back to Settings: the page below, or a new one over the book.
                close()
                if below_page~="settings" then self:settingsPage("about",1) end
            end},
        },
    }
    model.on_closed=function()
        if self.close_about==close then self.close_about=nil end
        if self.live_panel==page_ref then
            self.live_panel=below_panel
            self.vayana_page=below_page
            -- Closed over the book: reading starts again.
            if not below_panel then self:onReadingResumed() end
        end
    end
    local ok,page=pcall(Redesign.about,model)
    if not ok or not page then
        self:logError("About page failed: "..tostring(page))
        return false
    end
    self:onReadingPaused()
    panel,page_ref=page,page
    self.close_about=close
    self.live_panel=page
    self.vayana_page="about"
    UIManager:show(page)
    return true
end

function Vayana:about()
    if self:aboutPage() then return end
    self:onReadingPaused()
    local ButtonDialog = require("ui/widget/buttondialog")
    local panel
    local function close() if panel then UIManager:close(panel); panel = nil end end
    local function qr(title, url)
        return { text = title, callback = function()
            close()
            local QRMessage = require("ui/widget/qrmessage")
            UIManager:show(QRMessage:new{ text = url, dismiss_callback = function() self:about() end })
        end }
    end
    local info = self:aboutInfo()
    local buttons = {
        { qr("Source code", About.SOURCE), qr("Kindle guide", About.GUIDE) },
        { qr("Support development", About.SUPPORT), { text = "Close", callback = function() close(); self:onReadingResumed() end } },
    }
    -- Laid-out panel with the Vayana mark; if KOReader cannot build it, fall back to plain text.
    local ok = pcall(function()
        panel = ButtonDialog:new{ vayana_window = true, tap_close_callback = function() self:onReadingResumed() end, buttons = buttons }
        local AboutView = dofile(directory .. "/aboutview.lua")
        panel:addWidget(AboutView.build(About.model(info), panel:getAddedWidgetAvailableWidth(), directory .. "/vayana-icon.svg"))
    end)
    if not ok then
        panel = ButtonDialog:new{ vayana_window = true, title = About.text(info), title_align = "left",
            tap_close_callback = function() self:onReadingResumed() end, buttons = buttons }
    end
    UIManager:show(panel)
end

function Vayana:restoreConnection()
    local ok,config=pcall(Connection.load,self.connection_path,Protocol)
    if not ok or not config then return false end
    session=config
    self.settings:saveSetting("repository_key",AutoSync.repository(config))
    return true
end

function Vayana:rememberConnection(config,path)
    self:stopAutomaticWorker()
    session=config
    self.settings:saveSetting("repository_key",AutoSync.repository(config))
    self.settings:saveSetting("setup_path",path)
    self.settings:flush()
    local saved=pcall(Connection.save,self.connection_path,config,Protocol)
    self:scheduleAutoSync(false)
    if not saved then self:message("Connected for this session, but the connection could not be saved. Check Kindle storage.")end
    return saved
end

function Vayana:forgetConnection()
    session=nil
    self:stopAutomaticWorker()
    self:stopBackground()
    local removed=pcall(Connection.forget,self.connection_path)
    self:message(removed and "Saved connection forgotten. Enter your password next time you sync. Downloaded books are kept."
        or "Connection locked, but its saved file could not be removed. Check Kindle storage and try Forget saved connection again.")
end

function Vayana:lockConnection()
    session=nil
    self:stopAutomaticWorker()
    self:stopBackground()
    self:message("Connection locked for this session. Restart KOReader to use the saved connection, or unlock it now.")
end

function Vayana:deviceName()
    local ok,name=pcall(Protocol.deviceName,self.settings:readSetting("device_name"))
    return ok and name or Protocol.deviceName(nil)
end

function Vayana:editDeviceName()
    local dialog
    dialog=InputDialog:new{
        title="Device name",input=self:deviceName(),
        description="Name this Kindle for sync, for example Paperwhite. Use a different name for each device.",
        buttons={{{text="Cancel",id="close",callback=function()UIManager:close(dialog)end},
            {text="Save",callback=function()
                local ok,name=pcall(Protocol.deviceName,dialog:getInputText())
                if not ok then self:message(tostring(name));return end
                self.settings:saveSetting("device_name",name)
                self.settings:flush()
                UIManager:close(dialog)
                self:message("Sync device name saved: "..name)
                self:refreshSettingsValues()
            end}}},
    }
    UIManager:show(dialog)
    dialog:onShowKeyboard()
end

function Vayana:bookPath(book)
    return self.book_dir .. "/" .. book.fileAsset.sha256 .. (book.format == "PDF" and ".pdf" or ".epub")
end

function Vayana:isDownloaded(path)
    return lfs.attributes(path,"mode") == "file"
end

-- A book whose checksum matched is not hashed again while its size and modification time stay the same:
-- hashing reads the whole file, seconds of flash reads for a large PDF on every open and sync.
function Vayana:hashVerified(path, sha256)
    local binding = self.bindings[path]
    local verified = binding and binding.verified
    local stamp = fileStamp(path)
    return type(verified) == "table" and stamp ~= nil and verified.sha256 == sha256
        and verified.size == stamp.size and verified.modified == stamp.modified
end

function Vayana:rememberVerified(path, sha256, stamp)
    local binding = self.bindings[path]
    if not binding or type(stamp) ~= "table" or binding.sha256 ~= sha256 then return end
    binding.verified = { sha256 = sha256, size = stamp.size, modified = stamp.modified }
    self:saveSoon()
end

function Vayana:storageUsage()
    return Library.storageText(Library.storageBytes(lfs, {self.book_dir, self.cache_dir}))
end

function Vayana:coverPath(book)
    local path=Covers.path(self.cover_dir,book,Protocol)
    if path and lfs.attributes(path,"mode")=="file" then return path end
end

-- The sharper copy from a book's page, when one is already on the Kindle (Desk's large cover).
function Vayana:largeCoverPath(book)
    local path=Covers.largePath(self.cover_dir,book,Protocol)
    if path and lfs.attributes(path,"mode")=="file" then return path end
end

-- Desk's 7-day chart: "bars" or "line", switched from the chart and remembered.
function Vayana:deskChartStyle()
    local style=self.settings and self.settings:readSetting("desk_chart_style")
    return style=="line" and "line" or "bars"
end
function Vayana:setDeskChartStyle(style)
    self.settings:saveSetting("desk_chart_style",style=="line" and "line" or "bars")
    self.settings:flush()
end

-- Whose minutes Desk's totals count: "kindle" (this Kindle only) or "all" (every synced device).
-- The goal and the streak count every device; the status bars always count this Kindle.
function Vayana:deskTimeScope()
    return self.settings and self.settings:readSetting("desk_time_scope")=="all" and "all" or "kindle"
end
function Vayana:setDeskTimeScope(scope)
    self.settings:saveSetting("desk_time_scope",scope=="all" and "all" or "kindle")
    self.settings:flush()
end

-- The button-table Desk and Library from 0.9.x, kept for screens where the redesign does not suit.
function Vayana:classicLayout()
    return self.settings~=nil and self.settings:readSetting("classic_layout",false)==true
end

function Vayana:toggleClassicLayout()
    self.settings:saveSetting("classic_layout",not self:classicLayout())
    self:save()
end

function Vayana:logError(text)
    local ok,logger=pcall(require,"logger")
    if ok and logger then logger.warn("Vayana:",text)end
end

-- Up to limit books from list[first..] with a missing cover not recently failed; and where it stopped.
function Vayana:missingCovers(list,limit,first)
    local wanted,seen,index={},{},(first or 1)-1
    while #wanted<limit and index<#list do
        index=index+1
        local book=list[index]
        local asset=Covers.reference(book,Protocol)
        if asset and not seen[asset.sha256] and not self:coverPath(book)
            and os.time()-(self.cover_failures[asset.sha256] or 0)>=900 then wanted[#wanted+1]=book;seen[asset.sha256]=true end
    end
    return wanted,index
end

local COVER_FILL_BATCH, COVER_FILL_PAUSE = 10, 2

-- The visible page first (redrawn when its covers arrive). Then, while the library screen stays open
-- (open() is true) and Wi-Fi is on, the rest of the library a batch at a time, in library order,
-- without redrawing: they show when you turn to their page. Closing the screen stops the fill.
function Vayana:loadCovers(books,done,library,open)
    if suspended or not session or not NetworkMgr:isOnline() then return end
    -- Only the latest visible page matters; a running fetch picks it up when it finishes.
    self.cover_request={books=books,done=done,library=library,open=open}
    -- Download all covers fetches the same files: two processes must not write one cover at once.
    if background.bulk and self:bulkKind()=="covers" then return end
    if background.covers then
        -- A page with missing covers does not wait behind a background fill batch: stop the batch
        -- (its covers are retried) and fetch the page.
        if self.cover_filling and not self.cover_preempting and #self:missingCovers(books,1)>0 then
            self.cover_preempting=true
            self:stopBackground("covers",function()
                self.cover_preempting=false
                local latest=self.cover_request
                if latest then self:loadCovers(latest.books,latest.done,latest.library,latest.open)end
            end)
        end
        return
    end
    local wanted=self:missingCovers(books,5)
    local filling,cursor,first=false,nil,nil
    if #wanted==0 then
        if not library or not open or not open() or self:bulkKind()=="covers" then return end
        cursor=self.cover_fill
        if not cursor or cursor.library~=library then cursor={library=library,next=1};self.cover_fill=cursor end
        local stop
        first=cursor.next
        wanted,stop=self:missingCovers(library,COVER_FILL_BATCH,cursor.next)
        cursor.next=stop+1
        if #wanted==0 then return end
        filling=true
    end
    local request=self.cover_request
    local commit=self.state and self.state.commit
    self.cover_filling=filling
    local started=self:background("covers",function()
        modules();mkdir(self.cache_dir);mkdir(self.cover_dir)
        local client=self:client()
        commit=commit or client:snapshot().commit
        local result={loaded=0,failed={}}
        for _,book in ipairs(wanted)do
            if Covers.fetch(book,commit,self.cover_dir,client,crypto,Protocol) then result.loaded=result.loaded+1
            else result.failed[#result.failed+1]=book.coverAsset.sha256 end
        end
        return result
    end,function(result)
        self.cover_filling=false
        local latest=self.cover_request
        if type(result)~="table" then
            for _,book in ipairs(wanted)do self.cover_failures[book.coverAsset.sha256]=os.time()end
            if latest and latest~=request then self:loadCovers(latest.books,latest.done,latest.library,latest.open)end
            return
        end
        for _,sha in ipairs(result.failed or {})do self.cover_failures[sha]=os.time()end
        if not filling and (result.loaded or 0)>0 and done then done()end
        if latest and latest~=request then self:loadCovers(latest.books,latest.done,latest.library,latest.open)
        elseif latest and latest.open and latest.library then
            -- Same screen: a short pause between batches, then the next one if it is still open.
            UIManager:scheduleIn(COVER_FILL_PAUSE,function()
                if self.cover_request==latest and latest.open() then
                    self:loadCovers(latest.books,latest.done,latest.library,latest.open)
                end
            end)
        end
    end,300,function()
        -- Stopped (sleep, a page that needs its covers, lock): remove partial files, retry the batch.
        self.cover_filling=false
        if cursor and first and cursor.next>first then cursor.next=first end
        for _,book in ipairs(wanted)do
            local target=Covers.path(self.cover_dir,book,Protocol)
            if target then os.remove(target..".encrypted.part");os.remove(target..".plain.part");os.remove(target..".tmp")end
        end
    end)
    if not started then self.cover_filling=false end
end

-- One sharper cover for the book details page, in the background. done() runs only once it is saved.
function Vayana:loadLargeCover(book,done)
    if suspended or not session or not NetworkMgr:isOnline() or background.cover_large then return false end
    local asset=Covers.reference(book,Protocol)
    if not asset then return false end
    local key=asset.sha256..":large"
    if os.time()-(self.cover_failures[key] or 0)<900 then return false end
    local commit=self.state and self.state.commit
    local target=Covers.largePath(self.cover_dir,book,Protocol)
    return self:background("cover_large",function()
        modules();mkdir(self.cache_dir);mkdir(self.cover_dir)
        local client=self:client()
        commit=commit or client:snapshot().commit
        return {ok=Covers.fetch(book,commit,self.cover_dir,client,crypto,Protocol,true)}
    end,function(result)
        if type(result)~="table" or not result.ok then self.cover_failures[key]=os.time();return end
        self:pruneLargeCovers()
        if done then done()end
    end,120,function()
        os.remove(target..".encrypted.part");os.remove(target..".plain.part");os.remove(target..".tmp")
    end)
end

-- Keep only the newest large covers: they are for pages opened recently, not the whole library.
function Vayana:pruneLargeCovers()
    pcall(function()
        local entries={}
        for name in lfs.dir(self.cover_dir)do
            if name:match("%.large%.png$") then
                entries[#entries+1]={name=name,modified=lfs.attributes(self.cover_dir.."/"..name,"modification") or 0}
            end
        end
        for _,name in ipairs(Covers.staleLarge(entries))do os.remove(self.cover_dir.."/"..name)end
    end)
end

-- Run task in a KOReader subprocess without blocking reading. Results must stay small: the parent
-- reads the pipe only after the child exits. done(result, ok, reason) runs on the UI loop.
-- stopped() runs after the process exits when stopBackground() ends it (sleep, lock, cancel, timeout).
function Vayana:background(name,task,done,timeout,stopped,progress)
    if background[name] then return false end
    local ffiutil=require("ffi/util")
    local spawned,pid,fd=pcall(ffiutil.runInSubProcess,function(_,output_fd)
        local ok,result=pcall(task)
        local envelope=ok and {ok=true,result=result} or {ok=false,reason=tostring(result)}
        local encoded,text=pcall(json.encode,envelope)
        ffiutil.writeToFD(output_fd,encoded and text or json.encode({ok=false,reason="Invalid background result"}),true)
    end,true)
    if not spawned or not pid then return false end
    local worker={pid=pid,fd=fd,started=os.time(),stopped=stopped}
    background[name]=worker
    worker.poll=function()
        if worker.cancelled then return end
        if os.time()-worker.started>(timeout or 600) then
            self:stopBackground(name)
            done(nil,false,"The operation timed out. Please retry.")
            self:maybeTurnOffWifi()
            return
        end
        if not ffiutil.isSubProcessDone(pid) then
            if progress then pcall(progress) end
            UIManager:scheduleIn(1,worker.poll);return
        end
        local output=ffiutil.readAllFromFD(fd);worker.fd=nil
        if background[name]==worker then background[name]=nil end
        local parsed,envelope=pcall(json.decode,output or "")
        if not parsed or type(envelope)~="table" then done(nil,false,"The operation did not return a valid result. Please retry.")
        else done(envelope.result,envelope.ok==true,envelope.reason) end
        -- A download that outlasted the closing upload: Wi-Fi can go off now if that was asked for.
        self:maybeTurnOffWifi()
    end
    UIManager:scheduleIn(1,worker.poll)
    return true
end

-- Stop one named subprocess, or all of them. after() runs once the process has exited.
function Vayana:stopBackground(name,after)
    local ffiutil=require("ffi/util")
    for key,worker in pairs(background)do
        if not name or key==name then
            worker.cancelled=true
            background[key]=nil
            UIManager:unschedule(worker.poll)
            ffiutil.terminateSubProcess(worker.pid)
            local collect
            collect=function()
                if ffiutil.isSubProcessDone(worker.pid) then
                    if worker.fd then ffiutil.readAllFromFD(worker.fd);worker.fd=nil end
                    if worker.stopped then pcall(worker.stopped) end
                    if after then pcall(after) end
                else UIManager:scheduleIn(1,collect) end
            end
            UIManager:scheduleIn(1,collect)
        end
    end
end

-- A book's page, as in the Android app: details and description, with Read / Resume on the card.
local BookPage
function Vayana:bookDetails(book)
    self:onReadingPaused()
    local path=self:bookPath(book)
    local downloaded=self:isDownloaded(path)
    local next_book=Library.nextInSeries(self:cachedLibrary() or {},book)
    local large=self.cover_dir and Covers.largePath(self.cover_dir,book,Protocol)
    local has_large=large~=nil and lfs.attributes(large,"mode")=="file"
    local info={downloaded=downloaded,next=next_book,time_left=self:bookTimeLeftText(book),
        cover=has_large and large or (self.coverPath and self:coverPath(book))}
    book=self:withMyRating(book)
    local actions
    actions={
        rate=function()self:onReadingResumed();self:rateBook(book)end,
        queue=not Library.finished(book) and function()
            local queued=not self:isQueued(book)
            local changed=self:setReadNext(book,queued)
            self:bookDetails(book)
            if changed then
                UIManager:show(InfoMessage:new{text=queued and "Added to Read next." or "Removed from Read next.",timeout=2})
            end
        end or nil,
        primary=function(close_page)self:openBook(book,path,close_page)end,
        remove=downloaded and function()self:onReadingResumed();self:removeDownload(book,path)end or nil,
        back=function()self:onReadingResumed();self:browse()end,
        next=next_book and function()self:onReadingResumed();self:bookDetails(next_book)end or nil,
        failed=function()self:bookDetailsDialog(book,info,actions)end,
    }
    BookPage=BookPage or dofile(directory.."/bookpage.lua")
    local page=self:bookDetailsPage(book,info,actions,path,next_book)
    if not page then
        local ok
        ok,page=pcall(BookPage.show,book,info,actions)
        if not ok then self:bookDetailsDialog(book,info,actions);return end
    end
    -- Covers are cached small for the library grid; fetch a sharper one for this page, then redraw it.
    if large and not has_large then
        self:loadLargeCover(book,function()
            if page and not page.closed and not page.opening then page:close();self:bookDetails(book)end
        end)
    end
end

-- Your rating -----------------------------------------------------------------------------------
-- Set on a book's page and queued until the background sync sends it in the progress slice, where Android
-- applies it when newer than the phone's own. Until then the queued rating is the one shown here.

-- Read next changes made on this Kindle, keyed by syncId, until the cloud has them.
-- Entry: {syncId, fileHash, queued, at, pinned, repository, auto}.
function Vayana:readNextQueue()
    local queue=self.settings and self.settings:readSetting("read_next_queue")
    if type(queue)~="table" then queue={};if self.settings then self.settings:saveSetting("read_next_queue",queue)end end
    return queue
end

-- Shows this Kindle's unsent Read next changes in the cached library, so Desk and Library agree
-- with the book page before the next upload.
function Vayana:applyReadNext(books)
    if type(books)~="table" then return books end
    local queue=self:readNextQueue()
    if next(queue)==nil then return books end
    for _,book in ipairs(books)do
        local entry=type(book)=="table" and book.syncId and queue[book.syncId]
        if type(entry)=="table" and (tonumber(entry.at) or 0)>(tonumber(book.readNextUpdatedAt) or tonumber(book.readNextAddedAt) or 0) then
            if entry.queued then
                if (tonumber(book.readNextAddedAt) or 0)<=0 then book.readNextAddedAt=entry.at end
            else
                book.readNextAddedAt=nil
            end
            book.readNextUpdatedAt,book.readNextPinned=entry.at,entry.queued and entry.pinned==true or false
        end
    end
    return books
end

-- A fresh library from the cloud: sent changes it already has (or that a newer change replaced)
-- no longer need keeping on the Kindle.
function Vayana:settleReadNext(books)
    local queue=self:readNextQueue()
    if next(queue)==nil or type(books)~="table" then return end
    local changed=false
    for _,book in ipairs(books)do
        local entry=type(book)=="table" and book.syncId and queue[book.syncId]
        if type(entry)=="table" and entry.sent
            and (tonumber(book.readNextUpdatedAt) or tonumber(book.readNextAddedAt) or 0)>=(tonumber(entry.at) or 0) then
            queue[book.syncId]=nil;changed=true
        end
    end
    if changed then self.settings:saveSetting("read_next_queue",queue) end
end

function Vayana:isQueued(book)
    return type(book)=="table" and (tonumber(book.readNextAddedAt) or 0)>0
end

-- Adds a book to Read next, or takes it off. auto: queued by the series rule, not by hand.
function Vayana:setReadNext(book,queued,auto)
    if type(book)~="table" or type(book.syncId)~="string" or type(book.fileHash)~="string" then return false end
    local repository=self.settings:readSetting("repository_key")
    if type(repository)~="string" or repository=="" then
        if not auto then self:message("Connect to Vayana sync to queue books.") end
        return false
    end
    local queue=self:readNextQueue()
    local previous=queue[book.syncId]
    local at=math.max(os.time()*1000,(previous and tonumber(previous.at) or 0)+1,
        (tonumber(book.readNextUpdatedAt) or tonumber(book.readNextAddedAt) or 0)+1)
    queue[book.syncId]={syncId=book.syncId,fileHash=book.fileHash,queued=queued==true,at=at,repository=repository,
        auto=auto==true or nil}
    self.settings:saveSetting("read_next_queue",queue)
    self:applyReadNext(self:cachedLibrary() or {})
    -- The book object on screen may be a copy from the book page.
    self:applyReadNext({book})
    self:save()
    if self:autoEnabled() then self:scheduleAutoSync(true) end
    return true
end

function Vayana:seriesQueueEnabled()
    return self.settings==nil or self.settings:readSetting("queue_next_in_series",true)~=false
end
function Vayana:toggleSeriesQueue()
    local enabled=not self:seriesQueueEnabled()
    self.settings:saveSetting("queue_next_in_series",enabled)
    self.settings:flush()
    self:message(enabled and "When you start a book in a series, Vayana adds the next book in the series to Read next."
        or "Vayana no longer queues the next book in a series.")
end

-- Starting a book in a series queues the next one, unless it is finished, already queued, or was
-- ever taken off Read next (here or on Android): a removal is never undone automatically.
function Vayana:queueNextInSeries(book)
    if not self:seriesQueueEnabled() or type(book)~="table" then return nil end
    local books=self:cachedLibrary() or {}
    local next_book=Library.nextInSeries(books,book)
    if not next_book or Library.finished(next_book) or self:isQueued(next_book) then return nil end
    if (tonumber(next_book.readNextUpdatedAt) or 0)>0 then return nil end
    local entry=self:readNextQueue()[next_book.syncId]
    if type(entry)=="table" and not entry.queued then return nil end
    if self:setReadNext(next_book,true,true) then return next_book end
end

-- Queued changes for a repository, at most 50 per upload.
function Vayana:pendingReadNext(repository)
    local pending={}
    for _,entry in pairs(self:readNextQueue())do
        if type(entry)=="table" and entry.repository==repository and not entry.sent and #pending<50 then pending[#pending+1]=entry end
    end
    return pending
end

-- Sent changes stay, marked sent, until a library sync brings them back from the cloud: until then
-- the saved library still has the old Read next state (after a restart, or in the other KOReader
-- screen), and the change would seem lost.
function Vayana:ackReadNext(sent)
    local queue=self:readNextQueue()
    for _,change in ipairs(sent or {})do
        local queued=type(change)=="table" and queue[change.syncId]
        if queued and tonumber(queued.at)==tonumber(change.at) then queued.sent=true end
    end
    self.settings:saveSetting("read_next_queue",queue)
end

function Vayana:ratingQueue()
    local queue=self.settings:readSetting("rating_queue")
    if type(queue)~="table" then queue={};self.settings:saveSetting("rating_queue",queue) end
    return queue
end

function Vayana:withMyRating(book)
    local queued=book.syncId and self:ratingQueue()[book.syncId]
    if type(queued)~="table" or (tonumber(queued.at) or 0)<=(tonumber(book.ratingUpdatedAt) or 0) then return book end
    local copy={}
    for key,value in pairs(book)do copy[key]=value end
    copy.rating,copy.ratingUpdatedAt=queued.rating,queued.at
    return copy
end

function Vayana:rateBook(book)
    local ButtonDialog=require("ui/widget/buttondialog")
    local current=tonumber(book.rating) or 0
    local panel
    local function choose(value)return function()
        UIManager:close(panel)
        if value~=current then self:setRating(book,value) end
        self:bookDetails(book)
    end end
    local buttons={}
    for value=5,1,-1 do
        buttons[#buttons+1]={{text=string.rep("★",value)..string.rep("☆",5-value)..(value==current and "  ✓" or ""),callback=choose(value)}}
    end
    buttons[#buttons+1]={{text="Clear rating",enabled=current>0,callback=choose(0)},
        {text="Cancel",callback=function()UIManager:close(panel);self:bookDetails(book)end}}
    panel=ButtonDialog:new{vayana_window=true,title="Your rating for "..book.title,title_align="center",buttons=buttons}
    UIManager:show(panel)
end

function Vayana:setRating(book,value)
    if type(book.syncId)~="string" or type(book.fileHash)~="string" then return end
    local repository=self.settings:readSetting("repository_key")
    if type(repository)~="string" or repository=="" then self:message("Connect to Vayana sync to rate books.");return end
    local queue=self:ratingQueue()
    local previous=queue[book.syncId]
    local at=math.max(os.time()*1000,(previous and tonumber(previous.at) or 0)+1,(tonumber(book.ratingUpdatedAt) or 0)+1)
    queue[book.syncId]={syncId=book.syncId,fileHash=book.fileHash,rating=value,at=at,repository=repository}
    self.settings:saveSetting("rating_queue",queue)
    self:save()
    if self:autoEnabled() then self:scheduleAutoSync(true) end
end

-- Queued ratings for a repository, at most 50 per upload.
function Vayana:pendingRatings(repository)
    local pending={}
    for _,entry in pairs(self:ratingQueue())do
        if type(entry)=="table" and entry.repository==repository and #pending<50 then pending[#pending+1]=entry end
    end
    return pending
end

-- Forgets the ratings the cloud now has, unless the book was rated again since.
function Vayana:ackRatings(sent)
    local queue=self:ratingQueue()
    for _,rating in ipairs(sent or {})do
        local queued=type(rating)=="table" and queue[rating.syncId]
        if queued and tonumber(queued.at)==tonumber(rating.at) then queue[rating.syncId]=nil end
    end
    self.settings:saveSetting("rating_queue",queue)
end

-- The redesigned Book details page. Back returns to where it was opened from (Desk or Library);
-- close returns to the book being read. Returns nil when the classic page should be used instead.
function Vayana:bookDetailsPage(book,info,actions,path,next_book)
    if self:classicLayout() or not directory then return nil end
    local Redesign=self:redesignModule()
    if not Redesign then return nil end
    local from=self.vayana_page=="desk" and "desk" or (self.vayana_page=="settings" and "library" or (self.vayana_page or "library"))
    if self.details_from and self.vayana_page=="details" then from=self.details_from end
    self.details_from=from
    if self.close_details then self.close_details() end
    if self.close_desk then self.close_desk() end
    if self.close_library then self.close_library() end
    if self.close_settings then self.close_settings() end
    self.vayana_page="details"
    local panel,page_ref
    -- Marked closed however it closes, so a sharper cover arriving later does not reopen it.
    local function close() if page_ref then page_ref.closed=true end; if panel then UIManager:close(panel);panel=nil end end
    local function leave(run) return function() close(); self.details_from=nil; self.vayana_page=nil; run() end end
    local function goBack()
        self.details_from,self.vayana_page=nil,nil
        if from=="desk" then self:showDesk() else self:browse() end
    end
    local view=BookPage.view(book,{downloaded=info.downloaded,next=next_book,cover=info.cover,from=from,time_left=info.time_left,
        next_cover=next_book and self.coverPath and self:coverPath(next_book)})
    local model=view
    model.on_back=function() close(); goBack() end
    model.on_close=function() close(); self.details_from,self.vayana_page=nil,nil; self:onReadingResumed() end
    model.close_callback=function() panel=nil; goBack() end
    model.on_open=function()
        -- Not on the Kindle yet: download here, with progress on the page, then open it.
        if not info.downloaded and type(book.fileAsset)=="table" then self:downloadInBackground(book,path,true);return end
        if panel then panel.opening=true end
        actions.primary(function() close() end)
    end
    -- These open their dialog over this page, which stays until the next page replaces it: closing
    -- first would show KOReader's own screen behind the dialog.
    model.on_queue=actions.queue
    model.on_next=actions.next
    model.on_rate=actions.rate
    model.on_remove=actions.remove
    if not info.downloaded and type(book.fileAsset)=="table" then
        -- Downloads in the background: the page stays, and this button shows the progress.
        model.on_download=function() self:downloadInBackground(book,path,false) end
        local running=self.details_download
        if running and running.syncId==book.syncId then model.download_text=running.text end
    end
    model.on_about=function()
        local TextViewer=require("ui/widget/textviewer")
        UIManager:show(TextViewer:new{title=view.title,text=view.description})
    end
    local sync_label=self:librarySyncLabel()
    model.tabs={
        { id = "desk", label = "Desk", icon = "desk", current = from=="desk", callback = from~="desk" and leave(function() self:showDesk() end) or nil },
        { id = "library", label = "Library", icon = "library", current = from~="desk", callback = from=="desk" and leave(function() self:browse() end) or nil },
        { id = "sync", label = sync_label, icon = "sync", busy = sync_label ~= "Sync", callback = function() self:syncLibrary() end },
        { id = "settings", label = "Settings", icon = "settings", callback = leave(function() self.vayana_page=from; self:settingsPage() end) },
    }
    model.on_closed=function()
        page_ref.closed=true
        if self.details_book==book.syncId and self.live_panel==page_ref then self.details_book=nil end
        if self.live_panel==page_ref then self.live_panel=nil end
        if self.close_details==page_ref.close_handle then self.close_details=nil end
    end
    local built_ok,built=pcall(Redesign.bookDetails,model)
    if not built_ok then
        self:logError("Book details page failed: "..tostring(built))
        self.vayana_page,self.details_from=nil,nil
        return nil
    end
    panel,page_ref=built,built
    self.details_book=book.syncId
    built.close_handle=function() close() end
    built.close=function() close() end
    self.close_details=built.close_handle
    self.live_panel=built
    UIManager:show(built)
    return built
end

-- Downloads a book from its details page without leaving it: progress shows on the page's download
-- button, a second tap stops it, and when it is done the page shows the book on this Kindle (or the
-- book opens, for Download and read).
function Vayana:downloadInBackground(book,path,open_after)
    local running=self.details_download
    if background.download then
        if running and running.syncId==book.syncId then self:stopBackground("download") return end
        self:message("Another book is downloading. Wait for it to finish, or stop it from its page.")
        return
    end
    path=path or self:bookPath(book)
    local function show(text)
        if self.details_download then self.details_download.text=text end
        if self.live_panel and self.live_panel.setDownloadText and self.details_book==book.syncId then
            pcall(self.live_panel.setDownloadText,self.live_panel,text)
        end
    end
    self:connected(function()
        if background.download then return end
        local encrypted,partial=self:partPaths(book,"")
        local size=tonumber(book.fileAsset.sizeBytes) or 0
        local sha256=book.fileAsset.sha256
        local function cleanup() os.remove(encrypted);os.remove(partial) end
        self.details_download={syncId=book.syncId,text="Downloading… · Tap to stop",open=open_after}
        show(self.details_download.text)
        local last
        local started=self:background("download",function()
            modules()
            mkdir(self.cache_dir);mkdir(self.book_dir)
            local client=self:client()
            local state=client:snapshot()
            local fresh
            for _,entry in ipairs(state.library)do if entry.syncId==book.syncId then fresh=entry;break end end
            assert(fresh and fresh.fileAsset.sha256==sha256 and fresh.format==book.format,
                "This book changed. Refresh the library before downloading it.")
            self:downloadVerified(client,fresh,state.commit,path,"")
            return {ok=true}
        end,function(result,ok,reason)
            local wanted=self.details_download
            self.details_download=nil
            if ok and type(result)=="table" and result.ok then
                self:rememberVerified(path,sha256,fileStamp(path))
                local here=self.live_panel and self.details_book==book.syncId
                if wanted and wanted.open then
                    local page=self.live_panel
                    self:openBook(book,path,function() if page then UIManager:close(page) end end)
                elseif here then
                    UIManager:close(self.live_panel)
                    self:bookDetails(book)
                else
                    UIManager:show(InfoMessage:new{text="Downloaded to this Kindle:\n"..tostring(book.title),timeout=3})
                end
            else
                cleanup()
                show("Download to Kindle")
                self:message(self:friendlyError(reason or "Download failed. Please retry."))
            end
        end,1800,function()
            cleanup()
            self.details_download=nil
            show("Download to Kindle")
        end,function()
            local plain=lfs.attributes(partial,"size")
            local received=lfs.attributes(encrypted,"size")
            local text
            if plain and size>0 then text="Verifying "..math.min(99,math.floor(plain/size*100)).."% · Tap to stop"
            elseif received and size>0 then text="Downloading "..math.min(99,math.floor(received/(size+53)*100)).."% · Tap to stop" end
            if text and text~=last then last=text;show(text) end
        end)
        if not started then
            self.details_download=nil
            show("Download to Kindle")
            self:message("Could not start the download. Please retry.")
        end
    end)
end

-- The same details as a plain dialog: for a KOReader whose widgets differ, or a page that failed to draw.
function Vayana:bookDetailsDialog(book,info,actions)
    BookPage=BookPage or dofile(directory.."/bookpage.lua")
    local ButtonDialog=require("ui/widget/buttondialog")
    local m=BookPage.model(book,info)
    local lines={m.title}
    for _,line in ipairs(BookPage.lines(m))do lines[#lines+1]=line.text end
    local panel
    local function action(run)return function()UIManager:close(panel);run()end end
    local buttons={{{text=m.primary,callback=function()actions.primary(function()UIManager:close(panel)end)end}}}
    if m.next and actions.next then buttons[#buttons+1]={{text=m.next,callback=action(actions.next)}} end
    if actions.rate then buttons[#buttons+1]={{text=m.rating and "Change your rating" or "Rate this book",callback=action(actions.rate)}} end
    if actions.queue then buttons[#buttons+1]={{text=m.queued and "Remove from Read next" or "Add to Read next",callback=action(actions.queue)}} end
    buttons[#buttons+1]={{text="Remove download",enabled=info.downloaded==true,callback=action(actions.remove or function()end)}}
    buttons[#buttons+1]={{text="Back to library",callback=action(actions.back)}}
    panel=ButtonDialog:new{vayana_window=true,tap_close_callback=function()self:onReadingResumed()end,title=table.concat(lines,"\n"),buttons=buttons}
    UIManager:show(panel)
end

function Vayana:isOpen(path)
    local ReaderUI=require("apps/reader/readerui")
    return ReaderUI.instance and ReaderUI.instance.document and ReaderUI.instance.document.file==path
end

-- Removes only the book file. Its binding and KOReader's .sdr metadata stay, so a later download resumes as before.
function Vayana:removeDownload(book,path)
    if self:isOpen(path) then self:message("Close this book before removing its download.");return end
    UIManager:show(ConfirmBox:new{
        text="Remove the downloaded copy of "..book.title.." from this Kindle?\n\nReading progress is kept, and you can download it again.",
        ok_text="Remove",
        ok_callback=function()
            local removed=os.remove(path)
            -- From the redesigned page: stay on the book, now shown in the cloud.
            if self.vayana_page=="details" then self:bookDetails(book) else self:browse() end
            self:message(removed and "Download removed." or "Could not remove the download. Check Kindle storage.")
        end,
        cancel_callback=function()self:bookDetails(book)end,
    })
end

-- Frees storage: removes the downloaded files of finished books, after asking. Like Remove download, only
-- the book file goes: reading progress, highlights and KOReader's metadata stay, so a book can come back.
function Vayana:removeFinishedDownloads()
    local books=self:cachedLibrary()
    if not books then self:message("Sync the Vayana library first.");return end
    local downloaded,candidates={},{}
    for _,book in ipairs(books)do
        local path=self:bookPath(book)
        downloaded[path]=self:isDownloaded(path)
    end
    local bytes=0
    for _,book in ipairs(Library.finishedDownloads(books,downloaded,function(book)return self:bookPath(book)end))do
        local path=self:bookPath(book)
        if not self:isOpen(path) then
            candidates[#candidates+1]={book=book,path=path}
            bytes=bytes+(tonumber(lfs.attributes(path,"size")) or 0)
        end
    end
    if #candidates==0 then self:message("No finished books are downloaded on this Kindle.");return end
    local names={}
    for i,item in ipairs(candidates)do
        if i>5 then names[#names+1]="and "..(#candidates-5).." more";break end
        names[#names+1]="• "..item.book.title
    end
    UIManager:show(ConfirmBox:new{
        text="Remove "..#candidates..(#candidates==1 and " finished book" or " finished books").." from this Kindle? "
            ..Library.storageText(bytes):gsub(" on Kindle","").." freed.\n\n"..table.concat(names,"\n")
            .."\n\nReading progress and highlights are kept, and you can download them again.",
        ok_text="Remove",
        ok_callback=function()
            local removed=0
            for _,item in ipairs(candidates)do if os.remove(item.path) then removed=removed+1 end end
            self:message(removed==#candidates and ("Removed "..removed..(removed==1 and " book." or " books."))
                or ("Removed "..removed.." of "..#candidates.." books. Check Kindle storage."))
        end,
    })
end

-- Downloaded files that no longer match any book in the synced library (deleted or replaced on Android).
function Vayana:orphanDownloads(library)
    local names={}
    local ok=pcall(function()
        for name in lfs.dir(self.book_dir)do names[#names+1]=name end
    end)
    if not ok then return {} end
    local result={}
    for _,name in ipairs(Library.orphans(names,library))do
        local path=self.book_dir.."/"..name
        if not self:isOpen(path) then result[#result+1]=name end
    end
    return result
end

function Vayana:offerOrphanCleanup(library)
    local orphans=self:orphanDownloads(library)
    if #orphans==0 then return end
    local key=table.concat(orphans,",")
    if self.settings:readSetting("declined_orphans")==key then return end
    UIManager:show(ConfirmBox:new{
        text=#orphans..(#orphans==1 and " downloaded book is" or " downloaded books are")
            .." no longer in your Vayana library (removed or replaced on another device). Delete "
            ..(#orphans==1 and "it" or "them").." from this Kindle?",
        ok_text="Delete", cancel_text="Keep",
        ok_callback=function()
            local failed=0
            for _,name in ipairs(orphans)do if not os.remove(self.book_dir.."/"..name) then failed=failed+1 end end
            self.settings:saveSetting("declined_orphans",nil);self.settings:flush()
            if failed>0 then self:message("Could not delete "..failed.." file(s). Check Kindle storage.")end
        end,
        cancel_callback=function()self.settings:saveSetting("declined_orphans",key);self.settings:flush()end,
    })
end

function Vayana:chooseSetup(after)
    UIManager:show(PathChooser:new{
        title = "Long-press the Android Vayana sync-settings export",
        path = "/mnt/us", select_file = true, select_directory = false,
        show_unsupported = true,
        onConfirm = function(path) self:unlock(path, after) end,
    })
end

function Vayana:unlock(path, after)
    local dialog
    dialog = InputDialog:new{
        title = "Unlock Vayana sync setup", input = "", text_type = "password",
        description = "Enter the Android Vayana sync password once. Vayana remembers this connection on this Kindle. Use Forget saved connection to remove it.",
        buttons = {{
            { text = "Cancel", id = "close", callback = function() UIManager:close(dialog) end },
            { text = "Unlock", callback = function()
                local passphrase = dialog:getInputText()
                UIManager:close(dialog)
                local ok, result = pcall(function()
                    modules()
                    local plaintext = crypto.decrypt(read(path, 128 * 1024), passphrase,
                        "vayana.github-sync-settings.v1", 128 * 1024)
                    return Protocol.setup(json.decode(plaintext), passphrase)
                end)
                if not ok then self:message(tostring(result)); return end
                self:rememberConnection(result,path)
                if after then after() else self:message("Connected setup: " .. result.owner .. "/" .. result.repository .. "\nChoose Refresh Vayana library.") end
            end },
        }},
    }
    UIManager:show(dialog)
    dialog:onShowKeyboard()
end

function Vayana:connected(action)
    self:keepWifi()
    if not session then
        local path = self.settings:readSetting("setup_path")
        if not path and lfs.attributes("/mnt/us/vayana-sync-settings.vayana-ghsync", "mode") == "file" then
            path = "/mnt/us/vayana-sync-settings.vayana-ghsync"
        end
        if path and lfs.attributes(path, "mode") == "file" then self:unlock(path, function() self:connected(action) end)
        else self:chooseSetup(function() self:connected(action) end) end
        return
    end
    if NetworkMgr:willRerunWhenOnline(function() self:connected(action) end) then return end
    local ok, reason = pcall(modules)
    if not ok then self:message("Could not load KOReader's required crypto libraries.\n" .. tostring(reason)); return end
    action()
end

-- KOReader's cancellable child process keeps long HTTPS transfers off the UI event loop.
function Vayana:job(title, task, done, cleanup)
    if self.reader_ready and (title=="Syncing with Vayana…" or title=="Sending Kindle reading position…") then
        if background.position then self:message("A Vayana sync is already running.");return end
        self:writeSyncPercent("position",0)
        active_jobs=active_jobs+1
        local finished=false
        local function finish()
            if finished then return end
            finished=true
            active_jobs=math.max(0,active_jobs-1)
            if cleanup then pcall(cleanup) end
            self:statusChanged()
        end
        local started=self:background("position",task,function(result,ok,reason)
            finish()
            if ok then done(result) else self:message(self:friendlyError(reason)) end
            self:scheduleAutoSync(false)
        end,600,finish,function()self:statusChanged()end)
        if not started then finish();self:message("Could not start sync. Please retry.") end
        self:statusChanged()
        return
    end
    local resume_reading=self.reader_ready and not self.reading_paused and not self.awaiting_resume
    if resume_reading then self:checkpointReadingTime(false,true);self.reading_timer=nil end
    active_jobs=active_jobs+1
    Trapper:wrap(function()
        local ran, completed, encoded = pcall(Trapper.dismissableRunInSubprocess,Trapper,function()
            local ok, result = pcall(task)
            return json.encode({ ok = ok, result = result })
        end, title, true)
        active_jobs=math.max(0,active_jobs-1)
        if cleanup then pcall(cleanup) end
        if resume_reading then self:onReadingResumed()end
        self:scheduleAutoSync(false)
        if not ran then self:message("The operation could not finish. Your reading state is kept; please retry.");return end
        if not completed or not encoded or encoded == "" then return end
        local decoded_ok, envelope = pcall(json.decode, encoded)
        if not decoded_ok or type(envelope) ~= "table" then self:message("The operation did not return a valid result. Please retry."); return end
        if not envelope.ok then
            self:message(self:friendlyError(envelope.result))
            return
        end
        done(envelope.result)
    end)
end

function Vayana:client()
    return GitHub.new(session, Protocol, unzip.unpack, SliceCache.new(self.cache_dir .. "/slices", Protocol.encode))
end

-- Fetch the library snapshot and this Kindle's reading history. Runs in a subprocess; stage() reports
-- completed stages for the page's progress.
function Vayana:libraryTask(device,repository,stage)
    local client=self:client()
    if stage then stage(10) end
    local state=client:snapshot()
    if stage then stage(70) end
    local ok,history=pcall(function()
        local records,tombstones=client:readingHistory(state)
        if records then
            local result=DeskHistory.collect(records,tombstones,device,os.time(),Goal.threshold(self:dailyGoal()))
            result.finished=ReadingStats.finishedList(state.books and state.books.books)
            return result
        end
    end)
    if ok and history then history.repository=repository;history.synced_at=os.time();state.desk_history=history
    elseif not ok then state.desk_history_error=true end
    if stage then stage(90) end
    return state
end

-- Keep a refreshed library and redraw the Vayana page that is open, if any.
function Vayana:applyLibraryState(state,redraw)
    -- Before anything overlays this Kindle's own Read next changes on the fresh library.
    pcall(self.settleReadNext,self,state.library)
    self.state = state
    mkdir(self.cache_dir)
    library_cache = nil
    writeAtomic(self.cache_dir .. "/library.json", json.encode(state.library), "Could not save the library")
    self.settings:saveSetting("last_library_sync",os.time())
    if state.desk_history then
        self:saveReadingHistory(state.desk_history)
        self:saveSyncedHistory(state.desk_history)
    end
    self:save()
    if redraw~=false then
        if self.vayana_page == "desk" then self:showDesk()
        elseif self.vayana_page == "stats" then self:statsPage()
        elseif self.vayana_page == "settings" or self.vayana_page == "details" or self.vayana_page == "battery" then self:librarySyncChanged()
        else self:browse() end
    end
    self:offerOrphanCleanup(state.library)
    self:prefetchReading(state)
    if state.desk_history_error then self:message("Library synced, but reading history could not refresh. Try Sync library again.")end
end

function Vayana:refresh()
    self:connected(function()
        local device,repository=self:deviceName(),self.settings:readSetting("repository_key")
        self:job("Refreshing Vayana library…\nTap to cancel.", function()
            return self:libraryTask(device,repository)
        end, function(state) self:applyLibraryState(state) end)
    end)
end

-- Sync library from the Desk and Library tab bar: the page stays on screen and its Sync tab shows
-- progress. Tapping Sync again while it runs stops it.
function Vayana:librarySyncRunning()
    return background.library~=nil
end

function Vayana:librarySyncLabel()
    if background.library then return "Syncing "..(self.library_sync_percent or 0).."%" end
    return "Sync"
end

function Vayana:librarySyncChanged()
    local panel=self.live_panel
    if panel and panel.setSyncStatus then
        local status=self:lastSyncText()
        local pending=self:statusSync()
        if pending~="" then status=pending.." · "..status end
        pcall(panel.setSyncStatus,panel,self:librarySyncLabel(),status)
    end
end

function Vayana:saveSyncResult(path,state)
    writeAtomic(path,json.encode(state),"Could not save the library")
end

function Vayana:loadSyncResult(path)
    return json.decode(read(path,Protocol.MAX_JSON*4))
end

function Vayana:syncLibrary()
    if background.library then
        self:stopBackground("library")
        self.library_sync_percent=nil
        self:librarySyncChanged()
        return
    end
    -- Without a saved library there is no page to keep: use the usual progress dialog.
    if not self:cachedLibrary() then self:refresh(); return end
    self:connected(function()
        if background.library then return end
        local device,repository=self:deviceName(),self.settings:readSetting("repository_key")
        local result_path=self.cache_dir.."/library-sync.json"
        pcall(mkdir,self.cache_dir)
        os.remove(result_path)
        self.library_sync_percent=0
        self:writeSyncPercent("library",0)
        local shown=0
        local started=self:background("library",function()
            local state=self:libraryTask(device,repository,function(percent)self:writeSyncPercent("library",percent)end)
            -- The state can be far larger than the pipe holds; hand it over through a file.
            self:saveSyncResult(result_path,state)
            return {ok=true}
        end,function(result,ok,reason)
            self.library_sync_percent=nil
            local state
            if ok and type(result)=="table" and result.ok then
                local loaded,value=pcall(self.loadSyncResult,self,result_path)
                if loaded and type(value)=="table" and type(value.library)=="table" then state=value
                else reason="The library sync did not return a valid result. Please retry." end
            end
            os.remove(result_path)
            if state then
                -- Redraw only a Vayana page that is still open; otherwise keep the result and say so.
                local open=self.live_panel~=nil
                self:applyLibraryState(state,open)
                if not open then
                    self:librarySyncChanged()
                    UIManager:show(InfoMessage:new{text="Vayana library synced.",timeout=2})
                end
            else
                self:librarySyncChanged()
                self:message(self:friendlyError(reason or "Sync failed. Please retry."))
            end
        end,600,function()
            self.library_sync_percent=nil
            os.remove(result_path);os.remove(result_path..".tmp")
            self:librarySyncChanged()
        end,function()
            local percent=self:syncPercent("library")
            if percent~=shown then
                shown=percent;self.library_sync_percent=percent
                self:librarySyncChanged()
            end
        end)
        if not started then
            self.library_sync_percent=nil
            self:message("Could not start sync. Please retry.")
        elseif not self.live_panel then
            -- No Vayana page shows the progress: say that it runs, without blocking the book.
            UIManager:show(InfoMessage:new{text="Syncing the Vayana library in the background…",timeout=2})
        end
        self:librarySyncChanged()
    end)
end

-- The library from the last sync: in memory, or the copy saved on the Kindle.
-- The saved copy is decoded once and reused (same table) until it changes on disk, so reopening the
-- library after a restart does not re-read it and the screen's sort and download checks carry over.
function Vayana:cachedLibrary()
    if self.state and self.state.library then return self:applyReadNext(self.state.library) end
    if not self.cache_dir then return end
    local path = self.cache_dir .. "/library.json"
    local attributes = lfs.attributes(path)
    if type(attributes) ~= "table" or attributes.mode ~= "file" then return end
    if library_cache and library_cache.path == path and library_cache.modified == attributes.modification
        and library_cache.size == attributes.size then return self:applyReadNext(library_cache.books) end
    local ok, cached = pcall(function() return json.decode(read(path, Protocol.MAX_JSON)) end)
    if not ok or type(cached) ~= "table" then return end
    library_cache = { path = path, modified = attributes.modification, size = attributes.size, books = cached }
    return self:applyReadNext(cached)
end

function Vayana:browse()
    if self.close_about then self.close_about() end
    -- No library yet: sync first, over whatever page is open, so KOReader's screen never shows.
    local books = self:cachedLibrary()
    if not books then self.vayana_page = self.vayana_page or "library"; self:refresh(); return end
    if self.close_stats then self.close_stats();self.close_stats=nil end
    if self.close_battery then self.close_battery();self.close_battery=nil end
    if self.close_details then self.close_details()end
    if self.close_desk then self.close_desk()end
    if self.close_settings then self.close_settings()end
    if self.close_library then self.close_library()end
    self.vayana_page = "library"
    self:keepWifi()
    self:onReadingPaused()
    self.cover_fill = nil
    Home.show(self, books, Library)
end

function Vayana:showDesk()
    if self.close_about then self.close_about() end
    if self.close_stats then self.close_stats();self.close_stats=nil end
    if self.close_battery then self.close_battery();self.close_battery=nil end
    if self.close_details then self.close_details()end
    if self.close_settings then self.close_settings()end
    self.vayana_page = "desk"
    self:keepWifi()
    self:onReadingPaused()
    self.cover_fill = nil
    Desk = Desk or dofile(directory .. "/desk.lua")
    Desk.show(self, self:cachedLibrary() or {}, Library)
end

function Vayana:openBook(book, path, close_page)
    close_page=close_page or self.close_desk
    self:onReadingPaused()
    self:queueCurrentPosition()
    self:stopAutomaticWorker()
    local title=type(book.title)=="string" and book.title~="" and book.title or "Book"
    local function readerReady()
        if close_page then close_page();close_page=nil end
        self.vayana_page=nil
    end
    local function show(local_book)
        local old = self.bindings[path]
        local repository=(session and AutoSync.repository(session)) or self.settings:readSetting("repository_key")
        if old and (old.syncId~=local_book.syncId or old.fileHash~=local_book.fileHash
            or old.sha256~=local_book.fileAsset.sha256 or (old.repository and old.repository~=repository)) then old=nil end
        self.bindings[path] = { syncId = local_book.syncId, fileHash = local_book.fileHash,
            sha256 = local_book.fileAsset.sha256, format = local_book.format,
            baseline = old and old.baseline or Protocol.progressStamp(local_book),
            local_fraction = old and old.local_fraction, local_read_at = old and old.local_read_at,
            repository = repository, verified = old and old.verified,
            -- Time left: this reader's pace in the book, and the page count it was measured on.
            page_seconds = old and old.page_seconds, page_count = old and old.page_count }
        self:save()
        pcall(self.queueNextInSeries,self,local_book)
        pending_open = { path = path, book = local_book,
            offer = not old or Protocol.progressStamp(local_book) > (old.baseline or 0) }
        local ReaderUI = require("apps/reader/readerui")
        if ReaderUI.instance and ReaderUI.instance.document and ReaderUI.instance.document.file==path then
            readerReady()
            local reader=ReaderUI.instance.vayana or self
            reader:onReaderReady()
        else
            -- Match KOReader's own short-lived opening notice, but use the known title.
            -- Seamless opening suppresses its hash-filename notice. Keep the Vayana page
            -- beneath it until the reader's ready callback, including document switching.
            UIManager:show(InfoMessage:new{text="Opening\n"..title,timeout=0.0,dismissable=false})
            if ReaderUI.instance then ReaderUI.instance:switchDocument(path,true,readerReady)
            else ReaderUI:showReader(path,nil,true,nil,readerReady)end
        end
    end
    if lfs.attributes(path, "mode") == "file" then
        local sha256 = book.fileAsset.sha256
        local verified = self:hashVerified(path, sha256)
        self:job((verified and "Opening\n" or "Verifying\n")..title, function()
            modules()
            local same, stamp = checkHash(path, sha256, verified)
            assert(same, "Downloaded book verification failed. Remove this companion download and try again.")
            if session and NetworkMgr:isOnline() then
                local ok,state=pcall(function()return self:client():snapshot()end)
                if ok then
                    for _,fresh in ipairs(state.library)do
                        if fresh.syncId==book.syncId and fresh.fileHash==book.fileHash
                            and fresh.fileAsset.sha256==sha256 then return { book = fresh, verified = stamp } end
                    end
                end
            end
            return { book = book, verified = stamp }
        end, function(result)
            show(result.book)
            if result.verified then self:rememberVerified(path, sha256, result.verified) end
        end)
        return
    end
    self:downloadBook(book, path, show)
end

-- Downloads and verifies a book without opening it; done(fresh) gets the cloud's current record.
function Vayana:downloadBook(book, path, done)
    path = path or self:bookPath(book)
    self:connected(function()
        local encrypted, partial = self:partPaths(book, "")
        local size = book.fileAsset.sizeBytes
        self:progressJob("Downloading " .. book.title .. "…", function()
            mkdir(self.cache_dir); mkdir(self.book_dir)
            local client = self:client()
            local state = client:snapshot()
            local fresh
            for _, entry in ipairs(state.library) do if entry.syncId == book.syncId then fresh = entry; break end end
            assert(fresh and fresh.fileAsset.sha256 == book.fileAsset.sha256 and fresh.format == book.format,
                "This book changed. Refresh the library before downloading it.")
            self:downloadVerified(client, fresh, state.commit, path, "")
            return fresh
        end, function(fresh)
            done(fresh)
            -- Decryption checked the checksum as it wrote the file: no need to read it again on the next open.
            self:rememberVerified(path, fresh.fileAsset.sha256, fileStamp(path))
        end, function() os.remove(encrypted); os.remove(partial) end, function()
            local plain = lfs.attributes(partial, "size")
            if plain then return "Verifying… " .. Library.progress(plain, size) end
            local received = lfs.attributes(encrypted, "size")
            if received then return "Downloading… " .. Library.progress(received, size + 53) end
        end)
    end)
end

function Vayana:partPaths(book, suffix)
    local base = self.cache_dir .. "/" .. book.fileAsset.sha256 .. suffix
    return base .. ".encrypted.part", base .. ".plain.part"
end

-- Runs inside a subprocess. Renames into place only after authenticated decryption and checksum.
function Vayana:downloadVerified(client, book, commit, path, suffix)
    local encrypted, partial = self:partPaths(book, suffix)
    local ok, reason = pcall(function()
        client:download(book.fileAsset, commit, encrypted)
        local _, aad = Protocol.asset(book.fileAsset)
        crypto.decryptFile(encrypted, partial, session.passphrase, aad, book.fileAsset.sizeBytes, book.fileAsset.sha256)
        assert(os.rename(partial, path), "Could not save the verified book")
    end)
    os.remove(encrypted); os.remove(partial)
    if not ok then error(tostring(reason), 0) end
end

function Vayana:prefetchEnabled()
    return self.settings:readSetting("prefetch_reading", true) == true
end

function Vayana:togglePrefetch()
    local enabled = not self:prefetchEnabled()
    self.settings:saveSetting("prefetch_reading", enabled)
    self.settings:flush()
    self:message(enabled and ("After Sync library, up to " .. PREFETCH_BOOKS .. " books you are reading download in the background while Wi-Fi is on.")
        or "Books download only when you open them.")
end

-- After an explicit library sync, fetch the most recent unfinished books for offline reading.
function Vayana:prefetchReading(state)
    if suspended or not session or not self:prefetchEnabled() or not NetworkMgr:isOnline() or background.prefetch then return end
    local downloaded = {}
    for _, book in ipairs(state.library) do local path = self:bookPath(book); downloaded[path] = self:isDownloaded(path) end
    local wanted, considered = {}, 0
    for _, book in ipairs(Library.select(state.library, { filter = "reading", sort = "recent" }, downloaded,
        self.bindings, function(book) return self:bookPath(book) end)) do
        considered = considered + 1
        if considered > PREFETCH_BOOKS then break end
        if not downloaded[self:bookPath(book)] then wanted[#wanted + 1] = book end
    end
    if #wanted == 0 then return end
    local commit = state.commit
    self:background("prefetch", function()
        modules(); mkdir(self.cache_dir); mkdir(self.book_dir)
        local client, count = self:client(), 0
        for _, book in ipairs(wanted) do
            local path = self:bookPath(book)
            if lfs.attributes(path, "mode") ~= "file"
                and pcall(self.downloadVerified, self, client, book, commit, path, ".prefetch") then count = count + 1 end
        end
        return count
    end, function(count)
        if type(count) == "number" and count > 0 then
            UIManager:show(InfoMessage:new{ text = "Downloaded " .. count .. (count == 1 and " book" or " books")
                .. " you are reading for offline use.", timeout = 4 })
        end
    end, 1800, function()
        for _, book in ipairs(wanted) do
            local encrypted, partial = self:partPaths(book, ".prefetch")
            os.remove(encrypted); os.remove(partial)
        end
    end)
end

-- Download all covers or all books (manual) ---------------------------------------------------
-- One run at a time, in a background subprocess, one item at a time, skipping what is already here.
-- The request is saved: sleep or a KOReader restart interrupts it, and it picks up after waking.
-- Progress goes to a small file after each item; the Connection panel shows it when opened.

local function freeSpace(path)
    local ok, output = pcall(function()
        local pipe = io.popen and io.popen("df -k '" .. path .. "' 2>/dev/null")
        if not pipe then return end
        local text = pipe:read("*a"); pipe:close()
        return text
    end)
    return ok and Bulk.freeBytes(output) or nil
end

function Vayana:bulkKind()
    local kind = self.settings:readSetting("bulk_download")
    return (kind == "covers" or kind == "books") and kind or nil
end

function Vayana:bulkProgressPath()
    return self.cache_dir .. "/" .. Bulk.PROGRESS
end

function Vayana:bulkProgress()
    local ok, data = pcall(function() return json.decode(read(self:bulkProgressPath(), 4096)) end)
    return ok and type(data) == "table" and data or nil
end

function Vayana:bulkButton(kind)
    if self:bulkKind() ~= kind then return "Download all " .. Bulk.label(kind) end
    local state = background.bulk and Bulk.progressText(self:bulkProgress(), kind) or "waiting for Wi-Fi"
    return "Downloading all " .. Bulk.label(kind) .. ": " .. state .. ". Tap to stop"
end

function Vayana:bulkWanted(kind, books)
    if kind == "covers" then
        return Bulk.covers(books, function(book) return Covers.reference(book, Protocol) end,
            function(book) return self:coverPath(book) ~= nil end)
    end
    return Bulk.books(books, function(book) return self:bookPath(book) end,
        function(path) return self:isDownloaded(path) end)
end

function Vayana:bulkAction(kind)
    local running = self:bulkKind()
    if running == kind then
        UIManager:show(ConfirmBox:new{ text = "Stop downloading all " .. Bulk.label(kind) .. "?\n\nFinished downloads are kept.",
            ok_text = "Stop", cancel_text = "Keep going", ok_callback = function() self:stopBulk() end })
    elseif running then
        self:message("Downloading all " .. Bulk.label(running) .. " is still running. Stop it first in Connection and checks.")
    else
        self:startBulk(kind)
    end
end

function Vayana:startBulk(kind)
    self:connected(function()
        local books = self:cachedLibrary()
        if not books then self:message("Sync the library first, then try again.");return end
        local wanted = self:bulkWanted(kind, books)
        if #wanted == 0 then self:message(Bulk.summary({ done = 0, failed = 0, total = 0 }, kind));return end
        local text
        if kind == "covers" then
            text = "Download " .. #wanted .. " missing covers?\n\nThey download in the background while Wi-Fi is on. "
                .. "You can keep reading, and stop it in Connection and checks."
        else
            local bytes, free = Bulk.bytes(wanted), freeSpace("/mnt/us")
            text = "Download " .. #wanted .. (#wanted == 1 and " book (" or " books (") .. Bulk.size(bytes) .. ") to this Kindle?"
                .. (free and ("\nFree space: " .. Bulk.size(free) .. ".") or "")
                .. "\n\nThey download one at a time in the background while Wi-Fi is on, most recently read first. "
                .. "Books already here are skipped. You can keep reading, and stop it in Connection and checks."
            if free and not Bulk.fits(bytes, free) then
                text = text .. "\n\nNot all of them fit: it stops when the Kindle is nearly full."
            end
        end
        UIManager:show(ConfirmBox:new{ text = text, ok_text = "Download", ok_callback = function()
            self.settings:saveSetting("bulk_download", kind)
            self.settings:flush()
            self:runBulk()
        end })
    end)
end

function Vayana:stopBulk()
    local kind = self:bulkKind()
    self.settings:delSetting("bulk_download")
    self.settings:flush()
    local function stopped()
        local progress = self:bulkProgress()
        os.remove(self:bulkProgressPath())
        if kind then self:message("Stopped downloading all " .. Bulk.label(kind) .. ". "
            .. ((progress and (tonumber(progress.done) or 0) > 0) and (progress.done .. " finished downloads are kept.") or "")) end
    end
    if background.bulk then self:stopBackground("bulk", stopped) else stopped() end
end

function Vayana:finishBulk(kind, result)
    self.settings:delSetting("bulk_download")
    self.settings:flush()
    os.remove(self:bulkProgressPath())
    -- A clean finish closes by itself (it may arrive mid-page); anything to act on stays until tapped.
    local clean = type(result) == "table" and (tonumber(result.failed) or 0) == 0 and not result.stopped
    UIManager:show(InfoMessage:new{ text = Bulk.summary(result, kind), timeout = clean and 5 or nil })
    self:maybeTurnOffWifi()
end

-- Starts (or resumes) the saved request when the Kindle is awake, connected and online.
function Vayana:runBulk()
    local kind = self:bulkKind()
    if not kind or suspended or not session or background.bulk or not NetworkMgr:isOnline() then return end
    local books = self:cachedLibrary()
    if not books then return end
    local wanted = self:bulkWanted(kind, books)
    if #wanted == 0 then self:finishBulk(kind, { done = 0, failed = 0, total = 0 });return end
    local total, progress_path = #wanted, self:bulkProgressPath()
    local function write(progress)
        pcall(function()
            local file = assert(io.open(progress_path .. ".tmp", "wb"))
            file:write(json.encode(progress));file:close()
            assert(os.rename(progress_path .. ".tmp", progress_path))
        end)
    end
    pcall(mkdir, self.cache_dir)
    write({ done = 0, failed = 0, total = total })
    self:background("bulk", function()
        modules();mkdir(self.cache_dir);mkdir(kind == "covers" and self.cover_dir or self.book_dir)
        local client = self:client()
        -- The cloud's current library: a book changed or removed since the last sync is skipped.
        local state = client:snapshot()
        local fresh = {}
        for _, book in ipairs(state.library or {}) do fresh[book.syncId] = book end
        local result, streak = { done = 0, failed = 0, total = total }, 0
        -- df is a fork per call: measure at the start, every 10 books, and when the estimate is tight.
        local free, since_measured, written = nil, 0, os.time()
        for _, old in ipairs(wanted) do
            local book, status = fresh[old.syncId], nil
            if kind == "covers" then
                if book and Covers.reference(book, Protocol) then
                    if self:coverPath(book) then status = true
                    else
                        local ok, loaded = pcall(Covers.fetch, book, state.commit, self.cover_dir, client, crypto, Protocol)
                        status = ok and loaded and true or false
                    end
                end
            elseif book and type(book.fileAsset) == "table" and book.fileAsset.sha256 == old.fileAsset.sha256 then
                local path = self:bookPath(book)
                if lfs.attributes(path, "mode") == "file" then status = true
                else
                    local size = tonumber(book.fileAsset.sizeBytes) or 0
                    if free == nil or since_measured >= 10 or not Bulk.fits(size, free) then
                        free, since_measured = freeSpace(self.book_dir), 0
                    end
                    if not Bulk.fits(size, free) then result.stopped = "storage";break end
                    status = pcall(self.downloadVerified, self, client, book, state.commit, path, ".bulk")
                    since_measured = since_measured + 1
                    if status and free then free = free - size end
                end
            end
            if status == nil then result.total = result.total - 1
            elseif status then result.done = result.done + 1;streak = 0
            else result.failed = result.failed + 1;streak = streak + 1 end
            if os.time() - written >= 5 then write(result);written = os.time() end
            if streak >= Bulk.MAX_FAILURES then result.stopped = "failures";break end
        end
        return result
    end, function(result, ok, reason)
        local offline = not NetworkMgr:isOnline()
        -- Wi-Fi went away: keep the request quietly; it continues when the Kindle reconnects.
        if offline and (not ok or (type(result) == "table" and result.stopped == "failures")) then return end
        if ok and type(result) == "table" then self:finishBulk(kind, result);return end
        -- The time limit on one run (a very large library): carry on once the old process has exited.
        if tostring(reason):find("timed out", 1, true) then
            UIManager:scheduleIn(30, function() self:runBulk() end)
            return
        end
        self.settings:delSetting("bulk_download")
        self.settings:flush()
        os.remove(progress_path)
        self:message("Downloading all " .. Bulk.label(kind) .. " stopped: " .. self:friendlyError(reason)
            .. "\nFinished downloads are kept; start it again to continue.")
        self:maybeTurnOffWifi()
    end, 3 * 3600, function()
        -- Sleep, lock or Stop: remove partial files. The saved request (if any) resumes it later.
        for _, book in ipairs(wanted) do
            if kind == "covers" then
                local target = Covers.path(self.cover_dir, book, Protocol)
                if target then os.remove(target .. ".encrypted.part");os.remove(target .. ".plain.part");os.remove(target .. ".tmp") end
            elseif type(book.fileAsset) == "table" and book.fileAsset.sha256 then
                local encrypted, partial = self:partPaths(book, ".bulk")
                os.remove(encrypted);os.remove(partial)
            end
        end
    end)
end

-- Like job(), but polls a progress callback and updates the message while the subprocess runs.
function Vayana:progressJob(title, task, done, cleanup, progress)
    local resume_reading=self.reader_ready and not self.reading_paused and not self.awaiting_resume
    if resume_reading then self:checkpointReadingTime(false,true);self.reading_timer=nil end
    active_jobs=active_jobs+1
    local finished, message, shown_text = false, nil, nil
    local function finish()
        active_jobs=math.max(0,active_jobs-1)
        if resume_reading then self:onReadingResumed() end
        self:scheduleAutoSync(false)
    end
    local function close()
        if message then message.dismiss_callback=nil;UIManager:close(message);message=nil end
    end
    local function show(text)
        if text==shown_text then return end
        shown_text=text
        close()
        message=InfoMessage:new{ text = text .. "\nTap to cancel.", dismiss_callback = function()
            message=nil
            if finished then return end
            finished=true
            finish()
            self:stopBackground("foreground")
        end }
        UIManager:show(message)
    end
    show(title)
    local function tick()
        if finished then return end
        local ok, text = pcall(progress)
        if ok and text then show(title .. "\n" .. text) end
        UIManager:scheduleIn(4, tick)
    end
    -- E-ink redraws are slow and visible; refresh the message every few seconds only.
    if progress then UIManager:scheduleIn(4, tick) end
    local started = self:background("foreground", task, function(result, ok, reason)
        if finished then return end
        finished=true
        close()
        if cleanup then pcall(cleanup) end
        finish()
        if ok then done(result) else self:message(self:friendlyError(reason)) end
    end, 1800, function()
        -- Ended by a tap, sleep, lock or timeout: remove partial files and release the reader.
        if cleanup then pcall(cleanup) end
        if finished then return end
        finished=true
        close()
        finish()
        self:message("The download stopped before it finished. Open the book again to retry.")
    end)
    if not started then
        finished=true;close();finish()
        self:message("Another download is still running. Try again in a moment.")
    end
end

function Vayana:friendlyError(reason)
    reason = tostring(reason or "The operation could not finish. Please retry.")
    if reason:find("SYNC_RACE", 1, true) then
        return "Another device kept syncing at the same time. Refresh and retry; its changes were preserved."
    end
    if reason:find("REMOTE_POSITION_CHANGED", 1, true) then
        return "Another device saved a newer position while sending. Choose Send Kindle position again to review it."
    end
    return reason
end

-- Reading totals and status bar ----------------------------------------------------------------
-- Session time (since this book was opened) and today's time on this Kindle, from the page-turn
-- reading timer, shown in KOReader's status bars. Values update when the bars redraw (page turns),
-- so they never cause extra e-ink refreshes.

-- Remember the credited seconds of each reading session for the session and today totals.
function Vayana:countReadingTime()
    local timer=self.reading_timer
    if not timer or not timer.session then return end
    local id,seconds=timer.session.syncId,math.floor(timer.elapsed or 0)
    self.session_counts=self.session_counts or {}
    self.session_counts[id]=seconds
    local day=os.date("%Y-%m-%d",os.time())
    local today=self.settings:readSetting("reading_today")
    if type(today)~="table" or today.day~=day or type(today.sessions)~="table" then
        self:rememberReadingDay(today)
        -- A session running past midnight counts only its time after midnight for the new day.
        local previous=type(today)=="table" and type(today.sessions)=="table" and today.sessions or {}
        today={day=day,sessions={},base={}}
        if previous[id] then today.base[id]=previous[id] end
        self.settings:saveSetting("reading_today",today)
    end
    today.sessions[id]=seconds
    self:rememberReadingDay(today)
end

-- A small local history for Desk. Store totals, not copies of reading sessions or sync data.
function Vayana:rememberReadingDay(today)
    if type(today)~="table" or type(today.day)~="string" or type(today.sessions)~="table" then return end
    local total=0
    local repository=self.settings:readSetting("repository_key")
    local device=self:deviceName()
    local local_history=self.settings:readSetting("desk_local_history",{})
    if local_history.repository~=repository or local_history.device~=device then
        local_history={repository=repository,device=device,days={}}
    end
    local_history.days=local_history.days or {}
    local entries=local_history.days[today.day] or {}
    for id,seconds in pairs(today.sessions) do
        local credit=math.max(0,(tonumber(seconds) or 0)-(tonumber((today.base or {})[id]) or 0))
        total=total+credit
        local timer=self.reading_timer and self.reading_timer.session
        local record=(timer and timer.syncId==id and timer) or (time_queue and time_queue[id] and time_queue[id].session) or entries[id] or {}
        local old=entries[id]
        if not old or old.seconds~=credit or old.bookSyncId~=record.bookSyncId or old.startedAt~=record.startedAt then
            entries[id]={seconds=credit,bookSyncId=record.bookSyncId,startedAt=record.startedAt}
        end
    end
    local_history.days[today.day]=entries
    local days=self.settings:readSetting("reading_days",{})
    local new_day=days[today.day]==nil
    days[today.day]=math.floor(total)
    if new_day then
        local keys={};for day in pairs(days)do keys[#keys+1]=day end;table.sort(keys)
        for i=1,#keys-14 do days[keys[i]]=nil end
        for day in pairs(local_history.days)do if not days[day]then local_history.days[day]=nil end end
    end
    self.settings:saveSetting("reading_days",days)
    self.settings:saveSetting("desk_local_history",local_history)
    -- The streak outlives the 14 days kept above. Once today counts there is nothing left to work out.
    local streak=self.settings:readSetting("reading_streak")
    if type(streak)~="table" or type(streak.day)~="string" or streak.day<today.day then self:updateStreak() end
end

-- What the last library sync said about Desk's two weeks. In a file of its own: the settings are written every
-- half minute while reading, and this only changes with a sync.
function Vayana:syncedHistoryPath() return self.cache_dir and self.cache_dir.."/desk-history.json" end

function Vayana:saveSyncedHistory(history)
    local path=self:syncedHistoryPath()
    local ok=path and pcall(function()
        mkdir(self.cache_dir)
        writeAtomic(path,json.encode(history),"Could not save the Desk history")
    end)
    -- Without the file the settings still hold it, as they did before.
    if ok then
        desk_history_cache={path=path,history=history}
        if self.settings:readSetting("desk_synced_history")~=nil then self.settings:saveSetting("desk_synced_history",nil) end
    else
        self.settings:saveSetting("desk_synced_history",history)
    end
end

function Vayana:syncedHistory()
    -- From before it had a file, or when that could not be written: always the newest there is.
    local kept=self.settings:readSetting("desk_synced_history")
    if kept then return kept end
    local path=self:syncedHistoryPath()
    if not path then return end
    if desk_history_cache and desk_history_cache.path==path then return desk_history_cache.history end
    if lfs.attributes(path,"mode")~="file" then return end
    local ok,history=pcall(function()return json.decode(read(path,4*1024*1024))end)
    if not ok or type(history)~="table" then return end
    desk_history_cache={path=path,history=history}
    return history
end

-- The synced and local Desk history, only when they belong to this library and device name.
function Vayana:deskHistories()
    local remote=self:syncedHistory()
    local own=self.settings:readSetting("desk_local_history",{})
    local repository,device=self.settings:readSetting("repository_key"),self:deviceName()
    if not remote or remote.repository~=repository or remote.device~=device then remote=nil end
    if own.repository~=repository or own.device~=device then own={} end
    return remote,own
end

-- One total for every day before Desk's window, on all devices, as of the last library sync. In a file of its
-- own: the settings are written far more often than this changes.
function Vayana:historyPath() return self.cache_dir.."/reading-history.json" end

function Vayana:saveReadingHistory(history)
    if type(history.history)~="table" then return end
    local ok,reason=pcall(writeAtomic,self:historyPath(),json.encode({version=1,repository=history.repository,
        device=history.device,days=history.history,finished=history.finished}),"Could not save the reading history")
    if not ok then self:logError(tostring(reason)) end
    history.history,history.finished=nil,nil
end

function Vayana:readingHistory()
    local path=self:historyPath()
    if lfs.attributes(path,"mode")~="file" then return end
    local ok,saved=pcall(function()return json.decode(read(path,4*1024*1024))end)
    if not ok or type(saved)~="table" or type(saved.days)~="table" or saved.version~=1
        or saved.repository~=self.settings:readSetting("repository_key") or saved.device~=self:deviceName() then return end
    return saved
end

-- A day's reading on every device: this Kindle's now, the others' as of the last library sync.
function Vayana:recentDays()
    local remote,own=self:deskHistories()
    local days={}
    for day,seconds in pairs(self.settings:readSetting("reading_days",{}))do days[day]=seconds end
    for day,sessions in pairs(remote and remote.days or {})do
        local mine=(own.days or {})[day]
        days[day]=DeskHistory.total(sessions,mine,remote)+(DeskHistory.other((remote.others or {})[day],mine) or 0)
    end
    return days,remote
end

-- A day counts towards the streak by its reading on every device.
function Vayana:updateStreak()
    local days,remote=self:recentDays()
    local kept=self.settings:readSetting("reading_streak")
    local record=Goal.combine(kept,remote and remote.prior,days,Goal.threshold(self:dailyGoal()))
    if record.day and (type(kept)~="table" or kept.day~=record.day or kept.count~=record.count) then
        self.settings:saveSetting("reading_streak",record)
    end
end

-- When a book would be finished at the reader's own pace, from its time left and the last two weeks.
function Vayana:bookFinishText(book,now)
    local ok,text=pcall(function()
        return ReadingStats.finishText(self:bookTimeLeft(book),(self:recentDays()),now or os.time())
    end)
    return ok and text or nil
end

-- The statistics page: a month's calendar, the longest streak and the books finished that year, on every
-- synced device. Opens from STREAK on Desk and from Settings; back returns there.
function Vayana:statsPage(year,month)
    if self.settings:readSetting("reading_today") then self:rememberReadingDay(self.settings:readSetting("reading_today")) end
    local now=os.time()
    local date,today=os.date("*t",now),os.date("%Y-%m-%d",now)
    local history=self:readingHistory()
    local days,remote=self:recentDays()
    for day,seconds in pairs(history and history.days or {})do if days[day]==nil then days[day]=seconds end end
    self:updateStreak()
    local goal=self:dailyGoal()
    local streak=self:readingStreak(now)
    local longest=math.max(streak,(ReadingStats.longest(days,Goal.threshold(goal))))
    if not year then year,month=date.year,date.month end
    local steps=ReadingStats.steps(goal)
    local shown=ReadingStats.month(days,year,month,steps,today)
    local all_books,on_kindle=ReadingStats.withLibrary(history and history.finished,self:cachedLibrary())
    local finished=ReadingStats.finished(all_books,shown.year)
    local Redesign=not self:classicLayout() and self:redesignModule()
    if not Redesign or not Redesign.stats then
        self:message(table.concat({"Streak: "..streak..(streak==1 and " day" or " days"),
            "Longest streak: "..longest..(longest==1 and " day" or " days"),
            shown.title..": "..ReadingStats.duration(shown.seconds).." on "..shown.read_days..(shown.read_days==1 and " day" or " days"),
            "Finished in "..shown.year..": "..#finished..(#finished==1 and " book" or " books")},"\n"))
        return
    end
    if self.vayana_page~="stats" then self.stats_return=self.vayana_page end
    self.vayana_page="stats"
    self:onReadingPaused()
    local panel
    local function close() if panel then UIManager:close(panel);panel=nil end end
    local function goBack()
        local back=self.stats_return
        self.stats_return,self.close_stats=nil,nil
        if back=="settings" then self.vayana_page="settings";self:settingsPage("display",1) else self:showDesk() end
    end
    local function leave(run) return function() close();self.vayana_page,self.stats_return,self.close_stats=nil,nil,nil;run() end end
    local first_year,first_month=ReadingStats.firstMonth(days)
    local function monthButton(offset)
        local y,m=ReadingStats.shiftMonth(shown.year,shown.month,offset)
        if offset>0 and y*12+m>date.year*12+date.month then return end
        if offset<0 and (not first_year or y*12+m<first_year*12+first_month) then return end
        return function() self:statsPage(y,m) end
    end
    local books,without_cover={}, {}
    for i=1,math.min(#finished,Redesign.STATS_COVERS)do
        local book=finished[i]
        local path=self:coverPath(book)
        if not path then without_cover[#without_cover+1]=book end
        books[i]={title=book.title,cover=path,on_tap=function()
            if not on_kindle[book.syncId] then
                -- A physical book, an audiobook or one without a file: it has no page on the Kindle.
                self:message(book.title..(book.author and ("\n"..book.author) or "").."\n\nFinished "
                    ..os.date("%d %b %Y",math.floor(book.finishedReadingAt/1000)))
                return
            end
            close();self.vayana_page,self.stats_return,self.close_stats="desk",nil,nil
            self:bookDetails(book)
        end}
    end
    local sync_label=self:librarySyncLabel()
    local as_of=remote and remote.others and tonumber(remote.synced_at)
    local model={
        subtitle=as_of and "All devices as of "..os.date(os.date("%Y%m%d",as_of)==os.date("%Y%m%d",now) and "%H:%M" or "%d %b %H:%M",as_of)
            or "This Kindle only until a Sync",
        streak=streak,longest=longest,month=shown,steps=steps,finished=#finished,books=books,
        note=not history and "Tap Sync once to fill in the earlier months." or nil,
        on_previous=monthButton(-1),on_next=monthButton(1),
        on_all=function()
            close();self.stats_return,self.close_stats=nil,nil
            self.library_view=self.library_view or {}
            self.library_view.filter,self.library_view.page,self.library_view.query,self.library_view.tag="finished",1,"",nil
            self:browse()
        end,
        on_close=function() close();goBack() end,
        close_callback=function() panel=nil;goBack() end,
        tabs={
            {id="desk",label="Desk",icon="desk",callback=leave(function()self:showDesk()end)},
            {id="library",label="Library",icon="library",callback=leave(function()self:browse()end)},
            {id="sync",label=sync_label,icon="sync",busy=sync_label~="Sync",callback=function()self:syncLibrary()end},
            {id="settings",label="Settings",icon="settings",callback=leave(function()self.vayana_page="desk";self:settingsPage()end)},
        },
    }
    local page_ref
    model.on_closed=function() if self.live_panel==page_ref then self.live_panel=nil end end
    local ok,built=pcall(Redesign.stats,model)
    if not ok then
        self:logError("Statistics page failed: "..tostring(built))
        self.vayana_page,self.stats_return=self.stats_return,nil
        self:message("The statistics page could not be drawn.")
        return
    end
    -- The new page goes over the old one before that closes, so no other screen shows in between.
    local previous,desk=self.close_stats,self.close_desk
    panel,page_ref=built,built
    UIManager:show(built)
    if previous then previous() end
    if desk then desk() end
    if self.close_settings then self.close_settings() end
    self.close_stats=close
    self.live_panel=built
    if #without_cover>0 and self.loadCovers then
        UIManager:nextTick(function()
            if panel~=built then return end
            self:loadCovers(without_cover,function()
                if panel==built then self:statsPage(shown.year,shown.month) end
            end,nil,function()return panel==built end)
        end)
    end
end

-- Daily reading goal in minutes; 0 is off (any whole minute then keeps the streak).
local function shortMinutes(seconds)
    local minutes=math.floor((seconds or 0)/60)
    if minutes<60 then return minutes.."m" end
    return string.format("%dh%02dm",math.floor(minutes/60),minutes%60)
end

function Vayana:dailyGoal()
    local minutes=tonumber(self.settings:readSetting("daily_goal_minutes",0)) or 0
    return minutes>0 and math.floor(minutes) or 0
end

function Vayana:readingStreak(now)
    return Goal.current(self.settings:readSetting("reading_streak"),os.date("%Y-%m-%d",now or os.time()))
end

-- A new goal applies from now on: a running streak keeps its days (the totals behind a long one
-- are no longer kept). With no streak yet, the days kept on this Kindle (the last 14) count.
function Vayana:cycleDailyGoal()
    self:setDailyGoal(Goal.nextChoice(self:dailyGoal()))
end

function Vayana:setDailyGoal(minutes)
    self.settings:saveSetting("daily_goal_minutes",minutes)
    local record=self.settings:readSetting("reading_streak")
    if type(record)~="table" or type(record.day)~="string" then
        record=Goal.update(nil,self.settings:readSetting("reading_days",{}),Goal.threshold(minutes))
        self.settings:saveSetting("reading_streak",record)
    end
    self.settings:flush()
end

-- Today's reading as Desk counts it, and what the sleep card says of it: the goal, or only the minutes without one.
-- The other devices' share is as of the last library sync.
function Vayana:todayText(now)
    local seconds,day=self:todaySeconds(now),os.date("%Y-%m-%d",now)
    local remote,own=self:deskHistories()
    local mine=(own.days or {})[day]
    if remote and remote.days[day] then seconds=DeskHistory.total(remote.days[day],mine,remote) end
    seconds=(seconds or 0)+(remote and remote.others and DeskHistory.other(remote.others[day],mine) or 0)
    local minutes=math.floor(seconds/60)
    return Goal.summary(self:dailyGoal(),seconds) or minutes>0 and shortMinutes(seconds).." read today" or nil
end

function Vayana:deskReadingStats(now)
    now=now or os.time()
    self:rememberReadingDay(self.settings:readSetting("reading_today"))
    local saved=self.settings:readSetting("reading_days",{})
    local remote,own=self:deskHistories()
    local result={today=self:todaySeconds(now),session=self:sessionSeconds(now),days={}}
    -- Use local noon and calendar arithmetic, so DST does not duplicate or skip a date.
    local date=os.date("*t",now)
    for offset=6,0,-1 do
        local stamp=os.time{year=date.year,month=date.month,day=date.day-offset,hour=12}
        local day=os.date("%Y-%m-%d",stamp)
        local seconds=offset==0 and result.today or saved[day]
        if remote and remote.days[day]then
            seconds=DeskHistory.total(remote.days[day],(own.days or {})[day],remote)
            if offset==0 then result.today=seconds end
        end
        -- Other devices' time is as of the last library sync; nil until one has brought it in.
        local other=remote and remote.others and DeskHistory.other(remote.others[day],(own.days or {})[day])
        result.days[#result.days+1]={label=os.date("%a",stamp),seconds=seconds,other=other,day=day}
    end
    result.others_known=remote~=nil and remote.others~=nil
    -- Only a library sync brings the other devices' time in, so it can be older than "Synced" says.
    local at=result.others_known and tonumber(remote.synced_at)
    if at then
        result.others_as_of="as of "..os.date(os.date("%Y%m%d",at)==os.date("%Y%m%d",now) and "%H:%M" or "%d %b %H:%M",at)
    end
    result.goal=self:dailyGoal()
    self:updateStreak()
    result.streak=self:readingStreak(now)
    -- The goal counts what the streak counts: today's reading on every device.
    local reached=(result.today or 0)+(result.days[#result.days].other or 0)
    result.goal_fraction=Goal.fraction(result.goal,reached)
    result.goal_text=Goal.summary(result.goal,reached)
    result.goal_text_all=Goal.summary(result.goal,reached,0," on all devices")
    return result
end

function Vayana:sessionSeconds(now)
    local timer=self.reading_timer
    local live=timer and timer.session and timer.session.syncId
    local total=0
    for id,seconds in pairs(self.session_counts or {})do if id~=live then total=total+seconds end end
    if live then total=total+math.floor(ReadingTime.preview(timer,now)) end
    return total
end

function Vayana:todaySeconds(now)
    local today=self.settings:readSetting("reading_today")
    local sessions,base={},{}
    if type(today)=="table" and type(today.sessions)=="table" then
        if today.day==os.date("%Y-%m-%d",now) then sessions,base=today.sessions,today.base or {}
        else base=today.sessions end -- nothing counted yet today: earlier totals are the baseline
    end
    local timer=self.reading_timer
    local live=timer and timer.session and timer.session.syncId
    local total=0
    for id,seconds in pairs(sessions)do if id~=live then total=total+math.max(0,seconds-(base[id] or 0))end end
    if live then total=total+math.max(0,math.floor(ReadingTime.preview(timer,now))-(base[live] or 0)) end
    return total
end

-- Nothing while all is well; a short word when something needs attention or waits to upload.
function Vayana:statusSync()
    if not session then return "" end
    if background.library then return "Syncing library… "..(self.library_sync_percent or 0).."%" end
    if background.highlights then return "Syncing highlights… "..self:syncPercent("highlights").."%" end
    if background["highlight-push"] then return "Sending highlights… "..self:syncPercent("highlight-push").."%" end
    if background.position then return "Syncing to Vayana… "..self:syncPercent("position").."%" end
    if auto_worker then return "Syncing to Vayana… "..self:syncPercent("upload").."%" end
    local file=self.ui.document and self.ui.document.file
    local entry=file and position_queue[file]
    if entry and entry.blocked then return entry.blocked=="conflict" and "Review position" or "Refresh book" end
    if self.settings:readSetting("auto_sync_error") or self.settings:readSetting("highlight_error") then return "Sync retrying" end
    -- Usually nothing waits: answer without building the repository key or walking the queue.
    local unsent=next(highlight_queue)~=nil and Highlights.queued(highlight_queue,AutoSync.repository(session)) or 0
    if unsent>0 then return unsent.." unsent" end
    if self.highlight_complete and os.time()<self.highlight_complete then return "Highlights synced · 100%" end
    return ""
end

-- The child reports completed stages through a small file; the UI polls it without blocking.
function Vayana:writeSyncPercent(name,percent)
    pcall(mkdir,self.cache_dir)
    local handle=io.open(self.cache_dir.."/sync-"..name..".progress","wb")
    if handle then handle:write(tostring(percent));handle:close() end
end

function Vayana:syncPercent(name)
    local handle=io.open(self.cache_dir.."/sync-"..name..".progress","rb")
    if not handle then return 0 end
    local value=tonumber(handle:read("*a"));handle:close()
    return math.max(0,math.min(100,math.floor(value or 0)))
end

function Vayana:highlightsComplete()
    self.highlight_complete=os.time()+5
    self:statusChanged()
    UIManager:scheduleIn(5,function()self:statusChanged()end)
end

local STATUS_ITEMS={
    {key="status_session",default="top",label="Session time",timed=true,
        text=function(self,now)return shortMinutes(self:sessionSeconds(now))end},
    {key="status_today",default="bottom",label="Today's reading",timed=true,
        text=function(self,now)return "Today "..shortMinutes(self:todaySeconds(now))end},
    {key="status_sync",default="bottom",label="Sync state",text=function(self)return self:statusSync()end},
    {key="status_pages_read",default="off",label="Pages read this session",text=function(self)return self:readingProgressText("read")end},
    {key="status_percent",default="off",label="Reading percentage",text=function(self)return self:readingProgressText("percent")end},
    {key="status_remaining",default="off",label="Pages remaining",text=function(self)return self:readingProgressText("remaining")end},
    {key="status_time_left",default="off",label="Time left in chapter and book",timed=true,text=function(self)return self:timeLeftText()end},
}
local STATUS_PLACES={top="top",bottom="bottom",off="off"}

function Vayana:resetSessionProgress()
    local ok,locator=pcall(self.capturePosition,self)
    self.session_start_locator=ok and locator or nil
end

function Vayana:readingProgressText(kind)
    local binding=self:currentBinding()
    local current,start=self:quickPanelPages(binding and {format=binding.format,last_synced_cfi=self.session_start_locator})
    local ok,count=pcall(function()return self.ui.document:getPageCount()end)
    if not current or not ok or type(count)~="number" or count<1 then return "" end
    if kind=="read" then return string.format("Read %.0fp",math.max(0,current-(start or current))) end
    if kind=="remaining" then return string.format("%.0fp left",math.max(0,count-current)) end
    local captured,_,fraction=pcall(self.capturePosition,self)
    return string.format("%.0f%%",100*(captured and type(fraction)=="number" and fraction or current/count))
end

-- Seconds per page for the open book: this session's page times, else the pace saved last time.
function Vayana:readingPace()
    local binding=self:currentBinding()
    return ReadingTime.pace(self.reading_timer,binding and binding.page_seconds)
end

-- Time to the end of the chapter and of the book at this reader's pace. Nothing until the pace
-- is known (a few page turns in this book).
function Vayana:timeLeft()
    local pace=self:readingPace()
    if not pace then return end
    local binding=self:currentBinding()
    local current=self:quickPanelPages(binding)
    local ok,count=pcall(function()return self.ui.document:getPageCount()end)
    if not current or not ok or type(count)~="number" or count<1 then return end
    local book=ReadingTime.left(math.max(0,count-current),pace)
    local chapter
    local toc=self.ui.toc
    if toc and toc.getChapterPagesLeft then
        local found,pages=pcall(toc.getChapterPagesLeft,toc,current)
        if found and type(pages)=="number" and pages>=0 then chapter=ReadingTime.left(pages,pace) end
    end
    return chapter,book
end

function Vayana:timeLeftText()
    local chapter,book=self:timeLeft()
    if not book then return "" end
    local style=self.settings:readSetting("status_labels","default")
    local c,b=chapter and ReadingTime.shortLeft(chapter),ReadingTime.shortLeft(book)
    if style=="compact" then return (c and (c.." · ") or "")..b end
    if style=="full" then return (c and ("Chapter "..c.." left · ") or "").."Book "..b.." left" end
    return (c and ("Ch "..c.." · ") or "").."Book "..b
end

-- A book that is not open: from the pace and page count saved when it was last put down.
function Vayana:bookTimeLeft(book)
    if type(book)~="table" or Library.finished(book) then return end
    local binding=self.bindings and self.bindings[self:bookPath(book)]
    if type(binding)~="table" then return end
    local fraction=tonumber(book.readingPercent) or 0
    if type(binding.local_read_at)=="number" and binding.local_read_at>(tonumber(book.lastReadAt) or 0) then
        fraction=tonumber(binding.local_fraction) or fraction
    end
    return ReadingTime.bookLeft(binding,fraction)
end

function Vayana:bookTimeLeftText(book)
    local ok,seconds=pcall(self.bookTimeLeft,self,book)
    return ok and seconds and ReadingTime.longLeft(seconds) or nil
end

-- On a pause: keep this book's pace and page count for the next session and for Desk.
function Vayana:rememberPace()
    local binding=self:currentBinding()
    local timer=self.reading_timer
    if not binding or not timer or #(timer.gaps or {})<ReadingTime.PACE_TURNS then return end
    local pace=ReadingTime.typical(timer)
    local ok,count=pcall(function()return self.ui.document:getPageCount()end)
    if not ok or type(count)~="number" or count<1 then return end
    if binding.page_seconds~=pace or binding.page_count~=count then
        binding.page_seconds,binding.page_count=pace,count
        self:saveSoon()
    end
end

function Vayana:statusItemText(item,now)
    local text
    local style=self.settings:readSetting("status_labels","default")
    if item.key=="status_session" or item.key=="status_today" then
        local seconds=item.key=="status_session" and self:sessionSeconds(now) or self:todaySeconds(now)
        text=(item.key=="status_today" and "Today " or "")..shortMinutes(seconds)
        if self.settings:readSetting("status_hide_zero",false) and seconds<60 then return "" end
        if style=="full" then text=(item.key=="status_session" and "Session " or "Today ")..shortMinutes(seconds)
        elseif style=="compact" then text=(item.key=="status_session" and "S " or "T ")..shortMinutes(seconds) end
    else
        text=item.text(self,now)
        if item.key=="status_sync" and text=="" and self.settings:readSetting("status_show_synced",false) then text=self:idleSyncText() end
    end
    return text
end

function Vayana:idleSyncText()
    if not session then return "Not connected" end
    local binding=self:currentBinding()
    local repository=binding and (binding.repository or self.settings:readSetting("repository_key"))
    local positions=self.settings:readSetting("position_queue",{})
    local times=self.settings:readSetting("reading_time_queue",{})
    local file=self.ui.document and self.ui.document.file
    if type(positions)=="table" and file and positions[file] then return "Pending sync" end
    if type(times)=="table" then
        for _,entry in pairs(times)do if entry.repository==repository then return "Pending sync" end end
    end
    if binding and not binding.last_synced_cfi then return "Not synced yet" end
    return "Synced"
end

local QUICK_BUTTONS={"Sync now","Resume cloud position","Sync status","Sync library",
    "Contents","Bookmarks","Go to page","Search","Reading settings","Desk","Library","Settings",
    "Screenshot","Light","Exit KOReader"}
-- Labels are also the saved keys. Orders, hidden buttons and presets saved by earlier versions use the old ones.
local RENAMED_BUTTONS={["Vayana library"]="Library",["Vayana settings"]="Settings"}

function Vayana:quickButtonOrder()
    local saved=self.settings:readSetting("quick_button_order")
    if type(saved)~="table" then return nil end
    local order={}
    for i,key in ipairs(saved)do order[i]=RENAMED_BUTTONS[key] or key end
    return order
end

function Vayana:quickButtonsHidden()
    local saved=self.settings:readSetting("quick_button_hidden")
    local hidden={}
    if type(saved)=="table" then for key,value in pairs(saved)do hidden[RENAMED_BUTTONS[key] or key]=value end end
    return hidden
end

function Vayana:customizeQuickButtons(rows)
    local order,hidden=self:quickButtonOrder(),self:quickButtonsHidden()
    if not order and next(hidden)==nil then return rows end
    local available,keys,seen={},{},{}
    for _,row in ipairs(rows)do for _,button in ipairs(row)do
        local key=quickKey(button.text);available[key]=button;keys[#keys+1]=key
    end end
    local result,row={},{}
    local function add(key)
        if key=="Close" or seen[key] then return end
        seen[key]=true
        -- Keep Settings reachable even when every optional action is hidden.
        if available[key] and (not hidden[key] or key=="Settings") then
            row[#row+1]=available[key]
            if #row==2 then result[#result+1]=row;row={} end
        end
    end
    for _,key in ipairs(order or {})do add(key)end
    for _,key in ipairs(keys)do add(key)end
    if #row>0 then result[#result+1]=row end
    result[#result+1]={available.Close}
    return result
end

function Vayana:saveCustomization(key,value)
    self.settings:saveSetting(key,value);self.settings:flush()
    self.status_epoch=(self.status_epoch or 0)+1
    self:installStatusItems()
end

function Vayana:customizationChoices(key,default,options)
    local items={}
    for _,option in ipairs(options)do
        local value,label=option[1],option[2]
        items[#items+1]={text=label,checked_func=function()return self.settings:readSetting(key,default)==value end,
            callback=function()self:saveCustomization(key,value)end}
    end
    return items
end

local CUSTOM_DEFAULTS={status_labels="default",status_separator="default",status_hide_zero=false,status_show_synced=false,
    reading_sleep_buffer=120,status_session="top",status_today="bottom",status_sync="bottom",
    status_pages_read="off",status_percent="off",status_remaining="off",status_time_left="off"}
local CUSTOM_TABLES={"status_order_top","status_order_bottom","quick_button_order","quick_button_hidden"}
local function copyCustomization(value)
    if type(value)~="table" then return value end
    local result={};for k,v in pairs(value)do result[k]=copyCustomization(v)end;return result
end

function Vayana:applyCustomizationPreset(name)
    local saved=self.settings:readSetting("custom_preset_"..name)
    if type(saved)~="table" then
        saved=copyCustomization(CUSTOM_DEFAULTS)
        if name=="minimal" then saved.status_today="off";saved.status_hide_zero=true
        else saved.status_pages_read="bottom";saved.status_percent="bottom";saved.status_remaining="bottom";saved.status_time_left="bottom";saved.status_labels="compact" end
    end
    for key,default in pairs(CUSTOM_DEFAULTS)do
        local value=saved[key];if value==nil then value=default end
        self.settings:saveSetting(key,value)
    end
    for _,key in ipairs(CUSTOM_TABLES)do self.settings:saveSetting(key,copyCustomization(saved[key]))end
    self.settings:flush();self.status_epoch=(self.status_epoch or 0)+1;self:installStatusItems()
end

function Vayana:saveCustomizationPreset(name)
    local saved={}
    for key,default in pairs(CUSTOM_DEFAULTS)do saved[key]=self.settings:readSetting(key,default)end
    for _,key in ipairs(CUSTOM_TABLES)do saved[key]=copyCustomization(self.settings:readSetting(key))end
    self.settings:saveSetting("custom_preset_"..name,saved);self.settings:flush()
end

function Vayana:customizationMenu()
    local items={
        {text="Text labels",sub_item_table=self:customizationChoices("status_labels","default",{{"default","Default"},{"full","Full labels"},{"compact","Short labels"}})},
        {text="Vayana item separators",sub_item_table=self:customizationChoices("status_separator","default",{{"default","Follow KOReader"},{" · ","Dots"},{" | ","Vertical lines"},{"  ","Spaces"}})},
        {text="Sleep buffer",sub_item_table=self:customizationChoices("reading_sleep_buffer",120,{{0,"Reset immediately"},{30,"30 seconds"},{120,"2 minutes"},{300,"5 minutes"},{600,"10 minutes"}})},
    }
    for _,option in ipairs({{"status_hide_zero","Hide reading time below one minute"},{"status_show_synced","Show Synced when nothing is pending"}})do
        local key,label=option[1],option[2]
        items[#items+1]={text=label,checked_func=function()return self.settings:readSetting(key,false)end,
            callback=function()self:saveCustomization(key,not self.settings:readSetting(key,false))end}
    end
    local buttons={}
    for _,label in ipairs(QUICK_BUTTONS)do
        local key=label
        buttons[#buttons+1]={text=label,enabled=label~="Settings",
            checked_func=function()return not self:quickButtonsHidden()[key]end,
            callback=function()
                local hidden=self:quickButtonsHidden()
                hidden[key]=not hidden[key];self:saveCustomization("quick_button_hidden",hidden)
            end}
    end
    table.insert(buttons,1,{text="Arrange buttons",callback=function()
        local list,seen={},{}
        local valid={};for _,key in ipairs(QUICK_BUTTONS)do valid[key]=true end
        for _,source in ipairs({self:quickButtonOrder() or {},QUICK_BUTTONS})do
            for _,key in ipairs(source)do if valid[key] and not seen[key] then seen[key]=true;list[#list+1]={text=key,label=key}end end
        end
        UIManager:show(require("ui/widget/sortwidget"):new{title="Arrange quick-panel buttons",item_table=list,callback=function()
            local order={};for _,item in ipairs(list)do order[#order+1]=item.label end
            self:saveCustomization("quick_button_order",order)
        end})
    end})
    items[#items+1]={text="Quick-panel buttons",sub_item_table=buttons}
    items[#items+1]={text="Reading progress items",sub_item_table_func=function()return {
        {text="Top bar",sub_item_table=self:vayanaStatusToggles("top")},
        {text="Bottom bar",sub_item_table=self:vayanaStatusToggles("bottom")}}end}
    local presets={}
    for _,option in ipairs({{"minimal","Minimal"},{"stats","Reading stats"}})do
        local key,label=option[1],option[2]
        presets[#presets+1]={text="Apply "..label,callback=function()self:applyCustomizationPreset(key)end}
        presets[#presets+1]={text="Save current as "..label,callback=function()self:saveCustomizationPreset(key)end}
    end
    items[#items+1]={text="Presets",sub_item_table=presets}
    items[#items+1]={text="Classic Desk and Library layout",checked_func=function()return self:classicLayout()end,
        callback=function()self:toggleClassicLayout()end}
    return items
end

function Vayana:statusPlace(item)
    return STATUS_PLACES[self.settings:readSetting(item.key,item.default)] or item.default
end

function Vayana:orderedStatusItems(place)
    local items,seen,bykey={},{},{}
    for _,item in ipairs(STATUS_ITEMS)do bykey[item.key]=item end
    local saved=self.settings:readSetting("status_order_"..place)
    if type(saved)=="table" then
        for _,key in ipairs(saved)do
            local item=bykey[key]
            if item and not seen[key] then
                seen[key]=true
                if self:statusPlace(item)==place then items[#items+1]=item end
            end
        end
    end
    for _,item in ipairs(STATUS_ITEMS)do
        if not seen[item.key] and self:statusPlace(item)==place then items[#items+1]=item end
    end
    return items
end

function Vayana:arrangeStatusItems(place)
    local items={}
    for _,item in ipairs(self:orderedStatusItems(place))do items[#items+1]={text=item.label,label=item.key}end
    if #items<2 then return end
    local SortWidget=require("ui/widget/sortwidget")
    UIManager:show(SortWidget:new{
        title="Arrange Vayana items · "..(place=="top" and "Top bar" or "Bottom bar"),
        item_table=items,
        callback=function()
            local order={}
            for _,item in ipairs(items)do order[#order+1]=item.label end
            self.settings:saveSetting("status_order_"..place,order)
            self.settings:flush()
            self:installStatusItems()
        end,
    })
end

function Vayana:statusOrderMenuItem(place)
    return {text="Arrange Vayana items",keep_menu_open=true,
        enabled_func=function()return #self:orderedStatusItems(place)>1 end,
        callback=function()self:arrangeStatusItems(place)end}
end

-- KOReader's top bar ("Alt status bar"): the EPUB engine's status line, in page mode only. It is
-- off by default in KOReader; top items then show at the bottom.
function Vayana:topBarSupported()
    local ui=self.ui
    return ui.crelistener~=nil and ui.crelistener.addAdditionalHeaderContent~=nil and ui.document~=nil
        and type(ui.document.configurable)=="table" and ui.view~=nil and ui.view.view_mode=="page"
end

function Vayana:headerAvailable()
    return self:topBarSupported() and self.ui.document.configurable.status_line==0
end

-- What KOReader's own Alt status bar switch does (bottom menu, gear tab), and, like its "set as
-- default", for books opened later too. 0 means on, 1 off: the engine's convention.
function Vayana:setTopBar(on)
    if not self:topBarSupported() then return false end
    local value=on and 0 or 1
    self.ui.document.configurable.status_line=value
    self.ui:handleEvent(Event:new("SetStatusLine",value))
    if G_reader_settings then G_reader_settings:saveSetting("copt_status_line",value) end
    -- KOReader stores the top bar in each book's own settings once it has been opened, so its default
    -- reaches only new books. Vayana remembers the choice and applies it to every Vayana EPUB.
    self.settings:saveSetting("top_bar",on and "on" or "off")
    self.settings:flush()
    return true
end

function Vayana:applyTopBarChoice()
    local choice=self.settings:readSetting("top_bar")
    if (choice~="on" and choice~="off") or not self:currentBinding() or not self:topBarSupported() then return false end
    local value=choice=="on" and 0 or 1
    if self.ui.document.configurable.status_line==value then return false end
    self.ui.document.configurable.status_line=value
    self.ui:handleEvent(Event:new("SetStatusLine",value))
    return true
end

function Vayana:hasTopItems()
    for _,item in ipairs(STATUS_ITEMS)do if self:statusPlace(item)=="top" then return true end end
    return false
end

-- Asked once, on the first Vayana EPUB with top items while KOReader's top bar is off.
function Vayana:offerTopBar()
    if self.settings:readSetting("top_bar_offered") or self.settings:readSetting("top_bar")
        or self.awaiting_resume or not self:topBarSupported()
        or self:headerAvailable() or not self:currentBinding() or not self:hasTopItems() then return false end
    self.settings:saveSetting("top_bar_offered",true)
    self.settings:flush()
    UIManager:show(ConfirmBox:new{
        text="KOReader's top status bar is off, so Vayana's session reading time shows at the bottom with the other items."
            .."\n\nTurn on the top status bar? KOReader shows its own top-bar items there too, such as the time and battery."
            .."\n\nYou can change this later under Vayana → Status bar.",
        ok_text="Turn on", cancel_text="Not now",
        ok_callback=function()self:setTopBar(true)end,
    })
    return true
end

function Vayana:refreshStatusBars()
    if not UIManager.broadcastEvent then return end
    UIManager:broadcastEvent(Event:new("UpdateHeader"))
    UIManager:broadcastEvent(Event:new("RefreshAdditionalContent"))
end

-- The sync state changes after uploads, failures and new highlights, not only on page turns. When it
-- does and it is in the bottom bar, only that bar is redrawn (a small partial refresh); the top bar
-- is left alone, since KOReader redraws the whole page to update it.
function Vayana:restoreSyncFooter()
    local saved=self.sync_footer
    if not saved then return end
    self.sync_footer=nil
    saved.footer.has_no_mode=saved.has_no_mode
    saved.footer:applyFooterMode(saved.mode)
    saved.footer:onUpdateFooter(true)
end

function Vayana:statusChanged()
    if not self.reader_ready then return end
    local ok,text=pcall(self.statusSync,self)
    if not ok then return end
    local footer=self.ui.view and self.ui.view.footer
    local running=background.position or background.highlights or background["highlight-push"] or auto_worker
        or text=="Highlights synced · 100%"
    -- Active progress must not depend on the optional External content mode, its width,
    -- or the user's saved Sync state placement. Temporarily use the footer's text area.
    if footer and footer.applyFooterMode and footer.onUpdateFooter then
        if running then
            if not self.sync_footer then
                self.sync_footer={footer=footer,mode=footer.mode,has_no_mode=footer.has_no_mode}
                if footer.mode_list then footer:applyFooterMode(footer.mode_list.additional_content) end
            end
            footer.has_no_mode=false
            footer.genFooterText=function()return self:statusSync()end
            if text~=self.shown_sync then footer:onUpdateFooter(true) end
            self.shown_sync=text
            return
        elseif self.sync_footer then
            self:restoreSyncFooter()
        end
    end
    if text==self.shown_sync then return end
    self.shown_sync=text
    local bottom=false
    for _,item in ipairs(STATUS_ITEMS)do
        if item.key=="status_sync" and self:statusPlace(item)=="bottom" then bottom=true end
    end
    if bottom and footer and footer.onRefreshAdditionalContent then pcall(footer.onRefreshAdditionalContent,footer) end
end

function Vayana:removeStatusItems()
    for _,entry in ipairs(self.status_funcs or {})do
        pcall(function()
            if entry.where=="top" then self.ui.crelistener:removeAdditionalHeaderContent(entry.fn)
            else self.ui.view.footer:removeAdditionalFooterContent(entry.fn) end
        end)
    end
    self.status_funcs={}
end

-- Vayana books only: their reading time and sync state are what the items show.
function Vayana:installStatusItems()
    self:removeStatusItems()
    if not self:currentBinding() then return end
    local footer=self.ui.view and self.ui.view.footer
    local separator=self.settings:readSetting("status_separator","default")
    local custom=separator==" · " or separator==" | " or separator=="  "
    local groups={top={},bottom={}}
    local ordered=self:orderedStatusItems("top")
    for _,item in ipairs(self:orderedStatusItems("bottom"))do ordered[#ordered+1]=item end
    for _,item in ipairs(ordered)do
        local where=self:statusPlace(item)
        if where=="top" and not self:headerAvailable() then where="bottom" end
        -- KOReader asks for the text on every bar redraw (page turns, the clock each minute, menus,
        -- battery changes, and more than once per render to fit the width). Reading times change
        -- with page turns, so they are worked out once per page and at most once a minute otherwise.
        local cached,cached_epoch,cached_at
        local fn=function()
            local now=os.time()
            local text
            if item.timed and cached and cached_epoch==self.status_epoch and now>=cached_at and now-cached_at<60 then
                text=cached
            else
                local ok,value=pcall(self.statusItemText,self,item,now)
                text=ok and value or ""
                if item.timed then cached,cached_epoch,cached_at=text,self.status_epoch,now end
            end
            -- KOReader spaces top-bar items only when it shows the page number or count; otherwise
            -- Vayana's text would run into the next item or the percentage ("3m45%").
            if where=="top" and text~="" and not custom then
                local listener=self.ui.crelistener
                if not (listener and (listener.page_number==1 or listener.page_count==1)) then text=text.."  " end
            end
            return text
        end
        if custom and groups[where] then
            groups[where][#groups[where]+1]=fn
        elseif where=="top" then
            self.ui.crelistener:addAdditionalHeaderContent(fn)
            self.status_funcs[#self.status_funcs+1]={where=where,fn=fn}
        elseif where=="bottom" and footer and footer.addAdditionalFooterContent then
            footer:addAdditionalFooterContent(fn)
            self.status_funcs[#self.status_funcs+1]={where=where,fn=fn}
        end
    end
    if custom then
        for _,where in ipairs({"top","bottom"})do
            local functions=groups[where]
            if #functions>0 then
                local fn=function()
                    local texts={}
                    for _,get in ipairs(functions)do local text=get();if text and text~="" then texts[#texts+1]=text end end
                    local text=table.concat(texts,separator)
                    return where=="top" and text~="" and text.."  " or text
                end
                if where=="top" then self.ui.crelistener:addAdditionalHeaderContent(fn)
                elseif footer and footer.addAdditionalFooterContent then footer:addAdditionalFooterContent(fn)end
                self.status_funcs[#self.status_funcs+1]={where=where,fn=fn}
            end
        end
    end
    local ok,text=pcall(self.statusSync,self)
    self.shown_sync=ok and text or nil
    self:refreshStatusBars()
end

-- KOReader's bottom bar shows one item at a time unless "Show all selected items at once" is on
-- (off by default). Vayana's bottom items are then one more page, reached only by tapping the bar.
function Vayana:bottomItemsHidden()
    local view=self.ui.view
    local footer=view and view.footer
    if not footer or type(footer.settings)~="table" then return false end
    local bottom=false
    for _,entry in ipairs(self.status_funcs or {})do if entry.where=="bottom" then bottom=true end end
    if not bottom then return false end
    if view.footer_visible==false then return true end
    if footer.settings.all_at_once then return false end
    return not (footer.mode_list and footer.mode==footer.mode_list.additional_content)
end

-- What KOReader's own "Show all selected items at once" toggle does; also shows the bar if hidden.
function Vayana:setAllFooterItems(on)
    local view=self.ui.view
    local footer=view and view.footer
    if not footer or type(footer.settings)~="table" or not footer.updateFooterTextGenerator then return false end
    local was_visible,old_mode=view.footer_visible,footer.mode
    footer.settings.all_at_once=on and true or false
    if footer.set_has_no_mode then footer:set_has_no_mode() end
    -- With all-at-once off, this also picks the first enabled item as the bar's mode.
    footer:updateFooterTextGenerator()
    if footer.applyFooterMode then
        if on and view.footer_visible==false and footer.mode_list then footer:applyFooterMode(footer.mode_list.page_progress)
        else footer:applyFooterMode() end
    end
    if footer.mode~=old_mode and G_reader_settings then G_reader_settings:saveSetting("reader_footer_mode",footer.mode) end
    -- A bar that appears or disappears changes the page height: KOReader re-lays out the page then.
    if footer.refreshFooter then footer:refreshFooter(true,view.footer_visible~=was_visible) end
    return true
end

-- Asked once, on the first Vayana book whose items would be hidden; never over the resume prompt.
function Vayana:offerStatusBarFix()
    -- One question per book: the top bar is offered when the bottom bar needs nothing.
    if self.settings:readSetting("status_bar_offered") or self.awaiting_resume or not self:bottomItemsHidden() then
        return self:offerTopBar()
    end
    self.settings:saveSetting("status_bar_offered",true)
    self.settings:flush()
    UIManager:show(ConfirmBox:new{
        text="Vayana adds today's reading time and sync state to KOReader's bottom status bar, but the bar "
            .."shows one item at a time, so you would see them only by tapping it.\n\nShow all status bar items at once?"
            .."\n\nYou can change this later under Vayana → Status bar.",
        ok_text="Show all", cancel_text="Not now",
        ok_callback=function()self:setAllFooterItems(true)end,
    })
    return true
end

-- KOReader's own bottom bar items, taken from the Status bar menu KOReader builds, so each toggle does exactly
-- what it does there (redraw, page margin, auto refresh). Nil outside a book or on a KOReader without it.
-- Also KOReader's Progress bar submenu (show it, chapter bar, position, chapter markers): the bar is not
-- a text item, so without it the bar could not be hidden from Vayana's menu. Nil for either when missing.
local function koreaderText(text)
    local ok,gettext=pcall(require,"gettext")
    return ok and type(gettext)=="function" and gettext(text) or text
end

function Vayana:koreaderFooterMenus()
    local footer=self.ui and self.ui.view and self.ui.view.footer
    if type(footer)~="table" or not footer.addToMainMenu or not footer.textOptionTitles then return nil,nil end
    local ok,items,progress,arrange=pcall(function()
        local menu={}
        footer:addToMainMenu(menu)
        local first=footer:textOptionTitles("page_progress")
        local progress_title,items,progress,arrange=koreaderText("Progress bar")
        for _,entry in ipairs(menu.status_bar and menu.status_bar.sub_item_table or {})do
            local list=entry.sub_item_table
            if type(list)=="table" and type(list[1])=="table" then
                if not items and list[1].text_func and list[1].text_func()==first then items=list
                elseif not progress and entry.text==progress_title then progress={text=entry.text,sub_item_table=list} end
            end
            if entry.text==koreaderText("Configure items") and type(list)=="table" then
                for _,option in ipairs(list)do
                    if option.text==koreaderText("Arrange items in status bar") then arrange=option;break end
                end
            end
        end
        return items,progress,arrange
    end)
    if not ok then return nil,nil end
    return items,progress,arrange
end

-- KOReader's own top bar (Alt status bar) items, from its own menu, without its About entry. EPUBs only.
function Vayana:koreaderHeaderItems()
    local listener=self.ui and self.ui.crelistener
    if type(listener)~="table" or not listener.getAltStatusBarMenu then return nil end
    local ok,menu=pcall(listener.getAltStatusBarMenu,listener)
    if not ok or type(menu)~="table" or type(menu.sub_item_table)~="table" then return nil end
    local items={}
    for index,item in ipairs(menu.sub_item_table)do if index>1 then items[#items+1]=item end end
    return items
end

-- Vayana's items as checkboxes in one bar's menu: ticking moves an item to this bar, unticking turns it off.
function Vayana:vayanaStatusToggles(place)
    local items={}
    for _,item in ipairs(STATUS_ITEMS)do
        items[#items+1]={text=item.label.." (Vayana)",
            checked_func=function()return self:statusPlace(item)==place end,
            callback=function()
                self.settings:saveSetting(item.key,self:statusPlace(item)==place and "off" or place)
                self.settings:flush()
                self:installStatusItems()
            end}
    end
    return items
end

local function appendGroup(items,group)
    if #group==0 then return end
    if #items>0 then items[#items].separator=true end
    for _,item in ipairs(group)do items[#items+1]=item end
end

function Vayana:topStatusMenu()
    local items={{text="Show top status bar (EPUB)",keep_menu_open=true,
        enabled_func=function()return self:topBarSupported()end,
        checked_func=function()return self:headerAvailable()end,
        callback=function()self:setTopBar(not self:headerAvailable())end}}
    items[#items+1]=self:statusOrderMenuItem("top")
    appendGroup(items,self:vayanaStatusToggles("top"))
    appendGroup(items,self:koreaderHeaderItems() or {{text="Open an EPUB to choose KOReader's top bar items",enabled=false}})
    return items
end

function Vayana:bottomStatusMenu()
    local function footerSettings()local f=self.ui.view and self.ui.view.footer;return f and type(f.settings)=="table" and f.settings end
    local items={{text="Show all bottom bar items at once",keep_menu_open=true,
        enabled_func=function()return footerSettings() and true or false end,
        checked_func=function()local f=footerSettings();return f and f.all_at_once==true or false end,
        callback=function()local f=footerSettings();if f then self:setAllFooterItems(not f.all_at_once)end end}}
    local koreader_items,progress,arrange=self:koreaderFooterMenus()
    if progress then items[#items+1]=progress end
    if arrange then items[#items+1]=arrange end
    items[#items+1]=self:statusOrderMenuItem("bottom")
    appendGroup(items,self:vayanaStatusToggles("bottom"))
    appendGroup(items,koreader_items or {{text="Open a book to choose KOReader's bottom bar items",enabled=false}})
    return items
end

function Vayana:statusMenu()
    return {
        {text="Top status bar",sub_item_table_func=function()return self:topStatusMenu()end},
        {text="Bottom status bar",sub_item_table_func=function()return self:bottomStatusMenu()end},
        {text="About these items",keep_menu_open=true,callback=function()
            self:message("Top status bar and Bottom status bar list every item each bar can show: KOReader's own "
                .."(clock, battery, pages, chapter and more) and Vayana's session time, today's reading and sync state. "
                .."Tick an item to show it in that bar. Arrange Vayana items changes their order within each bar "
                .."when two or more are selected. KOReader's built-in top items have a fixed layout.\n\n"
                .."The top bar is KOReader's Alt status bar, which exists only in EPUBs in page mode; when it is off, "
                .."or in PDFs, Vayana's top items show at the bottom instead. Show top status bar turns it on for this "
                .."book and books you open later. Vayana's bottom items show as the bottom bar's External content item, "
                .."which you can move with Bottom status bar → Arrange items in status bar. KOReader shows one "
                .."bottom item at a time unless Show all bottom bar items at once is on. Bottom status bar → "
                .."Progress bar holds KOReader's progress bar settings: hide the bar, or move it above, beside or below the items.\n\n"
                .."Session and today's time count page turns only, and update as you turn pages. "
                .."Sync state shows only when changes wait to upload or something needs attention.")
        end},
    }
end

-- Turning KOReader's top bar on or off, or switching page and scroll mode (scroll mode has no top
-- bar), moves top items between the bars.
function Vayana:onSetStatusLine()
    if not self.reader_ready then return end
    UIManager:nextTick(function()self:installStatusItems()end)
end
Vayana.onSetViewMode=Vayana.onSetStatusLine

-- Reading light ---------------------------------------------------------------------------------
-- On opening a book, the front light is set to one level (KOReader's own 0-24 scale, as in its
-- frontlight panel). Changes while reading are left alone.
-- In the daytime (9:00 to 18:00 unless changed; on by default) the light is turned off instead.
-- Waking the Kindle always turns the light on at WAKE_LIGHT, and so does Vayana's PIN while it is entered.

local WAKE_LIGHT=10
local LIGHT_LEVELS={2,4,6,8,10,12,16,20,24}
local DAY_START,DAY_END=9,18

-- Whole hours, 0-23 for the start and 1-24 for the end. A start after the end spans midnight.
function Vayana:daytimeHours()
    local start=math.floor(tonumber(self.settings:readSetting("light_day_start",DAY_START)) or DAY_START)
    local finish=math.floor(tonumber(self.settings:readSetting("light_day_end",DAY_END)) or DAY_END)
    if start<0 or start>23 then start=DAY_START end
    if finish<1 or finish>24 then finish=DAY_END end
    return start,finish
end

function Vayana:daytimeText()
    local start,finish=self:daytimeHours()
    return string.format("%d:00 to %d:00",start,finish)
end

local function inHours(hour,start,finish)
    if start<finish then return hour>=start and hour<finish end
    if start>finish then return hour>=start or hour<finish end
    return false
end

function Vayana:daytimeLightOff()
    return self.settings:readSetting("light_off_daytime",true)~=false
end

-- "off" in the daytime when that is on, otherwise the reading level, or nil to leave the light alone.
function Vayana:lightTarget(now)
    if self:daytimeLightOff() then
        local hour=os.date("*t",now or os.time()).hour
        if inHours(hour,self:daytimeHours()) then return "off" end
    end
    return self:readingLight()
end

function Vayana:readingLight()
    local level=tonumber(self.settings:readSetting("reading_light",6))
    return level and level>0 and math.floor(level) or nil
end

function Vayana:readingLightLabel()
    local level=self:readingLight()
    local label=level and ("Reading light: "..level) or "Reading light: don't change"
    local start,finish=self:daytimeHours()
    return self:daytimeLightOff() and (label..", off "..start.."–"..finish) or label
end

local function frontlight()
    local ok,Device=pcall(require,"device")
    if not ok or type(Device)~="table" or not Device.hasFrontlight or not Device:hasFrontlight() then return end
    local powerd=Device:getPowerDevice()
    if type(powerd)~="table" or not powerd.setIntensity then return end
    return powerd
end

-- A level picked from the menu is shown at once, even in the daytime: the daytime rule acts only on
-- opening a book. "Don't change" leaves the light as it is.
function Vayana:setReadingLight(level)
    self.settings:saveSetting("reading_light",level or 0)
    self.settings:flush()
    if level then self:applyReadingLight(level) end
end

function Vayana:readingLightMenu()
    local items={{text="Don't change",checked_func=function()return self:readingLight()==nil end,
        callback=function()self:setReadingLight(nil)end}}
    local powerd=frontlight()
    if powerd then
        local current=powerd:frontlightIntensity()
        if current and current>0 then
            items[#items+1]={text="Use current brightness ("..current..")",callback=function()self:setReadingLight(current)end}
        end
    end
    for _,level in ipairs(LIGHT_LEVELS)do
        items[#items+1]={text="Light "..level,checked_func=function()return self:readingLight()==level end,
            callback=function()self:setReadingLight(level)end}
    end
    items[#items].separator=true
    items[#items+1]={text_func=function()return "Light off from "..self:daytimeText()end,keep_menu_open=true,
        help_text="When you open a book in these hours, the light is turned off. "
            .."At other times it is set to the reading light level above. "
            .."Waking the Kindle always sets the light to "..WAKE_LIGHT..".",
        checked_func=function()return self:daytimeLightOff()end,
        callback=function()
            self.settings:saveSetting("light_off_daytime",not self:daytimeLightOff())
            self.settings:flush()
        end}
    items[#items+1]={text_func=function()return "Daytime hours: "..self:daytimeText()end,keep_menu_open=true,
        callback=function(menu)self:editDaytimeHours(function()if menu and menu.updateItems then menu:updateItems()end end)end}
    return items
end

-- KOReader's two-number picker: start hour and end hour.
function Vayana:editDaytimeHours(changed)
    local start,finish=self:daytimeHours()
    local ok,DoubleSpinWidget=pcall(require,"ui/widget/doublespinwidget")
    if not ok then self:message("This KOReader cannot change the hours.");return end
    UIManager:show(DoubleSpinWidget:new{
        title_text="Light off during",info_text="From the first hour until the second. A start after the end spans midnight.",
        left_text="From",left_min=0,left_max=23,left_value=start,left_default=DAY_START,left_wrap=true,
        right_text="Until",right_min=1,right_max=24,right_value=finish,right_default=DAY_END,right_wrap=true,
        is_range=true,unit=":00",
        callback=function(left,right)
            self.settings:saveSetting("light_day_start",left)
            self.settings:saveSetting("light_day_end",right)
            self.settings:flush()
            if changed then changed()end
        end,
    })
end

-- The quick panel's light button: off when on; when off, the reading level (or 10 with "Don't change").
function Vayana:lightIsOn()
    local powerd=frontlight()
    return powerd~=nil and powerd:isFrontlightOn()==true
end

function Vayana:toggleLight()
    local powerd=frontlight()
    if not powerd then self:message("This Kindle has no front light control here.");return end
    if powerd:isFrontlightOn() then self:setLight(powerd,"off") else self:setLight(powerd,self:readingLight() or 10) end
end

-- Set the light for reading; the same calls as KOReader's own brightness control. level: a level
-- chosen just now; otherwise what the time of day calls for.
function Vayana:applyReadingLight(level)
    level=level or self:lightTarget()
    if not level or suspended or not self.ui or not self.ui.document then return end
    local powerd=frontlight()
    if not powerd then return end
    -- A book opened behind the keypad gets its light once the PIN is entered.
    if pinShown() then pin.light=level;return end
    self:setLight(powerd,level)
end

-- On waking, at any hour and on any screen. KOReader then restores what it finds set here; the Kindle's own
-- software may still put back an older level, so it is sent once more, unless it was changed meanwhile.
function Vayana:wakeLight()
    pin.light=nil
    self:cancelReadingLight()
    local powerd=frontlight()
    if not powerd then return end
    self:setLight(powerd,WAKE_LIGHT)
    self.light_task=function()
        self.light_task=nil
        if not suspended and powerd.setIntensityHW and powerd:isFrontlightOn() and powerd:frontlightIntensity()==WAKE_LIGHT then
            pcall(powerd.setIntensityHW,powerd,WAKE_LIGHT)
        end
    end
    UIManager:scheduleIn(2,self.light_task)
end

-- The keypad is lit; the light from before comes back after it, unless it was changed meanwhile.
function Vayana:beginPinLight()
    local powerd=frontlight()
    if not powerd then return end
    if pin.light==nil then pin.light=powerd:isFrontlightOn() and powerd:frontlightIntensity() or "off" end
    self:setLight(powerd,WAKE_LIGHT)
end

function Vayana:endPinLight()
    if not pin.light or suspended or pinShown() then return end
    local before=pin.light
    pin.light=nil
    local powerd=frontlight()
    if powerd and powerd:isFrontlightOn() and powerd:frontlightIntensity()==WAKE_LIGHT then self:setLight(powerd,before) end
end

-- level: a number on KOReader's scale, or "off".
function Vayana:setLight(powerd,level)
    if level=="off" then
        if not powerd:isFrontlightOn() or not powerd.turnOffFrontlight then return end
        pcall(function()
            powerd:turnOffFrontlight()
            -- Keep it off across KOReader's own restore after the next sleep.
            if powerd.updateResumeFrontlightState then powerd:updateResumeFrontlightState() end
        end)
        return
    end
    level=math.max((powerd.fl_min or 0)+1,math.min(powerd.fl_max or level,level))
    if powerd:isFrontlightOn() and powerd:frontlightIntensity()==level then return end
    pcall(function()
        powerd:setIntensity(level)
        if not powerd:isFrontlightOn() and powerd.turnOnFrontlight then powerd:turnOnFrontlight() end
        -- Keep it on across KOReader's own restore after the next sleep.
        if powerd.updateResumeFrontlightState then powerd:updateResumeFrontlightState() end
    end)
end

function Vayana:scheduleReadingLight(delay)
    if self.light_task then UIManager:unschedule(self.light_task) end
    if not self:lightTarget() then self.light_task=nil;return end
    self.light_task=function()self.light_task=nil;self:applyReadingLight()end
    UIManager:scheduleIn(delay,self.light_task)
end

function Vayana:cancelReadingLight()
    if self.light_task then UIManager:unschedule(self.light_task);self.light_task=nil end
end

function Vayana:onReaderReady()
    self:keepWifi()
    self:scheduleReadingLight(1)
    self.session_counts={}
    self:resetSessionProgress()
    self.reader_ready=true
    local style_ok,style_error=pcall(ReadingStyle.apply,self)
    if not style_ok then self:logError("Reading style: "..tostring(style_error)) end
    pcall(self.installWordCard,self)
    self.reading_paused=false
    -- KOReader opened a Vayana book by itself (its last book, or its file browser).
    if self:pinLocked() then UIManager:nextTick(function()if self.reader_ready then self:coverWithPin() end end) end
    self.last_observed_page=nil
    self:startReadingTimer()
    self:rememberObservedPosition()
    self:scheduleAutoSync(false)
    self:scheduleHighlightPull()
    pcall(self.applyTopBarChoice,self)
    pcall(self.installStatusItems,self)
    -- Later than the resume prompt below, which comes first.
    UIManager:scheduleIn(2,function()if self.reader_ready and self.ui.document then pcall(self.offerReaderTips,self)end end)
    -- Opened from the Highlights page: go to the passage, without asking about the cloud position.
    -- A jump whose opening was cancelled or failed is dropped, not kept for a later opening.
    if pending_jump and os.time()-(pending_jump.at or 0)>JUMP_MAX_AGE then pending_jump=nil end
    local jump=pending_jump and self.ui.document and pending_jump.path==self.ui.document.file and pending_jump or nil
    if jump then
        pending_jump=nil
        UIManager:nextTick(function()if self.ui.document then pcall(self.gotoHighlight,self,jump)end end)
    end
    if pending_open and self.ui.document and pending_open.path == self.ui.document.file then
        local book, offer = pending_open.book, pending_open.offer
        pending_open = nil
        if offer and not jump and type(book.lastLocator) == "string" and book.lastLocator ~= "" then
            self.awaiting_resume=true
            position_prompt=true
            self:stopAutomaticWorker()
            self:onReadingPaused()
            UIManager:show(ConfirmBox:new{
                text = "Resume Vayana's saved reading position?",
                ok_text = "Resume", cancel_text = "Keep Kindle position",
                ok_callback = function() self.awaiting_resume=false;position_prompt=false;self:resume(book);self:rememberObservedPosition();self:onReadingResumed();self:scheduleAutoSync(false) end,
                cancel_callback = function()self:keepKindlePosition(book)end,
            })
        end
    end
end

------------------------------------------------------------------------------- Highlights page

-- Each Vayana book on this Kindle with its KOReader annotations: the open book's live list,
-- the others from their sidecar files. Books not downloaded have none here.
function Vayana:highlightEntries()
    local by_id={}
    for _,book in ipairs(self:cachedLibrary() or {})do if type(book)=="table" and book.syncId then by_id[book.syncId]=book end end
    local open_file=self.ui and self.ui.document and self.ui.document.file
    local entries={}
    for path,binding in pairs(self.bindings or {})do
        if type(binding)=="table" and lfs.attributes(path,"mode")=="file" then
            local annotations
            if path==open_file and self.ui.annotation then
                annotations=self.ui.annotation.annotations
            else
                local ok,value=pcall(function()
                    local DocSettings=require("docsettings")
                    return DocSettings:open(path):readSetting("annotations")
                end)
                annotations=ok and value or nil
            end
            local book=by_id[binding.syncId]
            entries[#entries+1]={path=path,book=book,annotations=annotations,
                title=book and book.title or (path:match("([^/]+)$") or path),author=book and book.author}
        end
    end
    return entries
end

-- In the open book: go to a passage, keeping the place left in KOReader's back stack.
function Vayana:gotoHighlight(target)
    pcall(function()self.ui.link:addCurrentLocationToStack()end)
    if type(target.pos0)=="string" then
        self.ui:handleEvent(Event:new("GotoXPointer",target.pos0,target.pos0))
    else
        local page=tonumber(target.page) or (type(target.pos0)=="table" and tonumber(target.pos0.page))
        if page then self.ui:handleEvent(Event:new("GotoPage",page)) end
    end
end

-- Close the Vayana pages, then show the passage: at once in the open book, or by opening its book.
function Vayana:openHighlight(group,item)
    local target={path=group.path,pos0=item.pos0,page=item.page}
    if self.close_details then self.close_details() end
    if self.close_library then self.close_library() end
    if self.close_settings then self.close_settings() end
    if self.ui.document and self.ui.document.file==group.path then
        if self.close_desk then self.close_desk() end
        self.vayana_page=nil
        self:gotoHighlight(target)
        self:onReadingResumed()
        return
    end
    if not group.book then self:message("This book is no longer in your Vayana library.");return end
    target.at=os.time()
    pending_jump=target
    self:openBook(group.book,group.path)
end

function Vayana:highlightsPage()
    local Menu=require("ui/widget/menu")
    local groups,total=HighlightList.groups(self:highlightEntries())
    if #groups==0 then
        UIManager:show(InfoMessage:new{text="No highlights yet.\n\nHighlights and notes you make in Vayana books on this Kindle show here, and Android's once a book has synced them.",timeout=6})
        return
    end
    local menu
    -- A passage opens a preview over the page: the list stays (KOReader's Menu closes after a choice).
    local function preview(group,item)
        menu.keep_open=true
        local full=HighlightList.snippet(item.text,600)
        if item.note then full=full.."\n\n✎ "..HighlightList.snippet(item.note,300) end
        if item.chapter then full=item.chapter.."\n\n"..full end
        UIManager:show(ConfirmBox:new{text=full,ok_text="Go to highlight",cancel_text="Close",
            ok_callback=function()
                if menu then UIManager:close(menu);menu=nil end
                self:openHighlight(group,item)
            end})
    end
    local items={}
    for _,group in ipairs(groups)do
        local passages={}
        for _,item in ipairs(group.items)do
            passages[#passages+1]={text=HighlightList.snippet(item.text,120),mandatory=item.note and "✎" or nil,
                choose=function()preview(group,item)end}
        end
        -- Opening a book's list is KOReader's own sub-list, with its back arrow to the books.
        items[#items+1]={text=group.title,mandatory=HighlightList.countText(group.count,group.notes),sub_item_table=passages}
    end
    menu=Menu:new{vayana_window=true,title="Highlights · "..total.." in "..#groups..(#groups==1 and " book" or " books"),
        item_table=items,covers_fullscreen=true,is_borderless=true,is_popout=false,
        onMenuChoice=function(_,item)if item.choose then item.choose()end;return true end,
        close_callback=function()
            if menu and menu.keep_open then menu.keep_open=nil;return end
            if menu then UIManager:close(menu);menu=nil end
        end}
    self.highlights_menu=menu
    UIManager:show(menu)
    return menu
end

-- At most one question per book opening: the status bar ones first, then the corner shortcut.
function Vayana:offerReaderTips()
    if not self:offerStatusBarFix() then self:offerCornerShortcut() end
end

function Vayana:keepKindlePosition(book)
    self.awaiting_resume=false;position_prompt=false
    local binding=self:currentBinding()
    if binding then
        binding.baseline=math.max(binding.baseline or 0,Protocol.progressStamp(book))
        local queued=position_queue[self.ui.document.file]
        if queued and queued.syncId==binding.syncId and queued.sha256==binding.sha256 then
            queued.baseline=binding.baseline;queued.blocked=nil
        end
        self:save()
    end
    self:rememberObservedPosition();self:onReadingResumed();self:scheduleAutoSync(false)
end

function Vayana:resume(book)
    self:stopAutomaticWorker()
    self.suppress_capture=true
    UIManager:nextTick(function()self.suppress_capture=false;self:rememberObservedPosition()end)
    local document, binding = self.ui.document, self:currentBinding()
    if not document or not binding then return end
    if book.format == "PDF" then
        local page, reason = CFI.pdfPage(book.lastLocator, document:getPageCount())
        if not page then self:message(reason); return end
        self.ui:handleEvent(Event:new("GotoPage", page))
        binding.baseline, binding.last_synced_cfi = Protocol.progressStamp(book), CFI.pdfLocator(page)
        binding.local_fraction,binding.local_read_at=book.readingPercent,Protocol.progressStamp(book)
        position_queue[document.file]=nil
        self:save()
        return
    end
    if book.format ~= "EPUB" or not document.getPageEPubCFI then
        self:message("This preview requires a CFI-capable KOReader build for EPUB position sync."); return
    end
    local ok, page, reason = pcall(CFI.pageFor, book.lastLocator, document:getPageCount(),
        function(number) return document:getPageEPubCFI(number) end)
    if not ok or not page then self:message(reason or tostring(page)); return end
    local xpointer = document:getPageXPointer(page)
    if not xpointer then self:message("KOReader could not resolve that reading position."); return end
    self.ui:handleEvent(Event:new("GotoXPointer", xpointer))
    binding.baseline, binding.last_synced_cfi = Protocol.progressStamp(book), document:getEPubCFI()
    binding.local_fraction,binding.local_read_at=book.readingPercent,Protocol.progressStamp(book)
    position_queue[document.file]=nil
    self:save()
end

function Vayana:startReadingTimer()
    local binding=self:currentBinding()
    if suspended or active_jobs>0 or not binding or self.reading_timer then return end
    local ok,id=pcall(function()modules();return crypto.randomId()end)
    if not ok or type(id)~="string" then return end
    -- Time is credited on page turns and pauses (see readingtime.lua): no periodic wakeups.
    self.reading_timer=ReadingTime.start(binding,id,os.time(),self:deviceName())
end

function Vayana:checkpointReadingTime(activity,pause)
    local session_record=ReadingTime.checkpoint(self.reading_timer,os.time(),activity,pause)
    if pause then pcall(self.rememberPace,self) end
    self:countReadingTime()
    local binding=self:currentBinding()
    if session_record and binding and self.reading_timer.last_queued_seconds~=session_record.durationSeconds then
        local repository=binding.repository or self.settings:readSetting("repository_key")
        if repository then
            self.reading_timer.last_queued_seconds=session_record.durationSeconds
            time_queue[session_record.syncId]={repository=repository,session=session_record}
            if pause then self:save() else self:saveSoon() end
        end
    end
    if not pause and self.reading_timer and #self.reading_timer.intervals>=900 then
        -- The next session keeps this reader's page times, so its last page is not dropped.
        local previous=self.reading_timer
        self.reading_timer=nil
        self:startReadingTimer()
        if self.reading_timer then
            self.reading_timer.gaps,self.reading_timer.turns=previous.gaps,previous.turns
        end
    end
end

function Vayana:capturePosition()
    local document,binding=self.ui.document,self:currentBinding()
    if not document or not binding then return end
    local locator
    if binding.format=="PDF" then
        locator=self.ui.paging and CFI.pdfLocator(tonumber(self.ui.paging:getLastProgress()))
    elseif binding.format=="EPUB" and document.getEPubCFI then
        locator=document:getEPubCFI()
        if not CFI.steps(locator) then return end
    end
    local fraction=document.info.has_pages and self.ui.paging:getLastPercent() or self.ui.rolling:getLastPercent()
    if not locator or type(fraction)~="number" or fraction~=fraction or fraction<0 or fraction>1 then return end
    return locator,fraction,document.file,binding
end

function Vayana:rememberObservedPosition()
    local ok,locator=pcall(self.capturePosition,self)
    if ok then self.observed_position=locator end
end

-- End of a Vayana book: in place of KOReader's own end-of-book pop-up (only when KOReader is set to ask),
-- offer Mark finished, the next book in the series and the library. More options shows KOReader's pop-up.
function Vayana:onEndOfBook()
    if self.skip_end_once then self.skip_end_once=nil;return end
    local binding=self:currentBinding()
    if not binding then return end
    local action=G_reader_settings and G_reader_settings:readSetting("end_document_action") or "pop-up"
    if action~="pop-up" then return end
    -- KOReader handled the event first and its pop-up is on top now: replace it.
    local top=UIManager.getTopmostVisibleWidget and UIManager:getTopmostVisibleWidget()
    if type(top)=="table" and top.name=="end_document" then UIManager:close(top) end
    self:endOfBookPanel(binding)
end

function Vayana:bookStatusComplete()
    local ok,summary=pcall(function()return self.ui.doc_settings:readSetting("summary")end)
    return ok and type(summary)=="table" and summary.status=="complete"
end

function Vayana:endOfBookPanel(binding)
    local ButtonDialog=require("ui/widget/buttondialog")
    local library=self:cachedLibrary() or {}
    local book
    for _,candidate in ipairs(library)do if candidate.syncId==binding.syncId then book=candidate;break end end
    local next_book=book and Library.nextInSeries(library,book)
    local title=book and book.title or "this book"
    local panel
    local function action(run)return function()UIManager:close(panel);run()end end
    local buttons={}
    if not self:bookStatusComplete() then
        buttons[#buttons+1]={{text="Mark finished",callback=action(function()self:markFinished()end)}}
    end
    if next_book then
        local n=next_book.seriesNumber and (" (#"..tostring(next_book.seriesNumber)..")") or ""
        buttons[#buttons+1]={{text="Next in series: "..next_book.title..n,callback=action(function()
            if not self:bookStatusComplete() then self:markFinished(true) end
            self:bookDetails(next_book)
        end)}}
    end
    buttons[#buttons+1]={
        {text="Vayana library",callback=action(function()self:browse()end)},
        {text="More options",callback=action(function()
            self.skip_end_once=true
            if self.ui.status and self.ui.status.onEndOfBook then self.ui.status:onEndOfBook() else self.skip_end_once=nil end
        end)},
    }
    buttons[#buttons+1]={{text="Close",callback=function()UIManager:close(panel)end}}
    panel=ButtonDialog:new{name="vayana_end_document",title="You've reached the end of "..title..".",title_align="center",buttons=buttons}
    UIManager:show(panel)
end

-- KOReader's own Mark as finished; the finish date then uploads with the position, as from KOReader's pop-up.
function Vayana:markFinished(quiet)
    if not (self.ui.status and self.ui.status.markBook) then return end
    pcall(function()self.ui.status:markBook(true)end)
    self:queueCurrentPosition(true)
    if not quiet then UIManager:show(InfoMessage:new{text="Marked as finished. Vayana sends it with your position.",timeout=3})end
end

-- KOReader's Book status (Finished, from its end-of-book dialog or the status screen). The finish time
-- is when the companion first sees it; marking the book as reading again forgets it here only.
function Vayana:readFinished(binding)
    local ok,summary=pcall(function()return self.ui.doc_settings:readSetting("summary")end)
    if ok and type(summary)=="table" and summary.status=="complete" then
        binding.finished_at=binding.finished_at or os.time()*1000
    else
        binding.finished_at=nil
    end
    return binding.finished_at
end

function Vayana:queueCurrentPosition(soon)
    if not self.reader_ready or self.awaiting_resume or self.suppress_capture then return end
    local ok,locator,fraction,path,binding=pcall(self.capturePosition,self)
    if not ok or not locator then return end
    local finished=self:readFinished(binding)
    -- Unsent until acknowledged, including a finish marked while the book was closed.
    local finish_pending=finished~=nil and binding.finish_synced~=finished
    if locator==self.observed_position and not finish_pending then return end
    self.observed_position=locator
    local now=os.time()*1000
    binding.local_fraction,binding.local_read_at=fraction,now
    if self:autoEnabled() then
        local repository=binding.repository or self.settings:readSetting("repository_key")
        AutoSync.enqueue(position_queue,path,binding,locator,fraction,now,repository)
    end
    if soon then self:saveSoon() else self:save() end
    return true
end

function Vayana:autoEnabled()
    return self.settings:readSetting("auto_position_sync",true)==true
end

-- Uploads, automatic or manual, wait until the on-device crypto check passes for this companion version.
function Vayana:selfTestPassed()
    return self.settings:readSetting("selftest_version")==SELFTEST_VERSION
end

local SELFTEST_NEEDED="Uploads are paused until the companion check passes. Run Check companion from Vayana's Connection panel; queued positions and reading time are kept."

function Vayana:autoMinutes()
    local minutes = tonumber(self.settings:readSetting("auto_sync_minutes")) or 10
    for _, allowed in ipairs(AUTO_MINUTES) do if allowed == minutes then return minutes end end
    return 10
end

function Vayana:cycleAutoMinutes()
    local current, next_value = self:autoMinutes(), AUTO_MINUTES[1]
    for i, allowed in ipairs(AUTO_MINUTES) do
        if allowed == current then next_value = AUTO_MINUTES[i % #AUTO_MINUTES + 1] end
    end
    self:setAutoMinutes(next_value)
end

function Vayana:setAutoMinutes(next_value)
    self.settings:saveSetting("auto_sync_minutes", next_value)
    self.settings:flush()
    if auto_task then UIManager:unschedule(auto_task); auto_task = nil end
    self:scheduleAutoSync(false)
    self:message("Automatic uploads now happen at most every " .. next_value .. (next_value == 1 and " minute" or " minutes")
        .. ". Closing a book still sends right away. Fewer uploads save battery and keep the sync repository small.")
end

function Vayana:toggleAutoSync()
    local enabled=not self:autoEnabled()
    self.settings:saveSetting("auto_position_sync",enabled)
    self.settings:flush()
    if enabled then self:scheduleAutoSync(true) else self:stopAutomaticWorker() end
    self:message(enabled and ("Automatic reading sync is ON. Reading position and time upload at most every "..self:autoMinutes().." min while online, and when you close a book. Offline changes stay queued."
        ..(self:selfTestPassed() and "" or "\n\n"..SELFTEST_NEEDED))
        or "Automatic reading sync is OFF. Manual Send Kindle position also sends reading time.")
end

function Vayana:syncStatus()
    local count,blocked=AutoSync.count(position_queue)
    local text=(self:autoEnabled() and "Automatic sync: ON" or "Automatic sync: OFF")
        .."\nDevice: "..self:deviceName().."\nUpload interval: "..self:autoMinutes().." min\nQueued positions: "..count
    local time_count=0;for _ in pairs(time_queue)do time_count=time_count+1 end
    text=text.."\nPending reading-time sessions: "..time_count
    if blocked>0 then text=text.."\nNeeds review: "..blocked..". Open the book and choose Resume cloud position or Send Kindle position to resolve it." end
    if not self:selfTestPassed() then text=text.."\n"..SELFTEST_NEEDED end
    if not session then text=text.."\nUnlock your Android sync setup to send queued positions." end
    if self.settings:readSetting("last_auto_sync") then
        text=text.."\nLast reading sync: "..os.date("%d %b %H:%M",self.settings:readSetting("last_auto_sync"))
    end
    local error_text=self.settings:readSetting("auto_sync_error")
    if error_text then text=text.."\n"..error_text end
    text=text.."\n\nHighlight sync: "..(self:highlightsEnabled() and "ON" or "OFF")
        .."\nGoodreads popular highlights: "..(self:goodreadsEnabled() and "ON" or "OFF")
    if session then text=text.."\nQueued highlight changes: "..Highlights.queued(highlight_queue,AutoSync.repository(session)) end
    if self.settings:readSetting("last_highlight_sync") then
        text=text.."\nLast highlight sync: "..os.date("%d %b %H:%M",self.settings:readSetting("last_highlight_sync"))
    end
    local highlight_error=self.settings:readSetting("highlight_error")
    if highlight_error then text=text.."\n"..highlight_error end
    self:message(text)
end

-- Runs after every page turn: an upload already scheduled is the common case, so check that first,
-- and test the queues for anything pending without building or sorting them.
function Vayana:scheduleAutoSync(final)
    -- Called after anything that changes what waits to upload: keep the sync state on screen current.
    self:statusChanged()
    if auto_task and not final then return end
    if suspended or position_prompt or not session or not self:autoEnabled() or auto_worker then return end
    local repository=AutoSync.repository(session)
    if not AutoSync.next(position_queue,repository) and not ReadingTime.hasPending(time_queue,repository)
        and not (self:highlightsEnabled() and Highlights.queued(highlight_queue or {},repository)>0) then return end
    if auto_task then UIManager:unschedule(auto_task);auto_task=nil end
    auto_final=final and true or false
    -- When nothing turns out to need sending, no upload starts to check Wi-Fi afterwards: check here.
    auto_task=function()auto_task=nil;auto_final=false;self:flushAutoSync();if not auto_worker then self:maybeTurnOffWifi()end end
    UIManager:scheduleIn(final and 1 or math.max(2,self:autoMinutes()*60-(os.time()-last_auto_attempt)),auto_task)
end

function Vayana:stopAutomaticWorker()
    if auto_task then UIManager:unschedule(auto_task);auto_task=nil end
    if auto_worker then
        local worker=auto_worker
        if worker.cancelled then return end
        worker.cancelled=true
        if worker.poll then UIManager:unschedule(worker.poll) end
        local ffiutil=require("ffi/util")
        ffiutil.terminateSubProcess(worker.pid)
        local collect
        collect=function()
            if ffiutil.isSubProcessDone(worker.pid) then
                if worker.fd then ffiutil.readAllFromFD(worker.fd);worker.fd=nil end
                if auto_worker==worker then auto_worker=nil;self:scheduleAutoSync(false);self:maybeTurnOffWifi() end
            else UIManager:scheduleIn(1,collect) end
        end
        UIManager:scheduleIn(1,collect)
    end
end

function Vayana:flushAutoSync()
    if suspended or position_prompt or not self:autoEnabled() or auto_worker or not session or not NetworkMgr:isOnline()
        or not self:selfTestPassed() then return end
    if active_jobs>0 then self:scheduleAutoSync(false);return end
    local repository=AutoSync.repository(session)
    local path,entry=AutoSync.next(position_queue,repository)
    local sessions=ReadingTime.pending(time_queue,repository)
    local marks=self:pendingHighlights(repository)
    local ratings=self:pendingRatings(repository)
    local read_next=self:pendingReadNext(repository)
    if not entry and #sessions==0 and #marks==0 and #ratings==0 and #read_next==0 then return end
    local ok=pcall(modules)
    if not ok then return end
    local ffiutil=require("ffi/util")
    local name=self:deviceName()
    local verified=entry and self:hashVerified(path,entry.sha256)
    last_auto_attempt=os.time()
    self:writeSyncPercent("upload",0)
    local spawned,pid,fd=pcall(ffiutil.runInSubProcess,function(_,output_fd)
        local succeeded,result=pcall(function()
            local client=self:client()
            local state=client:snapshot()
            self:writeSyncPercent("upload",20)
            local decision,stamp
            if entry then
                -- A removed download keeps its queued position; the hash was verified when it was captured.
                local same=true
                if lfs.attributes(path,"mode")=="file" then same,stamp=checkHash(path,entry.sha256,verified) end
                if not same then decision="source_changed"
                else local _;_,decision=AutoSync.prepare(state,entry,Protocol) end
            end
            local result={verified=stamp}
            if decision=="send" or decision=="already_synced" then
                -- Re-decide against each fresh snapshot when another device commits first.
                result=client:retrying(state,function(current)
                    local book,current_decision=AutoSync.prepare(current,entry,Protocol)
                    if current_decision=="send" then
                        return {timestamp=client:publishPosition(current,book,entry.locator,entry.fraction,entry.baseline,name,sessions,ReadingTime,entry.finishedAt),
                            time_sent=#sessions>0}
                    end
                    if current_decision=="already_synced" then
                        if #sessions>0 then client:publishTime(current,sessions,name,ReadingTime) end
                        return {timestamp=Protocol.progressStamp(book),time_sent=#sessions>0}
                    end
                    error(current_decision=="conflict" and "REMOTE_POSITION_CHANGED" or "SOURCE_CHANGED",0)
                end)
                state=nil
            else
                if #sessions>0 then
                    client:retrying(state,function(current)client:publishTime(current,sessions,name,ReadingTime)end)
                    result.time_sent=true
                    state=nil
                end
                if decision then result.blocked=decision end
            end
            self:writeSyncPercent("upload",60)
            if #marks>0 then
                -- Highlights publish in their own commit so a failure never holds back positions or time.
                local sent,settled=pcall(function()
                    return client:retrying(state or client:snapshot(),function(current)
                        return client:publishAnnotations(current,marks,name,Highlights)
                    end)
                end)
                if sent then result.highlights=settled
                -- Only this fixed message is passed on; other failures may quote server bodies.
                elseif tostring(settled):find(Highlights.ANNOTATIONS_UNSUPPORTED,1,true) then result.highlight_failed="android"
                else result.highlight_failed=true end
                state=nil
            end
            self:writeSyncPercent("upload",85)
            if #ratings>0 or #read_next>0 then
                -- Ratings and Read next go in their own commit; a failure leaves them queued for the next sync.
                local sent,acked=pcall(function()
                    return client:retrying(state or client:snapshot(),function(current)
                        return client:publishBookChanges(current,ratings,read_next,name)
                    end)
                end)
                if sent then result.ratings,result.read_next=acked.ratings,acked.readNext else result.rating_failed=true end
            end
            return result
        end)
        -- Never serialize server bodies or credentials back into logs/status.
        if not succeeded then
            local reason=tostring(result)
            if reason:find("REMOTE_POSITION_CHANGED",1,true) then result={blocked="conflict"}
            elseif reason:find("SOURCE_CHANGED",1,true) then result={blocked="source_changed"}
            else result={retry=true} end
        end
        ffiutil.writeToFD(output_fd,json.encode(result),true)
    end,true)
    if not spawned or not pid then
        self.settings:saveSetting("auto_sync_error","Reading state queued: could not start background sync.")
        self:save();self:scheduleAutoSync(false);return
    end
    local worker={pid=pid,fd=fd,path=path,entry=entry,started=os.time()}
    auto_worker=worker
    self:statusChanged()
    worker.poll=function()
        if worker.cancelled then return end
        if os.time()-worker.started>180 then
            self:stopAutomaticWorker()
            self.settings:saveSetting("auto_sync_error","Position queued: sync timed out. It will retry while online.")
            self:save();return
        end
        local done=ffiutil.isSubProcessDone(pid)
        if not done then self:statusChanged();UIManager:scheduleIn(1,worker.poll);return end
        local output=ffiutil.readAllFromFD(fd);worker.fd=nil;auto_worker=nil
        local parsed,result=pcall(json.decode,output or "")
        if parsed and type(result)=="table" then
            if type(result.verified)=="table" and entry then self:rememberVerified(path,entry.sha256,result.verified) end
            if result.time_sent then ReadingTime.ack(time_queue,sessions) end
            if type(result.highlights)=="table" then
                Highlights.ack(highlight_queue,result.highlights)
                self.settings:saveSetting("last_highlight_sync",os.time())
                self.settings:saveSetting("highlight_error",nil)
                self:saveHighlights()
            elseif result.highlight_failed=="android" then
                self.settings:saveSetting("highlight_error","Highlight changes queued: "..Highlights.ANNOTATIONS_UNSUPPORTED..".")
            elseif result.highlight_failed then
                self.settings:saveSetting("highlight_error","Highlight changes queued: sync failed. They will retry while online.")
            end
            if type(result.timestamp)=="number" and entry then
                AutoSync.ack(position_queue,path,entry,result.timestamp)
                local binding=self.bindings[path]
                if binding and (binding.repository or self.settings:readSetting("repository_key"))==entry.repository then
                    binding.baseline=math.max(binding.baseline or 0,result.timestamp)
                    binding.last_synced_cfi=entry.locator
                    if entry.finishedAt then binding.finish_synced=entry.finishedAt end
                end
            end
            if type(result.ratings)=="table" then self:ackRatings(result.ratings) end
            if type(result.read_next)=="table" then self:ackReadNext(result.read_next) end
            if result.blocked then
                if path and position_queue[path] then position_queue[path].blocked=result.blocked end
                self.settings:saveSetting("auto_sync_error",result.blocked=="conflict" and
                    "A newer cloud position needs your review; it was not overwritten." or "The synced book changed; refresh its download before sending progress.")
            elseif result.timestamp or result.time_sent or result.highlights or result.highlight_failed or result.ratings or result.read_next then
                self.settings:saveSetting("auto_sync_error",nil)
            else
                self.settings:saveSetting("auto_sync_error","Reading state queued: sync failed. It will retry while online.")
            end
            if result.timestamp or result.time_sent then self.settings:saveSetting("last_auto_sync",os.time())end
        else
            self.settings:saveSetting("auto_sync_error","Reading state queued: sync failed. It will retry while online.")
        end
        self:save();self:scheduleAutoSync(false)
        self:maybeTurnOffWifi()
    end
    UIManager:scheduleIn(1,worker.poll)
end

-- Wi-Fi off after closing a book (opt-in) ------------------------------------------------------
-- Once the closing upload has run (sent, or failed and queued for next time), and nothing else of
-- Vayana's is using the network, Wi-Fi is turned off the way KOReader's own menu does, quietly.
-- Opening a book or the library, or any download or sync, keeps it on.

function Vayana:wifiOffEnabled()
    return self.settings:readSetting("wifi_off_after_close",false)==true
end

function Vayana:toggleWifiOff()
    local enabled=not self:wifiOffEnabled()
    self.settings:saveSetting("wifi_off_after_close",enabled)
    self.settings:flush()
    if not enabled then wifi_off_pending=false end
    self:message(enabled and ("After you close a book, Vayana sends your reading position, time, highlights and bookmarks, "
        .."then turns Wi-Fi off to save battery. Opening the Vayana library or another book keeps it on. "
        .."Wi-Fi is shared: anything else in KOReader that needs it will have to turn it on again.")
        or "Vayana no longer turns Wi-Fi off after you close a book.")
end

function Vayana:keepWifi()
    wifi_off_pending=false
end

function Vayana:maybeTurnOffWifi()
    if not wifi_off_pending then return end
    -- Wait for the closing upload and any running download, sync or cover fetch.
    if auto_worker or (auto_task and auto_final) or next(background) or active_jobs>0 then return end
    wifi_off_pending=false
    local ok,on=pcall(function()return NetworkMgr:isWifiOn()end)
    if ok and on==false then return end
    pcall(function()
        if NetworkMgr.disableWifi then NetworkMgr:disableWifi(nil,false) else NetworkMgr:turnOffWifi() end
    end)
end

function Vayana:onPageUpdate(page)
    if suspended or page==nil or self.last_observed_page==page then return end
    self.last_observed_page=page
    self.status_epoch=(self.status_epoch or 0)+1
    if self.reader_ready and not self.awaiting_resume and not self.suppress_capture then
        self.reading_paused=false
        self:startReadingTimer();self:checkpointReadingTime(true,false)
    end
    if self.capture_task then return end
    self.capture_task=function()
        self.capture_task=nil
        self:queueCurrentPosition(true)
        self:scheduleAutoSync(false)
    end
    UIManager:scheduleIn(2,self.capture_task)
end

function Vayana:onCloseDocument()
    pcall(self.recordBattery,self,"awake")
    position_prompt=false;self.awaiting_resume=false
    self:restoreSyncFooter()
    self:cancelReadingLight()
    self:removeStatusItems()
    self:checkpointReadingTime(false,true)
    self.reading_timer=nil
    if self.capture_task then UIManager:unschedule(self.capture_task);self.capture_task=nil end
    self:cancelHighlightTasks()
    pcall(self.scanHighlights,self,true)
    self:queueCurrentPosition()
    self:savePending()
    self.reader_ready=false
    self:scheduleAutoSync(true)
    if self:wifiOffEnabled() then
        wifi_off_pending=true
        -- Covers the case with nothing to send; otherwise the finished upload calls it again.
        UIManager:scheduleIn(5,function()self:maybeTurnOffWifi()end)
    end
end

-- KOReader broadcasts this when a highlight or note is added, edited or removed.
function Vayana:onAnnotationsModified()
    if self.applying_highlights or self.highlight_scan_task or not self:highlightsEnabled() or not self:currentBinding() then return end
    self.highlight_scan_task=function()
        self.highlight_scan_task=nil
        local ok,count=pcall(self.scanHighlights,self)
        if ok and (count or 0)>0 then self:scheduleAutoSync(false) end
    end
    UIManager:scheduleIn(3,self.highlight_scan_task)
end

function Vayana:onNetworkConnected()self:scheduleAutoSync(true);self:runBulk()end
function Vayana:onResume()
    suspended=false
    pcall(self.wakeLight,self)
    pcall(self.lockAfterSleep,self,os.time())
    pcall(self.recordBattery,self)
    pcall(self.scheduleBattery,self)
    -- A brief lid close keeps the displayed session, without crediting sleep time.
    local buffer=self.settings:readSetting("reading_sleep_buffer",120)
    if type(buffer)~="number" or buffer<0 then buffer=120 end
    if self.reading_suspended_at and os.time()-self.reading_suspended_at>=buffer then
        self.session_counts={}
        self:resetSessionProgress()
    end
    self.reading_suspended_at=nil
    self.status_epoch=(self.status_epoch or 0)+1
    -- An interrupted "download all" continues once Wi-Fi is back (or here, if it already is).
    if self:bulkKind() then UIManager:scheduleIn(15,function()self:runBulk()end) end
    -- Waking is not reading: the timer starts now and counts from the next page turn.
    if self.reader_ready and not self.reading_paused and not self.awaiting_resume then self:startReadingTimer() end
    self:scheduleAutoSync(false)
end
function Vayana:onReadingPaused()self.reading_paused=true;pcall(self.recordBattery,self,"awake");self:checkpointReadingTime(false,true);self.reading_timer=nil;self:savePending()end
function Vayana:onReadingResumed()
    -- A dialog closing over a Vayana page (Desk, Library, Settings…) is not a return to the book.
    if self.live_panel then return end
    self.reading_paused=false
    pcall(self.recordBattery,self)
    if self.reader_ready then self:startReadingTimer() end
end
function Vayana:onSuspend()
    pcall(self.recordBattery,self,"asleep")
    if battery_task then UIManager:unschedule(battery_task);battery_task=nil end
    suspended=true
    pin.slept_at=pin.slept_at or os.time()
    wifi_off_pending=false
    self:cancelReadingLight()
    self:checkpointReadingTime(false,true)
    self.reading_timer=nil
    self.reading_suspended_at=self.reading_suspended_at or os.time()
    self.status_epoch=(self.status_epoch or 0)+1
    if self.capture_task then UIManager:unschedule(self.capture_task);self.capture_task=nil end
    self:cancelHighlightTasks()
    pcall(self.scanHighlights,self,true)
    self:queueCurrentPosition()
    self:savePending()
    self:stopAutomaticWorker()
    self:stopBackground()
end
function Vayana:onExit()self:onSuspend();self:save()end

-- Checks the book file and returns this book's cloud record only: the rest of the library stays in the background
-- process, so the reader never decodes it.
function Vayana:fetchCurrent(title, done)
    local document, binding = self.ui.document, self:currentBinding()
    if not document or not binding then self:message("Open a book from the Vayana library first."); return end
    local file, sha256 = document.file, binding.sha256
    local verified = self:hashVerified(file, sha256)
    self:connected(function()
        self:job(title, function()
            local same, stamp = checkHash(file, sha256, verified)
            assert(same, "The local book file changed. Download it again from Vayana.")
            local state = self:client():snapshot()
            return { book = GitHub.findBook(state, binding.syncId, binding.fileHash, sha256), verified = stamp }
        end, function(result)
            if result.verified then self:rememberVerified(file, sha256, result.verified) end
            if self.ui.document and self.ui.document.file == file then done(result.book) end
        end)
    end)
end

function Vayana:pullPosition()
    self:stopAutomaticWorker()
    self:fetchCurrent("Checking Vayana reading position…", function(book)
        position_prompt=true;self.awaiting_resume=true;self:onReadingPaused()
        local function finish()
            position_prompt=false;self.awaiting_resume=false
            self:onReadingResumed();self:scheduleAutoSync(false)
        end
        UIManager:show(ConfirmBox:new{ text = "Resume Vayana's current saved position?",
            ok_text = "Resume", ok_callback = function() self:resume(book);finish()end,
            cancel_callback=finish })
    end)
end

-- Sync now's question when another device saved a newer position. Dismissing it changes nothing.
function Vayana:askNewerPosition(book, after)
    local ButtonDialog = require("ui/widget/buttondialog")
    local where = type(book.readingPercent) == "number"
        and string.format(" (%d%%)", math.floor(book.readingPercent * 100 + 0.5)) or ""
    local dialog
    position_prompt = true; self.awaiting_resume = true; self:onReadingPaused()
    local function finish()
        if dialog then UIManager:close(dialog); dialog = nil end
        position_prompt = false; self.awaiting_resume = false; self:onReadingResumed()
    end
    dialog = ButtonDialog:new{
        title = "Another device saved a newer reading position" .. where .. ".",
        tap_close_callback = function() dialog = nil; finish(); self:scheduleAutoSync(false) end,
        buttons = {
            { { text = "Go to newer position", callback = function()
                finish(); self:resume(book); self:rememberObservedPosition(); self:scheduleAutoSync(false)
                if after then after("Moved to the position from your other device.") end
            end } },
            { { text = "Keep Kindle position and send", callback = function()
                finish(); self:sendPosition(true, after)
            end } },
            { { text = "Cancel", callback = function() finish(); self:scheduleAutoSync(false) end } },
        },
    }
    UIManager:show(dialog)
end

-- One background step checks the book file and the cloud position and, unless another device is ahead (and
-- replace is off), sends this Kindle's position and pending reading time. Only this book's record comes back.
-- after(note), when given, runs instead of the closing message. choose: when another device is ahead, ask Sync
-- now's three-way question rather than whether to replace it.
function Vayana:sendPosition(replace, after, choose)
    if auto_worker then self:message("An automatic position sync is running. Try again in a moment.");return end
    local document, binding = self.ui.document, self:currentBinding()
    if not document or not binding then self:message("Open a Vayana book first."); return end
    self:checkpointReadingTime(false,false)
    self:queueCurrentPosition()
    if not self:selfTestPassed() then
        self:message("Run Vayana → Check companion before sending your first reading position."); return
    end
    if binding.format ~= "PDF" and (binding.format ~= "EPUB" or not document.getEPubCFI) then
        self:message("This preview sends EPUB positions from a CFI-capable KOReader build."); return
    end
    local file = document.file
    local send_entry
    if position_queue[file] then
        send_entry={}
        for key,value in pairs(position_queue[file])do send_entry[key]=value end
    end
    local locator
    if binding.format == "PDF" then
        locator = self.ui.paging and CFI.pdfLocator(tonumber(self.ui.paging:getLastProgress()))
    else
        locator = document:getEPubCFI()
    end
    if not locator or (binding.format == "EPUB" and not CFI.steps(locator)) then
        self:message("KOReader could not export a valid reading position."); return
    end
    local fraction = document.info.has_pages and self.ui.paging:getLastPercent() or self.ui.rolling:getLastPercent()
    if type(fraction) ~= "number" then self:message("Reading progress is not ready yet."); return end
    local sha256, baseline, finished = binding.sha256, binding.baseline or 0, binding.finished_at
    local verified = self:hashVerified(file, sha256)
    self:connected(function()
        local sessions=ReadingTime.pending(time_queue,AutoSync.repository(session))
        local name=self:deviceName()
        self:job(choose and "Syncing with Vayana…" or "Sending Kindle reading position…", function()
            local same, stamp = checkHash(file, sha256, verified)
            self:writeSyncPercent("position",15)
            assert(same, "The local book file changed. Download it again from Vayana.")
            local client = self:client()
            local state = client:snapshot()
            self:writeSyncPercent("position",40)
            local book = GitHub.findBook(state, binding.syncId, binding.fileHash, sha256)
            local cloud = Protocol.progressStamp(book)
            if cloud > baseline and not replace then return { newer = book, verified = stamp } end
            local base = replace and cloud or baseline
            local timestamp = client:retrying(state, function(current)
                local fresh = GitHub.findBook(current, binding.syncId, binding.fileHash, sha256)
                self:writeSyncPercent("position",60)
                return client:publishPosition(current, fresh, locator, fraction, base, name, sessions, ReadingTime, finished)
            end)
            return { timestamp = timestamp, verified = stamp }
        end, function(result)
            if result.verified then self:rememberVerified(file, sha256, result.verified) end
            if result.newer then
                if not self.ui.document or self.ui.document.file ~= file then return end
                if choose and type(result.newer.lastLocator) == "string" and result.newer.lastLocator ~= "" then
                    self:askNewerPosition(result.newer, after)
                    return
                end
                UIManager:show(ConfirmBox:new{
                    text = "Another device has saved a newer position. Replace it with the current Kindle position?",
                    ok_text = "Send Kindle position", cancel_text = "Cancel",
                    ok_callback = function() self:sendPosition(true, after) end,
                })
                return
            end
            local timestamp = result.timestamp
            binding.baseline, binding.last_synced_cfi = timestamp, locator
            if finished then binding.finish_synced = finished end
            ReadingTime.ack(time_queue,sessions)
            if send_entry then
                AutoSync.ack(position_queue,file,send_entry,timestamp)
                local current=position_queue[file]
                if current and current.repository==send_entry.repository and current.sha256==send_entry.sha256 then current.blocked=nil end
            end
            self.settings:saveSetting("last_auto_sync",os.time())
            self.settings:saveSetting("auto_sync_error",nil)
            self:save()
            self:statusChanged()
            if after then after("Kindle position sent.") return end
            self:message("Kindle position sent. Sync in Android Vayana to resume there.")
        end)
    end)
end

-- Highlights ---------------------------------------------------------------------------------

function Vayana:highlightsEnabled()
    return self.settings:readSetting("highlight_sync",true)==true
end

function Vayana:goodreadsEnabled()
    return self.settings:readSetting("goodreads_highlights",true)==true
end

function Vayana:saveHighlights()
    highlight_store:saveSetting("books",highlight_books)
    highlight_store:saveSetting("queue",highlight_queue)
    highlight_store:flush()
end

function Vayana:pendingHighlights(repository)
    if not self:highlightsEnabled() or not highlight_queue then return {} end
    return Highlights.pending(highlight_queue,repository)
end

-- Every queued change for a repository (pendingHighlights caps one upload's worth).
local function queuedHighlights(repository)
    local entries={}
    for key,entry in pairs(highlight_queue or {})do
        if entry.repository==repository then entries[#entries+1]={key=key,record=entry.record} end
    end
    return entries
end

-- Forget every book's last complete pull, so the next pull downloads and places again.
local function forgetHighlightSources()
    for _,state in pairs(highlight_books or {})do state.source=nil end
end

function Vayana:cancelHighlightTasks()
    if self.highlight_scan_task then UIManager:unschedule(self.highlight_scan_task);self.highlight_scan_task=nil end
    if self.highlight_pull_task then UIManager:unschedule(self.highlight_pull_task);self.highlight_pull_task=nil end
end

-- The open Vayana book, when KOReader's annotation module is available.
function Vayana:highlightBook()
    local document,binding=self.ui.document,self:currentBinding()
    if not document or not binding or not self.ui.annotation or type(self.ui.annotation.annotations)~="table" then return end
    local repository=binding.repository or self.settings:readSetting("repository_key")
    if not repository then return end
    return document,binding,repository.."|"..binding.syncId.."|"..binding.sha256,repository
end

-- EPUB highlights travel as CFI ranges; PDF highlights (and EPUBs on builds without CFI) as text Android finds.
function Vayana:locateHighlight(item,id)
    local document,binding=self.ui.document,self:currentBinding()
    if Highlights.isBookmark(item) then
        if binding and binding.format=="PDF" then
            local page=tonumber(item.page)
            return page and CFI.pdfLocator(page) or nil
        end
        if binding and binding.format=="EPUB" and type(item.page)=="string" then
            local cfi
            if document.getEPubCFIFromXPointer then
                local ok,value=pcall(document.getEPubCFIFromXPointer,document,item.page)
                cfi=ok and value
            end
            if (type(cfi)~="string" or not CFI.steps(cfi)) and document.getPageFromXPointer and document.getPageEPubCFI then
                local ok,value=pcall(function()return document:getPageEPubCFI(document:getPageFromXPointer(item.page))end)
                cfi=ok and value
            end
            if type(cfi)=="string" and CFI.steps(cfi) then return cfi end
        end
        return id and ("text:kindle:"..id) or nil
    end
    if binding and binding.format=="EPUB" and type(item.pos0)=="string" and document.getEPubCFIRangeFromXPointers then
        local cfi=type(item.epubcfi)=="string" and item.epubcfi
        if not cfi then
            local ok,value=pcall(document.getEPubCFIRangeFromXPointers,document,item.pos0,item.pos1)
            cfi=ok and value
        end
        if type(cfi)=="string" and CFI.steps(cfi) then return cfi end
    end
    return id and ("text:kindle:"..id) or nil
end

function Vayana:newHighlightId()
    local ok,id=pcall(function()modules();return crypto.randomId()end)
    if ok and type(id)=="string" and #id>0 then return "kindle-"..id end
    return string.format("kindle-%d-%06d",os.time(),math.random(0,999999))
end

-- Merge local KOReader highlights (and, after a pull, the cloud's) and queue Kindle changes.
-- source: the cloud files of a complete pull (see Client:annotationSource).
function Vayana:planHighlights(remote,placements,attempted,closing,source)
    local document,binding,key,repository=self:highlightBook()
    if not document then return end
    local previous=highlight_books[key]
    -- Kindle changes still in the queue are newer than the cloud copy just read.
    if remote then Highlights.overlay(remote,queuedHighlights(repository),binding.syncId) end
    local plan=Highlights.plan{
        items=self.ui.annotation.annotations, state=previous, remote=remote,
        placements=placements, attempted=attempted, book=binding.syncId, now=os.time()*1000,
        locate=function(item,id)return self:locateHighlight(item,id)end,
        newId=function()return self:newHighlightId()end,
        datetime=function(ms)return os.date("%Y-%m-%d %H:%M:%S",math.floor((tonumber(ms) or 0)/1000))end,
        community=self:goodreadsEnabled() and binding.format=="EPUB",
    }
    self:applyHighlightPlan(plan,document,closing)
    if remote then plan.state.source=not plan.reset and source or nil end
    highlight_books[key]=plan.state
    Highlights.enqueue(highlight_queue,repository,plan.push)
    -- Most scans (every close, suspend and edit) change nothing: skip rewriting the file then.
    if #plan.push>0 or not Highlights.equal(previous,plan.state) then self:saveHighlights() end
    return plan
end

-- closing: KOReader saves the book's sidecar itself after CloseDocument and before suspending.
function Vayana:scanHighlights(closing)
    if not self:highlightsEnabled() then return 0 end
    local plan=self:planHighlights(nil,nil,nil,closing)
    return plan and #plan.push or 0
end

function Vayana:applyHighlightPlan(plan,document,closing)
    local annotation=self.ui.annotation
    local changed=#plan.add+#plan.update+#plan.remove>0
    self.applying_highlights=true
    local function remove(item)
        for index,value in ipairs(annotation.annotations)do
            if value==item then
                -- deleteHighlight also removes a highlight KOReader wrote into a PDF.
                if self.ui.highlight and self.ui.highlight.deleteHighlight then self.ui.highlight:deleteHighlight(index)
                elseif self.ui.bookmark and self.ui.bookmark.removeItemByIndex then self.ui.bookmark:removeItemByIndex(index)
                else table.remove(annotation.annotations,index) end
                return true
            end
        end
    end
    local function add(item)
        if Highlights.isBookmark(item) then
            if type(item.page)=="string" and document.isXPointerInDocument and not document:isXPointerInDocument(item.page) then return false end
            local index=annotation:addItem(item)
            self.ui:handleEvent(Event:new("AnnotationsModified",{item,index_modified=index}))
            return true
        end
        if document.isXPointerInDocument and not (document:isXPointerInDocument(item.pos0) and document:isXPointerInDocument(item.pos1)) then
            return false
        end
        item.page=item.pos0
        local ok,chapter=pcall(function()return self.ui.highlight:getHighlightChapter(item.pos0)end)
        item.chapter=ok and type(chapter)=="string" and chapter~="" and chapter or nil
        if document.getEPubCFIRangeFromXPointers then
            local cfi_ok,cfi=pcall(document.getEPubCFIRangeFromXPointers,document,item.pos0,item.pos1)
            item.epubcfi=cfi_ok and cfi or nil
        end
        local index=annotation:addItem(item)
        self.ui:handleEvent(Event:new("AnnotationsModified",{item,nb_highlights_added=not item.note and 1 or nil,
            nb_notes_added=item.note and 1 or nil,index_modified=index}))
        return true
    end
    local ok,reason=pcall(function()
        for _,item in ipairs(plan.remove)do remove(item)end
        for _,update in ipairs(plan.update)do
            local item,changes=update.item,update.changes
            if (changes.pos0 and (changes.pos0~=item.pos0 or changes.pos1~=item.pos1))
                or (changes.page~=nil and changes.page~=item.page) then
                -- Moved on another device: replace the item so KOReader re-sorts and redraws it.
                local moved={}
                for k,v in pairs(item)do moved[k]=v end
                Highlights.applyChanges(moved,changes)
                moved.epubcfi,moved.datetime_updated=nil,nil
                if remove(item) and not add(moved) then
                    add(item)
                    -- Stay at the old range here, but keep the other device's locator for later edits.
                    local base=plan.state.records[item.vayana_id]
                    if base then base.fp,base.position=Highlights.fingerprint(item),Highlights.positionKey(item) end
                end
            else
                changes.pos0,changes.pos1,changes.page=nil,nil,nil
                Highlights.applyChanges(item,changes)
                self.ui:handleEvent(Event:new("AnnotationsModified",{item}))
            end
        end
        for _,item in ipairs(plan.add)do
            if not add(item) then
                -- Never remember a highlight that is not showing, or the next scan would delete it;
                -- mark it unplaced so later pulls do not search for it again until it changes.
                plan.state.records[item.vayana_id]=nil
                plan.state.unplaced[item.vayana_id]=plan.keys and plan.keys[item.vayana_id] or nil
            end
        end
    end)
    self.applying_highlights=false
    if changed then
        pcall(function()self.ui.view.footer:maybeUpdateFooter()end)
        -- A bookmark added or removed on this page shows or hides the corner dog-ear.
        pcall(function()self.ui.bookmark:setDogearVisibility()end)
        UIManager:setDirty(self.ui,"ui")
    end
    -- Persist the Vayana IDs on KOReader's items now, so a crash cannot unlink them.
    if not closing and (changed or #plan.push>0) then pcall(function()self.ui:saveSettings()end) end
    if not ok then error(reason,0) end
end

function Vayana:scheduleHighlightPull(delay)
    if not session or not self:highlightsEnabled() or not self:highlightBook() then return end
    if self.highlight_pull_task then UIManager:unschedule(self.highlight_pull_task) end
    self.highlight_pull_task=function()
        self.highlight_pull_task=nil
        if not suspended and NetworkMgr:isOnline() then self:syncHighlights(false) end
    end
    UIManager:scheduleIn(delay or 5,self.highlight_pull_task)
end

-- Fetch the open book's cloud highlights (and Goodreads quotes) and place new ones in a forked
-- subprocess that shares the rendered document, then merge on the UI loop and send Kindle changes.
function Vayana:syncHighlights(manual)
    local document,binding,key,repository=self:highlightBook()
    if not document then
        if manual then self:message("Open a book from the Vayana library first. Highlight sync needs a current KOReader build.") end
        return
    end
    if not manual and not self:highlightsEnabled() then return end
    if not session then
        if manual then self:connected(function()self:syncHighlights(true)end) end
        return
    end
    if not NetworkMgr:isOnline() then
        if manual then NetworkMgr:willRerunWhenOnline(function()self:syncHighlights(true)end) end
        return
    end
    if background.highlights then
        if manual then self:message("Highlights are already syncing. Try again in a moment.") end
        return
    end
    if not pcall(modules) then return end
    self:scanHighlights()
    local state=highlight_books[key] or Highlights.newState()
    local linked=Highlights.index(self.ui.annotation.annotations)
    local community=self:goodreadsEnabled() and binding.format=="EPUB"
    -- EPUB highlights need full-text search; bookmarks (EPUB and PDF) are placed by page.
    local place=(binding.format=="EPUB" and (document.findAllText~=nil or document.getPageEPubCFI~=nil)) or binding.format=="PDF"
    local taken={}
    for _,item in ipairs(self.ui.annotation.annotations)do
        if item.vayana_community and type(item.pos0)=="string" then taken[item.pos0]=true end
    end
    local file,output=document.file,self.cache_dir.."/highlights-pull.json"
    local queued=queuedHighlights(repository)
    self.highlight_complete=nil
    self:writeSyncPercent("highlights",0)
    local started=self:background("highlights",function()
        mkdir(self.cache_dir)
        local client=self:client()
        local snapshot=client:snapshot()
        self:writeSyncPercent("highlights",10)
        GitHub.findBook(snapshot,binding.syncId,binding.fileHash,binding.sha256)
        local source=client:annotationSource(snapshot,binding.syncId,Highlights)..(community and "|goodreads" or "")
        local result
        if source==state.source then
            -- Nothing changed in the cloud since the last complete pull: no downloads, no searching.
            result={unchanged=true}
        else
            local remote=Highlights.overlay(client:bookAnnotations(snapshot,binding.syncId,Highlights),queued,binding.syncId)
            self:writeSyncPercent("highlights",25)
            local placements,attempted,complete={},{},true
            if place then
                local quotes={}
                for id in pairs(remote.community)do quotes[id]=true end
                local deadline=os.time()+240
                local wanted,truncated=Highlights.wanted(remote,state,linked,community)
                local finished
                placements,attempted,finished=Placement.run(document,wanted,quotes,taken,CFI,Highlights,
                    function()return os.time()>deadline end,
                    function(done,total)self:writeSyncPercent("highlights",25+math.floor(65*done/total))end)
                complete=not truncated and finished
            end
            result={remote=remote,placements=placements,attempted=attempted,source=complete and source or nil}
        end
        -- Results go through a file: the pipe is read only after the subprocess exits.
        local handle=assert(io.open(output,"wb"))
        handle:write(json.encode(result))
        handle:close()
        self:writeSyncPercent("highlights",95)
        return true
    end,function(_,ok,reason)
        self:statusChanged()
        local decoded,data
        if ok then
            decoded,data=pcall(function()return json.decode(read(output,Protocol.MAX_JSON))end)
        end
        os.remove(output)
        if not ok or not decoded or type(data)~="table" or (type(data.remote)~="table" and data.unchanged~=true) then
            self.settings:saveSetting("highlight_error","Highlights were not synced: "..self:friendlyError(reason or "invalid result"))
            self.settings:flush()
            self:statusChanged()
            if manual then self:message(self:friendlyError(reason or "Highlights could not be read. Please retry.")) end
            return
        end
        if not self.ui.document or self.ui.document.file~=file then return end
        if data.unchanged then
            -- The scan before the pull already merged everything local.
            self.settings:saveSetting("last_highlight_sync",os.time())
            self.settings:saveSetting("highlight_error",nil)
            self.settings:flush()
            self:pushHighlights(manual)
            self:highlightsComplete()
            return
        end
        local remote=data.remote
        for _,field in ipairs({"personal","community","tombstones"})do
            if type(remote[field])~="table" then remote[field]={} end
        end
        local applied,plan=pcall(self.planHighlights,self,remote,data.placements or {},data.attempted or {},false,
            type(data.source)=="string" and data.source or nil)
        if not applied or not plan then
            self.settings:saveSetting("highlight_error","Highlights could not be applied.")
            self.settings:flush()
            self:statusChanged()
            if manual then self:message("Highlights could not be applied: "..tostring(plan)) end
            return
        end
        self.settings:saveSetting("last_highlight_sync",os.time())
        self.settings:saveSetting("highlight_error",nil)
        self.settings:flush()
        if plan.reset then
            -- This book's highlights were cleared on the Kindle: place the cloud copies again.
            self:scheduleHighlightPull(2)
        end
        self:pushHighlights(manual)
        self:highlightsComplete()
    end,600,function()self:statusChanged()end,function()self:statusChanged()end)
    if started then self:statusChanged() end
    if not started and manual then self:message("Another sync is still running. Try again in a moment.") end
end

function Vayana:highlightSummary(plan,remote)
    local personal,quotes,missing=0,0,0
    for _,item in ipairs(plan.add)do if item.vayana_community then quotes=quotes+1 else personal=personal+1 end end
    for id in pairs(plan.state.unplaced)do if remote.personal[id] then missing=missing+1 end end
    local lines={"Highlights synced."}
    if personal>0 then lines[#lines+1]=personal.." added from your other devices." end
    if #plan.update>0 then lines[#lines+1]=#plan.update.." updated." end
    if #plan.remove>0 then lines[#lines+1]=#plan.remove.." removed." end
    if quotes>0 then lines[#lines+1]=quotes.." Goodreads popular highlights shown." end
    local queued=session and Highlights.queued(highlight_queue,AutoSync.repository(session)) or 0
    if queued>0 then
        lines[#lines+1]=queued.." Kindle changes "..(self:selfTestPassed() and "sending." or "queued until Check companion passes.")
    end
    if missing>0 then lines[#lines+1]=missing.." could not be found in this edition and stay on your other devices." end
    if #lines==1 then lines[1]="Highlights are up to date." end
    return table.concat(lines,"\n")
end

-- Send queued highlight changes now; with automatic sync on, the automatic upload sends them.
function Vayana:pushHighlights(manual)
    if background["highlight-push"] then return end
    if not session or not self:selfTestPassed() or not NetworkMgr:isOnline() then return end
    local repository=AutoSync.repository(session)
    local entries=self:pendingHighlights(repository)
    if #entries==0 then return end
    if self:autoEnabled() then self:scheduleAutoSync(true);return end
    if not manual then return end
    local name=self:deviceName()
    self:writeSyncPercent("highlight-push",0)
    self:background("highlight-push",function()
        local client=self:client()
        local snapshot=client:snapshot()
        self:writeSyncPercent("highlight-push",25)
        return client:retrying(snapshot,function(current)
            self:writeSyncPercent("highlight-push",50)
            return client:publishAnnotations(current,entries,name,Highlights)
        end)
    end,function(settled,ok,reason)
        if ok and type(settled)=="table" then
            Highlights.ack(highlight_queue,settled)
            self:saveHighlights()
            self.settings:saveSetting("last_highlight_sync",os.time())
            self.settings:saveSetting("highlight_error",nil)
            self:highlightsComplete()
        else
            self.settings:saveSetting("highlight_error","Highlight changes queued: "..self:friendlyError(reason))
        end
        self.settings:flush()
        self:statusChanged()
    end,300,function()self:statusChanged()end,function()self:statusChanged()end)
    self:statusChanged()
end

function Vayana:toggleHighlights()
    local enabled=not self:highlightsEnabled()
    if enabled then forgetHighlightSources();self:saveHighlights() end
    self.settings:saveSetting("highlight_sync",enabled)
    self.settings:flush()
    self:message(enabled and ("Highlight sync is ON. Highlights and notes sync with Android Vayana when you open a Vayana book, "
        .."and Kindle changes upload with your reading position.")
        or "Highlight sync is OFF. Highlights stay on this Kindle and are neither sent nor received.")
    if enabled then self:syncHighlights(false) end
end

function Vayana:toggleGoodreads()
    local enabled=not self:goodreadsEnabled()
    forgetHighlightSources();self:saveHighlights()
    self.settings:saveSetting("goodreads_highlights",enabled)
    self.settings:flush()
    self:message(enabled and ("Goodreads popular highlights from Android Vayana show in EPUBs as underlines, with the number of readers in the note. "
        .."They are read-only: removing one hides it on this Kindle only.")
        or "Goodreads popular highlights are hidden on this Kindle.")
    if not self:highlightBook() then return end
    if enabled then self:syncHighlights(false) else pcall(self.planHighlights,self,nil) end
end

function Vayana:selfTest()
    self:job("Checking Vayana companion…", function()
        modules()
        local run = dofile(directory .. "/selftest.lua")
        mkdir(self.cache_dir)
        return run(directory, self.cache_dir, crypto, unzip, Protocol, CFI)
    end, function(report)
        local path = DataStorage:getDataDir() .. "/vayana-self-test.txt"
        local output = io.open(path, "wb")
        if output then output:write(report); output:close() end
        self.settings:saveSetting("selftest_version", SELFTEST_VERSION)
        self.settings:flush()
        self:message(report)
        -- Positions queued while the check was missing can upload now.
        self:scheduleAutoSync(true)
    end)
end

-- Every way into Vayana's pages asks for the PIN first while it is locked, then goes on.
local unpack_all=unpack or table.unpack
for _,name in ipairs({"showDesk","browse","settingsPage","connectionMenu","showSettingsMenu","quickPanel","bookDetails",
    "highlightsPage","batteryPage","statsPage","about","aboutPage","openBook"})do
    local open=assert(Vayana[name],name)
    Vayana[name]=function(self,...)
        if not self:pinLocked() then return open(self,...) end
        local arguments,count={...},select("#",...)
        self:askPin{run=function()open(self,unpack_all(arguments,1,count))end}
    end
end

return Vayana

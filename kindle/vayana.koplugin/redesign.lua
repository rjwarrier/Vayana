-- Redesigned Desk and Library pages, after the Claude Design "Vayana Kindle companion redesign"
-- (drawn at the Paperwhite's 1072 × 1448). Plain KOReader widgets only: desk.lua and home.lua build
-- the models, and fall back to their ButtonTable pages if anything here fails.
local Blitbuffer = require("ffi/blitbuffer")
local Device = require("device")
local Font = require("ui/font")
local Geom = require("ui/geometry")
local GestureRange = require("ui/gesturerange")
local InputContainer = require("ui/widget/container/inputcontainer")
local WidgetContainer = require("ui/widget/container/widgetcontainer")
local FrameContainer = require("ui/widget/container/framecontainer")
local CenterContainer = require("ui/widget/container/centercontainer")
local LeftContainer = require("ui/widget/container/leftcontainer")
local HorizontalGroup = require("ui/widget/horizontalgroup")
local VerticalGroup = require("ui/widget/verticalgroup")
local HorizontalSpan = require("ui/widget/horizontalspan")
local VerticalSpan = require("ui/widget/verticalspan")
local TextWidget = require("ui/widget/textwidget")
local TextBoxWidget = require("ui/widget/textboxwidget")
local ImageWidget = require("ui/widget/imagewidget")
local Widget = require("ui/widget/widget")
local UIManager = require("ui/uimanager")
-- Desk scrolls with KOReader's own container; without it (older KOReader) Desk drops sections to fit.
local has_scroll, ScrollableContainer = pcall(require, "ui/widget/container/scrollablecontainer")
if not has_scroll then ScrollableContainer = nil end
local Screen = Device.screen
local directory = debug.getinfo(1, "S").source:match("^@(.+)/[^/]+$")
local R = {}

local BB = Blitbuffer
local BLACK, WHITE = BB.COLOR_BLACK, BB.COLOR_WHITE
local MUTED = BB.COLOR_GRAY_5 or BLACK       -- #4D4D4D secondary text
local TRACK = BB.COLOR_GRAY_D or WHITE       -- #D6D6D6 progress track
local BAR = BB.COLOR_GRAY or BLACK           -- #A8A8A8 earlier days in the chart
local PANEL = BB.COLOR_GRAY_E or WHITE       -- #EFEFEF Continue strip
local RULE = BB.COLOR_DARK_GRAY or BLACK     -- #8C8C8C thin dividers
local DISABLED = BB.COLOR_GRAY_7 or MUTED    -- #767676 disabled controls

-- Design pixels scale with the screen; fonts are given to KOReader before its own DPI scaling.
local S = {}
local function setup()
    S.w, S.h = Screen:getWidth(), Screen:getHeight()
    -- Scale by the short side: portrait follows the width; landscape keeps full size and drops sections.
    S.k = math.min(S.w, S.h) / 1072
    S.font = Screen:scaleBySize(1000) / 1000
end
local function px(n) return math.floor(n * S.k + 0.5) end
R.px = function(n) setup(); return px(n) end

local faces = {}
local function face(kind, size)
    local scaled = math.max(8, math.floor(size * S.k / S.font + 0.5))
    local key = kind .. scaled
    if faces[key] == nil then
        local f
        if kind == "serif" then f = Font:getFace("NotoSerif-Bold.ttf", scaled) end
        if not f and kind ~= "sans" then f = Font:getFace("tfont", scaled) end
        faces[key] = f or Font:getFace("cfont", scaled) or false
    end
    return faces[key] or nil
end

local function hspan(n) return HorizontalSpan:new{ width = math.max(0, math.floor(n)) } end
local function vspan(n) return VerticalSpan:new{ width = math.max(0, math.floor(n)) } end
local function size(widget) return widget:getSize() end

-- A filled rectangle: rules, chart bars.
local Rect = Widget:extend{ color = BLACK, radius = 0 }
function Rect:init() self.dimen = Geom:new{ w = self.width, h = self.height } end
function Rect:paintTo(bb, x, y)
    if self.width <= 0 or self.height <= 0 then return end
    if self.radius > 0 and bb.paintRoundedRect then
        bb:paintRoundedRect(x, y, self.width, self.height, self.color, math.min(self.radius, math.floor(self.height / 2)))
    else
        bb:paintRect(x, y, self.width, self.height, self.color)
    end
end
local function rect(w, h, color, radius) return Rect:new{ width = math.floor(w), height = math.floor(h), color = color, radius = radius } end

local Progress = Widget:extend{ fraction = 0 }
function Progress:init() self.dimen = Geom:new{ w = self.width, h = self.height } end
function Progress:paintTo(bb, x, y)
    local r = math.floor(self.height / 2)
    local paint = bb.paintRoundedRect and function(...) bb:paintRoundedRect(...) end or function(a, b, c, d, e) bb:paintRect(a, b, c, d, e) end
    paint(x, y, self.width, self.height, TRACK, r)
    local fill = math.floor(self.width * math.max(0, math.min(1, self.fraction)) + 0.5)
    if fill > 0 then paint(x, y, math.max(fill, self.height), self.height, BLACK, r) end
end

-- The 7-day line: thick segments between the days' points, a dot per known day (today filled).
-- points: {x, y} in the widget, or false for a day with no data (the line breaks there).
local LineChart = Widget:extend{}
function LineChart:init() self.dimen = Geom:new{ w = self.width, h = self.height } end
local function dot(bb, cx, cy, r, color)
    if bb.paintRoundedRect then bb:paintRoundedRect(cx - r, cy - r, 2 * r, 2 * r, color, r)
    else bb:paintRect(cx - r, cy - r, 2 * r, 2 * r, color) end
end
function LineChart:paintTo(bb, x, y)
    self.dimen.x, self.dimen.y = x, y
    local t = self.thickness
    local half = math.floor(t / 2)
    for i = 2, #self.points do
        local a, b = self.points[i - 1], self.points[i]
        if a and b then
            local dx, dy = b[1] - a[1], b[2] - a[2]
            local steps = math.max(1, math.floor(math.max(math.abs(dx), math.abs(dy))))
            for step = 0, steps do
                bb:paintRect(x + math.floor(a[1] + dx * step / steps) - half, y + math.floor(a[2] + dy * step / steps) - half, t, t, BLACK)
            end
        end
    end
    for i, p in ipairs(self.points) do
        if p then
            local today = i == #self.points
            dot(bb, x + p[1], y + p[2], self.radius, BLACK)
            if not today then dot(bb, x + p[1], y + p[2], self.radius - t, WHITE) end
        end
    end
end

-- The chart's average: a dashed line, white where it crosses a black bar. level: its place in the widget.
-- skip: {x0, x1, y0, y1} of the numbers, which it never crosses out; dark: the same for the black bars.
local AverageLine = Widget:extend{}
function AverageLine:init() self.dimen = Geom:new{ w = self.width, h = self.height } end
function AverageLine:paintTo(bb, x, y)
    local t = self.thickness
    local top = math.max(0, math.min(self.height - t, self.level - math.floor(t / 2)))
    for from = 0, self.width - 1, self.dash * 2 do
        local to = math.min(from + self.dash, self.width)
        local clear = true
        for _, r in ipairs(self.skip) do
            if to > r[1] and from < r[2] and top + t > r[3] and top < r[4] then clear = false; break end
        end
        if clear then
            local color, middle = BLACK, (from + to) / 2
            for _, r in ipairs(self.dark) do
                if middle > r[1] and middle < r[2] and top >= r[3] and top + t <= r[4] then color = WHITE; break end
            end
            bb:paintRect(x + from, y + top, to - from, t, color)
        end
    end
end

-- Paints its children on top of each other; sized by the first.
local Layered = WidgetContainer:extend{}
function Layered:getSize() return self[1]:getSize() end
function Layered:paintTo(bb, x, y)
    self.dimen = self.dimen or Geom:new{}
    self.dimen.x, self.dimen.y = x, y
    local s = self[1]:getSize()
    self.dimen.w, self.dimen.h = s.w, s.h
    for _, child in ipairs(self) do child:paintTo(bb, x, y) end
end

-- A dashed outline around its content (the Read next card).
local Dashed = WidgetContainer:extend{}
function Dashed:paintTo(bb, x, y)
    self.dimen = self.dimen or Geom:new{}
    self.dimen.x, self.dimen.y = x, y
    self[1]:paintTo(bb, x, y)
    local w, h, t, dash = self.dimen.w, self.dimen.h, self.thickness, self.dash
    for i = self.radius, w - self.radius - 1, dash * 2 do
        local len = math.min(dash, w - self.radius - i)
        bb:paintRect(x + i, y, len, t, BLACK); bb:paintRect(x + i, y + h - t, len, t, BLACK)
    end
    for i = self.radius, h - self.radius - 1, dash * 2 do
        local len = math.min(dash, h - self.radius - i)
        bb:paintRect(x, y + i, t, len, BLACK); bb:paintRect(x + w - t, y + i, t, len, BLACK)
    end
end

-- A fixed-size slot whose content can be replaced after the page is shown (sync progress).
local Live = WidgetContainer:extend{}
function Live:paintTo(bb, x, y)
    self.dimen.x, self.dimen.y = x, y
    local s = self[1]:getSize()
    self[1]:paintTo(bb, x + math.floor((self.dimen.w - s.w) / 2), y + math.floor((self.dimen.h - s.h) / 2))
end
function Live:set(widget)
    if self[1] and self[1].free then self[1]:free() end
    self[1] = widget
end

-- Tappable region with the size of its content.
local Tap = InputContainer:extend{}
function Tap:init()
    local s = self[1]:getSize()
    self.dimen = Geom:new{ x = 0, y = 0, w = s.w, h = s.h }
    self.ges_events = self.ges_events or {}
    self.ges_events.TapVayanaItem = { GestureRange:new{ ges = "tap", range = self.dimen } }
    if self.hold_callback then
        self.ges_events.HoldVayanaItem = { GestureRange:new{ ges = "hold", range = self.dimen } }
    end
end
function Tap:onTapVayanaItem()
    if self.callback then
        -- Run after this gesture finishes: the callback usually closes the page that holds us.
        UIManager:nextTick(self.callback)
    end
    return true
end

function Tap:onHoldVayanaItem()
    if not self.hold_callback then return false end
    UIManager:nextTick(self.hold_callback)
    return true
end

-- KOReader's screenshot module is an active widget even under a Vayana page or dialog.
-- Capture the existing framebuffer; leave the page, scroll position and picker in place.
local function screenshotTitle(widget)
    return Tap:new{hold_callback=function()
        UIManager:sendEvent(require("ui/event"):new("Screenshot"))
    end,widget}
end

local function tap(ctx, id, widget, callback)
    if not callback then return widget end
    ctx.taps[id] = callback
    return Tap:new{ id = id, callback = callback, widget }
end

local function label(text, kind, fsize, color, max_width)
    return TextWidget:new{ text = text, face = face(kind, fsize), fgcolor = color or BLACK, max_width = max_width,
        padding = 0, bold = kind ~= "sans" and kind ~= "serif" }
end

-- A number and its smaller unit on one base line. Aligning the boxes is not enough: the larger font keeps
-- more room below its letters, which would leave the unit hanging under the number.
local function withUnit(number, unit)
    local function below(widget) return widget.getBaseline and widget:getSize().h - widget:getBaseline() or 0 end
    return HorizontalGroup:new{ align = "bottom", number,
        VerticalGroup:new{ align = "left", unit, vspan(below(number) - below(unit)) } }
end

-- Wrapped text, cut to a number of lines with an ellipsis.
local function para(text, kind, fsize, width, lines, opts)
    opts = opts or {}
    local args = { text = text, face = face(kind, fsize), width = math.floor(width), fgcolor = opts.color or BLACK,
        bgcolor = opts.bg or WHITE, alignment = opts.align or "left", line_height = opts.line_height or 0.12,
        bold = kind ~= "sans" and kind ~= "serif" }
    local box = TextBoxWidget:new(args)
    if lines and box.line_height_px and box:getSize().h > lines * box.line_height_px + 1 then
        local height = lines * box.line_height_px
        box:free()
        args.height, args.height_adjust, args.height_overflow_show_ellipsis = height, true, true
        box = TextBoxWidget:new(args)
    end
    return box
end

-- Content in a frame of a fixed size: border, rounded corners, background.
local function box(content, o)
    o = o or {}
    local b = o.border or 0
    local s = size(content)
    local pad = o.pad or 0
    local w = math.floor(o.width or (s.w + 2 * b + 2 * pad))
    local h = math.floor(o.height or (s.h + 2 * b + 2 * (o.pad_v or 0)))
    local inner
    if o.align == "left" then
        inner = HorizontalGroup:new{ align = "center", hspan(pad),
            LeftContainer:new{ dimen = Geom:new{ w = math.max(1, w - 2 * b - pad), h = h - 2 * b }, content } }
    else
        inner = CenterContainer:new{ dimen = Geom:new{ w = w - 2 * b, h = h - 2 * b }, content }
    end
    return FrameContainer:new{ bordersize = b, color = o.color or BLACK, radius = o.radius, background = o.bg,
        padding = 0, margin = 0, width = w, height = h, inner }
end

local function icon(name, isize, o)
    if not directory then return nil end
    o = o or {}
    local ok, widget = pcall(function()
        local w = ImageWidget:new{ file = directory .. "/icons/" .. name .. (o.white and "-white" or "") .. ".svg",
            width = isize, height = isize, alpha = true, dim = o.dim, file_do_cache = true }
        w:getSize()
        return w
    end)
    return ok and widget or nil
end

-- Book cover in a rounded frame; a grey card with the format when there is no thumbnail yet.
local function cover(path, w, h, fallback, border, radius)
    border = border or px(2)
    local inner_w, inner_h = w - 2 * border, h - 2 * border
    local content
    if path then
        local ok, image = pcall(function()
            local i = ImageWidget:new{ file = path, width = inner_w, height = inner_h, scale_factor = 0, file_do_cache = true }
            i:getSize()
            return i
        end)
        if ok then content = image end
    end
    if not content then
        content = para(fallback or "", "bold", math.max(14, math.floor(w / 9 / S.k)), inner_w - px(12), 3,
            { align = "center", color = MUTED, bg = PANEL })
        return box(content, { width = w, height = h, border = border, radius = radius or px(8), bg = PANEL })
    end
    return box(content, { width = w, height = h, border = border, radius = radius or px(8), bg = WHITE })
end

-- Pill or rounded button: optional icon then text, filled black or outlined.
local function button(ctx, id, text, o, callback)
    o = o or {}
    local filled, disabled = o.filled and not o.disabled, o.disabled
    local fg = filled and WHITE or (disabled and DISABLED or BLACK)
    local h = px(o.height or 64)
    local row = HorizontalGroup:new{ align = "center" }
    local glyph = o.icon and icon(o.icon, px(o.icon_size or 26), { white = filled, dim = disabled })
    if glyph and not o.icon_after then row[#row + 1] = glyph; if text ~= "" then row[#row + 1] = hspan(px(10)) end end
    if text ~= "" then row[#row + 1] = label(text, o.weight or "bold", o.font or 24, fg, o.max_text) end
    if glyph and o.icon_after then row[#row + 1] = hspan(px(10)); row[#row + 1] = glyph end
    local widget = box(row, { width = o.width, height = h, pad = px(o.pad or 22), border = o.border or px(2),
        radius = o.radius or math.floor(h / 2), bg = filled and BLACK or (o.bg or WHITE), align = o.align,
        color = disabled and (BB.COLOR_GRAY or DISABLED) or (o.border_color or BLACK) })
    return tap(ctx, id, widget, not disabled and callback or nil)
end

local function inset(widget, margin) return HorizontalGroup:new{ hspan(margin), widget } end

local function header(ctx, title, subtitle, right)
    local margin = px(56)
    local inner = S.w - 2 * margin
    local tools = HorizontalGroup:new{ align = "center" }
    for i, widget in ipairs(right) do
        if i > 1 then tools[#tools + 1] = hspan(px(12)) end
        tools[#tools + 1] = widget
    end
    local tools_w = size(tools).w
    local left = screenshotTitle(VerticalGroup:new{ align = "left",
        label(title, "serif", 46, BLACK, inner - tools_w - px(16)), vspan(px(2)),
        label(subtitle, "sans", 24, MUTED, inner - tools_w - px(16)) })
    local row = HorizontalGroup:new{ align = "center", hspan(margin), left,
        hspan(inner - size(left).w - tools_w), tools }
    return VerticalGroup:new{ align = "left", vspan(px(30)), row, vspan(px(24)), rect(S.w, px(2)) }
end

local function tabBar(ctx, tabs)
    local n = #tabs
    local cell = math.floor(S.w / n)
    local height = px(116)
    local row = HorizontalGroup:new{ align = "top" }
    for i, t in ipairs(tabs) do
        local w = i == n and S.w - cell * (n - 1) or cell
        local parts = VerticalGroup:new{ align = "center" }
        local glyph = icon(t.icon, px(34), { dim = not t.current })
        if glyph then parts[#parts + 1] = glyph; parts[#parts + 1] = vspan(px(6)) end
        local text = label(t.label, (t.current or t.busy) and "bold" or "sans", 22, (t.current or t.busy) and BLACK or MUTED, w - px(8))
        if t.id == "sync" then
            -- Sync progress replaces this label in place, without redrawing the page.
            local slot = Live:new{ dimen = Geom:new{ w = w - px(8), h = size(text).h }, text }
            ctx.live_tab, ctx.live_tab_width = slot, w - px(8)
            text = slot
        end
        parts[#parts + 1] = text
        local column = VerticalGroup:new{ align = "center", rect(w, px(8), t.current and BLACK or WHITE),
            CenterContainer:new{ dimen = Geom:new{ w = w, h = height - px(8) }, parts } }
        row[#row + 1] = tap(ctx, "tab-" .. t.id, column, not t.current and t.callback or nil)
    end
    return VerticalGroup:new{ align = "left", rect(S.w, px(2)), row }
end

local function minutesText(seconds)
    if seconds == nil then return "—" end
    return tostring(math.floor(math.max(0, tonumber(seconds) or 0) / 60))
end

-- The page itself: full screen, swipes and Back like fullscreen.lua.
R.Page = InputContainer:extend{ covers_fullscreen = true, vayana_window = true }
function R.Page:init()
    self.dimen = Geom:new{ x = 0, y = 0, w = Screen:getWidth(), h = Screen:getHeight() }
    self.key_events = self.key_events or {}
    self.ges_events = self.ges_events or {}
    if Device:hasKeys() then self.key_events.Close = { { Device.input.group.Back } } end
    if Device:isTouchDevice() then
        self.ges_events.Swipe = { GestureRange:new{ ges = "swipe", range = self.dimen } }
    end
    self[1] = FrameContainer:new{ width = self.dimen.w, height = self.dimen.h, padding = 0, margin = 0, bordersize = 0,
        background = WHITE, self.content }
end
function R.Page:onShow() UIManager:setDirty(self, function() return "ui", self.dimen end); return true end
function R.Page:onCloseWidget()
    UIManager:setDirty(nil, function() return "ui", self.dimen end)
    if self.on_closed then self.on_closed() end
end
-- Update the Sync tab and the status line in place, refreshing only those parts of the screen.
function R.Page:setSyncStatus(tab_text, line_text)
    local busy = tab_text ~= "Sync"
    local function refresh(slot)
        if slot.dimen.x then
            local region = Geom:new{ x = slot.dimen.x, y = slot.dimen.y, w = slot.dimen.w, h = slot.dimen.h }
            UIManager:setDirty(self, function() return "ui", region end)
        end
    end
    if self.live_tab and tab_text then
        self.live_tab:set(label(tab_text, busy and "bold" or "sans", 22, busy and BLACK or MUTED, self.live_tab_width))
        refresh(self.live_tab)
    end
    if self.live_status and line_text then
        self.live_status:set(label(line_text, "sans", 22, MUTED, self.live_status.dimen.w))
        refresh(self.live_status)
    end
end
-- Replace the Book details download button with new text (download progress), in place.
function R.Page:setDownloadText(text)
    local live = self.live_download
    if not live then return end
    local sub = { taps = {} }
    live.slot:set(button(sub, "details-download", text, live.options, live.callback))
    for id, callback in pairs(sub.taps) do self.taps[id] = callback end
    if live.slot.dimen.x then
        local region = Geom:new{ x = live.slot.dimen.x, y = live.slot.dimen.y, w = live.slot.dimen.w, h = live.slot.dimen.h }
        UIManager:setDirty(self, function() return "ui", region end)
    end
end
function R.Page:onClose()
    UIManager:close(self)
    if self.close_callback then self.close_callback() end
    return true
end
function R.Page:onSwipe(_, ges)
    local direction = ges and ges.direction
    if direction == "west" and self.next_page then self.next_page(); return true end
    if direction == "east" and self.previous_page then self.previous_page(); return true end
    if direction == "south" then return self:onClose() end
    return false
end

-- Stack the header, the sections that fit and the tab bar; the tab bar sits at the bottom.
local function compose(head, sections, nav, gap, top)
    local body = VerticalGroup:new{ align = "left", head, vspan(top) }
    local used = size(head).h + top
    for i, section in ipairs(sections) do
        if i > 1 then body[#body + 1] = vspan(gap); used = used + gap end
        body[#body + 1] = section
        used = used + size(section).h
    end
    body[#body + 1] = vspan(S.h - used - size(nav).h)
    body[#body + 1] = nav
    return body
end

------------------------------------------------------------------------------------------------ Desk

local function deskHero(ctx, hero, inner, compact)
    if not hero.book then
        local column = VerticalGroup:new{ align = "left",
            label(hero.empty_title, "bold", 22, MUTED), vspan(px(12)),
            para(hero.empty_text, "serif", 40, inner - px(64), 2), vspan(px(22)),
            button(ctx, "desk-browse", "Browse library", { icon = "arrow", icon_after = true, height = 68, font = 26 }, hero.on_library) }
        return tap(ctx, "desk-current", box(column, { width = inner, pad = px(30), pad_v = px(28), border = px(2),
            radius = px(18), align = "left" }), hero.on_library)
    end
    local cw, ch = compact and px(150) or px(228), compact and px(225) or px(342)
    -- The text beside the cover, from its heading to the bottom of the Resume button, for a cover this wide.
    local function build(rw)
        local top = VerticalGroup:new{ align = "left",
            label("CONTINUE READING", "bold", 22, MUTED, rw), vspan(px(14)),
            para(hero.title, "serif", compact and 40 or 52, rw, compact and 2 or 3), vspan(px(12)),
            label(hero.author or "", "sans", 30, MUTED, rw) }
        local percent = label(hero.percent .. "%", "bold", 30)
        -- "EPUB · About 3 h left": the time left at this reader's pace, once it is known.
        -- With a finish date too, whatever does not fit goes: first the format, then the date.
        local room = rw - size(percent).w - px(16)
        local function joined(...)
            local parts = {}
            for _, part in ipairs({ ... }) do if part ~= "" then parts[#parts + 1] = part end end
            return table.concat(parts, " · ")
        end
        local left, done = hero.time_left or "", hero.time_left and hero.finish and "done " .. hero.finish or ""
        local format
        for _, text in ipairs({ joined(hero.format or "", left, done), joined(left, done), joined(hero.format or "", left) }) do
            if format then format:free() end
            format = label(text, "sans", 22, MUTED)
            if size(format).w <= room then break end
        end
        if size(format).w > room then format:free(); format = label(left ~= "" and left or hero.format or "", "sans", 22, MUTED, room) end
        local bh = compact and 76 or 92
        local actions
        if hero.on_details then
            -- Details sits beside Resume: the book page (rating, series, Read next, remove download).
            local details = button(ctx, "desk-details", "", { icon = "about", icon_size = 32, width = px(bh), height = bh,
                radius = px(16), pad = 0 }, hero.on_details)
            actions = HorizontalGroup:new{ align = "center",
                button(ctx, "desk-resume", hero.ready and "Resume reading" or "Download and resume",
                    { filled = true, icon = "book", icon_size = 32, width = rw - size(details).w - px(14), height = bh,
                      radius = px(16), font = compact and 28 or 32 }, hero.on_open),
                hspan(px(14)), details }
        else
            actions = button(ctx, "desk-resume", hero.ready and "Resume reading" or "Download and resume",
                { filled = true, icon = "book", icon_size = 32, width = rw, height = bh, radius = px(16),
                  font = compact and 28 or 32 }, hero.on_open)
        end
        local bottom = VerticalGroup:new{ align = "left",
            HorizontalGroup:new{ align = "bottom", percent, hspan(rw - size(percent).w - size(format).w), format },
            vspan(px(14)), Progress:new{ width = rw, height = px(14), fraction = hero.percent / 100 }, vspan(px(28)),
            actions }
        return top, bottom, size(top).h + size(bottom).h
    end
    -- The cover ends level with the button, keeping its 2:3 shape. A wider cover narrows the text, which can
    -- wrap the title onto another line, so measure again until both agree (the title's lines are limited).
    local top, bottom, used = build(inner - cw - px(44))
    while used + px(22) > ch do
        ch = used + px(22)
        cw = math.floor(ch * 2 / 3 + 0.5)
        top:free()
        bottom:free()
        top, bottom, used = build(inner - cw - px(44))
    end
    local column = VerticalGroup:new{ align = "left", top, vspan(ch - used), bottom }
    local row = HorizontalGroup:new{ align = "top",
        cover(hero.cover, cw, ch, hero.title, px(2), px(10)), hspan(px(44)), column }
    return tap(ctx, "desk-current", row, hero.on_open)
end

-- Today, session, week and (with stats.streak) the reading streak, side by side.
-- stats.today_scope ("kindle" or "all") names whose minutes TODAY counts; tapping it switches.
local function deskStats(ctx, stats, inner)
    local four = stats.streak ~= nil
    -- With four numbers, TODAY keeps enough room for its longest heading.
    local first = math.floor(inner * (four and 0.3 or 1 / 3))
    local col = four and math.floor((inner - first) / 3) or first
    local pad = px(four and 26 or 36)
    local function column(title, seconds, w, pad, fraction, swap, days)
        local value = label(days and tostring(days) or minutesText(seconds), "bold", 58)
        if days or seconds ~= nil then
            value = withUnit(value, label(days and (days == 1 and " day" or " days") or " min", "sans", 28))
        end
        local heading = label(title, "bold", 22, MUTED, w - pad - (swap and px(44) or 0))
        if swap then
            heading = HorizontalGroup:new{ align = "center", heading, hspan(px(8)), icon(days and "next" or "sort", 24) }
        end
        local content = VerticalGroup:new{ align = "left", vspan(px(20)), heading, vspan(px(4)), value }
        -- Today's goal, as a bar under the minutes.
        -- goal_space keeps its room when it is hidden, so switching TODAY moves nothing below.
        if fraction or stats.goal_space then
            content[#content + 1] = vspan(px(10))
            content[#content + 1] = fraction and Progress:new{ width = math.max(px(40), w - pad - px(36)), height = px(10),
                fraction = fraction } or vspan(px(10))
        end
        content[#content + 1] = vspan(px(20))
        return HorizontalGroup:new{ align = "top", hspan(pad), LeftContainer:new{
            dimen = Geom:new{ w = w - pad, h = size(content).h }, content } }
    end
    local scope = stats.today_scope
    local a = column(scope == "all" and "TODAY · ALL DEVICES" or scope and "TODAY · KINDLE" or "TODAY", stats.today, first, 0,
        stats.goal_fraction, stats.on_today_scope)
    a = tap(ctx, "desk-today-scope", a, stats.on_today_scope)
    local b = column("THIS SESSION", stats.session, col - 1, pad)
    local c = column("THIS WEEK", stats.week, (four and col or inner - first - col) - 1, pad)
    local d = four and column("STREAK", nil, inner - first - 2 * col - 1, pad, nil, stats.on_streak, math.max(0, math.floor(stats.streak)))
    if d then d = tap(ctx, "desk-streak", d, stats.on_streak) end
    local h = math.max(size(a).h, size(b).h, size(c).h)
    local row = HorizontalGroup:new{ align = "top", a, rect(1, h), b, rect(1, h), c }
    if d then row[#row + 1] = rect(1, h); row[#row + 1] = d end
    local group = VerticalGroup:new{ align = "left", rect(inner, px(2)), row, rect(inner, px(2)) }
    -- "22 of 30 min today": only with a goal set.
    if stats.goal_text then
        group[#group + 1] = vspan(px(14))
        group[#group + 1] = label(stats.goal_text, "bold", 24, BLACK, inner)
    end
    return group
end

-- Bars or a line, switched from the chart itself: the two buttons in its title row, or a tap on
-- the chart, which flips to the other style. split: each day's bar has two sections, this
-- Kindle (black, below) and the other devices (grey, above), with the day's total over it.
-- as_of: when the other devices' minutes were last brought in, under the chart. scope: "kindle" or "all".
-- Every view has the same size, and the same minutes sit at the same height as a bar or as a point.
local function deskChart(ctx, days, average, inner, style, on_style, split, as_of, scope)
    local line = style == "line"
    split = split and not line
    local title = label("Last 7 days", "bold", 30)
    local avg = average and label("Avg " .. math.floor(average / 60 + 0.5) .. " min/day", "sans", 24, MUTED) or hspan(0)
    local avg_line = math.max(2, px(3))
    local has_line = average ~= nil and average >= 60
    if has_line then
        -- The same dashes beside the number say what the line is.
        avg = HorizontalGroup:new{ align = "center", rect(px(10), avg_line), hspan(px(6)), rect(px(10), avg_line), hspan(px(6)),
            rect(px(10), avg_line), hspan(px(12)), avg }
    end
    local switch = HorizontalGroup:new{ align = "center",
        button(ctx, "chart-bars", "", { icon = "chart-bar", icon_size = 28, height = 52, pad = 12, filled = not line,
            radius = px(12) }, function() if line and on_style then on_style("bars") end end),
        hspan(px(8)),
        button(ctx, "chart-line", "", { icon = "chart-line", icon_size = 28, height = 52, pad = 12, filled = line,
            radius = px(12) }, function() if not line and on_style then on_style("line") end end) }
    local right = HorizontalGroup:new{ align = "center", avg, hspan(px(20)), switch }
    local head = HorizontalGroup:new{ align = "center", title, hspan(inner - size(title).w - size(right).w), right }
    local gap = px(20)
    local colw = math.floor((inner - 6 * gap) / 7)
    local area, maxbar = px(200), px(150)
    local radius, thickness = px(9), math.max(2, px(4))
    local lift = radius + px(6)
    local maximum = 1
    -- Once other devices' time is known, black always means this Kindle, in both views.
    local both = false
    for _, day in ipairs(days) do
        maximum = math.max(maximum, math.floor((day.seconds or 0) / 60))
        if day.other ~= nil then both = true end
    end
    -- One bar, or its two sections. A section without a whole minute is left out.
    local function bar(day, barh, today)
        local kindle, other = day.kindle or 0, split and day.other or 0
        if not split or other < 60 then return rect(colw, barh, (both or today) and BLACK or BAR, px(8)) end
        if kindle < 60 then return rect(colw, barh, BAR, px(8)) end
        local least, seam = px(4), math.max(2, px(3))
        local lower = math.max(least, math.floor(barh * kindle / (kindle + other) + 0.5))
        local upper = math.max(least, barh - lower - seam)
        return VerticalGroup:new{ align = "center", rect(colw, upper, BAR, px(6)), vspan(seam), rect(colw, lower, BLACK, px(6)) }
    end
    local skip, dark = {}, {}
    local bars, names = HorizontalGroup:new{ align = "bottom" }, HorizontalGroup:new{ align = "top" }
    local points = {}
    for i, day in ipairs(days) do
        if i > 1 then bars[#bars + 1] = hspan(gap); names[#names + 1] = hspan(gap) end
        local today = i == #days
        local minutes = day.seconds ~= nil and math.floor(math.max(0, day.seconds) / 60) or nil
        local value = label(minutesText(day.seconds), today and "bold" or "sans", 22, BLACK, colw)
        local barh = minutes and math.floor(minutes / maximum * maxbar + 0.5) or 0
        local stack
        -- A point needs its radius above the base line; numbers use the same height in both styles.
        local level = math.max(barh, radius)
        local above = area - size(value).h - lift - level
        local left = (i - 1) * (colw + gap)
        local function numberAt(top)
            local s, air = size(value), px(3)
            local x = left + math.floor((colw - s.w) / 2)
            skip[#skip + 1] = { x - air, x + s.w + air, top - air, top + s.h + air }
        end
        if line then
            -- The value sits just above its point; the line is painted over the columns.
            stack = VerticalGroup:new{ align = "center", vspan(above), value, vspan(lift + level) }
            local x = left + math.floor(colw / 2)
            points[i] = minutes and { x, area - level } or false
        else
            local filled = bar(day, barh, today)
            stack = VerticalGroup:new{ align = "center", vspan(above), value, vspan(lift + level - size(filled).h), filled }
            local lowest = filled[1] and filled[#filled] or filled
            if lowest.color == BLACK then dark[#dark + 1] = { left, left + colw, area - size(lowest).h, area } end
        end
        numberAt(above)
        bars[#bars + 1] = CenterContainer:new{ dimen = Geom:new{ w = colw, h = area }, stack }
        names[#names + 1] = CenterContainer:new{ dimen = Geom:new{ w = colw, h = px(32) },
            label(today and "Today" or day.label, today and "bold" or "sans", 22, today and BLACK or MUTED, colw) }
    end
    local plot = Layered:new{ bars }
    if line then
        plot[#plot + 1] = LineChart:new{ width = size(bars).w, height = area, points = points,
            radius = radius, thickness = thickness }
    end
    if has_line then
        local high = math.min(maxbar, math.floor(average / 60 / maximum * maxbar + 0.5))
        plot[#plot + 1] = AverageLine:new{ width = size(bars).w, height = area, level = area - high,
            thickness = avg_line, dash = px(10), skip = skip, dark = dark }
    end
    plot = tap(ctx, "chart-flip", plot, on_style and function() on_style(line and "bars" or "line") end or nil)
    local chart = VerticalGroup:new{ align = "left", head, vspan(px(22)), plot, rect(inner, px(2)), vspan(px(12)), names }
    -- One row in every view, so nothing below the chart moves when the view changes.
    local foot
    if split then
        foot = HorizontalGroup:new{ align = "center", rect(px(22), px(22), BLACK, px(4)), hspan(px(10)),
            label("This Kindle", "sans", 22, MUTED), hspan(px(32)), rect(px(22), px(22), BAR, px(4)), hspan(px(10)),
            label("Other devices" .. (as_of and " " .. as_of or ""), "sans", 22, MUTED) }
    else
        foot = label(as_of and "Other devices " .. as_of or scope == "kindle" and "This Kindle only"
            or scope == "all" and "Other devices: not synced yet" or " ", "sans", 22, MUTED, inner)
    end
    chart[#chart + 1] = vspan(px(12))
    chart[#chart + 1] = LeftContainer:new{ dimen = Geom:new{ w = inner, h = px(32) }, foot }
    return chart
end

local function deskQueue(ctx, queue, inner)
    local pad_h, pad_v = px(30), px(22)
    local cw = inner - 2 * pad_h
    local title = VerticalGroup:new{ align = "left", label("Read next", "bold", 30), vspan(px(4)),
        label(#queue.items > 0 and (queue.count .. " queued") or "Nothing queued yet", "sans", 24, MUTED) }
    local action = #queue.items > 0
        and button(ctx, "desk-queue", "See all", { icon = "arrow", icon_after = true, height = 60, font = 24 }, queue.on_all)
        or button(ctx, "desk-queue", "Browse library", { icon = "arrow", icon_after = true, height = 68, font = 26 }, queue.on_browse)
    local content = VerticalGroup:new{ align = "left",
        HorizontalGroup:new{ align = "center", title, hspan(cw - size(title).w - size(action).w), action } }
    if #queue.items > 0 then
        content[#content + 1] = vspan(px(16))
        local row = HorizontalGroup:new{ align = "top" }
        local gap = px(28)
        local item_w = math.floor((cw - gap) / 2)
        for i, item in ipairs(queue.items) do
            if i > 1 then row[#row + 1] = hspan(gap) end
            local text_w = item_w - px(54) - px(18)
            local text = VerticalGroup:new{ align = "left", para(item.title, "serif", 24, text_w, 2), vspan(px(6)),
                label(item.author or "", "sans", 20, MUTED, text_w) }
            row[#row + 1] = tap(ctx, "desk-next-" .. i, HorizontalGroup:new{ align = "top",
                cover(item.cover, px(54), px(81), item.title, px(1), px(6)), hspan(px(18)),
                LeftContainer:new{ dimen = Geom:new{ w = text_w, h = math.max(px(81), size(text).h) }, text } }, item.on_tap)
        end
        content[#content + 1] = row
    end
    local s = size(content)
    local inner_box = box(content, { width = inner, height = s.h + 2 * pad_v, pad = pad_h, align = "left" })
    return Dashed:new{ dimen = Geom:new{ w = inner, h = s.h + 2 * pad_v }, thickness = px(2), dash = px(10),
        radius = px(18), inner_box }
end

-- model: see desk.lua. Returns the page and which optional sections fit.
-- The scrolling part of Desk: a swipe moves one screen, lined up on a section. A downward swipe at
-- the top still closes the page, and sideways swipes are left to the page.
local DeskScroll = ScrollableContainer and ScrollableContainer:extend{ swipe_full_view = true }
if DeskScroll then
    function DeskScroll:onScrollableSwipe(arg, ges)
        local direction = ges and ges.direction
        if direction == "east" or direction == "west" then return false end
        if direction == "south" and (self._scroll_offset_y or 0) <= 0 then return false end
        if direction == "north" and (self._scroll_offset_y or 0) >= (self._max_scroll_offset_y or 0) then return false end
        return ScrollableContainer.onScrollableSwipe(self, arg, ges)
    end
    function DeskScroll:_scrollBy(dx, dy, steps)
        ScrollableContainer._scrollBy(self, dx, dy, steps)
        if self.on_scroll then self.on_scroll(self._scroll_offset_y or 0) end
    end
end

function R.desk(model)
    setup()
    local ctx = { taps = {} }
    local margin = px(56)
    local inner = S.w - 2 * margin
    local tools = {}
    if model.battery_text then
        tools[#tools + 1] = button(ctx, "desk-battery", model.battery_text,
            { filled = true, height = 64, font = 24 }, model.on_battery)
    end
    -- Highlights and notes across the books on this Kindle; opens over Desk.
    if model.on_highlights then
        tools[#tools + 1] = button(ctx, "desk-highlights", "",
            { icon = "bookmark", icon_size = 32, height = 64, pad = 14 }, model.on_highlights)
    end
    tools[#tools + 1] = button(ctx, "desk-sync", model.sync_text,
        { icon = "sync", height = 64, font = 24, max_text = px(300) }, model.on_sync_status)
    tools[#tools + 1] = button(ctx, "desk-close", "",
        { icon = "close", icon_size = 36, height = 64, border = 0, pad = 14 }, model.on_close)
    local head = header(ctx, "Vayana", model.subtitle, tools)
    local nav = tabBar(ctx, model.tabs)
    local gap, top = px(26), px(30)
    local available = S.h - size(head).h - size(nav).h - top - px(8)
    local function build(c, compact, keep)
        local list, shown = {}, {}
        list[#list + 1] = inset(deskHero(c, model.hero, inner, compact), margin)
        if keep.stats then list[#list + 1] = inset(deskStats(c, model, inner), margin); shown.stats = true end
        if keep.chart then
            list[#list + 1] = inset(deskChart(c, model.days, model.average, inner, model.chart_style, model.on_chart_style,
                model.split, model.others_as_of, model.today_scope), margin)
            shown.chart = true
        end
        if keep.queue then list[#list + 1] = inset(deskQueue(c, model.queue, inner), margin); shown.queue = true end
        local total = (#list - 1) * gap
        for _, section in ipairs(list) do total = total + size(section).h end
        return list, shown, total
    end
    if DeskScroll then
        -- Everything shows; the part between the header and the tab bar scrolls.
        local list = build(ctx, false, { stats = true, chart = true, queue = true })
        local view_h = S.h - size(head).h - size(nav).h
        local bar = DeskScroll.scroll_bar_width or px(6)
        local items, rows, y = { vspan(top) }, {}, 0
        for i, section in ipairs(list) do
            local start = y
            local spacing = i == 1 and top or gap
            if i > 1 then items[#items + 1] = vspan(gap) end
            items[#items + 1] = section
            local h = size(section).h
            y = y + spacing + h
            rows[#rows + 1] = { top = start, bottom = y - 1, content_top = start + spacing, content_bottom = y - 1 }
        end
        items[#items + 1] = vspan(px(30))
        local column = VerticalGroup:new(items)
        column.align = "left"
        -- Narrower by the scroll bar, which sits in the right margin: no sideways scrolling.
        local content = WidgetContainer:new{ dimen = Geom:new{ x = 0, y = 0, w = S.w - 3 * bar, h = size(column).h }, column }
        local scroller = DeskScroll:new{ dimen = Geom:new{ x = 0, y = 0, w = S.w, h = view_h }, step_scroll_grid = rows,
            on_scroll = model.on_scroll, content }
        if (tonumber(model.scroll_y) or 0) > 0 then scroller:setScrolledOffset(Geom:new{ x = 0, y = model.scroll_y }) end
        local page = R.Page:new{ content = VerticalGroup:new{ align = "left", head, scroller, nav },
            close_callback = model.close_callback, on_closed = model.on_closed,
            live_tab = ctx.live_tab, live_tab_width = ctx.live_tab_width }
        scroller.show_parent = page
        page.cropping_widget = scroller
        page.scroller = scroller
        page.taps = ctx.taps
        return page, { stats = true, chart = true, queue = true }
    end
    -- Read next matters more than the chart: on short or landscape screens (or larger real fonts)
    -- the hero shrinks, then the chart goes, then the totals; Read next goes last.
    local attempts = {
        { false, { stats = true, chart = true, queue = true } },
        { true, { stats = true, chart = true, queue = true } },
        { false, { stats = true, queue = true } },
        { true, { stats = true, queue = true } },
        { true, { queue = true } },
        { true, {} },
    }
    local sections, shown, sections_ctx
    for _, attempt in ipairs(attempts) do
        -- Each attempt records its own taps; only the layout that is shown keeps them.
        sections_ctx = { taps = {} }
        local total
        sections, shown, total = build(sections_ctx, attempt[1], attempt[2])
        if total <= available then break end
    end
    for id, callback in pairs(sections_ctx.taps) do ctx.taps[id] = callback end
    local page = R.Page:new{ content = compose(head, sections, nav, gap, top), close_callback = model.close_callback,
        on_closed = model.on_closed, live_tab = ctx.live_tab, live_tab_width = ctx.live_tab_width }
    page.taps = ctx.taps
    return page, shown
end

--------------------------------------------------------------------------------------------- Library

local function chips(ctx, list, inner)
    for _, fsize in ipairs({ 24, 21, 18 }) do
        local row = HorizontalGroup:new{ align = "center" }
        local taps = {}
        for i, chip in ipairs(list) do
            if i > 1 then row[#row + 1] = hspan(px(12)) end
            local sub = { taps = taps }
            row[#row + 1] = button(sub, "chip-" .. chip.id, chip.label,
                { filled = chip.selected, height = 60, font = fsize, pad = fsize == 24 and 24 or 16 },
                not chip.selected and chip.callback or nil)
        end
        if size(row).w <= inner or fsize == 18 then
            for id, callback in pairs(taps) do ctx.taps[id] = callback end
            return row
        end
    end
end

local function toolbar(ctx, model, inner)
    local seg_cell = px(72)
    local function segment(id, name, selected, callback)
        local glyph = icon(name, px(28), { white = selected })
            or label(name == "grid" and "Grid" or "List", "bold", 18, selected and WHITE or BLACK)
        return tap(ctx, id, box(glyph, { width = seg_cell, height = px(72), bg = selected and BLACK or WHITE }),
            not selected and callback or nil)
    end
    local grid = model.layout == "grid"
    local toggle = box(HorizontalGroup:new{ align = "center",
        segment("layout-grid", "grid", grid, function() model.on_layout("grid") end), rect(px(2), px(72)),
        segment("layout-list", "list", not grid, function() model.on_layout("list") end) },
        { border = px(2), radius = px(16), height = px(76) })
    local sort = button(ctx, "library-sort", model.sort_label, { icon = "sort", height = 76, radius = px(16), font = 24, pad = 20 },
        model.on_sort)
    local search_w = inner - size(sort).w - size(toggle).w - 2 * px(14)
    local glyph = icon("search", px(30))
    local tag = type(model.tag) == "string" and model.tag ~= "" and model.tag or nil
    local searching = (model.query or "") ~= "" or tag ~= nil
    local query = (model.query or "") ~= "" and model.query or "Search title or author"
    -- A chosen tag shows in the field; the ✕ clears it with the search.
    if tag then query = ((model.query or "") ~= "" and (model.query .. " · ") or "") .. "Tag: " .. tag end
    -- While a search is on, an ✕ at the end of the field clears it in one tap.
    local clear = searching and model.on_clear_search and tap(ctx, "library-search-clear",
        box(icon("close", px(30)) or label("✕", "bold", 26, BLACK), { width = px(56), height = px(56), border = 0 }),
        model.on_clear_search) or nil
    local text_w = search_w - px(44) - px(44) - (clear and px(56) + px(10) or 0)
    local field_items = { glyph or hspan(0), hspan(px(14)), label(query, "sans", 26, searching and BLACK or MUTED, text_w) }
    if clear then
        -- Push the ✕ to the right edge of the field.
        field_items[#field_items + 1] = hspan(math.max(0, text_w - size(field_items[3]).w) + px(10))
        field_items[#field_items + 1] = clear
    end
    local field = HorizontalGroup:new(field_items)
    field.align = "center"
    local search = tap(ctx, "library-search", box(field, { width = search_w, height = px(76), border = px(2),
        radius = px(16), pad = px(22), align = "left" }), model.on_search)
    return HorizontalGroup:new{ align = "center", search, hspan(px(14)), sort, hspan(px(14)), toggle }
end

local function continueStrip(ctx, cont, inner)
    local resume = button(ctx, "library-resume", "Resume", { filled = true, height = 68, font = 26, pad = 30 }, cont.on_open)
    local text_w = inner - px(24) * 2 - px(64) - px(22) * 2 - size(resume).w
    local text = VerticalGroup:new{ align = "left", label("CONTINUE · " .. cont.percent .. "%", "bold", 20, MUTED, text_w),
        vspan(px(4)), para(cont.title, "serif", 30, text_w, 2, { bg = PANEL }) }
    local top = HorizontalGroup:new{ align = "center", hspan(px(24)), cover(cont.cover, px(64), px(96), cont.title, px(1), px(6)),
        hspan(px(22)), LeftContainer:new{ dimen = Geom:new{ w = text_w, h = math.max(px(96), size(text).h) }, text },
        hspan(px(22)), resume }
    local parts = VerticalGroup:new{ align = "left", vspan(px(22)), top, vspan(px(22)) }
    if cont.positions then
        local half = math.floor(inner / 2)
        local function action(id, text, name, w, callback)
            local glyph = icon(name, px(28))
            local row = HorizontalGroup:new{ align = "center", glyph or hspan(0), hspan(px(12)), label(text, "bold", 24, BLACK, w - px(60)) }
            return tap(ctx, id, CenterContainer:new{ dimen = Geom:new{ w = w, h = px(76) }, row }, callback)
        end
        parts[#parts + 1] = rect(inner, 1, RULE)
        parts[#parts + 1] = HorizontalGroup:new{ align = "center",
            action("library-pull", "Resume cloud position", "cloud-down", half, cont.positions.on_pull), rect(1, px(76), RULE),
            action("library-send", "Send Kindle position", "cloud-up", inner - half - 1, cont.positions.on_send) }
    end
    return box(parts, { width = inner, radius = px(20), bg = PANEL, align = "left" })
end

local function bookCard(ctx, id, info, width, grid, callback)
    local cw, ch = grid and px(164) or px(96), grid and px(246) or px(144)
    local text_w = width - cw - px(22)
    local top = VerticalGroup:new{ align = "left", para(info.title, "serif", grid and 25 or 26, text_w, grid and 3 or 2), vspan(px(8)),
        label(info.author or "", "sans", 22, MUTED, text_w) }
    local bottom = VerticalGroup:new{ align = "left" }
    if info.fraction then bottom[#bottom + 1] = Progress:new{ width = text_w, height = px(10), fraction = info.fraction }; bottom[#bottom + 1] = vspan(px(10)) end
    bottom[#bottom + 1] = label(info.status, "bold", 22, BLACK, text_w)
    local column = VerticalGroup:new{ align = "left", top, vspan(math.max(px(8), ch - size(top).h - size(bottom).h)), bottom }
    return tap(ctx, id, HorizontalGroup:new{ align = "top", cover(info.cover, cw, ch, info.title, px(1), px(8)), hspan(px(22)),
        LeftContainer:new{ dimen = Geom:new{ w = text_w, h = ch }, column } }, callback)
end

-- model: see home.lua. paginate(page_size) returns the visible books, page and page count.
function R.library(model)
    setup()
    local ctx = { taps = {} }
    local margin = px(56)
    local inner = S.w - 2 * margin
    local tools = {}
    if model.on_about then tools[#tools + 1] = button(ctx, "library-about", "", { icon = "about", icon_size = 34, height = 64, border = 0, pad = 14 }, model.on_about) end
    tools[#tools + 1] = button(ctx, "library-close", "", { icon = "close", icon_size = 36, height = 64, border = 0, pad = 14 }, model.on_close)
    local head = header(ctx, "Library", model.subtitle, tools)
    local nav = tabBar(ctx, model.tabs)
    local gap, top = px(24), px(28)
    local fixed = { inset(toolbar(ctx, model, inner), margin), inset(chips(ctx, model.chips, inner), margin) }
    if model.continue then fixed[#fixed + 1] = inset(continueStrip(ctx, model.continue, inner), margin) end
    local grid = model.layout == "grid"
    local cols = grid and 2 or 1
    local hgap, vgap = px(32), grid and px(30) or px(22)
    local card_w = math.floor((inner - (cols - 1) * hgap) / cols)
    local card_h = grid and px(246) or px(144)
    local status = label(model.status_line or "", "sans", 22, MUTED, inner)
    local pager_h = px(72)
    local used = size(head).h + top + size(nav).h + px(16)
    for _, part in ipairs(fixed) do used = used + size(part).h + gap end
    used = used + gap + pager_h + px(10) + size(status).h + px(10)
    local rows = math.max(1, math.floor((S.h - used + vgap) / (card_h + vgap)))
    local visible, page, pages = model.paginate(rows * cols)
    local listing
    if #visible == 0 then
        listing = tap(ctx, "library-empty", box(para(model.empty_text, "sans", 26, inner - px(60), 3, { align = "center" }),
            { width = inner, height = px(160), border = px(2), radius = px(16) }), model.on_empty)
    else
        listing = VerticalGroup:new{ align = "left" }
        for i = 1, #visible, cols do
            if i > 1 then listing[#listing + 1] = vspan(vgap) end
            local row = HorizontalGroup:new{ align = "top" }
            for n = i, math.min(i + cols - 1, #visible) do
                if n > i then row[#row + 1] = hspan(hgap) end
                local book = visible[n]
                row[#row + 1] = bookCard(ctx, "book-" .. n, model.book_info(book), card_w, grid, function() model.on_book(book) end)
            end
            listing[#listing + 1] = row
        end
    end
    -- The pager stays at the foot of the content, above the status line, whatever the card count.
    local count = label(page .. " of " .. pages, "bold", 26)
    local side = math.floor((inner - size(count).w - 2 * px(20)) / 2)
    local pager = HorizontalGroup:new{ align = "center",
        button(ctx, "page-previous", "Previous", { icon = "previous", width = side, height = 72, radius = px(16), font = 26,
            disabled = page <= 1 }, function() model.on_page(page - 1) end),
        hspan(px(20)), CenterContainer:new{ dimen = Geom:new{ w = size(count).w, h = pager_h }, count }, hspan(px(20)),
        button(ctx, "page-next", "Next", { icon = "next", icon_after = true, filled = page < pages, width = side, height = 72,
            radius = px(16), font = 26, disabled = page >= pages }, function() model.on_page(page + 1) end) }
    -- KOReader groups measure themselves once: add every child before anything asks a group its size.
    local parts = { head, vspan(top) }
    for _, part in ipairs(fixed) do parts[#parts + 1] = part; parts[#parts + 1] = vspan(gap) end
    parts[#parts + 1] = inset(listing, margin)
    local live_status = Live:new{ dimen = Geom:new{ w = inner, h = size(status).h }, status }
    local foot = VerticalGroup:new{ align = "center", inset(pager, margin), vspan(px(10)),
        inset(live_status, margin), vspan(px(10)) }
    local filler = S.h - size(foot).h - size(nav).h
    for _, part in ipairs(parts) do filler = filler - size(part).h end
    local body = VerticalGroup:new{ align = "left" }
    for _, part in ipairs(parts) do body[#body + 1] = part end
    body[#body + 1] = vspan(filler)
    body[#body + 1] = foot
    body[#body + 1] = nav
    local panel = R.Page:new{ content = body, close_callback = model.close_callback, on_closed = model.on_closed,
        live_tab = ctx.live_tab, live_tab_width = ctx.live_tab_width, live_status = live_status,
        next_page = function() if page < pages then model.on_page(page + 1) end end,
        previous_page = function() if page > 1 then model.on_page(page - 1) end end }
    panel.taps = ctx.taps
    return panel, { visible = visible, page = page, pages = pages, rows = rows }
end

-------------------------------------------------------------------------------------------- Settings

-- A value that reads itself again whenever the page repaints, for example after a dialog on top of
-- the page closes: a toggle or a new device name shows without rebuilding the page.
local LiveValue = WidgetContainer:extend{}
function LiveValue:render()
    local text = self.value()
    if text ~= self.text or not self[1] then
        self.text = text
        if self[1] and self[1].free then self[1]:free() end
        self[1] = self.build(text)
    end
end
function LiveValue:paintTo(bb, x, y)
    pcall(self.render, self)
    self.dimen.x, self.dimen.y = x, y
    local s = self[1]:getSize()
    self[1]:paintTo(bb, x + self.dimen.w - s.w, y + math.floor((self.dimen.h - s.h) / 2))
end

local function toggleValue(text)
    local on = text == "On"
    return box(label(text, "bold", 22, on and WHITE or BLACK), { width = px(92), height = px(48), border = px(2),
        radius = px(24), bg = on and BLACK or WHITE })
end

local function settingRow(ctx, id, row, inner)
    local value_w = px(250)
    local text_w = inner - value_w - px(20)
    local enabled = row.enabled ~= false
    local text = VerticalGroup:new{ align = "left", label(row.label, "bold", 26, enabled and BLACK or DISABLED, text_w) }
    if row.detail then
        text[#text + 1] = vspan(px(4))
        text[#text + 1] = para(row.detail, "sans", 20, text_w, 2, { color = MUTED })
    end
    local h = math.max(px(92), size(text).h + px(30))
    local right
    if row.value then
        local chevron = row.action and row.kind ~= "toggle"
        right = LiveValue:new{ dimen = Geom:new{ w = value_w, h = h }, value = row.value, build = function(value)
            if row.kind == "toggle" then return toggleValue(value) end
            local parts = HorizontalGroup:new{ align = "center",
                label(value, "sans", 22, MUTED, value_w - (chevron and px(40) or 0)) }
            local glyph = chevron and icon("next", px(26), { dim = not enabled })
            if glyph then parts[#parts + 1] = hspan(px(10)); parts[#parts + 1] = glyph end
            return parts
        end }
        right:render()
        ctx.values[#ctx.values + 1] = right
    else
        local glyph = row.action and icon("next", px(26), { dim = not enabled })
        right = LeftContainer:new{ dimen = Geom:new{ w = value_w, h = h }, hspan(0) }
        if glyph then right = HorizontalGroup:new{ align = "center", hspan(value_w - size(glyph).w), glyph } end
    end
    local line = HorizontalGroup:new{ align = "center",
        LeftContainer:new{ dimen = Geom:new{ w = text_w, h = h }, text }, hspan(px(20)), right }
    local widget = VerticalGroup:new{ align = "left", line, rect(inner, 1, RULE) }
    return tap(ctx, id, widget, enabled and row.action and function()
        row.action()
        if ctx.refresh then ctx.refresh() end
    end or nil)
end

-- model: sections = { {id, label, selected, callback, rows = {...}} }, page, on_page, tabs, on_close.
function R.settings(model)
    setup()
    local ctx = { taps = {}, values = {} }
    local panel
    local margin = px(56)
    local inner = S.w - 2 * margin
    local head = header(ctx, "Settings", model.subtitle, {
        button(ctx, "settings-close", "", { icon = "close", icon_size = 36, height = 64, border = 0, pad = 14 }, model.on_close) })
    local nav = tabBar(ctx, model.tabs)
    local chip_list, current = {}, model.sections[1]
    for _, section in ipairs(model.sections) do
        chip_list[#chip_list + 1] = { id = section.id, label = section.label, selected = section.selected, callback = section.callback }
        if section.selected then current = section end
    end
    local chip_row = chips(ctx, chip_list, inner)
    local top, gap = px(28), px(20)
    local pager_h = px(64) + px(16)
    local available = S.h - size(head).h - size(nav).h - top - size(chip_row).h - gap - px(12)
    -- Rows that do not fit go on further pages of the section (landscape, large fonts).
    local rows, heights, total = {}, {}, 0
    for i, row in ipairs(current.rows) do
        local sub = { taps = {}, values = {}, refresh = function()
            if panel then panel:refreshValues() end
        end }
        rows[i] = { row = row, widget = settingRow(sub, "setting-" .. current.id .. "-" .. i, row, inner), ctx = sub }
        heights[i] = size(rows[i].widget).h
        total = total + heights[i]
    end
    local pages, page_of = {}, {}
    local limit = total > available and available - pager_h or available
    for i in ipairs(rows) do
        local last = pages[#pages]
        if not last or last.height + heights[i] > limit then last = { height = 0, items = {} }; pages[#pages + 1] = last end
        last.items[#last.items + 1] = i
        last.height = last.height + heights[i]
        page_of[i] = #pages
    end
    if #pages == 0 then pages[1] = { height = 0, items = {} } end
    local page = math.max(1, math.min(#pages, tonumber(model.page) or 1))
    local listing = VerticalGroup:new{ align = "left" }
    for _, i in ipairs(pages[page].items) do
        listing[#listing + 1] = rows[i].widget
        for id, callback in pairs(rows[i].ctx.taps) do ctx.taps[id] = callback end
        for _, value in ipairs(rows[i].ctx.values) do ctx.values[#ctx.values + 1] = value end
    end
    for i, entry in ipairs(rows) do
        if page_of[i] ~= page and entry.widget.free then entry.widget:free() end
    end
    local parts = { head, vspan(top), inset(chip_row, margin), vspan(gap), inset(listing, margin) }
    local foot = vspan(0)
    if #pages > 1 then
        local count = label(page .. " of " .. #pages, "bold", 24)
        local side = math.floor((inner - size(count).w - 2 * px(20)) / 2)
        foot = inset(HorizontalGroup:new{ align = "center",
            button(ctx, "settings-previous", "Previous", { icon = "previous", width = side, height = 64, radius = px(16),
                font = 24, disabled = page <= 1 }, function() model.on_page(page - 1) end),
            hspan(px(20)), count, hspan(px(20)),
            button(ctx, "settings-next", "Next", { icon = "next", icon_after = true, width = side, height = 64,
                radius = px(16), font = 24, disabled = page >= #pages }, function() model.on_page(page + 1) end) }, margin)
    end
    local filler = S.h - size(foot).h - px(12) - size(nav).h
    for _, part in ipairs(parts) do filler = filler - size(part).h end
    local body = VerticalGroup:new{ align = "left" }
    for _, part in ipairs(parts) do body[#body + 1] = part end
    body[#body + 1] = vspan(filler)
    body[#body + 1] = foot
    body[#body + 1] = vspan(px(12))
    body[#body + 1] = nav
    panel = R.Page:new{ content = body, close_callback = model.close_callback, on_closed = function()
        panel = nil
        if model.on_closed then model.on_closed() end
    end,
        live_tab = ctx.live_tab, live_tab_width = ctx.live_tab_width,
        next_page = function() if page < #pages then model.on_page(page + 1) end end,
        previous_page = function() if page > 1 then model.on_page(page - 1) end end }
    panel.taps, panel.values, panel.pages = ctx.taps, ctx.values, #pages
    function panel:refreshValues()
        for _, value in ipairs(self.values) do value:render() end
        UIManager:setDirty(self, "ui")
    end
    return panel
end

--------------------------------------------------------------------------------------- Book details

-- Rows of pills that wrap at width; each pill is {text, icon, filled, dashed}.
local function badgeRows(list, width)
    local rows, row, row_w = VerticalGroup:new{ align = "left" }, nil, 0
    for _, badge in ipairs(list) do
        local content = HorizontalGroup:new{ align = "center" }
        local glyph = badge.icon and icon(badge.icon, px(22), { white = badge.filled })
        if glyph then content[#content + 1] = glyph; content[#content + 1] = hspan(px(8)) end
        content[#content + 1] = label(badge.text, "bold", 22, badge.filled and WHITE or BLACK, width - px(80))
        local pill
        if badge.dashed then
            local inner = box(content, { pad = px(18), height = px(48), bg = WHITE })
            local s = size(inner)
            pill = Dashed:new{ dimen = Geom:new{ w = s.w, h = s.h }, thickness = px(2), dash = px(6), radius = px(12), inner }
        else
            pill = box(content, { pad = px(18), height = px(48), border = px(2), radius = px(24),
                bg = badge.filled and BLACK or WHITE })
        end
        local w = size(pill).w
        if row and row_w + px(10) + w > width then row = nil end
        if not row then
            if #rows > 0 then rows[#rows + 1] = vspan(px(10)) end
            row, row_w = HorizontalGroup:new{ align = "center" }, 0
            rows[#rows + 1] = row
        else
            row[#row + 1] = hspan(px(10)); row_w = row_w + px(10)
        end
        row[#row + 1] = pill
        row_w = row_w + w
    end
    return rows
end

local function detailsStats(v, inner)
    local col = math.floor(inner / 3)
    local function column(title, value, foot, w, pad)
        local content = VerticalGroup:new{ align = "left", vspan(px(22)), label(title, "bold", 22, MUTED, w - pad),
            vspan(px(6)), value, vspan(px(6)), foot, vspan(px(22)) }
        return HorizontalGroup:new{ align = "top", hspan(pad), LeftContainer:new{
            dimen = Geom:new{ w = w - pad, h = size(content).h }, content } }
    end
    local stars = HorizontalGroup:new{ align = "center" }
    local whole = math.floor((v.rating or 0) + 0.5)
    for i = 1, 5 do
        if i > 1 then stars[#stars + 1] = hspan(px(4)) end
        stars[#stars + 1] = icon(i <= whole and "star-filled" or "star", px(34)) or label(i <= whole and "★" or "☆", "bold", 30)
    end
    local a = column("YOUR RATING", stars, label(v.rating_text, "bold", 24), col, 0)
    local b = column("GOODREADS", label(v.goodreads or "–", "bold", 50),
        label(v.goodreads and v.goodreads_count or "No rating yet", "sans", 22, MUTED), col - 1, px(32))
    local date = v.date or { label = "STARTED", day = "–", year = "Not yet" }
    local c = column(date.label, label(date.day, "bold", 50), label(date.year, "sans", 22, MUTED), inner - 2 * col - 1, px(32))
    local h = math.max(size(a).h, size(b).h, size(c).h)
    return VerticalGroup:new{ align = "left", rect(inner, px(2)),
        HorizontalGroup:new{ align = "top", a, rect(1, h), b, rect(1, h), c }, rect(inner, px(2)) }
end

-- model: B.view's fields, plus on_back, on_close, close_callback, on_open, on_queue (nil for a finished
-- book), on_next, on_about, on_rate, on_remove (downloaded) or on_download, tabs.
-- Returns the page and which optional sections fit.
function R.bookDetails(model)
    setup()
    local ctx = { taps = {} }
    local margin = px(56)
    local inner = S.w - 2 * margin
    -- Header: back, title and where the book is; close on the right.
    local back = button(ctx, "details-back", "", { icon = "previous", icon_size = 36, height = 64, border = 0, pad = 14 }, model.on_back)
    local close = button(ctx, "details-close", "", { icon = "close", icon_size = 36, height = 64, border = 0, pad = 14 }, model.on_close)
    local left_w = S.w - px(40) - margin - size(back).w - size(close).w - px(24)
    local titles = VerticalGroup:new{ align = "left", label("Book details", "serif", 46, BLACK, left_w), vspan(px(2)),
        label(model.subtitle or "", "sans", 24, MUTED, left_w) }
    local head_row = HorizontalGroup:new{ align = "center", hspan(px(40)), back, hspan(px(12)), titles,
        hspan(S.w - px(40) - size(back).w - px(12) - size(titles).w - size(close).w - margin), close }
    local head = VerticalGroup:new{ align = "left", vspan(px(36)), head_row, vspan(px(28)), rect(S.w, px(2)) }
    local nav = tabBar(ctx, model.tabs)

    local function hero(c, compact)
        local cw, ch = compact and px(150) or px(200), compact and px(225) or px(300)
        local rw = inner - cw - px(40)
        -- Measured as a list first: a group measured before all its children are in crashes KOReader.
        local items = {}
        if model.series then items[#items + 1] = label(model.series, "bold", 22, MUTED, rw); items[#items + 1] = vspan(px(12)) end
        items[#items + 1] = para(model.title, "serif", compact and 40 or 50, rw, compact and 2 or 3)
        if model.author and model.author ~= "" then
            items[#items + 1] = vspan(px(10)); items[#items + 1] = label(model.author, "sans", 30, MUTED, rw)
        end
        items[#items + 1] = vspan(px(18))
        items[#items + 1] = badgeRows(model.badges or {}, rw)
        local meta = #(model.meta or {}) > 0 and para(table.concat(model.meta, "\n"), "sans", 22, rw, compact and 1 or 3, { color = MUTED })
        local text_h = meta and size(meta).h + px(18) or 0
        for _, item in ipairs(items) do text_h = text_h + size(item).h end
        local h = math.max(ch, text_h)
        if meta then
            items[#items + 1] = vspan(h - text_h + px(18))
            items[#items + 1] = meta
        end
        local column = VerticalGroup:new{ align = "left" }
        for _, item in ipairs(items) do column[#column + 1] = item end
        local row = HorizontalGroup:new{ align = "top", cover(model.cover, cw, ch, model.title, px(2), px(10)), hspan(px(40)),
            LeftContainer:new{ dimen = Geom:new{ w = rw, h = h }, column } }
        return row
    end
    local function about(c, lines)
        local content = VerticalGroup:new{ align = "left", label("About this book", "bold", 30), vspan(px(10)),
            para(model.description or "", "sans", 26, inner, lines, { line_height = 0.3 }) }
        return tap(c, "details-about", content, model.has_description and model.on_about or nil)
    end
    local function actions(c)
        local queue
        if model.on_queue then
            queue = button(c, "details-queue", model.queued and "In Read next" or "Add to Read next",
                { icon = model.queued and "check" or "queue-add", icon_size = 30, width = px(330), height = 92, radius = px(16),
                  font = 28, bg = model.queued and PANEL or WHITE }, model.on_queue)
        end
        local open_w = queue and inner - size(queue).w - px(16) or inner
        local open = button(c, "details-open", model.primary or "Open book",
            { filled = true, icon = "book", icon_size = 32, width = open_w, height = 92, radius = px(16), font = 30 }, model.on_open)
        if not queue then return open end
        return HorizontalGroup:new{ align = "center", open, hspan(px(16)), queue }
    end
    local function nextCard(c)
        local n = model.next
        local text_w = inner - 2 * px(24) - px(64) - px(22) - px(32) - px(22)
        local text = VerticalGroup:new{ align = "left", label(n.label, "bold", 20, MUTED, text_w), vspan(px(4)),
            para(n.title, "serif", 30, text_w, 2, { bg = PANEL }) }
        local row = HorizontalGroup:new{ align = "center", cover(n.cover, px(64), px(96), n.title, px(1), px(6)), hspan(px(22)),
            LeftContainer:new{ dimen = Geom:new{ w = text_w, h = math.max(px(96), size(text).h) }, text }, hspan(px(22)),
            icon("next", px(32)) or label(">", "bold", 30) }
        return tap(c, "details-next", box(row, { width = inner, pad = px(24), pad_v = px(20), radius = px(20), bg = PANEL,
            align = "left" }), model.on_next)
    end
    local function secondary(c)
        local list = {}
        if model.on_remove then
            list[#list + 1] = { "details-remove", "Remove download", "trash", model.on_remove }
        elseif model.on_download then
            list[#list + 1] = { "details-download", model.download_text or "Download to Kindle", "download", model.on_download }
        end
        if model.on_rate then list[#list + 1] = { "details-rate", model.rating and "Change rating" or "Rate this book", "star", model.on_rate } end
        if #list == 0 then return nil end
        local w = #list == 1 and inner or math.floor((inner - px(20)) / 2)
        local row = HorizontalGroup:new{ align = "center" }
        for i, entry in ipairs(list) do
            if i > 1 then row[#row + 1] = hspan(inner - 2 * w) end
            local options = { icon = entry[3], icon_size = 28, width = w, height = 72, radius = px(16), font = 26, max_text = w - px(80) }
            local widget = button(c, entry[1], entry[2], options, entry[4])
            if entry[1] == "details-download" then
                -- Download progress replaces this button's text in place.
                local slot = Live:new{ dimen = Geom:new{ w = w, h = size(widget).h }, widget }
                c.live_download = { slot = slot, options = options, callback = entry[4] }
                widget = slot
            end
            row[#row + 1] = widget
        end
        return row
    end

    local gap, top, bottom = px(26), px(32), px(24)
    local available = S.h - size(head).h - size(nav).h - top - bottom
    -- Shorter About first, then the next-in-series card, a smaller hero, About, and last the stats.
    local attempts = {
        { compact = false, about = 3, next = true, stats = true }, { compact = false, about = 2, next = true, stats = true },
        { compact = false, about = 1, next = true, stats = true }, { compact = false, about = 2, next = false, stats = true },
        { compact = true, about = 2, next = false, stats = true }, { compact = true, about = 0, next = false, stats = true },
        { compact = true, about = 0, next = false, stats = false },
    }
    local parts, foot, shown, c
    for i, attempt in ipairs(attempts) do
        c = { taps = {} }
        parts, shown = {}, {}
        parts[#parts + 1] = hero(c, attempt.compact)
        if attempt.stats then parts[#parts + 1] = detailsStats(model, inner); shown.stats = true end
        if attempt.about > 0 then parts[#parts + 1] = about(c, attempt.about); shown.about = attempt.about end
        parts[#parts + 1] = actions(c)
        if attempt.next and model.next then parts[#parts + 1] = nextCard(c); shown.next = true end
        foot = secondary(c)
        local total = (#parts - 1) * gap + (foot and size(foot).h + gap or 0)
        for _, part in ipairs(parts) do total = total + size(part).h end
        if total <= available or i == #attempts then
            shown.compact = attempt.compact
            break
        end
        for _, part in ipairs(parts) do if part.free then part:free() end end
    end
    for id, callback in pairs(c.taps) do ctx.taps[id] = callback end
    local filler = available
    for i, part in ipairs(parts) do filler = filler - size(part).h - (i > 1 and gap or 0) end
    if foot then filler = filler - size(foot).h end
    local body = VerticalGroup:new{ align = "left", head, vspan(top) }
    for i, part in ipairs(parts) do
        if i > 1 then body[#body + 1] = vspan(gap) end
        body[#body + 1] = inset(part, margin)
    end
    body[#body + 1] = vspan(math.max(0, filler))
    if foot then body[#body + 1] = inset(foot, margin) end
    body[#body + 1] = vspan(bottom)
    body[#body + 1] = nav
    local panel = R.Page:new{ content = body, close_callback = model.close_callback, on_closed = model.on_closed,
        live_tab = ctx.live_tab, live_tab_width = ctx.live_tab_width, live_download = c.live_download }
    panel.taps = ctx.taps
    return panel, shown
end

--------------------------------------------------------------------------------------- In-book menu

-- A card over the page being read: KOReader keeps the book underneath, and a tap outside closes it.
R.Dialog = InputContainer:extend{}
function R.Dialog:init()
    local W, H = Screen:getWidth(), Screen:getHeight()
    self.dimen = Geom:new{ x = 0, y = 0, w = W, h = H }
    local s = self.card:getSize()
    -- card_y places a card away from what it is about; without it the card is centred.
    self.card_rect = Geom:new{ x = math.floor((W - s.w) / 2), y = self.card_y or math.floor((H - s.h) / 2), w = s.w, h = s.h }
    self.key_events = self.key_events or {}
    self.ges_events = self.ges_events or {}
    if Device:hasKeys() then self.key_events.Close = { { Device.input.group.Back } } end
    if Device:isTouchDevice() then
        self.ges_events.TapOutside = { GestureRange:new{ ges = "tap", range = self.dimen } }
    end
    if self.card_y then
        self[1] = VerticalGroup:new{ align = "left", vspan(self.card_y),
            CenterContainer:new{ dimen = Geom:new{ w = W, h = s.h }, self.card } }
    else
        self[1] = CenterContainer:new{ dimen = Geom:new{ w = W, h = H }, self.card }
    end
end
function R.Dialog:onShow() UIManager:setDirty(self, function() return "ui", self.card_rect end); return true end
function R.Dialog:onCloseWidget()
    UIManager:setDirty(nil, function() return "ui", self.card_rect end)
    if self.on_closed then self.on_closed() end
end
function R.Dialog:onClose()
    UIManager:close(self)
    if self.close_callback then self.close_callback() end
    return true
end
function R.Dialog:onTapOutside(_, ges)
    local p, r = ges and ges.pos, self.card_rect
    if p and p.x >= r.x and p.x < r.x + r.w and p.y >= r.y and p.y < r.y + r.h then return true end
    return self:onClose()
end

-- Setting choices use the same card, type and pills as the rest of Vayana.
function R.settingPicker(model)
    setup()
    local card_w=math.min(S.w-2*px(56),px(920))
    local pad,border=px(30),px(3)
    local inner=card_w-2*(pad+border)
    local columns=model.single_column and 1 or (#model.choices>6 and 2 or 1)
    local row_count=math.max(1,math.min(columns==1 and 8 or 4,math.floor((S.h-px(330))/px(76))))
    local per_page=row_count*columns
    local pages=math.max(1,math.ceil(#model.choices/per_page))
    local build
    build=function(page)
        local ctx={taps={}}
        local dialog
        local function close()UIManager:close(dialog)end
        local close_button=button(ctx,"picker-close","",{icon="close",height=64,border=0,pad=12},close)
        local title=screenshotTitle(label(model.title,"serif",34,BLACK,inner-size(close_button).w-px(12)))
        local heading=HorizontalGroup:new{align="center",title,
            hspan(inner-size(title).w-size(close_button).w),close_button}
        local parts=VerticalGroup:new{align="left",heading,vspan(px(12)),
            label("Choose an option · "..page.." of "..pages,"sans",22,MUTED,inner),vspan(px(22))}
        local first=(page-1)*per_page+1
        local width=math.floor((inner-(columns-1)*px(12))/columns)
        for i=first,math.min(#model.choices,first+per_page-1),columns do
            local row=HorizontalGroup:new{align="center"}
            for j=i,math.min(i+columns-1,#model.choices)do
                local value=model.choices[j]
                if j>i then row[#row+1]=hspan(px(12)) end
                row[#row+1]=button(ctx,"picker-option-"..j,model.label(value),
                    {filled=value==model.current,width=width,height=64,font=24,radius=px(16),
                        align=model.single_column and "left" or nil,max_text=width-px(44)},function()
                        close();model.on_select(value)
                    end)
            end
            parts[#parts+1]=row;parts[#parts+1]=vspan(px(12))
        end
        if pages>1 then
            local function turn(n)return function()close();UIManager:show(build(n))end end
            local half=math.floor((inner-px(12))/2)
            parts[#parts+1]=HorizontalGroup:new{align="center",
                button(ctx,"picker-previous","Previous",{width=half,height=64,font=24,disabled=page==1},turn(page-1)),
                hspan(px(12)),button(ctx,"picker-next","Next",{width=half,height=64,font=24,disabled=page==pages},turn(page+1))}
            parts[#parts+1]=vspan(px(12))
        end
        parts[#parts+1]=button(ctx,"picker-cancel","Cancel",{width=inner,height=64,font=24},close)
        local content=VerticalGroup:new{align="left",vspan(pad),HorizontalGroup:new{hspan(pad),parts,hspan(pad)},vspan(pad)}
        local card=FrameContainer:new{bordersize=border,color=BLACK,radius=px(24),background=WHITE,
            padding=0,margin=0,content}
        dialog=R.Dialog:new{card=card}
        dialog.taps,dialog.page,dialog.pages=ctx.taps,page,pages
        return dialog
    end
    local page=1
    for i,value in ipairs(model.choices)do if value==model.current then page=math.ceil(i/per_page);break end end
    return build(page)
end

-- The statistics page. model: subtitle, streak, longest, month (see readingstats.lua), steps, finished, books,
-- note, on_previous/on_next (nil at either end), on_all, on_close, close_callback, tabs.
-- Every month takes the same room, so changing it moves nothing.
R.STATS_COVERS = 8
local SHADES
function R.stats(model)
    setup()
    SHADES = SHADES or { TRACK, BAR, BLACK }
    local ctx = { taps = {} }
    local margin = px(56)
    local inner = S.w - 2 * margin
    local month = model.month
    local head = header(ctx, "Statistics", model.subtitle or "", {
        button(ctx, "stats-close", "", { icon = "close", icon_size = 36, height = 64, border = 0, pad = 14 }, model.on_close) })
    local nav = tabBar(ctx, model.tabs)
    local function numbers()
        local list = {
            { "STREAK", model.streak, model.streak == 1 and " day" or " days" },
            { "LONGEST", model.longest, model.longest == 1 and " day" or " days" },
            { "DAYS READ", month.read_days, " of " .. month.passed },
            { "BOOKS " .. month.year, model.finished, "" },
        }
        local col = math.floor(inner / #list)
        local row, h = HorizontalGroup:new{ align = "top" }, nil
        for i, item in ipairs(list) do
            local lead = i == 1 and 0 or px(26)
            local w = (i == #list and inner - col * (#list - 1) or col) - (i > 1 and 1 or 0)
            local content = VerticalGroup:new{ align = "left", vspan(px(20)), label(item[1], "bold", 22, MUTED, w - lead), vspan(px(4)),
                withUnit(label(tostring(item[2]), "bold", 50), label(item[3], "sans", 26)), vspan(px(20)) }
            h = h or size(content).h
            if i > 1 then row[#row + 1] = rect(1, h) end
            row[#row + 1] = HorizontalGroup:new{ align = "top", hspan(lead),
                LeftContainer:new{ dimen = Geom:new{ w = w - lead, h = h }, content } }
        end
        return VerticalGroup:new{ align = "left", rect(inner, px(2)), row, rect(inner, px(2)) }
    end
    local function calendar(c, cell_h)
        local gap = px(8)
        local cell_w = math.floor((inner - 6 * gap) / 7)
        local wide = 7 * cell_w + 6 * gap
        local arrows = HorizontalGroup:new{ align = "center",
            button(c, "stats-previous", "", { icon = "previous", icon_size = 28, height = 56, pad = 14, radius = px(12),
                disabled = not model.on_previous }, model.on_previous),
            hspan(px(10)),
            button(c, "stats-next", "", { icon = "next", icon_size = 28, height = 56, pad = 14, radius = px(12),
                disabled = not model.on_next }, model.on_next) }
        local title = label(month.title, "bold", 30)
        local minutes = math.floor(month.seconds / 60)
        local total = (minutes < 60 and minutes .. " min" or math.floor(minutes / 60) .. " h " .. minutes % 60 .. " min")
        local summary = label(total, "sans", 24, MUTED, inner - size(title).w - size(arrows).w - px(40))
        local group = VerticalGroup:new{ align = "left",
            HorizontalGroup:new{ align = "center", title, hspan(px(20)), summary,
                hspan(inner - size(title).w - size(summary).w - size(arrows).w - px(20)), arrows }, vspan(px(14)) }
        local names = HorizontalGroup:new{ align = "top" }
        for i, name in ipairs({ "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun" }) do
            if i > 1 then names[#names + 1] = hspan(gap) end
            names[#names + 1] = CenterContainer:new{ dimen = Geom:new{ w = cell_w, h = px(32) }, label(name, "sans", 20, MUTED, cell_w) }
        end
        group[#group + 1] = names
        group[#group + 1] = vspan(px(4))
        local with_minutes = cell_h >= px(64)
        for week = 0, #month.cells / 7 - 1 do
            if week > 0 then group[#group + 1] = vspan(gap) end
            local row = HorizontalGroup:new{ align = "top" }
            for i = 1, 7 do
                local day = month.cells[week * 7 + i]
                if i > 1 then row[#row + 1] = hspan(gap) end
                if not day then
                    row[#row + 1] = rect(cell_w, cell_h, WHITE)
                else
                    local shade = SHADES[day.level]
                    local ink = day.future and DISABLED or shade == BLACK and WHITE or BLACK
                    local content = VerticalGroup:new{ align = "center", label(tostring(day.day), day.today and "bold" or "sans", 24, ink) }
                    if with_minutes then
                        local read = math.floor(day.seconds / 60)
                        content[2] = label(day.level > 0 and (read < 60 and read .. "m" or math.floor(read / 60) .. "h" .. string.format("%02d", read % 60))
                            or " ", "sans", 18, ink, cell_w - px(8))
                    end
                    row[#row + 1] = box(content, { width = cell_w, height = cell_h, bg = shade or WHITE, radius = px(8),
                        border = day.today and px(4) or px(1), color = day.today and BLACK or shade or TRACK })
                end
            end
            group[#group + 1] = row
        end
        -- One row under the calendar: what the shades mean, or what is still missing.
        local key
        if model.note then key = label(model.note, "sans", 22, MUTED, wide)
        else
            key = HorizontalGroup:new{ align = "center" }
            for i, minutes_from in ipairs(model.steps) do
                if i > 1 then key[#key + 1] = hspan(px(28)) end
                key[#key + 1] = rect(px(22), px(22), SHADES[i], px(4))
                key[#key + 1] = hspan(px(10))
                local upto = model.steps[i + 1]
                key[#key + 1] = label(minutes_from .. (upto and "–" .. upto - 1 or "") .. " min" .. (upto and "" or " or more"), "sans", 22, MUTED)
            end
        end
        group[#group + 1] = vspan(px(12))
        group[#group + 1] = LeftContainer:new{ dimen = Geom:new{ w = inner, h = px(32) }, key }
        return group
    end
    local function booksPart(c, cover_h)
        local title = label("Finished in " .. month.year, "bold", 30)
        local all = model.finished > 0 and button(c, "stats-all", "See all", { icon = "arrow", icon_after = true, height = 56, font = 22 },
            model.on_all) or rect(px(2), px(56), WHITE)
        local group = VerticalGroup:new{ align = "left",
            HorizontalGroup:new{ align = "center", title, hspan(inner - size(title).w - size(all).w), all } }
        if cover_h == 0 then return group end
        group[#group + 1] = vspan(px(12))
        local cover_w, gap = math.floor(cover_h * 2 / 3 + 0.5), px(20)
        local fit = math.min(R.STATS_COVERS, math.floor((inner + gap) / (cover_w + gap)))
        local row = HorizontalGroup:new{ align = "top" }
        for i = 1, math.min(fit, #model.books) do
            local book = model.books[i]
            if i > 1 then row[#row + 1] = hspan(gap) end
            row[#row + 1] = tap(c, "stats-book-" .. i, cover(book.cover, cover_w, cover_h, book.title, px(1), px(6)), book.on_tap)
        end
        if #model.books == 0 then row[1] = label("No books finished in " .. month.year .. (month.current and " yet." or "."), "sans", 24, MUTED, inner) end
        group[#group + 1] = LeftContainer:new{ dimen = Geom:new{ w = inner, h = cover_h }, row }
        return group
    end
    local gap, top = px(26), px(24)
    local available = S.h - size(head).h - size(nav).h - top - px(8)
    -- Lower days first, then smaller covers, then only the count, on short and landscape screens.
    local sections, used
    for _, try in ipairs({ { 80, 168 }, { 72, 144 }, { 64, 120 }, { 64, 0 }, { 52, 0 }, { 42, 0 }, { 34, 0 }, { 34 } }) do
        used = { taps = {} }
        sections = { inset(numbers(), margin), inset(calendar(used, px(try[1])), margin) }
        if try[2] then sections[3] = inset(booksPart(used, px(try[2])), margin) end
        local total = (#sections - 1) * gap
        for _, section in ipairs(sections) do total = total + size(section).h end
        if total <= available or not try[2] then break end
        for _, section in ipairs(sections) do section:free() end
    end
    for id, callback in pairs(used.taps) do ctx.taps[id] = callback end
    local page = R.Page:new{ content = compose(head, sections, nav, gap, top), close_callback = model.close_callback,
        on_closed = model.on_closed, live_tab = ctx.live_tab, live_tab_width = ctx.live_tab_width }
    page.taps, page.next_page, page.previous_page = ctx.taps, model.on_next, model.on_previous
    return page
end

-- KOReader's sleep picture with a card at the bottom. model: title, percent, time_left, today, streak, or quote and title.
local SleepOverlay = WidgetContainer:extend{}
function SleepOverlay:getSize() return self.dimen end
function SleepOverlay:paintTo(bb, x, y)
    self.dimen.x, self.dimen.y = x, y
    self[1]:paintTo(bb, x, y)
    local card = self[2]:getSize()
    self[2]:paintTo(bb, x + math.floor((self.dimen.w - card.w) / 2), y + self.dimen.h - card.h - self.below)
end
function R.sleepOverlay(picture, model)
    setup()
    local width, pad = math.min(S.w, S.h) - 2 * px(48), px(32)
    local inner = width - 2 * pad - 2 * px(2)
    local content = VerticalGroup:new{ align = "left" }
    local streak = model.streak and model.streak .. "-day streak"
    if model.quote then
        content[1] = para("“" .. model.quote .. "”", "sans", 30, inner, 6, { line_height = 0.25 })
        content[2] = vspan(px(14))
        content[3] = label(model.title or "", "bold", 24, MUTED, inner)
    elseif model.percent then
        local function line(text, at_right)
            local right = label(at_right or "", "bold", 26)
            local left = label(text, "sans", 26, BLACK, inner - size(right).w - px(20))
            return HorizontalGroup:new{ align = "center", left, hspan(inner - size(left).w - size(right).w), right }
        end
        content[1] = para(model.title or "", "serif", 34, inner, 2)
        content[2] = vspan(px(16))
        content[3] = Progress:new{ width = inner, height = px(14), fraction = model.percent / 100 }
        content[4] = vspan(px(14))
        content[5] = line(model.percent .. "%" .. (model.time_left and " · " .. model.time_left or ""), not model.today and streak)
        -- Today's reading has a line of its own, which the streak then shares.
        if model.today then
            content[6] = vspan(px(8))
            content[7] = line(model.today, streak)
        end
    else
        content[1] = label("READING STREAK", "bold", 22, MUTED, inner)
        content[2] = vspan(px(4))
        content[3] = withUnit(label(tostring(model.streak), "bold", 58), label(model.streak == 1 and " day" or " days", "sans", 28))
    end
    local card = box(content, { width = width, height = size(content).h + 2 * px(26) + 2 * px(2), pad = pad, border = px(2),
        radius = px(20), align = "left", bg = WHITE })
    return SleepOverlay:new{ dimen = Geom:new{ x = 0, y = 0, w = S.w, h = S.h }, below = px(48), picture, card }
end

-- The sleep screen's cover, kept as pixels, with the keypad in a card at its foot. Without [1] only the cover shows.
local Picture = Widget:extend{}
function Picture:init() self.dimen = Geom:new{ x = 0, y = 0, w = self.w, h = self.h } end
function Picture:paintTo(bb, x, y) bb:blitFrom(self.bb, x, y, 0, 0, self.w, self.h) end
local CoverPin = WidgetContainer:extend{}
function CoverPin:getSize() return self.dimen end
function CoverPin:cardArea()
    local card = self.card:getSize()
    return Geom:new{ x = math.floor((self.dimen.w - card.w) / 2), y = self.dimen.h - card.h - self.below, w = card.w, h = card.h }
end
function CoverPin:paintTo(bb, x, y)
    if not self[1] then self.alone:paintTo(bb, x, y); return end
    self.picture:paintTo(bb, x, y)
    local area = self:cardArea()
    self[1]:paintTo(bb, x + area.x, y + area.y)
end

-- The PIN keypad, a full page so nothing of Vayana shows behind it. model: title, detail, cancel_text,
-- on_submit(digits) (true when accepted, otherwise what to say), on_cancel (Cancel, Back, swipe down).
-- With cover ({bb, w, h, card}) the keypad stands on the sleep screen's cover instead. Cancel, Back and a swipe
-- down then leave the cover alone on the screen, a tap brings the keypad back, and cancel_text gets its own button.
function R.pinPage(model)
    setup()
    local ctx, digits, page = { taps = {} }, "", nil
    local cover = model.cover
    -- A page turned sideways no longer matches the cover, which KOReader always shows upright.
    if cover and (cover.w ~= S.w or cover.h ~= S.h or S.w > S.h) then cover = nil end
    local key_w, key_h, gap = px(200), 108, px(16)
    if cover then key_w, key_h, gap = px(184), 84, px(12) end
    local width = cover and 3 * key_w + 2 * gap or S.w
    local text_w = cover and width or S.w - 2 * px(56)
    local note_font = cover and 20 or 24
    local function centered(widget, h)
        return CenterContainer:new{ dimen = Geom:new{ w = width, h = h or size(widget).h }, widget }
    end
    local function dots()
        if digits == "" then return label("4 to 8 digits", "sans", 26, MUTED) end
        local row = HorizontalGroup:new{ align = "center" }
        for i = 1, #digits do
            if i > 1 then row[#row + 1] = hspan(px(20)) end
            row[#row + 1] = rect(px(26), px(26), BLACK, px(13))
        end
        return row
    end
    local function slot(widget, h) return Live:new{ dimen = Geom:new{ w = width, h = h }, widget } end
    local entry = slot(dots(), px(48))
    local note = slot(label(model.message or " ", "bold", note_font, BLACK, text_w), px(cover and 32 or 40))
    local function update(live, widget)
        live:set(widget)
        if live.dimen.x then
            local region = Geom:new{ x = live.dimen.x, y = live.dimen.y, w = live.dimen.w, h = live.dimen.h }
            UIManager:setDirty(page, function() return "ui", region end)
        end
    end
    local function say(text) update(note, label(text or " ", "bold", note_font, BLACK, text_w)) end
    local function press(key)
        if key == "delete" then digits = digits:sub(1, -2)
        elseif #digits < 8 then digits = digits .. key end
        update(entry, dots())
    end
    local function submit()
        local result = model.on_submit(digits)
        if result == true then return end
        digits = ""
        update(entry, dots())
        say(result)
    end
    local function key(id, text, o, callback)
        o.width, o.height, o.radius = key_w, key_h, px(20)
        return button(ctx, "pin-" .. id, text, o, callback)
    end
    local pad = VerticalGroup:new{ align = "center" }
    for _, line in ipairs({ { "1", "2", "3" }, { "4", "5", "6" }, { "7", "8", "9" }, { "delete", "0", "ok" } }) do
        if #pad > 0 then pad[#pad + 1] = vspan(gap) end
        local row = HorizontalGroup:new{ align = "center" }
        for i, id in ipairs(line) do
            if i > 1 then row[#row + 1] = hspan(gap) end
            if id == "ok" then row[#row + 1] = key(id, "OK", { font = 32, filled = true }, submit)
            elseif id == "delete" then row[#row + 1] = key(id, "Delete", { font = 26 }, function() press(id) end)
            else row[#row + 1] = key(id, id, { font = 44 }, function() press(id) end) end
        end
        pad[#pad + 1] = row
    end
    if cover then
        local half = math.floor((width - gap) / 2)
        local plain = { width = half, height = 64, font = 24, border = 0, pad = 8 }
        local card = VerticalGroup:new{ align = "center", label(model.title, "serif", 36, BLACK, width), vspan(px(14)), entry, note,
            vspan(px(6)), pad, vspan(px(10)), HorizontalGroup:new{ align = "center",
                button(ctx, "pin-cancel", "Cancel", plain, function() page:onClose() end), hspan(gap),
                button(ctx, "pin-leave", model.cancel_text or "Close", plain, function()
                    UIManager:close(page)
                    if model.on_cancel then model.on_cancel() end
                end) } }
        card = box(card, { width = width + 2 * px(34) + 2 * px(2), height = size(card).h + px(26) + px(14) + 2 * px(2), border = px(2),
            radius = px(20), bg = WHITE })
        local picture = Picture:new{ bb = cover.bb, w = cover.w, h = cover.h }
        local alone = picture
        if cover.card then
            local ok, with_card = pcall(R.sleepOverlay, picture, cover.card)
            if ok then alone = with_card end
        end
        local body = CoverPin:new{ dimen = Geom:new{ x = 0, y = 0, w = S.w, h = S.h }, picture = picture, alone = alone, card = card,
            below = px(48), card }
        page = R.Page:new{ content = body }
        page.taps, page.vayana_window, page.on_cover = ctx.taps, false, true
        -- The whole screen flashes when the cover comes or goes: a picture leaves traces otherwise.
        function page:onShow() UIManager:setDirty(self, function() return "full", self.dimen end); return true end
        function page:onCloseWidget() UIManager:setDirty(nil, function() return "full", self.dimen end) end
        function page:showKeypad()
            if body[1] then return end
            body[1] = card
            UIManager:setDirty(self, function() return "ui", body:cardArea() end)
        end
        function page:onClose()
            if not body[1] then self:showKeypad(); return true end
            digits, body[1] = "", nil
            entry:set(dots())
            note:set(label(" ", "bold", note_font))
            UIManager:setDirty(self, function() return "full", self.dimen end)
            return true
        end
        if Device:isTouchDevice() then
            page.ges_events.TapCover = { GestureRange:new{ ges = "tap", range = page.dimen } }
        end
        -- The keys get a tap first; this is what is left of it.
        function page:onTapCover() self:showKeypad(); return true end
        return page
    end
    local cancel = button(ctx, "pin-cancel", model.cancel_text or "Cancel", { height = 68, font = 26, border = 0 },
        function() page:onClose() end)
    local parts = { centered(label(model.title, "serif", 46, BLACK, S.w - 2 * px(56))), vspan(px(10)),
        centered(label(model.detail or " ", "sans", 26, MUTED, S.w - 2 * px(40))), vspan(px(28)), entry, vspan(px(6)), note, vspan(px(18)),
        centered(pad), vspan(px(18)), centered(cancel) }
    local used = 0
    for _, part in ipairs(parts) do used = used + size(part).h end
    local top = math.max(0, math.floor((S.h - used) * 0.4))
    local body = VerticalGroup:new{ align = "left", vspan(top) }
    for _, part in ipairs(parts) do body[#body + 1] = part end
    body[#body + 1] = vspan(math.max(0, S.h - used - top))
    page = R.Page:new{ content = body, close_callback = model.on_cancel }
    page.taps, page.vayana_window = ctx.taps, false
    return page
end

-- The meaning of a word held on the page. model: pages ({word, kind, dict, text, missing} per dictionary),
-- boxes (where the word is on screen), on_highlight, on_wikipedia, on_full, close_callback.
function R.wordCard(model)
    setup()
    local margin = px(40)
    local card_w = math.min(S.w - 2 * margin, px(992))
    local border, pad = px(3), px(34)
    local inner = card_w - 2 * (border + pad)
    -- The larger free side of the page, so the word and its line stay readable.
    local top, bottom
    for _, b in ipairs(model.boxes or {}) do
        if b and b.y and b.h then
            top, bottom = math.min(top or b.y, b.y), math.max(bottom or 0, b.y + b.h)
        end
    end
    local below = not top or S.h - bottom >= top
    local room = math.max(top and (below and S.h - bottom or top) or 0, math.floor(S.h * 0.5)) - 2 * margin
    local build
    build = function(index)
        local page = model.pages[index]
        local ctx, dialog = { taps = {} }, nil
        -- Closes the card only; the reader's own clean-up belongs to the action that follows.
        local function leave(run) return function() UIManager:close(dialog); if run then run() end end end
        local close = button(ctx, "word-close", "", { icon = "close", icon_size = 34, height = 64, border = 0, pad = 14 },
            function() dialog:onClose() end)
        local head_w = inner - size(close).w - px(12)
        local titles = VerticalGroup:new{ align = "left", label(page.word, "serif", 42, BLACK, head_w) }
        local about = {}
        if page.kind and page.kind ~= "" then about[#about + 1] = page.kind end
        if page.dict and page.dict ~= "" then about[#about + 1] = page.dict end
        if #about > 0 then titles[#titles + 1] = label(table.concat(about, " · "), "sans", 22, MUTED, head_w) end
        titles = screenshotTitle(titles)
        -- Measured on its own: a group keeps its first size, so nothing may be added to it afterwards.
        local head = VerticalGroup:new{ align = "left", HorizontalGroup:new{ align = "center", titles,
            hspan(inner - size(titles).w - size(close).w), close }, vspan(px(14)), rect(inner, px(2)), vspan(px(20)) }

        local foot = VerticalGroup:new{ align = "left", vspan(px(24)) }
        if #model.pages > 1 then
            local count = label(index .. " of " .. #model.pages, "bold", 24)
            local side = math.floor((inner - size(count).w - 2 * px(20)) / 2)
            local function turn(n) return leave(function() UIManager:show(build(n)) end) end
            foot[#foot + 1] = HorizontalGroup:new{ align = "center",
                button(ctx, "word-previous", "Previous", { icon = "previous", width = side, height = 64, radius = px(16), font = 24,
                    disabled = index == 1 }, turn(index - 1)), hspan(px(20)), count, hspan(px(20)),
                button(ctx, "word-next", "Next", { icon = "next", icon_after = true, width = side, height = 64, radius = px(16),
                    font = 24, disabled = index == #model.pages }, turn(index + 1)) }
            foot[#foot + 1] = vspan(px(14))
        end
        local actions = {}
        if model.on_highlight then actions[#actions + 1] = { "word-highlight", "Highlight", leave(model.on_highlight) } end
        if model.on_wikipedia then actions[#actions + 1] = { "word-wikipedia", "Wikipedia", model.on_wikipedia } end
        actions[#actions + 1] = { "word-full", page.missing and "More options" or "Full entry", leave(model.on_full) }
        local w = math.floor((inner - (#actions - 1) * px(14)) / #actions)
        local row = HorizontalGroup:new{ align = "center" }
        for i, action in ipairs(actions) do
            if i > 1 then row[#row + 1] = hspan(px(14)) end
            row[#row + 1] = button(ctx, action[1], action[2], { width = w, height = 72, radius = px(16), font = 26,
                max_text = w - px(30) }, action[3])
        end
        foot[#foot + 1] = row

        local limit = math.min(px(620), room - 2 * (border + pad) - size(head).h - size(foot).h)
        local text = para(page.text, "sans", 30, inner, nil, { line_height = 0.3 })
        local scroll
        if size(text).h > limit then
            local line = text.line_height_px or px(40)
            if text.free then text:free() end
            scroll = require("ui/widget/scrolltextwidget"):new{ text = page.text, face = face("sans", 30), width = inner,
                height = math.max(3, math.floor(limit / line)) * line }
            text = scroll
        end
        local parts = VerticalGroup:new{ align = "left", head, text, foot }
        local content = VerticalGroup:new{ align = "left", vspan(pad), HorizontalGroup:new{ hspan(pad), parts, hspan(pad) }, vspan(pad) }
        local card = FrameContainer:new{ bordersize = border, color = BLACK, radius = px(24), background = WHITE,
            padding = 0, margin = 0, content }
        local card_y = below and math.max(0, S.h - size(card).h - margin) or margin
        dialog = R.Dialog:new{ card = card, card_y = card_y, close_callback = model.close_callback }
        if scroll then
            scroll.dialog = dialog
            if scroll.text_widget then scroll.text_widget.dialog = dialog end
        end
        dialog.taps, dialog.index, dialog.scroll = ctx.taps, index, scroll
        return dialog
    end
    return build(1)
end

-- model: title, subtitle, stats ({label, value} × up to 3) or nil, note, primary {id, text, icon, callback},
-- grid / device: lists of {id, text, icon, callback}, on_close, close_callback.
function R.inBookMenu(model)
    setup()
    local ctx = { taps = {} }
    local card_w = math.min(S.w - 2 * px(76), px(920))
    local border, pad = px(3), px(36)
    local inner = card_w - 2 * border - 2 * pad
    local parts = {}
    local close = button(ctx, "menu-close", "", { icon = "close", icon_size = 36, height = 64, border = 0, pad = 14 }, model.on_close)
    local titles = VerticalGroup:new{ align = "left", label(model.title or "Vayana", "serif", 42, BLACK, inner - size(close).w),
        vspan(px(2)) }
    if model.subtitle and model.subtitle ~= "" then titles[#titles + 1] = label(model.subtitle, "sans", 22, MUTED, inner - size(close).w) end
    parts[#parts + 1] = HorizontalGroup:new{ align = "center", titles, hspan(inner - size(titles).w - size(close).w + px(12)), close }
    if model.stats and #model.stats > 0 then
        local n = #model.stats
        local col = math.floor(inner / n)
        local cells = {}
        for i, stat in ipairs(model.stats) do
            local w = i == n and inner - col * (n - 1) - (n - 1) or col
            local lead = i == 1 and 0 or px(26)
            local value = tostring(stat.value or "–")
            local big = #value <= 7
            local content = VerticalGroup:new{ align = "left", vspan(px(20)), label(stat.label, "bold", 19, MUTED, w - lead),
                vspan(px(4)), big and label(value, "bold", 46, BLACK, w - lead) or para(value, "bold", 28, w - lead, 2), vspan(px(20)) }
            cells[#cells + 1] = { lead = lead, w = w, content = content }
        end
        local h = 0
        for _, cell in ipairs(cells) do h = math.max(h, size(cell.content).h) end
        local row = HorizontalGroup:new{ align = "top" }
        for i, cell in ipairs(cells) do
            if i > 1 then row[#row + 1] = rect(1, h) end
            row[#row + 1] = HorizontalGroup:new{ align = "top", hspan(cell.lead),
                LeftContainer:new{ dimen = Geom:new{ w = cell.w - cell.lead, h = h }, cell.content } }
        end
        parts[#parts + 1] = VerticalGroup:new{ align = "left", rect(inner, px(2)), row, rect(inner, px(2)) }
    end
    if model.note and model.note ~= "" then parts[#parts + 1] = para(model.note, "sans", 22, inner, 2, { color = MUTED }) end
    if model.primary then
        local p = model.primary
        parts[#parts + 1] = button(ctx, p.id, p.text, { filled = true, icon = p.icon, icon_size = 30, width = inner, height = 88,
            radius = px(16), font = 30 }, p.callback)
    end
    if model.grid and #model.grid > 0 then
        local grid = VerticalGroup:new{ align = "left" }
        local w = math.floor((inner - px(14)) / 2)
        local row
        for i, item in ipairs(model.grid) do
            local cell = button(ctx, item.id, item.text, { icon = item.icon, icon_size = 28, width = w, height = 80,
                radius = px(16), font = 25, align = "left", max_text = w - px(90) }, item.callback)
            if i % 2 == 1 then
                if i > 1 then grid[#grid + 1] = vspan(px(14)) end
                row = HorizontalGroup:new{ align = "center", cell }
                grid[#grid + 1] = row
            else
                row[#row + 1] = hspan(inner - 2 * w); row[#row + 1] = cell
            end
        end
        parts[#parts + 1] = grid
    end
    local body = VerticalGroup:new{ align = "left", vspan(px(28)) }
    for i, part in ipairs(parts) do
        if i > 1 then body[#body + 1] = vspan(px(26)) end
        body[#body + 1] = part
    end
    body[#body + 1] = vspan(px(26))
    local stack = VerticalGroup:new{ align = "left", HorizontalGroup:new{ align = "top", hspan(pad), body } }
    if model.device and #model.device > 0 then
        local n = #model.device
        local full = card_w - 2 * border
        local cell_w = math.floor(full / n)
        local row = HorizontalGroup:new{ align = "top" }
        for i, item in ipairs(model.device) do
            local w = i == n and full - cell_w * (n - 1) - (n - 1) or cell_w
            if i > 1 then row[#row + 1] = rect(1, px(112)) end
            local content = VerticalGroup:new{ align = "center" }
            local glyph = icon(item.icon, px(32))
            if glyph then content[#content + 1] = glyph; content[#content + 1] = vspan(px(8)) end
            content[#content + 1] = label(item.text, "bold", 22, BLACK, w - px(16))
            row[#row + 1] = tap(ctx, item.id, CenterContainer:new{ dimen = Geom:new{ w = w, h = px(112) }, content }, item.callback)
        end
        stack[#stack + 1] = rect(full, 1)
        stack[#stack + 1] = row
    end
    local card = FrameContainer:new{ bordersize = border, color = BLACK, radius = px(24), background = WHITE,
        padding = 0, margin = 0, stack }
    local dialog = R.Dialog:new{ card = card, close_callback = model.close_callback, on_closed = model.on_closed }
    dialog.taps = ctx.taps
    return dialog
end

-------------------------------------------------------------------------------------------- Battery

-- model: subtitle, level (0-100 or nil), estimate, stats ({label, value, foot} × 3), days ({label,
-- used (percent or nil), today}), light (sentence or nil), note, on_close, close_callback, on_clear, tabs.
function R.battery(model)
    setup()
    local ctx = { taps = {} }
    local margin = px(56)
    local inner = S.w - 2 * margin
    local head = header(ctx, "Battery", model.subtitle or "", {
        button(ctx, "battery-close", "", { icon = "close", icon_size = 36, height = 64, border = 0, pad = 14 }, model.on_close) })
    local nav = tabBar(ctx, model.tabs)
    local function heroPart()
        local level = model.level and (model.level .. "%") or "–"
        local big = label(level, "serif", 96)
        local text_w = inner - size(big).w - px(40)
        local right = VerticalGroup:new{ align = "left", label(model.charging and "CHARGING" or "BATTERY NOW", "bold", 22, MUTED, text_w),
            vspan(px(10)), para(model.estimate or "", "serif", 30, text_w, 3) }
        local row = HorizontalGroup:new{ align = "center", big, hspan(px(40)), right }
        return VerticalGroup:new{ align = "left", row, vspan(px(22)),
            Progress:new{ width = inner, height = px(18), fraction = (model.level or 0) / 100 } }
    end
    local function statsPart()
        local col = math.floor(inner / 3)
        local cells, h = {}, 0
        for i, stat in ipairs(model.stats or {}) do
            local w = i == 3 and inner - 2 * col - 2 or col
            local lead = i == 1 and 0 or px(32)
            local content = VerticalGroup:new{ align = "left", vspan(px(22)), label(stat.label, "bold", 22, MUTED, w - lead),
                vspan(px(6)), label(stat.value or "–", "bold", 46, BLACK, w - lead), vspan(px(6)),
                para(stat.foot or "", "sans", 22, w - lead, 2, { color = MUTED }), vspan(px(22)) }
            cells[i] = { content = content, w = w, lead = lead }
            h = math.max(h, size(content).h)
        end
        local row = HorizontalGroup:new{ align = "top" }
        for i, cell in ipairs(cells) do
            if i > 1 then row[#row + 1] = rect(1, h) end
            row[#row + 1] = HorizontalGroup:new{ align = "top", hspan(cell.lead),
                LeftContainer:new{ dimen = Geom:new{ w = cell.w - cell.lead, h = h }, cell.content } }
        end
        return VerticalGroup:new{ align = "left", rect(inner, px(2)), row, rect(inner, px(2)) }
    end
    local function chartPart(area)
        local title = label("Battery used · last 7 days", "bold", 30)
        local days = model.days or {}
        local gap = px(20)
        local colw = math.floor((inner - 6 * gap) / 7)
        local maxbar = area - px(46)
        local maximum = 1
        for _, day in ipairs(days) do maximum = math.max(maximum, day.used or 0) end
        local bars, names = HorizontalGroup:new{ align = "bottom" }, HorizontalGroup:new{ align = "top" }
        for i, day in ipairs(days) do
            if i > 1 then bars[#bars + 1] = hspan(gap); names[#names + 1] = hspan(gap) end
            local value = label(day.used and (math.floor(day.used + 0.5) .. "%") or "–", day.today and "bold" or "sans", 22, BLACK, colw)
            local barh = day.used and math.floor(day.used / maximum * maxbar + 0.5) or 0
            bars[#bars + 1] = CenterContainer:new{ dimen = Geom:new{ w = colw, h = area }, VerticalGroup:new{ align = "center",
                vspan(area - size(value).h - px(8) - barh), value, vspan(px(8)), rect(colw, barh, day.today and BLACK or BAR, px(8)) } }
            names[#names + 1] = CenterContainer:new{ dimen = Geom:new{ w = colw, h = px(32) },
                label(day.today and "Today" or day.label, day.today and "bold" or "sans", 22, day.today and BLACK or MUTED, colw) }
        end
        return VerticalGroup:new{ align = "left", title, vspan(px(22)), bars, rect(inner, px(2)), vspan(px(12)), names }
    end
    local function notesPart(lines)
        local group = VerticalGroup:new{ align = "left" }
        if model.light then group[#group + 1] = para(model.light, "sans", 24, inner, 2); group[#group + 1] = vspan(px(14)) end
        group[#group + 1] = para(model.note or "", "sans", 21, inner, lines, { color = MUTED })
        return group
    end
    local foot = model.on_clear and button(ctx, "battery-clear", "Clear battery history", { icon = "trash", icon_size = 26,
        height = 64, radius = px(16), font = 22 }, model.on_clear) or vspan(0)
    local gap, top = px(28), px(30)
    local available = S.h - size(head).h - size(nav).h - top - size(foot).h - px(24)
    -- Shorter chart, then the notes, then the chart itself on short screens.
    local parts
    for _, attempt in ipairs({ { 196, 3 }, { 150, 2 }, { 150, 0 }, { 0, 0 } }) do
        parts = { heroPart(), statsPart() }
        if attempt[1] > 0 then parts[#parts + 1] = chartPart(px(attempt[1])) end
        if attempt[2] > 0 then parts[#parts + 1] = notesPart(attempt[2]) end
        local total = (#parts - 1) * gap
        for _, part in ipairs(parts) do total = total + size(part).h end
        if total <= available - px(12) or attempt[1] == 0 then break end
        for _, part in ipairs(parts) do if part.free then part:free() end end
    end
    local filler = available
    for i, part in ipairs(parts) do filler = filler - size(part).h - (i > 1 and gap or 0) end
    local body = VerticalGroup:new{ align = "left", head, vspan(top) }
    for i, part in ipairs(parts) do
        if i > 1 then body[#body + 1] = vspan(gap) end
        body[#body + 1] = inset(part, margin)
    end
    body[#body + 1] = vspan(math.max(0, filler))
    body[#body + 1] = inset(foot, margin)
    body[#body + 1] = vspan(px(24))
    body[#body + 1] = nav
    local panel = R.Page:new{ content = body, close_callback = model.close_callback, on_closed = model.on_closed,
        live_tab = ctx.live_tab, live_tab_width = ctx.live_tab_width }
    panel.taps = ctx.taps
    return panel
end

-- About · Status: who Vayana is, whether all is well (details on demand), and one QR code to the guide,
-- the source and support.
-- model: version, tagline, description, status {ok, title, line}, rows {{label, value}}, details (bool),
-- on_details, qr_url, qr_text, links {{id, label, callback}}, license, tabs, on_close, close_callback, on_closed.
local function qrImage(url, side)
    local ok, widget = pcall(function()
        local QRWidget = require("ui/widget/qrwidget")
        local w = QRWidget:new{ text = url, width = side, height = side }
        w:getSize()
        return w
    end)
    return ok and widget or nil
end

function R.about(model)
    setup()
    local ctx = { taps = {} }
    local margin = px(56)
    local inner = S.w - 2 * margin
    local head = header(ctx, "Settings", "About · Status", {
        button(ctx, "about-close", "", { icon = "close", icon_size = 36, height = 64, border = 0, pad = 14 }, model.on_close) })
    local nav = tabBar(ctx, model.tabs)
    -- Each layout attempt records its own taps; only the one shown keeps them.
    local pctx = { taps = {} }

    local function identity()
        local mark = icon("vayana", px(70), { white = true }) or label("V", "serif", 56, WHITE)
        local tile = box(mark, { width = px(112), height = px(112), bg = BLACK, radius = px(26) })
        local text_w = inner - px(112) - px(28)
        local name = label("Vayana", "serif", 48)
        local pill = box(label("v" .. tostring(model.version or ""), "bold", 20), { border = px(2), radius = px(20),
            height = px(40), pad = px(14) })
        local title = HorizontalGroup:new{ align = "center", name, hspan(px(14)), pill }
        local column = VerticalGroup:new{ align = "left", title, vspan(px(6)),
            label(model.tagline or "", "sans", 24, MUTED, text_w) }
        return HorizontalGroup:new{ align = "center", tile, hspan(px(28)), column }
    end

    local function statusCard()
        local status = model.status or {}
        local b = px(2)
        local w = inner - 2 * b
        local mark = icon(status.ok and "check" or "about", px(30))
        local toggle = label(model.details and "Hide" or "Details", "bold", 22)
        local text_w = w - 2 * px(24) - px(30) - 2 * px(14) - size(toggle).w
        local texts = VerticalGroup:new{ align = "left", label(status.title or "", "bold", 26, BLACK, text_w),
            label(status.line or "", "sans", 21, MUTED, text_w) }
        local row = HorizontalGroup:new{ align = "center", hspan(px(24)), mark or hspan(px(30)), hspan(px(14)),
            LeftContainer:new{ dimen = Geom:new{ w = text_w, h = px(84) }, texts }, hspan(px(14)), toggle }
        local items = { tap(pctx, "about-details", LeftContainer:new{ dimen = Geom:new{ w = w, h = px(84) }, row }, model.on_details) }
        if model.details then
            items[#items + 1] = rect(w, 1)
            for i, r in ipairs(model.rows or {}) do
                if i > 1 then items[#items + 1] = HorizontalGroup:new{ hspan(px(24)), rect(w - 2 * px(24), 1, RULE) } end
                local value = label(tostring(r[2] or r.value or ""), "bold", 22, BLACK, math.floor(w * 0.55))
                local name = label(tostring(r[1] or r.label or ""), "sans", 22, MUTED, w - 2 * px(24) - size(value).w - px(16))
                items[#items + 1] = HorizontalGroup:new{ align = "center", hspan(px(24)),
                    LeftContainer:new{ dimen = Geom:new{ w = w - 2 * px(24) - size(value).w, h = px(58) }, name }, value }
            end
        end
        return box(VerticalGroup:new(items), { border = b, radius = px(18) })
    end

    local function qrCard(side)
        local pad = px(28)
        local text_w = inner - 2 * pad - (side > 0 and side + px(32) or 0)
        local column = VerticalGroup:new{ align = "left",
            label(side > 0 and "SCAN WITH YOUR PHONE" or "ON THE WEB", "bold", 20, MUTED, text_w), vspan(px(10)),
            para("Guide, source & support", "serif", 36, text_w, 2, { bg = PANEL }), vspan(px(10)),
            para("Kindle setup guide, the source code, and ways to support Vayana.", "sans", 22, text_w, 2,
                { color = MUTED, bg = PANEL }), vspan(px(10)),
            label(model.qr_text or "", "bold", 24, BLACK, text_w) }
        local row = HorizontalGroup:new{ align = "center" }
        if side > 0 then
            local code = qrImage(model.qr_url, side - 2 * px(12))
            if code then
                row[#row + 1] = box(code, { width = side, height = side, border = px(2), radius = px(12), bg = WHITE })
                row[#row + 1] = hspan(px(32))
            else
                text_w = inner - 2 * pad
            end
        end
        row[#row + 1] = column
        return box(row, { width = inner, bg = PANEL, radius = px(20), pad = pad, pad_v = pad, align = "left" })
    end

    local function linksRow()
        local links = model.links or {}
        if #links == 0 then return nil end
        local gap = px(14)
        local w = math.floor((inner - (#links - 1) * gap) / #links)
        local row = HorizontalGroup:new{ align = "center" }
        for i, link in ipairs(links) do
            if i > 1 then row[#row + 1] = hspan(gap) end
            row[#row + 1] = button(pctx, link.id, link.label, { width = w, height = 64, radius = px(16), font = 22 }, link.callback)
        end
        return row
    end

    local foot = label(model.license or "", "sans", 21, MUTED, inner)
    local gap, top = px(30), px(40)
    local available = S.h - size(head).h - size(nav).h - top - size(foot).h - px(28) - gap
    -- Short screens: a smaller code, then fewer description lines, then no links, then no code; with the
    -- details open in landscape, the web card waits until they are hidden again.
    local parts
    for _, attempt in ipairs({ { 220, 3, true }, { 180, 2, true }, { 180, 2, false }, { 0, 1, false }, { -1, 0, false } }) do
        pctx = { taps = {} }
        parts = { identity() }
        if attempt[2] > 0 and (model.description or "") ~= "" then
            parts[#parts + 1] = para(model.description, "sans", 26, inner, attempt[2], { line_height = 0.3 })
        end
        parts[#parts + 1] = statusCard()
        if attempt[1] >= 0 then parts[#parts + 1] = qrCard(px(attempt[1])) end
        if attempt[3] then parts[#parts + 1] = linksRow() end
        local total = (#parts - 1) * gap
        for _, part in ipairs(parts) do total = total + size(part).h end
        if total <= available or attempt[1] < 0 then break end
        for _, part in ipairs(parts) do if part.free then part:free() end end
    end
    for id, callback in pairs(pctx.taps) do ctx.taps[id] = callback end
    local filler = available
    for i, part in ipairs(parts) do filler = filler - size(part).h - (i > 1 and gap or 0) end
    local items = { head, vspan(top) }
    for i, part in ipairs(parts) do
        if i > 1 then items[#items + 1] = vspan(gap) end
        items[#items + 1] = inset(part, margin)
    end
    items[#items + 1] = vspan(math.max(0, filler) + gap)
    items[#items + 1] = CenterContainer:new{ dimen = Geom:new{ w = S.w, h = size(foot).h }, foot }
    items[#items + 1] = vspan(px(28))
    items[#items + 1] = nav
    local body = VerticalGroup:new(items)
    body.align = "left"
    local page = R.Page:new{ content = body, close_callback = model.close_callback, on_closed = model.on_closed,
        live_tab = ctx.live_tab, live_tab_width = ctx.live_tab_width }
    page.taps = ctx.taps
    return page
end

return R

-- Book details page for the Vayana library, like the Android app's: cover, title, author, series,
-- reading status, Goodreads rating, your rating, tags and the description, with Read / Resume on the card.
-- B.model turns a library record into text (pure, tested); B.show draws it full screen.
local B = {}

local function text(value)
    return type(value) == "string" and value:match("^%s*(.-)%s*$") or ""
end

local function grouped(n)
    local s = tostring(math.floor(n))
    local result = s:reverse():gsub("(%d%d%d)", "%1,"):reverse()
    return (result:gsub("^,", ""))
end

local function date(ms)
    ms = tonumber(ms)
    if not ms or ms <= 0 then return nil end
    return os.date("%d %b %Y", math.floor(ms / 1000))
end

function B.stars(rating)
    rating = tonumber(rating) or 0
    rating = math.max(0, math.min(5, rating))
    local full = math.floor(rating)
    local half = rating - full >= 0.5
    return ("★"):rep(full) .. (half and "½" or "") .. ("☆"):rep(5 - full - (half and 1 or 0))
end

function B.duration(seconds)
    seconds = math.floor(tonumber(seconds) or 0)
    if seconds < 60 then return nil end
    local hours, minutes = math.floor(seconds / 3600), math.floor(seconds % 3600 / 60)
    if hours == 0 then return minutes .. " min" end
    return hours .. " h " .. minutes .. " min"
end

-- Descriptions come from the Android app as HTML (from EPUB metadata or Goodreads).
local ENTITIES = { amp = "&", lt = "<", gt = ">", quot = "\"", apos = "'", nbsp = " ", mdash = "—", ndash = "–",
    hellip = "…", rsquo = "’", lsquo = "‘", rdquo = "”", ldquo = "“" }
function B.plainText(html)
    local s = text(html)
    if s == "" then return "" end
    s = s:gsub("\r", ""):gsub("<[Bb][Rr]%s*/?>", "\n"):gsub("</[Pp]>", "\n\n"):gsub("</[Dd][Ii][Vv]>", "\n")
        :gsub("<[Ll][Ii][^>]*>", "\n• "):gsub("<[^>]*>", "")
    s = s:gsub("&#[xX](%x+);", function(h) local n = tonumber(h, 16); return n and n < 128 and string.char(n) or "" end)
        :gsub("&#(%d+);", function(d) local n = tonumber(d); return n and n < 128 and string.char(n) or "" end)
        :gsub("&(%a+);", function(name) return ENTITIES[name:lower()] end)
    s = s:gsub("[ \t]+", " "):gsub(" *\n *", "\n"):gsub("\n\n\n+", "\n\n")
    return text(s)
end

-- info: downloaded (the file is on this Kindle).
function B.model(book, info)
    info = info or {}
    local percent = math.floor(math.max(0, math.min(1, tonumber(book.readingPercent) or 0)) * 100 + .5)
    local finished = (tonumber(book.finishedReadingAt) or 0) > 0 or percent >= 100
    local started = percent > 0 or (tonumber(book.lastReadAt) or 0) > 0
    local m = { title = text(book.title), author = text(book.author), percent = percent,
        queued = (tonumber(book.readNextAddedAt) or 0) > 0 }

    local series = text(book.series)
    local number = text(tostring(book.seriesNumber or ""))
    if series ~= "" then m.series = "Series: " .. series .. (number ~= "" and (" #" .. number) or "") end

    local status = { text(book.format) ~= "" and book.format or nil }
    status[#status + 1] = finished and "Finished" or (started and (percent .. "% read") or "Not started")
    status[#status + 1] = B.duration(book.totalReadingSeconds)
    if not finished then status[#status + 1] = info.time_left end
    status[#status + 1] = info.downloaded and "On this Kindle" or "In the cloud"
    m.status = table.concat(status, "  ·  ")

    local goodreads = tonumber(book.goodreadsRating)
    local count = tonumber(book.goodreadsRatingsCount)
    local year = tonumber(book.originalPublicationYear)
    local line = {}
    if goodreads and goodreads > 0 then
        line[#line + 1] = string.format("★ %.2f on Goodreads", goodreads)
        if count and count > 0 then line[#line + 1] = grouped(count) .. (count == 1 and " rating" or " ratings") end
    end
    if year and year > 0 then line[#line + 1] = "First published " .. math.floor(year) end
    if #line > 0 then m.goodreads = table.concat(line, "  ·  ") end

    local rating = tonumber(book.rating) or 0
    if rating > 0 then m.rating = "Your rating  " .. B.stars(rating) .. string.format("  %.1f / 5", rating) end

    local tags = {}
    for tag in text(book.tagsCsv):gmatch("[^,]+") do
        tag = text(tag)
        if tag ~= "" then tags[#tags + 1] = tag end
    end
    if #tags > 0 then m.tags = table.concat(tags, "  ·  ") end

    local dates = {}
    dates[#dates + 1] = date(book.startedReadingAt) and ("Started " .. date(book.startedReadingAt))
    dates[#dates + 1] = date(book.finishedReadingAt) and ("Finished " .. date(book.finishedReadingAt))
    if not book.finishedReadingAt and date(book.lastReadAt) then dates[#dates + 1] = "Last read " .. date(book.lastReadAt) end
    if #dates > 0 then m.dates = table.concat(dates, "  ·  ") end

    local next_book = info.next
    if type(next_book) == "table" and text(next_book.title) ~= "" then
        local n = text(tostring(next_book.seriesNumber or ""))
        m.next = "Next in series: " .. text(next_book.title) .. (n ~= "" and (" (#" .. n .. ")") or "")
    end

    m.description = B.plainText(book.description)
    if m.description == "" then m.description = "No description added yet." end

    if not info.downloaded then
        m.primary = (started and not finished) and ("Download and resume  ·  " .. percent .. "%") or "Download and read"
    elseif finished then
        m.primary = "Open book"
    elseif started then
        m.primary = "Resume reading  ·  " .. percent .. "%"
    else
        m.primary = "Read"
    end
    return m
end

-- The redesigned page's content (pure, tested): the hero's badges, the three stats and the labels.
-- info: downloaded, next, cover, next_cover, from ("library" | "desk").
function B.view(book, info)
    info = info or {}
    local m = B.model(book, info)
    local percent = m.percent
    local finished = (tonumber(book.finishedReadingAt) or 0) > 0 or percent >= 100
    local started = percent > 0 or (tonumber(book.lastReadAt) or 0) > 0
    local v = { title = m.title ~= "" and m.title or "Untitled", author = m.author, description = m.description,
        has_description = B.plainText(book.description) ~= "", queued = m.queued, finished = finished,
        downloaded = info.downloaded == true, cover = info.cover, percent = percent }
    v.subtitle = (info.from == "desk" and "Desk" or "Library") .. " · " .. (v.downloaded and "On this Kindle" or "In cloud")
    local series, number = text(book.series), text(tostring(book.seriesNumber or ""))
    if series ~= "" then v.series = series:upper() .. (number ~= "" and (" · BOOK " .. number) or "") end
    v.badges = {}
    if finished then v.badges[#v.badges + 1] = { text = "Finished", icon = "check", filled = true }
    elseif started then v.badges[#v.badges + 1] = { text = percent .. "% read", filled = true }
    else v.badges[#v.badges + 1] = { text = "Not started" } end
    if text(book.format) ~= "" then v.badges[#v.badges + 1] = { text = book.format } end
    local time = B.duration(book.totalReadingSeconds)
    if time then v.badges[#v.badges + 1] = { text = time } end
    if not finished and info.time_left then v.badges[#v.badges + 1] = { text = info.time_left } end
    v.badges[#v.badges + 1] = v.downloaded and { text = "On this Kindle", icon = "kindle" }
        or { text = "In cloud only", icon = "cloud", dashed = true }
    local meta = {}
    if m.tags then meta[#meta + 1] = m.tags end
    local year = tonumber(book.originalPublicationYear)
    if year and year > 0 then meta[#meta + 1] = "First published " .. math.floor(year) end
    v.meta = meta
    local rating = tonumber(book.rating) or 0
    v.rating = rating > 0 and rating or nil
    v.rating_text = rating > 0 and string.format("%.1f / 5", rating) or "Not rated"
    local goodreads = tonumber(book.goodreadsRating)
    if goodreads and goodreads > 0 then
        v.goodreads = string.format("%.2f", goodreads)
        local count = tonumber(book.goodreadsRatingsCount)
        v.goodreads_count = count and count > 0 and (grouped(count) .. (count == 1 and " rating" or " ratings")) or "Goodreads"
    end
    local function when(label, ms)
        ms = tonumber(ms)
        if not ms or ms <= 0 then return nil end
        local t = math.floor(ms / 1000)
        return { label = label, day = os.date("%d %b", t), year = os.date("%Y", t) }
    end
    v.date = (finished and when("FINISHED", book.finishedReadingAt)) or when("STARTED", book.startedReadingAt)
        or when("LAST READ", book.lastReadAt)
    v.primary = m.primary:gsub("  ·  ", " · ")
    local next_book = info.next
    if type(next_book) == "table" and text(next_book.title) ~= "" then
        local n = text(tostring(next_book.seriesNumber or ""))
        v.next = { title = text(next_book.title), label = "NEXT IN SERIES" .. (n ~= "" and (" · #" .. n) or ""),
            cover = info.next_cover }
    end
    return v
end

-- The lines under the title, in order, for the page and for the plain fallback dialog.
function B.lines(m)
    local lines = {}
    for _, key in ipairs({ "author", "series", "status", "goodreads", "rating", "tags", "dates" }) do
        if m[key] and m[key] ~= "" then lines[#lines + 1] = { key = key, text = m[key] } end
    end
    return lines
end

-- actions: primary (open), remove (nil when not downloaded), back, next (the next book in the series, or nil),
-- failed (the page could not be drawn: it closes itself and this shows the details another way).
function B.show(book, info, actions)
    local Blitbuffer = require("ffi/blitbuffer")
    local ButtonTable = require("ui/widget/buttontable")
    local Device = require("device")
    local Font = require("ui/font")
    local FocusManager = require("ui/widget/focusmanager")
    local FrameContainer = require("ui/widget/container/framecontainer")
    local Geom = require("ui/geometry")
    local GestureRange = require("ui/gesturerange")
    local HorizontalGroup = require("ui/widget/horizontalgroup")
    local HorizontalSpan = require("ui/widget/horizontalspan")
    local ImageWidget = require("ui/widget/imagewidget")
    local ScrollTextWidget = require("ui/widget/scrolltextwidget")
    local TextBoxWidget = require("ui/widget/textboxwidget")
    local TitleBar = require("ui/widget/titlebar")
    local UIManager = require("ui/uimanager")
    local VerticalGroup = require("ui/widget/verticalgroup")
    local VerticalSpan = require("ui/widget/verticalspan")
    local Screen = Device.screen
    local m = B.model(book, info)

    local Page = FocusManager:extend{ covers_fullscreen = true }
    function Page:init()
        local W, H = Screen:getWidth(), Screen:getHeight()
        local margin, gap = Screen:scaleBySize(14), Screen:scaleBySize(10)
        local inner = W - 2 * margin
        self.dimen = Geom:new{ x = 0, y = 0, w = W, h = H }
        if Device:hasKeys() then self.key_events.Close = { { Device.input.group.Back } } end
        if Device:isTouchDevice() then self.ges_events.Swipe = { GestureRange:new{ ges = "swipe", range = self.dimen } } end
        local page = self
        local function act(fn) return function() page:close(); fn() end end
        self.title_bar = TitleBar:new{ width = W, fullscreen = true, title = "Book details", with_bottom_line = true,
            close_callback = function() page:close(); actions.back() end }

        local rows = { { { text = m.primary, callback = function()
            page.opening=true
            actions.primary(function()page:close()end)
        end, font_size = 22, font_bold = true,
            height = Screen:scaleBySize(58) } } }
        if m.next and actions.next then rows[#rows + 1] = { { text = m.next, callback = act(actions.next) } } end
        if actions.queue then
            rows[#rows + 1] = { { text = m.queued and "✓ In Read next · Remove" or "+ Add to Read next", callback = act(actions.queue) } }
        end
        local last = { { text = "Back to library", callback = act(actions.back) } }
        if actions.rate then table.insert(last, 1, { text = m.rating and "Change rating" or "Rate", callback = act(actions.rate) }) end
        if actions.remove then table.insert(last, 1, { text = "Remove download", callback = act(actions.remove) }) end
        rows[#rows + 1] = last
        local buttons = ButtonTable:new{ width = inner, buttons = rows, show_parent = self }

        -- Covers are cached as 160 × 240 thumbnails: at most 1.5 times that, so they stay sharp.
        local cover_w = math.floor(math.min(inner * 0.3, 240))
        local cover_h = math.floor(cover_w * 1.5)
        local text_w = inner
        local head = HorizontalGroup:new{ align = "top" }
        if info.cover then
            local ok, image = pcall(function()
                local widget = ImageWidget:new{ file = info.cover, width = cover_w, height = cover_h, scale_factor = 0,
                    file_do_cache = false }
                widget:getSize()
                return widget
            end)
            if ok and image then
                head[#head + 1] = FrameContainer:new{ padding = 0, margin = 0, bordersize = Screen:scaleBySize(1), image }
                head[#head + 1] = HorizontalSpan:new{ width = gap }
                text_w = inner - cover_w - gap - 2 * Screen:scaleBySize(1)
            end
        end
        local column = VerticalGroup:new{ align = "left" }
        column[#column + 1] = TextBoxWidget:new{ text = m.title, width = text_w, bold = true,
            face = Font:getFace("tfont", 24) }
        for _, line in ipairs(B.lines(m)) do
            column[#column + 1] = VerticalSpan:new{ width = Screen:scaleBySize(line.key == "author" and 4 or 7) }
            column[#column + 1] = TextBoxWidget:new{ text = line.text, width = text_w,
                face = Font:getFace("cfont", line.key == "author" and 20 or (line.key == "tags" and 15 or 17)) }
        end
        head[#head + 1] = column

        local heading = TextBoxWidget:new{ text = "About this book", width = inner, bold = true, face = Font:getFace("tfont", 19) }
        local used = self.title_bar:getHeight() + 2 * gap + head:getSize().h + heading:getSize().h
            + buttons:getSize().h + 3 * gap
        local body = VerticalGroup:new{ align = "left", VerticalSpan:new{ width = gap }, head }
        local room = H - used
        if room > Screen:scaleBySize(60) then
            body[#body + 1] = VerticalSpan:new{ width = gap }
            body[#body + 1] = heading
            body[#body + 1] = VerticalSpan:new{ width = Screen:scaleBySize(4) }
            body[#body + 1] = ScrollTextWidget:new{ text = m.description, width = inner, height = room,
                face = Font:getFace("cfont", 17), dialog = self }
        else
            room = math.max(0, room + heading:getSize().h)
            heading:free()
            body[#body + 1] = VerticalSpan:new{ width = room }
        end
        local filler = H - self.title_bar:getHeight() - body:getSize().h - buttons:getSize().h - gap
        body[#body + 1] = VerticalSpan:new{ width = math.max(gap, filler) }
        body[#body + 1] = buttons
        -- getSize above cached the layout of the first children only: without this, painting the two
        -- added after it finds no position for them and KOReader crashes.
        body:resetLayout()

        self[1] = FrameContainer:new{ width = W, height = H, padding = 0, margin = 0, bordersize = 0,
            background = Blitbuffer.COLOR_WHITE,
            VerticalGroup:new{ align = "center", self.title_bar,
                FrameContainer:new{ padding = 0, padding_left = margin, padding_right = margin, margin = 0, bordersize = 0, body } } }
    end
    function Page:close() self.closed = true; UIManager:close(self) end
    -- A drawing error must not take KOReader down with it: close and show the details another way.
    function Page:paintTo(bb, x, y)
        local ok = pcall(FocusManager.paintTo, self, bb, x, y)
        if not ok and not self.failed then
            self.failed = true
            UIManager:nextTick(function()
                self:close()
                if actions.failed then actions.failed() end
            end)
        end
    end
    function Page:onClose() self:close(); actions.back(); return true end
    function Page:onSwipe(_, ges)
        if ges and ges.direction == "south" and ges.pos and ges.pos.y < Screen:getHeight() / 3 then return self:onClose() end
        return false
    end
    function Page:onShow() UIManager:setDirty(self, function() return "ui", self.dimen end); return true end
    function Page:onCloseWidget() UIManager:setDirty(nil, function() return "ui", self.dimen end) end
    local page = Page:new{}
    UIManager:show(page)
    return page
end

return B

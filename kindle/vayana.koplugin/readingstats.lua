-- Numbers for the statistics page and Desk's finish date. Pure: days are { ["YYYY-MM-DD"] = seconds }
-- on every synced device, books are the synced library's.
local T = { PACE_DAYS = 14, PACE_READ_DAYS = 3, ROWS = 6 }
local MONTHS = { "January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
    "November", "December" }
local WEEKDAYS = { "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday" }
T.MONTHS = MONTHS

-- Noon, so a clock change never moves a date.
local function noon(year, month, day) return os.date("*t", os.time{ year = year, month = month, day = day, hour = 12 }) end
local function key(d) return string.format("%04d-%02d-%02d", d.year, d.month, d.day) end
local function parse(day)
    local y, m, d = tostring(day):match("^(%d%d%d%d)%-(%d%d)%-(%d%d)$")
    return tonumber(y), tonumber(m), tonumber(d)
end

-- How dark a day is: 0 nothing, 1 to 3. With a goal, 2 reaches it and 3 doubles it.
function T.steps(goal_minutes)
    goal_minutes = tonumber(goal_minutes) or 0
    if goal_minutes > 0 then return { 1, goal_minutes, goal_minutes * 2 } end
    return { 1, 15, 45 }
end
function T.level(seconds, steps)
    local minutes, level = math.floor((tonumber(seconds) or 0) / 60), 0
    for i, step in ipairs(steps) do if minutes >= step then level = i end end
    return level
end

-- One month, Monday first. cells: a fixed 6 weeks of 7, false outside the month, so every month is as tall.
function T.month(days, year, month, steps, today)
    local first = noon(year, month, 1)
    local count = noon(year, month + 1, 0).day
    local lead = (first.wday + 5) % 7
    local result = { year = first.year, month = first.month, title = MONTHS[first.month] .. " " .. first.year,
        passed = 0, current = tostring(today):sub(1, 7) == string.format("%04d-%02d", first.year, first.month),
        cells = {}, seconds = 0, read_days = 0 }
    for i = 1, T.ROWS * 7 do
        local day = i - lead
        if day < 1 or day > count then
            result.cells[i] = false
        else
            local id = string.format("%04d-%02d-%02d", first.year, first.month, day)
            local seconds = math.max(0, tonumber(days[id]) or 0)
            result.cells[i] = { day = day, key = id, seconds = seconds, level = T.level(seconds, steps),
                today = id == today, future = id > today }
            result.seconds = result.seconds + seconds
            if id <= today then result.passed = result.passed + 1 end
            if seconds >= 60 then result.read_days = result.read_days + 1 end
        end
    end
    return result
end

function T.shiftMonth(year, month, offset)
    local d = noon(year, month + offset, 1)
    return d.year, d.month
end

-- The first month with any reading, as year and month; nil without one.
function T.firstMonth(days)
    local first
    for day, seconds in pairs(days) do
        if parse(day) and (tonumber(seconds) or 0) >= 60 and (not first or day < first) then first = day end
    end
    if first then return parse(first) end
end

-- The longest run of days that each reached threshold seconds, and its last day.
function T.longest(days, threshold)
    local met = {}
    for day, seconds in pairs(days) do
        if parse(day) and (tonumber(seconds) or 0) >= threshold then met[#met + 1] = day end
    end
    table.sort(met)
    local best, last, run, previous = 0, nil, 0, nil
    for _, day in ipairs(met) do
        local y, m, d = parse(day)
        run = previous and key(noon(y, m, d - 1)) == previous and run + 1 or 1
        if run > best then best, last = run, day end
        previous = day
    end
    return best, last
end

-- Books finished in a year, the latest first.
function T.finished(books, year)
    local result = {}
    for _, book in ipairs(type(books) == "table" and books or {}) do
        local at = type(book) == "table" and tonumber(book.finishedReadingAt) or 0
        if at > 0 and os.date("*t", math.floor(at / 1000)).year == year then result[#result + 1] = book end
    end
    table.sort(result, function(a, b)
        if a.finishedReadingAt ~= b.finishedReadingAt then return a.finishedReadingAt > b.finishedReadingAt end
        return tostring(a.syncId) < tostring(b.syncId)
    end)
    return result
end

-- What the statistics page needs of every finished book in the synced list, whatever its format: the Kindle's
-- own library leaves out physical books, audiobooks and books without a file.
function T.finishedList(books)
    local result = {}
    for _, book in ipairs(type(books) == "table" and books or {}) do
        if type(book) == "table" and book.isDeleted ~= true and type(book.syncId) == "string"
            and type(book.title) == "string" and (tonumber(book.finishedReadingAt) or 0) > 0 then
            result[#result + 1] = { syncId = book.syncId, title = book.title:sub(1, 400), author = book.author,
                finishedReadingAt = book.finishedReadingAt, format = book.format, coverAsset = book.coverAsset }
        end
    end
    return result
end

-- That list with this Kindle's library over it: a book opened or marked here since the sync is newer there.
function T.withLibrary(list, library)
    local result, known = {}, {}
    for _, book in ipairs(type(library) == "table" and library or {}) do
        if type(book) == "table" and book.syncId then known[book.syncId] = true; result[#result + 1] = book end
    end
    for _, book in ipairs(type(list) == "table" and list or {}) do
        if type(book) == "table" and not known[book.syncId] then result[#result + 1] = book end
    end
    return result, known
end

-- "4 h 10 min", "35 min": number and unit pairs are left to the page.
function T.duration(seconds)
    local minutes = math.floor((tonumber(seconds) or 0) / 60)
    if minutes < 60 then return minutes .. " min" end
    local rest = minutes % 60
    return math.floor(minutes / 60) .. " h" .. (rest > 0 and (" " .. rest .. " min") or "")
end

-- Seconds read on a usual day: the average of the two weeks before today, days without reading included,
-- from the first day known. Nil until there are a few days with reading: no guess from one evening.
function T.usualDay(days, now)
    local date, total, read, span = os.date("*t", now), 0, 0, 0
    for offset = T.PACE_DAYS, 1, -1 do
        local seconds = tonumber(days[key(noon(date.year, date.month, date.day - offset))])
        if seconds or span > 0 then span = span + 1 end
        if seconds and seconds >= 60 then total, read = total + seconds, read + 1 end
    end
    if read < T.PACE_READ_DAYS then return end
    return total / span
end

-- When a book with this many seconds left would be finished: "today", "tomorrow", "by Wednesday",
-- "by 12 Jan". Today only has room for what is left of a usual day. Nil when unknown or over a year away.
function T.finishText(left, days, now)
    left = tonumber(left)
    local usual = T.usualDay(days, now)
    if not left or left ~= left or left <= 0 or not usual or usual <= 0 then return end
    local date = os.date("*t", now)
    local midnight = os.time{ year = date.year, month = date.month, day = date.day + 1, hour = 0 }
    local room = math.max(0, math.min(midnight - now, usual - (tonumber(days[key(date)]) or 0)))
    local ahead = left <= room and 0 or math.ceil((left - room) / usual)
    if ahead > 365 then return end
    if ahead == 0 then return "today" elseif ahead == 1 then return "tomorrow" end
    local day = noon(date.year, date.month, date.day + ahead)
    if ahead <= 6 then return "by " .. WEEKDAYS[day.wday] end
    return "by " .. day.day .. " " .. MONTHS[day.month]:sub(1, 3)
end

return T

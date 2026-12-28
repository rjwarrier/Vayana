-- Daily reading goal and streak, on every synced device. Pure: dates are "YYYY-MM-DD" strings of local days.
--
-- A day counts towards the streak when its reading reaches the goal, or any whole minute with no
-- goal set. The streak is a small record { count, day } (day: the last day that counted), kept
-- apart from Desk's 14-day totals so a streak can run longer than they do. Today not reaching the
-- goal yet never ends yesterday's streak; a whole day missed does.
local G = { CHOICES = { 0, 10, 15, 20, 30, 45, 60, 90 } }

-- Local noon of a day: calendar arithmetic that DST cannot shift onto the wrong date.
local function noon(day)
    local y, m, d = tostring(day or ""):match("^(%d%d%d%d)%-(%d%d)%-(%d%d)$")
    if not y then return end
    return os.time{ year = tonumber(y), month = tonumber(m), day = tonumber(d), hour = 12 }
end

function G.shift(day, offset)
    local stamp = noon(day)
    if not stamp then return end
    local t = os.date("*t", stamp)
    return os.date("%Y-%m-%d", os.time{ year = t.year, month = t.month, day = t.day + offset, hour = 12 })
end

-- Seconds a day needs to count: the goal in minutes, or one minute without a goal.
function G.threshold(minutes)
    minutes = tonumber(minutes) or 0
    if minutes ~= minutes or minutes <= 0 then return 60 end
    return math.floor(minutes) * 60
end

-- Extends the record with the days that reached the threshold, oldest first. days: { [day] = seconds }.
-- Days before the record's last counted day are already in it. Returns the record and whether it changed.
function G.update(record, days, threshold)
    if type(record) ~= "table" or type(record.day) ~= "string" or not noon(record.day) then record = { count = 0 } end
    local met = {}
    for day, seconds in pairs(type(days) == "table" and days or {}) do
        if noon(day) and (tonumber(seconds) or 0) >= threshold and (not record.day or day > record.day) then
            met[#met + 1] = day
        end
    end
    table.sort(met)
    local changed = false
    for _, day in ipairs(met) do
        if record.day and G.shift(record.day, 1) == day then
            record.count = (tonumber(record.count) or 0) + 1
        else
            record.count = 1
        end
        record.day = day
        changed = true
    end
    return record, changed
end

-- The streak as of today: alive while its last counted day is today or yesterday.
function G.current(record, today)
    if type(record) ~= "table" or type(record.day) ~= "string" then return 0 end
    if record.day == today or record.day == G.shift(today, -1) then return tonumber(record.count) or 0 end
    return 0
end

-- Desk's line under the totals, or nil when there is nothing to say. where: added after "today", for
-- when the total above it counts more than the goal does.
function G.summary(goal_minutes, today_seconds, streak, where)
    local parts = {}
    goal_minutes = tonumber(goal_minutes) or 0
    if goal_minutes > 0 then
        local done = math.floor((tonumber(today_seconds) or 0) / 60)
        if done >= goal_minutes then parts[#parts + 1] = "Goal reached · " .. goal_minutes .. " min today" .. (where or "")
        else parts[#parts + 1] = done .. " of " .. goal_minutes .. " min today" .. (where or "") end
    end
    if (streak or 0) > 0 then parts[#parts + 1] = streak .. "-day streak" end
    if #parts == 0 then return nil end
    return table.concat(parts, "  ·  ")
end

-- The goal's progress bar: 0..1, nil without a goal.
function G.fraction(goal_minutes, today_seconds)
    goal_minutes = tonumber(goal_minutes) or 0
    if goal_minutes <= 0 then return nil end
    return math.max(0, math.min(1, (tonumber(today_seconds) or 0) / (goal_minutes * 60)))
end

-- The streak from two starting points, both extended with days: the one kept on this Kindle, and the one
-- the synced history held before those days (nil without one). The kept one survives a raised goal; the synced
-- one knows days read only on another device. Neither argument is changed.
function G.combine(kept, prior, days, threshold)
    local function extend(record)
        record = type(record) == "table" and record or {}
        return (G.update({ count = tonumber(record.count) or 0, day = record.day }, days, threshold))
    end
    local a = extend(kept)
    if not prior then return a end
    local b = extend(prior)
    if not a.day then return b end
    if not b.day then return a end
    if a.day ~= b.day then return a.day > b.day and a or b end
    return a.count >= b.count and a or b
end

function G.nextChoice(minutes)
    minutes = tonumber(minutes) or 0
    for i, choice in ipairs(G.CHOICES) do
        if choice == minutes then return G.CHOICES[i % #G.CHOICES + 1] end
    end
    return G.CHOICES[2]
end

return G

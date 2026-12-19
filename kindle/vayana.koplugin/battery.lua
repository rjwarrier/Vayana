-- Battery usage on this Kindle: samples of the level, taken when a book opens or closes, on sleep
-- and wake, on charging changes and every 15 minutes while awake. Pure functions (tested); main.lua
-- takes the samples and battery page shows the analysis.
--
-- A sample is {t = os.time(), p = percent, c = charging, s = state, l = front-light level or nil}.
-- s describes the time from this sample to the next: "reading", "awake" (not reading) or "asleep".
local B = {}

B.KEEP_DAYS = 14
B.MAX_SAMPLES = 4000
B.MIN_READING_SECONDS = 30 * 60   -- enough reading to quote a rate
B.MIN_ASLEEP_SECONDS = 4 * 3600
local MAX_GAP = 3 * 86400          -- a longer gap means samples were missed (KOReader closed, battery died)

local function valid(sample)
    return type(sample) == "table" and type(sample.t) == "number" and type(sample.p) == "number"
        and sample.p >= 0 and sample.p <= 100
        and (sample.s == "reading" or sample.s == "awake" or sample.s == "asleep")
end

-- Adds a sample; drops ones older than KEEP_DAYS and keeps at most MAX_SAMPLES. A sample that
-- changes nothing within five minutes of the last is skipped. Returns true when samples changed.
function B.record(samples, sample, now)
    if not valid(sample) then return false end
    now = now or sample.t
    local last = samples[#samples]
    if last and last.s == sample.s and last.p == sample.p and last.c == sample.c and last.l == sample.l
        and sample.t >= last.t and sample.t - last.t < 300 then
        return false
    end
    -- The clock went back (time zone, a Kindle with no network time): start again from here.
    if last and sample.t < last.t then
        for i = #samples, 1, -1 do samples[i] = nil end
    end
    samples[#samples + 1] = sample
    local cutoff = now - B.KEEP_DAYS * 86400
    local first = 1
    while first <= #samples and (samples[first].t < cutoff or #samples - first + 1 > B.MAX_SAMPLES) do first = first + 1 end
    if first > 1 then
        local kept = {}
        for i = first, #samples do kept[#kept + 1] = samples[i] end
        for i = #samples, 1, -1 do samples[i] = nil end
        for i, s in ipairs(kept) do samples[i] = s end
    end
    return true
end

local function dayKey(t) return os.date("%Y-%m-%d", t) end

-- The analysis of the samples, for the Battery page.
-- current: {p, c} now (from the device), may be nil.
function B.analyze(samples, now, current)
    local a = {
        reading = { seconds = 0, drop = 0 }, awake = { seconds = 0, drop = 0 }, asleep = { seconds = 0, drop = 0 },
        light_on = { seconds = 0, drop = 0 }, light_off = { seconds = 0, drop = 0 },
        days = {}, level = current and current.p, charging = current and current.c,
    }
    -- The last seven days, oldest first, for the chart.
    local date = os.date("*t", now)
    local by_key = {}
    for offset = 6, 0, -1 do
        local start = os.time{ year = date.year, month = date.month, day = date.day - offset, hour = 12 }
        local day = { key = dayKey(start), label = os.date("%a", start), used = nil, reading = 0 }
        a.days[#a.days + 1] = day
        by_key[day.key] = day
    end
    local charge_end -- the first sample after the last charge
    for i = 2, #samples do
        local x, y = samples[i - 1], samples[i]
        local dt = y.t - x.t
        if x.c and not y.c then charge_end = y end
        if dt > 0 and dt <= MAX_GAP and not x.c and not y.c then
            -- A rise without a charge sample is a missed charge: not counted as negative use.
            local drop = math.max(0, x.p - y.p)
            local bucket = a[x.s]
            bucket.seconds, bucket.drop = bucket.seconds + dt, bucket.drop + drop
            if x.s == "reading" then
                local light = (x.l or 0) > 0 and a.light_on or a.light_off
                light.seconds, light.drop = light.seconds + dt, light.drop + drop
            end
            local day = by_key[dayKey(x.t)]
            if day then
                day.used = (day.used or 0) + drop
                if x.s == "reading" then day.reading = day.reading + dt end
            end
        end
    end
    if #samples > 0 and samples[#samples].c then charge_end = nil; a.since_charge = { charging = true } end
    local function rate(bucket, unit, minimum)
        if bucket.seconds < minimum then return nil end
        return bucket.drop / (bucket.seconds / unit)
    end
    a.reading_rate = rate(a.reading, 3600, B.MIN_READING_SECONDS)      -- % per hour
    a.awake_rate = rate(a.awake, 3600, B.MIN_READING_SECONDS)          -- % per hour
    a.asleep_rate = rate(a.asleep, 86400, B.MIN_ASLEEP_SECONDS)        -- % per day
    a.light_on_rate = rate(a.light_on, 3600, B.MIN_READING_SECONDS)
    a.light_off_rate = rate(a.light_off, 3600, B.MIN_READING_SECONDS)
    -- Average use per day, over the days with samples (today only once it has a few hours).
    local total, counted = 0, 0
    for i, day in ipairs(a.days) do
        if day.used and (i < #a.days or (now - os.time{ year = date.year, month = date.month, day = date.day, hour = 0 }) > 6 * 3600) then
            total, counted = total + day.used, counted + 1
        end
    end
    a.daily = counted >= 2 and total / counted or nil
    if a.level then
        if a.reading_rate and a.reading_rate > 0 then a.reading_hours_left = a.level / a.reading_rate end
        if a.daily and a.daily > 0 then a.days_left = a.level / a.daily end
    end
    if charge_end then
        local reading = 0
        for i = 2, #samples do
            local x, y = samples[i - 1], samples[i]
            if x.t >= charge_end.t and x.s == "reading" and not x.c and y.t > x.t and y.t - x.t <= MAX_GAP then
                reading = reading + (y.t - x.t)
            end
        end
        a.since_charge = { at = charge_end.t, from = charge_end.p, seconds = now - charge_end.t,
            used = a.level and math.max(0, charge_end.p - a.level) or nil, reading = reading }
    end
    a.enough = a.reading_rate ~= nil or a.asleep_rate ~= nil or a.daily ~= nil
    return a
end

-- Text helpers for the page.
function B.duration(seconds)
    seconds = math.max(0, math.floor(tonumber(seconds) or 0))
    if seconds < 3600 then return math.floor(seconds / 60) .. " min" end
    if seconds < 48 * 3600 then
        local h, m = math.floor(seconds / 3600), math.floor(seconds % 3600 / 60)
        return m > 0 and (h .. " h " .. m .. " min") or (h .. " h")
    end
    return math.floor(seconds / 86400 + 0.5) .. " days"
end

function B.rateText(value, unit)
    if not value then return nil end
    if value < 10 then return string.format("%.1f%%", value) .. unit end
    return string.format("%.0f%%", value) .. unit
end

function B.estimate(a)
    if a.charging then return "Charging" end
    local parts = {}
    if a.reading_hours_left then parts[#parts + 1] = "About " .. B.duration(a.reading_hours_left * 3600) .. " of reading left" end
    if a.days_left then
        local days = math.floor(a.days_left + 0.5)
        parts[#parts + 1] = days <= 1 and "about a day at your usual pace" or ("about " .. days .. " days at your usual pace")
    end
    if #parts == 0 then return "Still learning your battery use. Check back after a few hours of reading." end
    local text = table.concat(parts, ", ")
    return text:sub(1, 1):upper() .. text:sub(2)
end

-- A plain sentence comparing the light on and off, when both have enough reading.
function B.lightText(a)
    if not (a.light_on_rate and a.light_off_rate) then return nil end
    return "Reading with the light on uses " .. B.rateText(a.light_on_rate, " an hour") .. ", with it off "
        .. B.rateText(a.light_off_rate, " an hour") .. "."
end

return B

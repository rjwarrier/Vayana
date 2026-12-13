-- Locate synced highlights in the open EPUB. Runs in a forked KOReader subprocess (as
-- KOReader's own full-text search does), so searching never blocks page turns.
-- doc is the KOReader CreDocument (or a test double): findAllText, getTextFromXPointers,
-- compareXPointers and, on CFI-capable builds, getEPubCFIRangeFromXPointers.
local P = { FLAGS = 0x01FF, RUN = 100, MIN_RUN = 12, HITS = 100 }

-- crengine search folds apostrophes, hyphens, spaces and accents (flags 0x01FF), but not
-- double quotes or ellipses, and a match never spans paragraphs: search around them.
local BREAKS = { "\r", "\n", '"', "\226\128\156", "\226\128\157", "\226\128\158", "\226\128\159",
    "\194\171", "\194\187", "\226\128\166", "%*" }

local function trim(text) return (text:gsub("^%s+", ""):gsub("%s+$", "")) end

local function continuation(byte) return byte and byte >= 0x80 and byte < 0xC0 end

local function head(run)
    if #run <= P.RUN then return run, false end
    local cut = run:sub(1, P.RUN + 1):match("^(.*%S)%s")
    if not cut or #cut < P.MIN_RUN then
        local n = P.RUN
        while n > 1 and continuation(run:byte(n + 1)) do n = n - 1 end
        cut = run:sub(1, n)
    end
    return cut, true
end

local function tail(run)
    if #run <= P.RUN then return run end
    local cut = run:sub(-P.RUN - 1):match("^%S*%s+(%S.*)$")
    if not cut or #cut < P.MIN_RUN then
        local start = #run - P.RUN + 1
        while start < #run and continuation(run:byte(start)) do start = start + 1 end
        cut = run:sub(start)
    end
    return cut
end

-- Search patterns for a passage: its first clean run, and its last when it is long or broken up.
function P.patterns(text)
    if type(text) ~= "string" then return end
    -- Soft hyphens and zero-width spaces copied from another edition never occur as typed text.
    local marked = text:gsub("\194\173", ""):gsub("\226\128\139", "")
    for _, pattern in ipairs(BREAKS) do marked = marked:gsub(pattern, "\1") end
    local runs = {}
    for run in (marked .. "\1"):gmatch("([^\1]*)\1") do
        run = trim(run:gsub("%s+", " "))
        if #run >= P.MIN_RUN then runs[#runs + 1] = run end
    end
    if #runs == 0 then
        local whole = trim(marked:gsub("\1", " "):gsub("%s+", " "))
        if #whole >= 5 and #whole <= P.RUN then return whole end
        return
    end
    local first, truncated = head(runs[1])
    if #runs == 1 and not truncated then return first end
    return first, tail(runs[#runs])
end

function P.find(doc, pattern, maximum)
    local ok, hits = pcall(doc.findAllText, doc, pattern, false, 0, maximum, false, P.FLAGS)
    local result = {}
    if ok and type(hits) == "table" then
        for _, hit in ipairs(hits) do
            if type(hit) == "table" and type(hit.start) == "string" and type(hit["end"]) == "string" then
                result[#result + 1] = { start = hit.start, ["end"] = hit["end"] }
            end
        end
    end
    return result
end

local function compare(doc, a, b)
    local ok, order = pcall(doc.compareXPointers, doc, a, b)
    return ok and tonumber(order) or nil
end

-- Candidate ranges: each head hit closed by the nearest tail hit after it. Both hit lists come
-- in document order, so one forward pass pairs them; the tail is not searched when the head
-- is missing. tail_maximum: tails can sit before the head, so they need a wider cap.
function P.spans(doc, text, maximum, tail_maximum)
    local first, last = P.patterns(text)
    if not first then return {} end
    local heads = P.find(doc, first, maximum)
    if not last or #heads == 0 then return heads end
    local tails, spans = P.find(doc, last, tail_maximum or maximum), {}
    local j = 1
    for _, h in ipairs(heads) do
        -- Skip tails that start before this head; later heads never need them either.
        while tails[j] and (compare(doc, h.start, tails[j].start) or -1) < 0 do j = j + 1 end
        local t = tails[j]
        if not t then break end
        if (compare(doc, h.start, t["end"]) or -1) > 0 then
            spans[#spans + 1] = { start = h.start, ["end"] = t["end"] }
        end
    end
    return spans
end

-- The found range holds the passage (allowing for the quotes and ellipses searched around).
function P.matches(found, text, H)
    local a, b = H.matchKey(found), H.matchKey(text)
    if #a == 0 or #b == 0 then return false end
    if a == b then return true end
    if b:find(a, 1, true) then return #a * 2 >= #b end
    if a:find(b, 1, true) then return #a * 2 <= #b * 3 end
    return false
end

local function verified(doc, spans, text, H)
    local result = {}
    for _, span in ipairs(spans) do
        local ok, found = pcall(doc.getTextFromXPointers, doc, span.start, span["end"], false)
        if ok and type(found) == "string" and P.matches(found, text, H) then
            span.text = found
            result[#result + 1] = span
        end
    end
    return result
end

local function common(a, b)
    local n = 0
    for i = 1, math.min(#a, #b) do if a[i] ~= b[i] then break end; n = i end
    return n
end

-- Personal highlights: the identical CFI range, else the closest one; Goodreads quotes: a unique match.
function P.placeOne(doc, record, community, CFI, H)
    local text = record.selectedText
    if community then
        local spans = verified(doc, P.spans(doc, text, 2, P.HITS), text, H)
        if #spans ~= 1 then return end
        return { pos0 = spans[1].start, pos1 = spans[1]["end"], text = spans[1].text }
    end
    local spans = P.spans(doc, text, P.HITS)
    if #spans == 0 then return end
    -- Rank candidates by CFI first (identical, then longest shared path, then document order) and
    -- read back only as many ranges as it takes to find one holding the passage: reading text is
    -- the costly step, and the best-ranked candidate is almost always the right one.
    local target = type(record.locator) == "string" and record.locator:sub(1, 8) == "epubcfi(" and CFI.steps(record.locator)
    if target and doc.getEPubCFIRangeFromXPointers and #spans > 1 then
        local ranked = {}
        for i, span in ipairs(spans) do
            local ok, cfi = pcall(doc.getEPubCFIRangeFromXPointers, doc, span.start, span["end"])
            local steps = ok and type(cfi) == "string" and CFI.steps(cfi)
            local score = ok and cfi == record.locator and math.huge or (steps and common(steps, target) or 0)
            ranked[i] = { span = span, score = score, index = i }
        end
        table.sort(ranked, function(a, b)
            if a.score ~= b.score then return a.score > b.score end
            return a.index < b.index
        end)
        for i, entry in ipairs(ranked) do spans[i] = entry.span end
    end
    for _, span in ipairs(spans) do
        if #verified(doc, { span }, text, H) == 1 then return { pos0 = span.start, pos1 = span["end"] } end
    end
end

-- Page bookmarks: the page holding the bookmark's position. EPUB: binary search of page-start CFIs,
-- as when resuming a position (a few dozen calls, no text search); PDF: the page in the locator.
function P.placeBookmark(doc, record, CFI)
    local locator = record.locator
    if type(locator) ~= "string" then return end
    local count = doc.getPageCount and doc:getPageCount()
    if type(count) ~= "number" or count < 1 then return end
    if doc.getPageEPubCFI and doc.getPageXPointer and locator:sub(1, 8) == "epubcfi(" and CFI.steps(locator) then
        local ok, page = pcall(CFI.pageFor, locator, count, function(number) return doc:getPageEPubCFI(number) end)
        if not ok or type(page) ~= "number" then return end
        local xp_ok, xpointer = pcall(doc.getPageXPointer, doc, page)
        if xp_ok and type(xpointer) == "string" and xpointer ~= "" then return { page = xpointer } end
        return
    end
    if not doc.getPageEPubCFI and CFI.pdfPage then
        local page = CFI.pdfPage(locator, count)
        if type(page) == "number" then return { page = page } end
    end
end

--[[ Place records in order until expired() says to stop.
community: { [syncId] = true } for Goodreads quotes; taken: start xpointers already showing a quote.
Returns placements { [id] = {pos0,pos1,text} or {page} }, attempted { [id] = true } and whether every
record was considered (false when expired() stopped it). Highlights need full-text search; without it
(PDFs) only bookmarks are placed. ]]
function P.run(doc, records, community, taken, CFI, H, expired, progress)
    local placements, attempted = {}, {}
    taken = taken or {}
    for index, record in ipairs(records) do
        if expired and expired() then return placements, attempted, false end
        local id = record.syncId
        local ok, placement
        if record.type == "BOOKMARK" then
            attempted[id] = true
            ok, placement = pcall(P.placeBookmark, doc, record, CFI)
        elseif doc.findAllText then
            attempted[id] = true
            ok, placement = pcall(P.placeOne, doc, record, community[id], CFI, H)
        end
        if ok and placement then
            -- Goodreads lists near-identical variants separately; show one underline per passage.
            if not community[id] or not taken[placement.pos0] then
                placements[id] = placement
                if community[id] then taken[placement.pos0] = true end
            end
        end
        if progress then progress(index, #records) end
    end
    return placements, attempted, true
end

return P

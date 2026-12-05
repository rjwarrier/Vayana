-- Finding synced highlights in a document: a plain-text double of KOReader's CreDocument,
-- where an xpointer is "/t." followed by a character offset.
local P, H = Placement, Highlights

local function document(text)
    local doc = { text = text, searches = 0 }
    local function offset(xp) return tonumber(xp:match("^/t%.(%d+)$")) end
    function doc:findAllText(pattern, case_insensitive, context, max_hits, regex, flags)
        assert(case_insensitive == false and regex == false and flags == P.FLAGS)
        self.searches = self.searches + 1
        local hits, from = {}, 1
        while #hits < max_hits do
            local s, e = self.text:find(pattern, from, true)
            if not s then break end
            hits[#hits + 1] = { start = "/t." .. (s - 1), ["end"] = "/t." .. e }
            from = s + 1
        end
        return #hits > 0 and hits or nil
    end
    function doc:getTextFromXPointers(a, b) return self.text:sub(offset(a) + 1, offset(b)) end
    function doc:compareXPointers(a, b)
        local x, y = offset(a), offset(b)
        return x < y and 1 or (x == y and 0 or -1)
    end
    function doc:getEPubCFIRangeFromXPointers(a, b)
        return "epubcfi(/6/4!/4/2,/1:" .. offset(a) .. ",/1:" .. offset(b) .. ")"
    end
    return doc
end

-- Search patterns avoid double quotes and ellipses, which crengine does not fold.
assert(P.patterns("A short passage.") == "A short passage.")
local first, last = P.patterns("\226\128\156Whatever you are, be a good one,\226\128\157 he said \226\128\166 and then left quietly.")
assert(first == "Whatever you are, be a good one," and last == "and then left quietly.")
local long = string.rep("word ", 60) .. "ending here"
first, last = P.patterns(long)
assert(#first <= P.RUN and first:sub(1, 5) == "word " and not first:find(" $"))
assert(#last <= P.RUN and last:sub(-11) == "ending here" and not last:find("^ "))
assert(P.patterns("Hi") == nil)
-- Goodreads quotes copied from another edition carry soft hyphens the book text lacks.
assert(P.patterns("It had come about ex\194\173act\194\173ly in the way") == "It had come about exactly in the way")
assert(P.patterns("zero\226\128\139width join") == "zerowidth join")

-- Personal highlights: the occurrence whose CFI matches wins over an earlier identical one.
local doc = document("Call me Ishmael. Some years ago. Call me Ishmael. The end.")
local second = { syncId = "p", selectedText = "Call me Ishmael.", locator = "epubcfi(/6/4!/4/2,/1:33,/1:49)" }
local placed = P.placeOne(doc, second, false, CFI, H)
assert(placed and placed.pos0 == "/t.33" and placed.pos1 == "/t.49")
second.locator = "text:kindle:x"
assert(P.placeOne(doc, second, false, CFI, H).pos0 == "/t.0")

-- Goodreads quotes must be unique and match the passage.
assert(P.placeOne(doc, { syncId = "q", selectedText = "Call me Ishmael." }, true, CFI, H) == nil)
local quote = P.placeOne(doc, { syncId = "q", selectedText = "\226\128\156Some years ago.\226\128\157" }, true, CFI, H)
assert(quote and quote.pos0 == "/t.17" and quote.pos1 == "/t.32", "surrounding quotation marks are searched around")
doc = document("He paused. The only way out is through, and through we go. Then silence.")
quote = P.placeOne(doc, { syncId = "q", selectedText = "\226\128\156The only way out is through, and through we go.\226\128\157" }, true, CFI, H)
assert(quote and quote.pos0 == "/t.11" and quote.text == "The only way out is through, and through we go.")

-- Passages across paragraphs pair the first and last paragraph.
doc = document("Intro.\nIt was the best of times, it was the worst of times.\nIt was the age of wisdom, it was the age of foolishness.\nAfter.")
placed = P.placeOne(doc, { syncId = "m", selectedText = "It was the best of times, it was the worst of times.\nIt was the age of wisdom, it was the age of foolishness." }, false, CFI, H)
local _, finish = doc.text:find("foolishness.", 1, true)
assert(placed and doc:getTextFromXPointers(placed.pos0, placed.pos1):find("^It was the best") and placed.pos1 == "/t." .. finish)
assert(P.placeOne(doc, { syncId = "x", selectedText = "Nothing like this appears in the text at all." }, false, CFI, H) == nil)

-- A text that differs from the book is not placed on a partial match.
assert(not P.matches("It was the best", "It was the best of times, it was the worst of times, it was", H))
assert(P.matches("The only way out is through", "\226\128\156The only way out is through\226\128\157", H))

-- run(): near-identical Goodreads variants show once; expiry stops the batch.
doc = document("Stay gold, Ponyboy, stay gold. Nothing else matters here.")
local records = {
    { syncId = "q1", selectedText = "Stay gold, Ponyboy, stay gold." },
    { syncId = "q2", selectedText = "Stay gold, Ponyboy, stay gold." },
    { syncId = "p1", selectedText = "Nothing else matters here." },
}
local placements, attempted = P.run(doc, records, { q1 = true, q2 = true }, {}, CFI, H)
assert(placements.q1 and not placements.q2 and placements.p1 and attempted.q2)
local calls = 0
placements, attempted = P.run(doc, records, {}, {}, CFI, H, function() calls = calls + 1; return calls > 1 end)
assert(attempted.q1 and not attempted.q2 and not attempted.p1)
local broken = { findAllText = function() error("crengine failure") end }
placements = P.run(broken, records, {}, {}, CFI, H)
assert(next(placements) == nil)

-- A passage whose head is missing costs one search, not two.
local split = document("Nothing to see here at all. \226\128\156Some head words\226\128\157 and a tail part of it.")
assert(#P.spans(split, "\226\128\156Absent opening words\226\128\157 and a tail part of it.", 10) == 0 and split.searches == 1)

-- Heads pair with the nearest tail after them in one ordered pass, skipping tails before them.
local repeated = document("and the tail end. One head line here, then and the tail end. Another head line here, and the tail end.")
local spans = P.spans(repeated, "\226\128\156head line here,\226\128\157 and the tail end.", 10)
assert(#spans == 2 and spans[1].start == "/t.22" and spans[1]["end"] == "/t.60")
assert(spans[2].start == "/t.69" and spans[2]["end"] == "/t.102")
local pairs_compared = 0
local counting = document(repeated.text)
local compare = counting.compareXPointers
function counting:compareXPointers(a, b) pairs_compared = pairs_compared + 1; return compare(self, a, b) end
P.spans(counting, "\226\128\156head line here,\226\128\157 and the tail end.", 10)
assert(pairs_compared <= 6, "head and tail hits were compared pairwise: " .. pairs_compared)

-- A Goodreads quote with one head finds its tail even after many earlier tail matches.
local echoes = document(string.rep("and so it ended there. ", 5) .. "The single unique opening, and so it ended there.")
local quote = P.placeOne(echoes, { syncId = "q", selectedText = "\226\128\156The single unique opening,\226\128\157 and so it ended there." }, true, CFI, H)
assert(quote and echoes.text:sub(tonumber(quote.pos0:match("%d+")) + 1, tonumber(quote.pos1:match("%d+"))) ==
    "The single unique opening, and so it ended there.")

-- A passage repeated many times reads back only the range its CFI picks, not every match.
local chorus = document(string.rep("Sing the chorus again now. ", 30))
local reads = 0
local read_text = chorus.getTextFromXPointers
function chorus:getTextFromXPointers(a, b, c) reads = reads + 1; return read_text(self, a, b, c) end
local target = P.placeOne(chorus, { syncId = "c", selectedText = "Sing the chorus again now.",
    locator = "epubcfi(/6/4!/4/2,/1:540,/1:566)" }, false, CFI, H)
assert(target and target.pos0 == "/t.540" and target.pos1 == "/t.566" and reads == 1, "reads: " .. reads)
-- Without a CFI the first match holding the passage wins, again after one read.
reads = 0
target = P.placeOne(chorus, { syncId = "c", selectedText = "Sing the chorus again now.", locator = "text:x" }, false, CFI, H)
assert(target and target.pos0 == "/t.0" and reads == 1)
-- A best-ranked range that does not hold the passage falls through to the next one.
local tricky = document("Alpha beta gamma delta. Alpha beta gamma delta.")
local original = tricky.getTextFromXPointers
function tricky:getTextFromXPointers(a, b, c)
    if a == "/t.24" then return "something else entirely" end
    return original(self, a, b, c)
end
target = P.placeOne(tricky, { syncId = "t", selectedText = "Alpha beta gamma delta.",
    locator = "epubcfi(/6/4!/4/2,/1:24,/1:47)" }, false, CFI, H)
assert(target and target.pos0 == "/t.0")

-- Bookmarks: placed by page (CFI search for EPUB, page number for PDF), never by text search.
do
    local searched = false
    local pages = { "epubcfi(/6/2!/4/2/1:0)", "epubcfi(/6/4!/4/2/1:0)", "epubcfi(/6/6!/4/2/1:0)", "epubcfi(/6/8!/4/2/1:0)" }
    local epub = { getPageCount = function() return #pages end,
        getPageEPubCFI = function(_, n) return pages[n] end,
        getPageXPointer = function(_, n) return "/page/" .. n end,
        findAllText = function() searched = true; return {} end }
    local mark = { syncId = "b1", type = "BOOKMARK", locator = "epubcfi(/6/6!/4/2/1:0)" }
    local placed, attempted, finished = Placement.run(epub, { mark }, {}, {}, CFI, Highlights)
    assert(placed.b1 and placed.b1.page == "/page/3" and attempted.b1 and finished, "EPUB bookmark not placed on its page")
    assert(not searched, "a bookmark was placed by text search")
    -- PDF: no full-text search, so highlights are skipped (not attempted) and bookmarks still placed.
    local pdf = { getPageCount = function() return 40 end }
    local text = { syncId = "h1", type = "HIGHLIGHT", locator = "epubcfi(/6/24)", selectedText = "Some words here" }
    placed, attempted, finished = Placement.run(pdf, { { syncId = "p1", type = "BOOKMARK", locator = "epubcfi(/6/24)" }, text },
        {}, {}, CFI, Highlights)
    assert(placed.p1 and placed.p1.page == 12 and attempted.p1)
    assert(not attempted.h1 and not placed.h1 and finished, "a PDF highlight was marked attempted")
    -- Out of range: not placed, but attempted (so it is remembered as unplaced).
    placed, attempted = Placement.run(pdf, { { syncId = "p2", type = "BOOKMARK", locator = "epubcfi(/6/200)" } }, {}, {}, CFI, Highlights)
    assert(not placed.p2 and attempted.p2)
    -- A deadline stops it and reports that not everything was considered.
    local _, _, done = Placement.run(epub, { mark }, {}, {}, CFI, Highlights, function() return true end)
    assert(done == false)
end
print("PASS: highlight placement by CFI, unique Goodreads matches and paragraph-spanning passages")

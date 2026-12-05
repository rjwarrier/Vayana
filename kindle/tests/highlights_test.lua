-- Highlight merge, Goodreads quote handling and slice publication (pure logic).
local H = Highlights

-- Android's Math.floorMod(String.hashCode(), 16), checked against Java semantics.
assert(H.shardKey("abc") == "communityQuotes.2")
assert(H.shardKey("book-1") == "communityQuotes.d")
assert(H.shardKey("3f2b9c1e-7d4a-4c1b-9a8e-0f1e2d3c4b5a") == "communityQuotes.8")
assert(H.shardKey("\195\137mile-\240\159\152\128") == "communityQuotes.2")
assert(H.matchKey("\226\128\156Don\226\128\153t  panic\226\128\148ever!\226\128\157") == "dontpanicever")
assert(H.colorToKindle("pink") == "red" and H.colorToKindle("unknown") == "yellow")
assert(H.colorFromKindle("gray", "green") == "green" and H.colorFromKindle("red", "yellow") == "pink")
assert(H.colorFromKindle("blue", nil) == "blue")

local function record(id, fields)
    local r = { syncId = id, bookSyncId = "book", type = "HIGHLIGHT", colorKey = "yellow",
        locator = "epubcfi(/6/4!/4/2,/1:0,/1:10)", selectedText = "Remote words", createdAt = 1000, updatedAt = 2000 }
    for k, v in pairs(fields or {}) do r[k] = v end
    return r
end

local remote = H.collect({
    { annotations = {
        record("a"), record("other-book", { bookSyncId = "other" }),
        record("journal", { type = "NOTE", colorKey = "journal" }),
        record("mark", { type = "BOOKMARK" }),
        record("q1", { type = "UNDERLINE", colorKey = "popular", locator = "goodreads-quote:1", selectedText = "A popular line of text", readerNote = "120 highlights" }),
        record("a", { updatedAt = 1500, selectedText = "older copy" }),
    } },
}, { tombstones = { { syncId = "gone", entityType = "annotation", deletedAt = 5000 }, { syncId = "x", entityType = "shelf", deletedAt = 1 } } }, "book")
assert(remote.personal.a and remote.personal.a.selectedText == "Remote words")
assert(not remote.personal["other-book"] and not remote.personal.journal)
assert(remote.personal.mark and remote.personal.mark.type == "BOOKMARK", "bookmarks are synced records")
assert(remote.community.q1 and not remote.personal.q1)
assert(remote.tombstones.gone == 5000 and not remote.tombstones.x)

-- Plan harness: deterministic ids, clock and locator.
local counter = 0
local function run(items, state, remote_records, placements, attempted, extra)
    local input = { items = items, state = state, remote = remote_records, placements = placements, attempted = attempted,
        book = "book", now = 10000, community = true,
        locate = function(item, id) return item.cfi or (id and "text:kindle:" .. id) or nil end,
        newId = function() counter = counter + 1; return "kindle-" .. counter end,
        datetime = function(ms) return "2026-12-01 10:00:0" .. tostring(math.floor(ms / 1000) % 10) end }
    for k, v in pairs(extra or {}) do input[k] = v end
    return H.plan(input)
end
local function item(fields)
    local i = { drawer = "lighten", color = "gray", text = "Kindle words", pos0 = "/body/p[1]/text().0",
        pos1 = "/body/p[1]/text().12", datetime = "2026-12-01 09:00:00", cfi = "epubcfi(/6/8!/4/2,/1:0,/1:12)" }
    for k, v in pairs(fields or {}) do i[k] = v end
    return i
end
local function empty() return { personal = {}, community = {}, tombstones = {} } end

-- A new Kindle highlight is pushed once, with its CFI.
local mine = item()
local plan = run({ mine }, nil, nil)
assert(#plan.push == 1 and mine.vayana_id == "kindle-1")
local sent = plan.push[1]
assert(sent.locator == "epubcfi(/6/8!/4/2,/1:0,/1:12)" and sent.type == "HIGHLIGHT" and sent.colorKey == "yellow")
assert(sent.selectedText == "Kindle words" and sent.updatedAt == 10000 and sent.bookSyncId == "book" and not sent.isDeleted)
local state = plan.state
plan = run({ mine }, state, nil)
assert(#plan.push == 0, "an unchanged highlight is not sent again")
plan = run({ mine }, state, empty())
assert(#plan.push == 0, "a queued highlight not yet in the cloud is not re-sent")

-- A note added on the Kindle keeps the locator and moves updatedAt forward.
mine.note = "My thought"
plan = run({ mine }, state, nil)
assert(#plan.push == 1 and plan.push[1].readerNote == "My thought" and plan.push[1].locator == sent.locator)
assert(plan.push[1].updatedAt == 10001)
state = plan.state

-- Removing it on the Kindle sends a deletion.
plan = run({}, state, nil)
assert(#plan.push == 1 and plan.push[1].isDeleted == true and plan.push[1].syncId == "kindle-1")
assert(not plan.state.records["kindle-1"])

-- A highlight from Android is placed and drawn; with no placement it is remembered as unplaced.
local android = record("android-1", { colorKey = "green", type = "UNDERLINE", readerNote = "Phone note" })
local cloud = empty(); cloud.personal["android-1"] = android
plan = run({}, nil, cloud, {}, { ["android-1"] = true })
assert(#plan.add == 0 and plan.state.unplaced["android-1"])
assert(#H.wanted(cloud, plan.state, {}, true) == 0, "an unplaced record is not searched again")
plan = run({}, nil, cloud, { ["android-1"] = { pos0 = "/p[2]/text().0", pos1 = "/p[2]/text().10" } }, { ["android-1"] = true })
assert(#plan.add == 1 and #plan.push == 0)
local drawn = plan.add[1]
assert(drawn.vayana_id == "android-1" and drawn.drawer == "underscore" and drawn.color == "green")
assert(drawn.note == "Phone note" and drawn.text == "Remote words" and drawn.pos0 == "/p[2]/text().0")
state = plan.state
assert(state.records["android-1"].locator == android.locator)

-- Editing it on the Kindle keeps Android's locator (no CFI dialect churn).
drawn.note = "Edited on Kindle"
drawn.datetime_updated = "2026-12-01 11:00:00"
plan = run({ drawn }, state, nil)
assert(#plan.push == 1 and plan.push[1].locator == android.locator and plan.push[1].type == "UNDERLINE")
assert(plan.push[1].colorKey == "green" and plan.push[1].createdAt == 1000)
assert(plan.push[1].updatedAt == 10000)
drawn.note = "Phone note"

-- A newer Android edit updates the unchanged Kindle item without sending anything.
local edited = record("android-1", { colorKey = "pink", type = "UNDERLINE", readerNote = false, selectedText = "Remote words", updatedAt = 3000 })
edited.readerNote = nil
cloud.personal["android-1"] = edited
plan = run({ drawn }, state, cloud)
assert(#plan.push == 0 and #plan.update == 1)
local changes = plan.update[1].changes
assert(changes.note == false and changes.color == "red" and changes.drawer == "underscore" and not changes.pos0)
H.applyChanges(drawn, changes)
assert(drawn.note == nil and drawn.color == "red")
state = plan.state
plan = run({ drawn }, state, cloud)
assert(#plan.push == 0 and #plan.update == 0, "applied changes are the new base")

-- Both sides changed: the later edit wins.
drawn.note = "Kindle late"; drawn.datetime_updated = "2030-01-01 00:00:00"
local edited_2020 = 1600000000000
cloud.personal["android-1"] = record("android-1", { type = "UNDERLINE", colorKey = "pink", readerNote = "Phone", updatedAt = edited_2020 })
plan = run({ drawn }, state, cloud)
assert(#plan.push == 1 and plan.push[1].readerNote == "Kindle late" and plan.push[1].updatedAt == edited_2020 + 1)
drawn.datetime_updated = "1990-01-01 00:00:00"
plan = run({ drawn }, state, cloud)
assert(#plan.push == 0 and #plan.update == 1 and plan.update[1].changes.note == "Phone")

-- Moved on Android: re-placed at the new range.
cloud.personal["android-1"] = record("android-1", { type = "UNDERLINE", colorKey = "pink", updatedAt = 4000,
    locator = "epubcfi(/6/10!/4/2,/1:0,/1:5)" })
local moved_state = { records = { ["android-1"] = state.records["android-1"] }, unplaced = {}, dismissed = {} }
local linked = { ["android-1"] = drawn }
assert(#H.wanted(cloud, moved_state, linked, false) == 1)
drawn.note = nil
plan = run({ drawn }, moved_state, cloud, { ["android-1"] = { pos0 = "/p[9]/text().0", pos1 = "/p[9]/text().5" } })
assert(plan.update[1].changes.pos0 == "/p[9]/text().0")

-- Deleted on Android (record or tombstone only): removed here, nothing sent.
cloud.personal["android-1"] = record("android-1", { isDeleted = true, updatedAt = 5000 })
plan = run({ drawn }, state, cloud)
assert(#plan.remove == 1 and plan.remove[1] == drawn and #plan.push == 0 and not plan.state.records["android-1"])
local graves = empty(); graves.tombstones["android-1"] = 9999
plan = run({ drawn }, state, graves)
assert(#plan.remove == 1 and #plan.push == 0)

-- The same range from the cloud links an unlinked Kindle highlight instead of duplicating it.
local twin = item({ cfi = android.locator })
local fresh = empty(); fresh.personal["android-1"] = android
plan = run({ twin }, nil, fresh, { ["android-1"] = { pos0 = "/x", pos1 = "/y" } })
assert(twin.vayana_id == "android-1" and #plan.add == 0 and #plan.push == 0 and #plan.update == 1)

-- A wiped sidecar re-adds from the cloud instead of deleting everything.
local wiped = H.newState()
for i = 1, 5 do wiped.records["k" .. i] = { fp = "x", updatedAt = 1, locator = "l" } end
plan = run({}, wiped, nil)
assert(plan.reset and #plan.push == 0 and next(plan.state.records) == nil)

-- Goodreads quotes: placed read-only, hidden locally when removed, removed when gone or disabled.
local quotes = empty()
quotes.community.q1 = record("q1", { type = "UNDERLINE", colorKey = "popular", locator = "goodreads-quote:1",
    selectedText = "A popular line of text", readerNote = "120 highlights" })
quotes.community.q2 = record("q2", { type = "UNDERLINE", colorKey = "popular", locator = "goodreads-quote:2",
    selectedText = "Another popular line", readerNote = "900 highlights" })
quotes.personal.p = record("p")
local wanted = H.wanted(quotes, H.newState(), {}, true)
assert(#wanted == 3 and wanted[1].syncId == "p" and wanted[2].syncId == "q2" and wanted[3].syncId == "q1")
assert(#H.wanted(quotes, H.newState(), {}, false) == 1)
plan = run({}, nil, quotes, { q1 = { pos0 = "/q/1", pos1 = "/q/2", text = "A popular line of text" } }, { q1 = true, q2 = true })
local quote
for _, added in ipairs(plan.add) do if added.vayana_id == "q1" then quote = added end end
assert(quote and quote.vayana_community and quote.drawer == "underscore" and quote.color == "gray")
assert(quote.note == "Goodreads: 120 highlights" and plan.state.unplaced.q2 and #plan.push == 0)
state = plan.state
quote.note = "edited"
plan = run({ quote }, state, nil)
assert(#plan.push == 0, "Goodreads quotes are never sent")
plan = run({}, state, nil)
assert(#plan.push == 0 and plan.state.dismissed.q1, "a removed quote is hidden, not deleted")
assert(#H.wanted(quotes, plan.state, {}, true) == 1, "a hidden quote is not placed again")
plan = run({ quote }, state, nil, nil, nil, { community = false })
assert(#plan.remove == 1 and not plan.state.records.q1 and not plan.state.dismissed.q1)
local gone = empty()
plan = run({ quote }, state, gone)
assert(#plan.remove == 1, "a quote deleted on Android is removed")

-- Outgoing queue.
local queue = {}
H.enqueue(queue, "repo", { { syncId = "a", updatedAt = 5 }, { syncId = "b", updatedAt = 3 } })
H.enqueue(queue, "repo", { { syncId = "a", updatedAt = 4 } })
H.enqueue(queue, "other", { { syncId = "c", updatedAt = 1 } })
assert(queue["repo|a"].record.updatedAt == 5 and H.queued(queue, "repo") == 2)
local pending = H.pending(queue, "repo")
assert(#pending == 2 and pending[1].record.syncId == "b")
H.enqueue(queue, "repo", { { syncId = "b", updatedAt = 7 } })
H.ack(queue, { { key = "repo|a", updatedAt = 5 }, { key = "repo|b", updatedAt = 3 } })
assert(not queue["repo|a"] and queue["repo|b"].record.updatedAt == 7, "a newer change survives an older ack")

-- Publication into the annotations and tombstones slices.
local annotations = { formatVersion = 1, annotations = {
    record("keep", { reviewQuestion = "Why?", chapterHref = "ch1.xhtml" }),
    record("newer", { updatedAt = 9000 }),
    record("dead", { isDeleted = true, updatedAt = 3000 }),
} }
local tombstones = { tombstones = { { syncId = "buried", entityType = "annotation", deletedAt = 8000 } } }
local entries = {
    { key = "r|keep", record = record("keep", { readerNote = "Kindle note", colorKey = "pink", updatedAt = 6000 }) },
    { key = "r|newer", record = record("newer", { readerNote = "stale", updatedAt = 7000 }) },
    { key = "r|dead", record = record("dead", { updatedAt = 7000 }) },
    { key = "r|buried", record = record("buried", { updatedAt = 7000 }) },
    { key = "r|fresh", record = record("fresh", { updatedAt = 7000 }) },
    { key = "r|keep2", record = { syncId = "kindle-gone", bookSyncId = "book", isDeleted = true, updatedAt = 7000 } },
    { key = "r|orphan", record = record("orphan", { bookSyncId = "removed-book" }) },
}
local result = H.publish(annotations, tombstones, entries, { book = true }, 7000,
    { annotations = "vayana/snapshot-slices/7500/annotations.zip", tombstones = "vayana/snapshot-slices/100/tombstones.zip" })
assert(result.timestamp == 7501 and #result.settled == #entries)
local by = {}
for _, r in ipairs(result.annotations.annotations) do by[r.syncId] = r end
assert(by.keep.readerNote == "Kindle note" and by.keep.colorKey == "pink" and by.keep.reviewQuestion == "Why?")
assert(by.keep.chapterHref == "ch1.xhtml" and by.keep.updatedAt == 6000)
assert(by.newer.readerNote == nil and by.newer.updatedAt == 9000, "a newer cloud edit wins")
assert(by.dead.isDeleted == true, "nothing deleted elsewhere is revived")
assert(not by.buried and by.fresh and not by["kindle-gone"] and not by.orphan)
local buried
for _, t in ipairs(result.tombstones.tombstones) do if t.syncId == "kindle-gone" then buried = t end end
assert(buried and buried.entityType == "annotation" and buried.deletedAt == 7000)

local deletion = H.publish({ annotations = { record("x", { updatedAt = 100 }) } }, nil,
    { { key = "k", record = { syncId = "x", bookSyncId = "book", isDeleted = true, updatedAt = 200 } } }, { book = true }, 300)
assert(deletion.annotations.annotations[1].isDeleted == true and deletion.annotations.annotations[1].updatedAt == 200)
assert(deletion.annotations.annotations[1].selectedText == "Remote words")
assert(deletion.tombstones.tombstones[1].deletedAt == 200)
local noop = H.publish({ annotations = { record("x", { updatedAt = 900 }) } }, nil,
    { { key = "k", record = record("x", { updatedAt = 800 }) } }, { book = true }, 1000)
assert(not noop.annotations and not noop.tombstones and #noop.settled == 1)

-- A tombstone reaches a linked highlight even when this Kindle lost its sync state,
-- unless the highlight was edited here after the deletion.
local orphan = item({ vayana_id = "t1" })
local graves = empty(); graves.tombstones.t1 = 4102444800000
plan = run({ orphan }, nil, graves)
assert(#plan.remove == 1 and plan.remove[1] == orphan and #plan.push == 0 and not plan.state.records.t1)
local revived = item({ vayana_id = "t2" })
graves = empty(); graves.tombstones.t2 = 1000
plan = run({ revived }, nil, graves)
assert(#plan.remove == 0 and #plan.push == 1 and plan.push[1].syncId == "t2")

-- Queued Kindle changes are laid over an older cloud copy: deletions are not undone by a pull.
local cloud_copy = empty()
cloud_copy.personal.d = record("d", { updatedAt = 2000 })
cloud_copy.personal.e = record("e", { updatedAt = 9000, selectedText = "newer in the cloud" })
H.overlay(cloud_copy, {
    { key = "r|d", record = { syncId = "d", bookSyncId = "book", isDeleted = true, updatedAt = 3000 } },
    { key = "r|e", record = record("e", { updatedAt = 4000, selectedText = "older here" }) },
    { key = "r|f", record = record("f", { bookSyncId = "other", updatedAt = 4000 }) },
}, "book")
assert(H.isDeleted(cloud_copy, cloud_copy.personal.d) and cloud_copy.personal.e.selectedText == "newer in the cloud")
assert(not cloud_copy.personal.f)
assert(#H.wanted(cloud_copy, H.newState(), {}, true) == 1, "a queued deletion was offered for placement")
plan = run({}, nil, cloud_copy, { d = { pos0 = "/a", pos1 = "/b" } }, { d = true })
for _, added in ipairs(plan.add) do assert(added.vayana_id ~= "d", "a queued deletion was drawn again") end

-- Added records carry their place key, so a refused add can be remembered as unplaced.
local fresh = empty(); fresh.personal.n = record("n")
plan = run({}, nil, fresh, { n = { pos0 = "/a", pos1 = "/b" } }, { n = true })
assert(#plan.add == 1 and plan.keys.n == H.placeKey(fresh.personal.n))

-- The last complete pull survives local scans and is dropped by a reset.
local kept_state = H.newState(); kept_state.source = "slices@1"
assert(run({}, kept_state, nil).state.source == "slices@1")
local wiped = H.newState(); wiped.source = "slices@1"
for i = 1, H.RESET_GUARD do wiped.records["w" .. i] = { fp = "x", updatedAt = 1 } end
plan = run({}, wiped, nil)
assert(plan.reset and plan.state.source == nil)

-- wanted reports when it had to leave records for a later pull.
local many = empty()
for i = 1, H.MAX_PLACE + 1 do many.personal[string.format("m%03d", i)] = record(string.format("m%03d", i)) end
local list, truncated = H.wanted(many, H.newState(), {}, true)
assert(#list == H.MAX_PLACE and truncated)
many.personal.m001 = nil
list, truncated = H.wanted(many, H.newState(), {}, true)
assert(#list == H.MAX_PLACE and not truncated)

assert(H.equal({ a = { 1, 2 }, b = "x" }, { b = "x", a = { 1, 2 } }))
assert(not H.equal({ a = { 1, 2 } }, { a = { 1 } }) and not H.equal(nil, {}) and not H.equal({ a = 1 }, { a = 1, b = 2 }))

-- Page bookmarks: KOReader items with no drawer, at a page; Android BOOKMARK records with no text.
do
    local function bookmark(fields)
        local b = { page = "/body/DocFragment[3]/body/p[2]/text().0", text = "in Chapter 2", chapter = "Chapter 2",
            datetime = "2026-12-01 09:00:00", cfi = "epubcfi(/6/6!/4/4/1:0)" }
        for k, v in pairs(fields or {}) do b[k] = v end
        return b
    end
    assert(H.isBookmark(bookmark()) and not H.isBookmark(item()) and not H.isBookmark({ drawer = "lighten", page = 3 }))
    -- A Kindle bookmark uploads as a BOOKMARK record at its page's CFI, with Android's bookmark colour and no text.
    local mark = bookmark()
    plan = run({ mark }, nil, empty())
    assert(#plan.push == 1, "the Kindle bookmark was not queued")
    local out = plan.push[1]
    assert(out.type == "BOOKMARK" and out.locator == "epubcfi(/6/6!/4/4/1:0)" and out.colorKey == "bookmark")
    assert(out.selectedText == "" and out.readerNote == nil and out.chapterTitle == "Chapter 2")
    assert(mark.vayana_id == out.syncId and plan.state.records[out.syncId].position == H.positionKey(mark))
    -- Unchanged: nothing more to send. KOReader's automatic "in chapter" label is not an edit.
    local state = plan.state
    mark.text = "in Chapter Two"
    plan = run({ mark }, state, nil)
    assert(#plan.push == 0, "a relabelled bookmark was sent again")
    -- A note added on the Kindle is sent.
    mark.note = "Come back here"
    plan = run({ mark }, state, nil)
    assert(#plan.push == 1 and plan.push[1].readerNote == "Come back here" and plan.push[1].type == "BOOKMARK")
    state = plan.state
    -- Removed on the Kindle: a deletion.
    plan = run({}, state, nil)
    assert(#plan.push == 1 and plan.push[1].isDeleted == true and plan.push[1].syncId == mark.vayana_id)

    -- An Android bookmark is added at the page its position was placed on.
    local cloud = empty()
    cloud.personal.phone = record("phone", { type = "BOOKMARK", colorKey = "bookmark", selectedText = "",
        locator = "epubcfi(/6/10!/4/2/1:0)", chapterTitle = "Chapter 5", readerNote = "Ask about this" })
    local wanted = H.wanted(cloud, H.newState(), {}, true)
    assert(#wanted == 1 and wanted[1].syncId == "phone", "an Android bookmark was not offered for placement")
    plan = run({}, nil, cloud, { phone = { page = "/body/DocFragment[5]/body/p[1]/text().0" } }, { phone = true })
    assert(#plan.add == 1)
    local added = plan.add[1]
    assert(H.isBookmark(added) and added.page == "/body/DocFragment[5]/body/p[1]/text().0" and added.vayana_id == "phone")
    assert(added.chapter == "Chapter 5" and added.text == "in Chapter 5" and added.note == "Ask about this")
    assert(#plan.push == 0, "a bookmark from Android was sent back")
    -- Once shown it is linked: a later scan sends nothing, and a note edited on Android updates it.
    state = plan.state
    plan = run({ added }, state, nil)
    assert(#plan.push == 0 and #plan.update == 0)
    cloud.personal.phone = record("phone", { type = "BOOKMARK", colorKey = "bookmark", selectedText = "",
        locator = "epubcfi(/6/10!/4/2/1:0)", readerNote = "Answered", updatedAt = 9000 })
    plan = run({ added }, state, cloud)
    assert(#plan.update == 1 and plan.update[1].changes.note == "Answered" and plan.update[1].changes.text == nil)
    -- Deleted on Android: removed here.
    cloud.tombstones.phone = 20000
    plan = run({ added }, state, cloud)
    assert(#plan.remove == 1 and plan.remove[1] == added)
    -- An unplaceable bookmark is remembered and not searched again until it changes.
    local lost = empty()
    lost.personal.far = record("far", { type = "BOOKMARK", selectedText = "", locator = "epubcfi(/6/99!/4/2/1:0)" })
    plan = run({}, nil, lost, {}, { far = true })
    assert(#plan.add == 0 and plan.state.unplaced.far)
    assert(#H.wanted(lost, plan.state, {}, true) == 0)
    -- PDF bookmarks are at a page number.
    local pdf_mark = bookmark({ page = 12, cfi = "epubcfi(/6/24)" })
    plan = run({ pdf_mark }, nil, empty())
    assert(plan.push[1].type == "BOOKMARK" and plan.push[1].locator == "epubcfi(/6/24)")
end

print("PASS: highlight merge, Goodreads quotes, outgoing queue and slice publication")

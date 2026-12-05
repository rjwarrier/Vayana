-- Highlight exchange between KOReader annotations and Vayana's synced annotations.
-- Pure data logic: no UI, network or document access. placement.lua finds text in the
-- open document; main.lua applies the plans this module makes.
--
-- Records follow Android's PortableAnnotation. Page bookmarks are BOOKMARK records with no
-- text, whose locator is the page's position. Personal highlights travel in the
-- "annotations" slice; Goodreads popular quotes travel in "communityQuotes.<hex>" shards
-- and are shown on the Kindle read-only. Deletions are annotation tombstones.
local H = { MAX_PLACE = 150, MAX_PUSH = 100, RESET_GUARD = 5,
    ANNOTATIONS_UNSUPPORTED = "Run a full sync with current Android Vayana before sending Kindle highlights" }

local DRAWERS = { lighten = true, underscore = true, strikeout = true, invert = true }
local TO_KINDLE = { yellow = "yellow", green = "green", blue = "blue", pink = "red", popular = "gray" }
local FROM_KINDLE = { red = "pink", orange = "yellow", yellow = "yellow", green = "green", olive = "green",
    cyan = "blue", blue = "blue", purple = "pink", gray = "yellow" }

function H.isCommunityLocator(locator)
    return type(locator) == "string" and (locator:sub(1, 6) == "quote:" or locator:sub(1, 16) == "goodreads-quote:")
end

-- Android shards quotes by Math.floorMod(bookSyncId.hashCode(), 16). Only the low four bits of
-- Java's 31*h+c recurrence matter, so the hash is folded modulo 16 over UTF-16 code units.
function H.shardKey(id)
    local h, i = 0, 1
    while i <= #id do
        local c, cp, n = id:byte(i), nil, 1
        local function cont(k) return (id:byte(i + k) or 0x80) % 64 end
        if c < 0x80 then cp = c
        elseif c < 0xE0 then cp, n = (c % 0x20) * 64 + cont(1), 2
        elseif c < 0xF0 then cp, n = ((c % 0x10) * 64 + cont(1)) * 64 + cont(2), 3
        else cp, n = (((c % 0x08) * 64 + cont(1)) * 64 + cont(2)) * 64 + cont(3), 4 end
        if cp > 0xFFFF then
            cp = cp - 0x10000
            h = (31 * h + 0xD800 + math.floor(cp / 1024)) % 16
            h = (31 * h + 0xDC00 + cp % 1024) % 16
        else
            h = (31 * h + cp) % 16
        end
        i = i + n
    end
    return "communityQuotes." .. string.format("%x", h)
end

-- Short stable digest for remembering which records could not be placed.
function H.digest(text)
    local h = 5381
    -- Small modulus: products stay exact in every Lua number model.
    for i = 1, #text do h = (h * 33 + text:byte(i)) % 16777213 end
    return string.format("%d:%06x", #text, h)
end

-- Letters and digits only, lowercase, with typographic quotes, dashes and spaces removed:
-- close to the Android reader's normalizeForMatching for comparing found text.
local PUNCTUATION = { "\226\128[\152-\159]", "\226\128[\178-\179]", "\226\128[\147-\149]", "\226\128\166",
    "\194\160", "\194\171", "\194\187", "\226\128\139", "\194\173" }
function H.matchKey(text)
    if type(text) ~= "string" then return "" end
    for _, pattern in ipairs(PUNCTUATION) do text = text:gsub(pattern, "") end
    return (text:lower():gsub("[^%w\128-\255]", ""))
end

function H.colorToKindle(key)
    return TO_KINDLE[type(key) == "string" and key:lower() or ""] or "yellow"
end

-- Keep the Android colour when the Kindle colour is still its equivalent (grayscale Kindles save "gray").
function H.colorFromKindle(color, previous)
    if previous and (H.colorToKindle(previous) == color or color == "gray" or color == nil) then return previous end
    return FROM_KINDLE[color or ""] or "yellow"
end

local function position(value)
    if type(value) == "table" then
        return string.format("%s:%s:%s", tostring(value.page), tostring(value.x), tostring(value.y))
    end
    return tostring(value)
end

local function note(value)
    if type(value) == "string" and value:match("%S") then return value end
end

-- KOReader page bookmarks: annotations without a drawer, at a page (an xpointer, or a PDF page number).
H.BOOKMARK_COLOR = "bookmark"
function H.isBookmark(item)
    return type(item) == "table" and not item.drawer and item.page ~= nil and item.pos0 == nil
end

-- A bookmark's text is KOReader's own "in <chapter>" label: only its note and page are the user's.
function H.fingerprint(item)
    if H.isBookmark(item) then
        return table.concat({ "bookmark", note(item.note) or "", position(item.page) }, "\31")
    end
    return table.concat({ item.drawer or "", item.color or "", note(item.note) or "", item.text or "",
        position(item.pos0), position(item.pos1) }, "\31")
end

function H.positionKey(item)
    if H.isBookmark(item) then return "page\31" .. position(item.page) end
    return position(item.pos0) .. "\31" .. position(item.pos1)
end

-- The fields of an item that a plan reads, so a planned change can be applied to a copy.
function H.snapshot(item)
    return { drawer = item.drawer, color = item.color, note = item.note, text = item.text,
        pos0 = item.pos0, pos1 = item.pos1, page = item.page }
end

-- KOReader stores "%Y-%m-%d %H:%M:%S" local times.
function H.parseDatetime(value)
    local y, mo, d, h, mi, s = tostring(value or ""):match("^(%d+)-(%d+)-(%d+) (%d+):(%d+):(%d+)$")
    if not y then return end
    local ok, seconds = pcall(os.time, { year = tonumber(y), month = tonumber(mo), day = tonumber(d),
        hour = tonumber(h), min = tonumber(mi), sec = tonumber(s) })
    return ok and seconds and seconds * 1000.0 or nil
end

local function valid(record)
    return type(record) == "table" and type(record.syncId) == "string" and #record.syncId > 0 and #record.syncId <= 200
        and type(record.bookSyncId) == "string" and type(record.locator) == "string"
        and type(record.updatedAt) == "number" and record.updatedAt > 0
end

local function newer(map, record)
    local old = map[record.syncId]
    if not old or record.updatedAt > old.updatedAt then map[record.syncId] = record end
end

-- The records of one book from decoded slice documents.
function H.collect(documents, tombstones, book_sync_id)
    local result = { personal = {}, community = {}, tombstones = {} }
    for _, document in ipairs(documents or {}) do
        for _, record in ipairs(type(document) == "table" and type(document.annotations) == "table"
            and document.annotations or {}) do
            if valid(record) and record.bookSyncId == book_sync_id then
                if H.isCommunityLocator(record.locator) then
                    if record.isDeleted ~= true and type(record.selectedText) == "string" and #record.selectedText >= 5 then
                        newer(result.community, record)
                    end
                elseif (record.type == "HIGHLIGHT" or record.type == "UNDERLINE"
                        or (record.type == "NOTE" and record.colorKey ~= "journal"))
                    and (record.isDeleted == true or (type(record.selectedText) == "string" and record.selectedText:match("%S"))) then
                    newer(result.personal, record)
                elseif record.type == "BOOKMARK" and #record.locator > 0 then
                    newer(result.personal, record)
                end
            end
        end
    end
    for _, tombstone in ipairs(type(tombstones) == "table" and type(tombstones.tombstones) == "table"
        and tombstones.tombstones or {}) do
        if type(tombstone) == "table" and tombstone.entityType == "annotation" and type(tombstone.syncId) == "string" then
            result.tombstones[tombstone.syncId] = math.max(result.tombstones[tombstone.syncId] or 0,
                tonumber(tombstone.deletedAt) or 0)
        end
    end
    return result
end

function H.isDeleted(remote, record)
    return record.isDeleted == true or (remote.tombstones[record.syncId] or -1) >= record.updatedAt
end

function H.count(record)
    return tonumber(tostring(record.readerNote or ""):match("^%s*(%d+)%s+highlights?")) or 0
end

-- Highlights and page bookmarks KOReader shows as annotations.
function H.index(items)
    local linked, unlinked = {}, {}
    for _, item in ipairs(items or {}) do
        if item.drawer or H.isBookmark(item) then
            local id = item.vayana_id
            if type(id) == "string" and not linked[id] then linked[id] = item
            else item.vayana_id = nil; item.vayana_community = nil; unlinked[#unlinked + 1] = item end
        end
    end
    return linked, unlinked
end

local function sortedKeys(map)
    local keys = {}
    for key in pairs(map) do keys[#keys + 1] = key end
    table.sort(keys)
    return keys
end

local function placeKey(record) return H.digest((record.locator or "") .. "\31" .. (record.selectedText or "")) end
H.placeKey = placeKey

-- Lay queued Kindle changes over a (possibly older) cloud copy, so a pull never brings back a
-- highlight deleted here, or an old version of one edited here, before the queue is sent.
function H.overlay(remote, entries, book)
    for _, entry in ipairs(entries or {}) do
        local record = entry.record
        if record and record.bookSyncId == book then
            local current = remote.personal[record.syncId]
            if not current or (tonumber(current.updatedAt) or 0) < record.updatedAt then
                remote.personal[record.syncId] = record
            end
        end
    end
    return remote
end

-- Plain-data equality, to skip rewriting the state file when a scan changed nothing.
function H.equal(a, b)
    if a == b then return true end
    if type(a) ~= "table" or type(b) ~= "table" then return false end
    for key, value in pairs(a) do if not H.equal(value, b[key]) then return false end end
    for key in pairs(b) do if a[key] == nil then return false end end
    return true
end

-- Remote records the document must locate: new ones, and personal ones moved on another device.
function H.wanted(remote, state, linked, community_enabled)
    local wanted = {}
    for _, id in ipairs(sortedKeys(remote.personal)) do
        local record, base = remote.personal[id], state.records[id]
        if not H.isDeleted(remote, record) and state.unplaced[id] ~= placeKey(record) then
            if (not linked[id] and not base) or (linked[id] and base and record.updatedAt > (base.updatedAt or 0)
                and record.locator ~= base.locator) then wanted[#wanted + 1] = record end
        end
    end
    if community_enabled then
        local quotes = {}
        for _, id in ipairs(sortedKeys(remote.community)) do
            local record = remote.community[id]
            if not linked[id] and not state.records[id] and not state.dismissed[id]
                and state.unplaced[id] ~= placeKey(record) then quotes[#quotes + 1] = record end
        end
        table.sort(quotes, function(a, b)
            local ca, cb = H.count(a), H.count(b)
            if ca ~= cb then return ca > cb end
            return a.syncId < b.syncId
        end)
        for _, record in ipairs(quotes) do wanted[#wanted + 1] = record end
    end
    local truncated = #wanted > H.MAX_PLACE
    while #wanted > H.MAX_PLACE do table.remove(wanted) end
    return wanted, truncated
end

local function itemTime(item)
    return H.parseDatetime(item.datetime_updated) or H.parseDatetime(item.datetime) or 0
end

local function drawerFor(record, current)
    if record.type == "UNDERLINE" then return "underscore" end
    if current and current ~= "underscore" and DRAWERS[current] then return current end
    return "lighten"
end

local function typeFor(item, previous)
    if H.isBookmark(item) then return "BOOKMARK" end
    if item.drawer == "underscore" then return "UNDERLINE" end
    if previous == "NOTE" then return "NOTE" end
    return "HIGHLIGHT"
end

function H.communityNote(record)
    local text = note(record.readerNote)
    return "Goodreads: " .. (text or "popular highlight")
end

-- The KOReader item (without document-derived fields) that shows a remote record.
function H.itemFor(record, placement, community, datetime)
    if record.type == "BOOKMARK" then
        local chapter = type(record.chapterTitle) == "string" and record.chapterTitle ~= "" and record.chapterTitle or nil
        return { page = placement.page, vayana_id = record.syncId, chapter = chapter,
            text = chapter and ("in " .. chapter) or nil, note = note(record.readerNote),
            datetime = datetime(record.createdAt or record.updatedAt) }
    end
    local item = { pos0 = placement.pos0, pos1 = placement.pos1, vayana_id = record.syncId,
        datetime = datetime(record.createdAt or record.updatedAt) }
    if community then
        item.drawer, item.color, item.vayana_community = "underscore", "gray", true
        item.text = placement.text or record.selectedText
        item.note = H.communityNote(record)
    else
        item.drawer, item.color = drawerFor(record), H.colorToKindle(record.colorKey)
        item.text, item.note = record.selectedText, note(record.readerNote)
    end
    return item
end

-- Field changes that bring a linked item to a remote record. note=false clears the note.
function H.changesFor(item, record, placement)
    if H.isBookmark(item) then
        local changes = { note = note(record.readerNote) or false }
        if placement and placement.page ~= nil then changes.page = placement.page end
        return changes
    end
    local changes = { text = record.selectedText, note = note(record.readerNote) or false,
        drawer = drawerFor(record, item.drawer) }
    if H.colorFromKindle(item.color, record.colorKey) ~= record.colorKey then changes.color = H.colorToKindle(record.colorKey) end
    if placement then changes.pos0, changes.pos1 = placement.pos0, placement.pos1 end
    return changes
end

function H.applyChanges(item, changes)
    for key, value in pairs(changes) do
        if key == "note" then item.note = value or nil else item[key] = value end
    end
    return item
end

-- A record for Android from a KOReader item. ctx: book, now, locate(item, id).
function H.recordFor(item, id, base, remote, ctx)
    local previous = remote or base or {}
    -- Keep the other device's locator while the range is unchanged here, so CFI dialects never churn it.
    local locator = base and base.locator and base.position == H.positionKey(item) and base.locator
        or ctx.locate(item, id)
    local stamp = math.max(ctx.now, (remote and remote.updatedAt or 0) + 1, (base and base.updatedAt or 0) + 1)
    if H.isBookmark(item) then
        return {
            syncId = id, bookSyncId = ctx.book, type = "BOOKMARK", colorKey = previous.colorKey or H.BOOKMARK_COLOR,
            locator = locator,
            chapterTitle = type(item.chapter) == "string" and item.chapter ~= "" and item.chapter or previous.chapterTitle,
            chapterHref = remote and type(remote.chapterHref) == "string" and remote.chapterHref or nil,
            selectedText = type(previous.selectedText) == "string" and previous.selectedText or "",
            readerNote = note(item.note),
            createdAt = (remote and remote.createdAt) or (base and base.createdAt) or H.parseDatetime(item.datetime) or ctx.now,
            updatedAt = stamp, isDeleted = false,
        }
    end
    return {
        syncId = id, bookSyncId = ctx.book, type = typeFor(item, previous.type),
        colorKey = H.colorFromKindle(item.color, previous.colorKey), locator = locator,
        chapterTitle = type(item.chapter) == "string" and item.chapter ~= "" and item.chapter or previous.chapterTitle,
        chapterHref = remote and type(remote.chapterHref) == "string" and remote.chapterHref or nil,
        selectedText = item.text or "", readerNote = note(item.note),
        createdAt = (remote and remote.createdAt) or (base and base.createdAt) or H.parseDatetime(item.datetime) or ctx.now,
        updatedAt = stamp, isDeleted = false,
    }
end

local function baseFor(item, record, community)
    return { fp = H.fingerprint(item), position = H.positionKey(item), updatedAt = record.updatedAt,
        createdAt = record.createdAt, locator = record.locator, type = record.type, colorKey = record.colorKey,
        community = community or nil }
end

function H.newState()
    return { records = {}, unplaced = {}, dismissed = {} }
end

--[[ Three-way merge of KOReader items, the last synced state and the cloud records of one book.
input: items, state, remote (nil: local changes only), placements { [id] = {pos0,pos1,text} },
attempted { [id] = true } (placement was tried), book, now, locate(item,id), newId(), datetime(ms),
community (Goodreads quotes enabled).
Returns { add = {items}, update = {{item, changes}}, remove = {items}, push = {records}, state, reset,
keys = { [id] = place key of each added record, to mark it unplaced when KOReader refuses it } }.
The new state is final once main.lua has applied the plan. ]]
function H.plan(input)
    local old, remote = input.state or H.newState(), input.remote
    local state = { records = {}, unplaced = {}, dismissed = {}, source = old.source }
    for id, key in pairs(old.unplaced or {}) do state.unplaced[id] = key end
    for id in pairs(old.dismissed or {}) do state.dismissed[id] = true end
    local plan = { add = {}, update = {}, remove = {}, push = {}, state = state, keys = {} }
    local linked, unlinked = H.index(input.items)
    local placements, attempted = input.placements or {}, input.attempted or {}
    local ctx = { book = input.book, now = input.now, locate = input.locate }
    local function push(record) plan.push[#plan.push + 1] = record end
    local function deletion(id, base, record)
        push({ syncId = id, bookSyncId = input.book, isDeleted = true,
            updatedAt = math.max(input.now, (base and base.updatedAt or 0) + 1, (record and record.updatedAt or 0) + 1) })
    end

    -- A wiped sidecar must not delete everything in the cloud: re-add from the cloud instead.
    local missing, kept = 0, 0
    for id, base in pairs(old.records or {}) do
        if not base.community then if linked[id] then kept = kept + 1 else missing = missing + 1 end end
    end
    local reset = kept == 0 and missing >= H.RESET_GUARD
    plan.reset = reset or nil
    if reset then state.source = nil end

    local ids = {}
    for id in pairs(old.records or {}) do ids[id] = true end
    for id, item in pairs(linked) do if not item.vayana_community then ids[id] = true end end
    if remote then for id in pairs(remote.personal) do ids[id] = true end end
    for _, id in ipairs(sortedKeys(ids)) do
        local item, base, record = linked[id], (old.records or {})[id], remote and remote.personal[id]
        local grave = remote and remote.tombstones[id]
        if (base and base.community) or (item and item.vayana_community) then
            -- Goodreads quotes are handled below.
        elseif (record and H.isDeleted(remote, record))
            or (not record and grave and grave >= (base and (base.updatedAt or 0) or (item and itemTime(item)) or math.huge)) then
            if item then plan.remove[#plan.remove + 1] = item end
            state.unplaced[id] = nil
        elseif item and base and not record and H.fingerprint(item) == base.fp then
            -- Unchanged since it was queued or last seen; the queue delivers it.
            state.records[id] = base
        elseif item and record then
            local local_changed = not base or H.fingerprint(item) ~= base.fp
            local remote_changed = not base or record.updatedAt > (base.updatedAt or 0)
            local placement = placements[id]
            if base and remote_changed and record.locator ~= base.locator and not placement and attempted[id] then
                state.unplaced[id] = placeKey(record)
            end
            if local_changed and (not remote_changed or itemTime(item) > record.updatedAt) then
                local outgoing = H.recordFor(item, id, base, record, ctx)
                push(outgoing)
                state.records[id] = baseFor(item, outgoing)
            elseif remote_changed then
                local changes = H.changesFor(item, record, placement)
                plan.update[#plan.update + 1] = { item = item, changes = changes }
                local after = H.applyChanges(H.snapshot(item), changes)
                state.records[id] = baseFor(after, record)
            else
                state.records[id] = base
            end
        elseif item then
            -- Not in the cloud (yet): new on the Kindle, or not visible in this snapshot.
            local outgoing = H.recordFor(item, id, base, nil, ctx)
            push(outgoing)
            state.records[id] = baseFor(item, outgoing)
        elseif base then
            -- Removed on the Kindle. After a wiped sidecar, forget it instead: the next pull places the cloud copy again.
            if not reset then deletion(id, base, record) end
        elseif record and placements[id] then
            local created = H.itemFor(record, placements[id], false, input.datetime)
            plan.add[#plan.add + 1] = created
            plan.keys[id] = placeKey(record)
            state.records[id] = baseFor(created, record)
            state.unplaced[id] = nil
        elseif record and attempted[id] then
            state.unplaced[id] = placeKey(record)
        end
    end

    -- Kindle highlights not yet linked: the same range from the cloud links, anything else is new.
    local by_locator = {}
    if remote then
        for id, record in pairs(remote.personal) do
            if not linked[id] and not (old.records or {})[id] and not H.isDeleted(remote, record) then by_locator[record.locator] = record end
        end
    end
    for _, item in ipairs(unlinked) do
        local locator = input.locate(item, nil)
        local record = locator and by_locator[locator]
        if record then
            by_locator[locator] = nil
            item.vayana_id = record.syncId
            local changes = H.changesFor(item, record, nil)
            changes.pos0, changes.pos1, changes.page = nil, nil, nil
            plan.update[#plan.update + 1] = { item = item, changes = changes }
            for i = #plan.add, 1, -1 do if plan.add[i].vayana_id == record.syncId then table.remove(plan.add, i) end end
            local after = H.applyChanges(H.snapshot(item), changes)
            state.records[record.syncId] = baseFor(after, record)
        else
            local id = input.newId()
            item.vayana_id = id
            local outgoing = H.recordFor(item, id, nil, nil, ctx)
            push(outgoing)
            state.records[id] = baseFor(item, outgoing)
        end
    end

    -- Goodreads quotes: shown read-only; removing one on the Kindle only hides it here.
    local quotes = remote and remote.community
    for id, item in pairs(linked) do
        if item.vayana_community then
            if not input.community or (quotes and not quotes[id]) then
                plan.remove[#plan.remove + 1] = item
            else
                state.records[id] = (old.records or {})[id] or { community = true }
            end
        end
    end
    for id, base in pairs(old.records or {}) do
        if base.community and not linked[id] and input.community then state.dismissed[id] = true end
    end
    if quotes and input.community then
        local placed = {}
        for _, id in ipairs(sortedKeys(quotes)) do
            local record = quotes[id]
            if not linked[id] and not state.dismissed[id] and placements[id] then
                placed[#placed + 1] = record
            elseif not linked[id] and attempted[id] and not placements[id] then
                state.unplaced[id] = placeKey(record)
            end
        end
        for _, record in ipairs(placed) do
            local created = H.itemFor(record, placements[record.syncId], true, input.datetime)
            plan.add[#plan.add + 1] = created
            plan.keys[record.syncId] = placeKey(record)
            state.records[record.syncId] = { community = true, fp = H.fingerprint(created) }
            state.unplaced[record.syncId] = nil
        end
        for id in pairs(state.dismissed) do if not quotes[id] then state.dismissed[id] = nil end end
    end
    if remote then
        for id in pairs(state.unplaced) do
            if not remote.personal[id] and not (quotes and quotes[id]) then state.unplaced[id] = nil end
        end
    end
    return plan
end

-- Durable outgoing queue, keyed by repository and annotation.
function H.enqueue(queue, repository, records)
    for _, record in ipairs(records) do
        local key = repository .. "|" .. record.syncId
        local old = queue[key]
        if not old or record.updatedAt >= old.record.updatedAt then queue[key] = { repository = repository, record = record } end
    end
end

function H.pending(queue, repository)
    local entries = {}
    for key, entry in pairs(queue) do
        if entry.repository == repository then entries[#entries + 1] = { key = key, record = entry.record } end
    end
    table.sort(entries, function(a, b)
        if a.record.updatedAt ~= b.record.updatedAt then return a.record.updatedAt < b.record.updatedAt end
        return a.key < b.key
    end)
    while #entries > H.MAX_PUSH do table.remove(entries) end
    return entries
end

function H.ack(queue, settled)
    for _, done in ipairs(settled or {}) do
        local current = queue[done.key]
        if current and current.record.updatedAt <= done.updatedAt then queue[done.key] = nil end
    end
end

function H.queued(queue, repository)
    local count = 0
    for _, entry in pairs(queue) do if entry.repository == repository then count = count + 1 end end
    return count
end

local function stampOf(path)
    return tonumber(tostring(path or ""):match("^vayana/snapshot%-slices/(%d+)/")) or 0
end

local MANAGED = { "syncId", "bookSyncId", "type", "colorKey", "locator", "chapterTitle", "selectedText",
    "readerNote", "createdAt", "updatedAt", "isDeleted" }

--[[ Merge queued records into the annotations and tombstones slice documents.
Later edits win by updatedAt; a deletion also writes a tombstone; nothing deleted elsewhere is revived.
Returns { annotations = doc|nil, tombstones = doc|nil, settled = {{key, updatedAt}}, timestamp }. ]]
function H.publish(annotations, tombstones, entries, books, now, paths)
    annotations = type(annotations) == "table" and annotations or {}
    tombstones = type(tombstones) == "table" and tombstones or {}
    if type(annotations.annotations) ~= "table" then annotations.annotations = {} end
    if type(tombstones.tombstones) ~= "table" then tombstones.tombstones = {} end
    local list, graves = annotations.annotations, tombstones.tombstones
    local at, grave_at = {}, {}
    for i, record in ipairs(list) do if type(record) == "table" and record.syncId then at[record.syncId] = i end end
    for i, grave in ipairs(graves) do
        if type(grave) == "table" and grave.entityType == "annotation" and grave.syncId then grave_at[grave.syncId] = i end
    end
    local changed_records, changed_graves, settled = false, false, {}
    for _, entry in ipairs(entries) do
        local record = entry.record
        if books[record.bookSyncId] then
            local index = at[record.syncId]
            local existing = index and list[index]
            local existing_stamp = existing and tonumber(existing.updatedAt) or 0
            local grave = grave_at[record.syncId] and graves[grave_at[record.syncId]]
            if record.isDeleted then
                if existing and existing.isDeleted ~= true and existing_stamp < record.updatedAt then
                    local copy = {}
                    for key, value in pairs(existing) do copy[key] = value end
                    copy.isDeleted, copy.updatedAt = true, record.updatedAt
                    list[index], changed_records = copy, true
                end
                if (not existing or existing_stamp < record.updatedAt)
                    and (not grave or (tonumber(grave.deletedAt) or 0) < record.updatedAt) then
                    local fresh = { syncId = record.syncId, entityType = "annotation", deletedAt = record.updatedAt }
                    if grave then graves[grave_at[record.syncId]] = fresh
                    else graves[#graves + 1] = fresh; grave_at[record.syncId] = #graves end
                    changed_graves = true
                end
            elseif not (grave and (tonumber(grave.deletedAt) or 0) >= record.updatedAt)
                and not (existing and (existing.isDeleted == true or existing_stamp >= record.updatedAt)) then
                local merged = {}
                for key, value in pairs(existing or {}) do merged[key] = value end
                for _, key in ipairs(MANAGED) do merged[key] = record[key] end
                if type(record.chapterHref) == "string" then merged.chapterHref = record.chapterHref end
                if index then list[index] = merged else list[#list + 1] = merged; at[record.syncId] = #list end
                changed_records = true
            end
        end
        settled[#settled + 1] = { key = entry.key, updatedAt = record.updatedAt }
    end
    local timestamp = math.max(now, stampOf(paths and paths.annotations) + 1, stampOf(paths and paths.tombstones) + 1)
    return { annotations = changed_records and annotations or nil, tombstones = changed_graves and tombstones or nil,
        settled = settled, timestamp = timestamp }
end

return H

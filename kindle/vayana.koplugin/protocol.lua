-- Pure data validation shared by the UI, transport, and tests.
local P = { MAX_JSON = 16 * 1024 * 1024, MAX_BOOK = 60 * 1024 * 1024 }

local function check(condition, message)
    if not condition then error(message, 0) end
end

-- Use a device-local label; never inherit the exporting Android device's identity.
function P.deviceName(value)
    if value == nil then return "Kindle (KOReader)" end
    check(type(value) == "string", "Enter a device name")
    value = value:gsub("%s+", " "):match("^%s*(.-)%s*$")
    check(#value > 0 and #value <= 120 and not value:find("%c"),
        "Use a device name between 1 and 120 UTF-8 bytes, without control characters")
    return value
end

function P.repository(owner, repository, branch)
    check(type(owner) == "string" and #owner >= 1 and #owner <= 100
        and owner:match("^[A-Za-z0-9_-]+$"), "Invalid GitHub owner")
    check(type(repository) == "string" and #repository >= 1 and #repository <= 100
        and repository:match("^[A-Za-z0-9_.-]+$")
        and repository ~= "." and repository ~= "..", "Invalid GitHub repository")
    check(type(branch) == "string" and #branch >= 1 and #branch <= 255
        and branch:match("^[A-Za-z0-9_./-]+$") and not branch:find("..", 1, true)
        and not branch:find("//", 1, true), "Invalid GitHub branch")
end

function P.setup(document, passphrase)
    check(type(document) == "table" and document.format == "vayana.github-sync-settings"
        and document.formatVersion == 1, "Choose a Vayana sync-settings export (version 1)")
    local s = document.settings
    check(type(s) == "table", "The setup export has no settings")
    local c = {
        owner = s["sync.github_owner"], repository = s["sync.github_repository"],
        branch = s["sync.github_branch"] or "main", token = s["sync.github_token"],
        passphrase = passphrase,
    }
    P.repository(c.owner, c.repository, c.branch)
    check(type(c.token) == "string" and #c.token > 0 and #c.token <= 1024
        and not c.token:find("[%c%s]"), "The setup export has no valid GitHub token")
    check(type(passphrase) == "string" and #passphrase > 0, "Enter the sync passphrase")
    return c
end

function P.encode(value)
    return (value:gsub("([^A-Za-z0-9_.~-])", function(c)
        return string.format("%%%02X", string.byte(c))
    end))
end

function P.snapshotPath(path)
    check(type(path) == "string" and #path <= 240
        and path:match("^vayana/snapshot%-slices/[A-Za-z0-9_./-]+$")
        and not path:find("//", 1, true), "Invalid snapshot slice path")
    for part in path:gmatch("[^/]+") do
        check(part ~= "." and part ~= "..", "Invalid snapshot slice path")
    end
    check(path:sub(-4) == ".zip" or path:sub(-5) == ".json", "Unsupported snapshot slice type")
    return path
end

function P.manifest(document)
    check(type(document) == "table" and document.formatVersion == 1,
        "Unsupported Vayana snapshot format")
    local version = document.sliceVersion or 0
    check(type(version) == "number" and version >= 0 and version <= 2
        and version % 1 == 0, "Update the Kindle companion for this sync format")
    if type(document.slices) == "table" and document.slices.books then
        return P.snapshotPath(document.slices.books)
    end
    check(type(document.books) == "table", "The snapshot has no book list")
end

function P.asset(reference)
    check(type(reference) == "table", "This book has no uploaded file")
    check(type(reference.id) == "string" and #reference.id >= 16 and #reference.id <= 128
        and reference.id:match("^[A-Za-z0-9_-]+$"), "Invalid book asset ID")
    check(type(reference.sha256) == "string" and #reference.sha256 == 64
        and reference.sha256:match("^[a-f0-9]+$"), "Invalid book checksum")
    check(type(reference.sizeBytes) == "number" and reference.sizeBytes > 0
        and reference.sizeBytes <= P.MAX_BOOK and reference.sizeBytes % 1 == 0,
        "Book exceeds the 60 MiB download limit")
    local id = reference.id:gsub("_", "-")
    local path = "vayana/assets/" .. id:sub(1, 2):lower() .. "/" .. id:sub(3, 4):lower()
        .. "/" .. reference.id .. ".bin"
    local aad = "vayana.asset.v1:" .. reference.id .. ":" .. reference.sha256
        .. ":" .. string.format("%.0f", reference.sizeBytes)
    return path, aad
end

function P.library(document)
    check(type(document) == "table" and type(document.books) == "table", "Invalid Vayana book list")
    local books, seen = {}, {}
    check(#document.books <= 50000, "Library exceeds the companion's book limit")
    for _, book in ipairs(document.books) do
        if type(book) == "table" and book.isDeleted ~= true
                and (book.format == "EPUB" or book.format == "PDF")
                and type(book.fileAsset) == "table" then
            check(type(book.syncId) == "string" and #book.syncId > 0 and #book.syncId <= 200,
                "Invalid book identity")
            check(type(book.fileHash) == "string" and #book.fileHash > 0 and #book.fileHash <= 160,
                "Invalid book file identity")
            check(not seen[book.syncId], "Duplicate book identity in the library")
            check(type(book.title) == "string" and #book.title <= 8192, "Invalid book title")
            P.asset(book.fileAsset)
            seen[book.syncId] = true
            books[#books + 1] = book
        end
    end
    table.sort(books, function(a, b)
        local at, bt = a.title:lower(), b.title:lower()
        return at == bt and a.syncId < b.syncId or at < bt
    end)
    return books
end

function P.progressStamp(book)
    return math.max(tonumber(book.lastReadAt) or 0,
        book.readingDisposition == "READING" and (tonumber(book.dispositionUpdatedAt) or 0) or 0)
end

local progress_fields = { "lastLocator", "readingPercent", "lastReadAt", "startedReadingAt",
    "finishedReadingAt", "totalReadingSeconds", "updatedAt" }

function P.overlay(document, progress)
    if type(progress) ~= "table" or type(progress.books) ~= "table" then return document end
    local by_hash = {}
    for _, book in ipairs(document.books or {}) do
        if type(book) == "table" and type(book.fileHash) == "string" then by_hash[book.fileHash] = book end
    end
    for _, patch in ipairs(progress.books) do
        local book = type(patch) == "table" and by_hash[patch.fileHash]
        if book and book.isDeleted ~= true then
            local updated_at = tonumber(book.updatedAt) or 0
            -- These fields have independent clocks; a position-only overlay would
            -- otherwise replace a phone's newer status with the older books slice.
            local next_stamp=tonumber(patch.readNextUpdatedAt) or tonumber(patch.readNextAddedAt) or 0
            local old_next=tonumber(book.readNextUpdatedAt) or tonumber(book.readNextAddedAt) or 0
            if next_stamp>old_next and (patch.readNextAddedAt==nil or (tonumber(patch.readNextAddedAt) or 0)>0) then
                book.readNextAddedAt,book.readNextUpdatedAt=patch.readNextAddedAt,next_stamp
                book.readNextPinned=patch.readNextPinned==true
                updated_at=math.max(updated_at,next_stamp)
            end
            local disposition_stamp=tonumber(patch.dispositionUpdatedAt) or 0
            local valid_disposition={ACTIVE=true,READING=true,PAUSED=true,DNF=true,NOT_READING=true}
            local valid_percent=type(patch.readingPercent)=="number" and patch.readingPercent>=0 and patch.readingPercent<=1
            if disposition_stamp>(tonumber(book.dispositionUpdatedAt) or 0) and valid_disposition[patch.readingDisposition] then
                book.readingDisposition,book.dispositionReason=patch.readingDisposition,patch.dispositionReason
                book.dispositionUpdatedAt=disposition_stamp
                updated_at=math.max(updated_at,disposition_stamp)
                if ((patch.readingDisposition=="READING" and not patch.finishedReadingAt) or patch.finishedReadingAt)
                    and disposition_stamp>=(tonumber(book.lastReadAt) or 0) and valid_percent then
                    book.startedReadingAt,book.finishedReadingAt=patch.startedReadingAt,patch.finishedReadingAt
                    book.lastLocator,book.readingPercent=patch.lastLocator,patch.readingPercent
                    book.lastReadAt=math.max(tonumber(patch.lastReadAt) or 0,disposition_stamp)
                end
            end
            local rating_stamp=tonumber(patch.ratingUpdatedAt) or 0
            if rating_stamp>(tonumber(book.ratingUpdatedAt) or 0) and type(patch.rating)=="number"
                and patch.rating>=0 and patch.rating<=5 then
                book.rating,book.ratingUpdatedAt=patch.rating,rating_stamp
            end
            if type(patch.lastReadAt)=="number" and patch.lastReadAt>P.progressStamp(book)
                and type(patch.lastLocator)=="string" and #patch.lastLocator>0 and #patch.lastLocator<=16384 and valid_percent then
                for _,field in ipairs(progress_fields)do book[field]=patch[field]end
                updated_at=math.max(updated_at,patch.lastReadAt,tonumber(patch.updatedAt) or 0)
            end
            book.updatedAt=updated_at
        end
    end
    return document
end

-- Ratings set on this Kindle, written into the progress slice where Android reads them with their time.
-- Each is {syncId, fileHash, rating, at}; one already newer in the slice is left alone. Returns the
-- document (nil when nothing changed) and the ratings it carries.
function P.ratingDocument(previous, ratings, timestamp)
    check(type(timestamp) == "number" and timestamp > 0, "Invalid rating time")
    local entries, by_hash = {}, {}
    for _, entry in ipairs(previous and previous.books or {}) do
        if type(entry) == "table" then
            local copy = {}
            for key, value in pairs(entry) do copy[key] = value end
            entries[#entries + 1] = copy
            if type(copy.fileHash) == "string" and not by_hash[copy.fileHash] then by_hash[copy.fileHash] = copy end
        end
    end
    local sent, changed = {}, false
    for _, rating in ipairs(ratings) do
        local value, at = tonumber(rating.rating), tonumber(rating.at)
        if type(rating.fileHash) == "string" and #rating.fileHash > 0 and type(rating.syncId) == "string"
            and value and value >= 0 and value <= 5 and at and at > 0 then
            local entry = by_hash[rating.fileHash]
            if not entry then
                entry = { syncId = rating.syncId, fileHash = rating.fileHash }
                entries[#entries + 1] = entry
                by_hash[rating.fileHash] = entry
            end
            if (tonumber(entry.ratingUpdatedAt) or 0) < at then
                entry.rating, entry.ratingUpdatedAt = value, at
                changed = true
            end
            -- Sent, or already beaten by a newer rating in the cloud: either way it leaves the queue.
            sent[#sent + 1] = rating
        end
    end
    local result = {}
    for key, value in pairs(previous or {}) do result[key] = value end
    result.exportedAt, result.books = timestamp, entries
    return changed and result or nil, sent
end

-- Read next changes made on this Kindle, written into the progress slice with their time. Android
-- applies a newer change (readNextUpdatedAt); a removal has no readNextAddedAt. Each entry is
-- {syncId, fileHash, queued, at, pinned}. Returns the document (nil when nothing changed) and the
-- entries that left the queue: sent, or already beaten by a newer change in the cloud.
function P.readNextDocument(previous, changes, timestamp)
    check(type(timestamp) == "number" and timestamp > 0, "Invalid Read next time")
    local entries, by_hash = {}, {}
    for _, entry in ipairs(previous and previous.books or {}) do
        if type(entry) == "table" then
            local copy = {}
            for key, value in pairs(entry) do copy[key] = value end
            entries[#entries + 1] = copy
            if type(copy.fileHash) == "string" and not by_hash[copy.fileHash] then by_hash[copy.fileHash] = copy end
        end
    end
    local sent, changed = {}, false
    for _, change in ipairs(changes) do
        local at = tonumber(change.at)
        if type(change.fileHash) == "string" and #change.fileHash > 0 and type(change.syncId) == "string"
            and at and at > 0 then
            local entry = by_hash[change.fileHash]
            if not entry then
                entry = { syncId = change.syncId, fileHash = change.fileHash }
                entries[#entries + 1] = entry
                by_hash[change.fileHash] = entry
            end
            local current = tonumber(entry.readNextUpdatedAt) or tonumber(entry.readNextAddedAt) or 0
            if current < at then
                if change.queued then
                    -- Keep the original place in the queue when it is already queued.
                    local added = tonumber(entry.readNextAddedAt) or 0
                    entry.readNextAddedAt = added > 0 and added or at
                else
                    entry.readNextAddedAt = nil
                end
                entry.readNextUpdatedAt, entry.readNextPinned = at, change.queued and change.pinned == true or false
                changed = true
            end
            sent[#sent + 1] = change
        end
    end
    local result = {}
    for key, value in pairs(previous or {}) do result[key] = value end
    result.exportedAt, result.books = timestamp, entries
    return changed and result or nil, sent
end

-- finished_at: when KOReader's book status became Finished on this Kindle. Android keeps the earliest
-- finish it has seen, so a finish already in the cloud (an earlier read) is kept as it is.
function P.progressDocument(previous, book, locator, fraction, timestamp, finished_at)
    check(type(locator) == "string" and #locator > 0 and #locator <= 16384, "Invalid reading position")
    check(type(fraction) == "number" and fraction >= 0 and fraction <= 1, "Invalid reading percentage")
    check(type(timestamp) == "number" and timestamp > P.progressStamp(book), "Reading timestamp is not newer")
    local entries, updated = {}, nil
    for _, entry in ipairs(previous and previous.books or {}) do
        if type(entry) == "table" then
            if entry.fileHash == book.fileHash then
                if not updated then
                    updated = {}
                    for key, value in pairs(entry) do updated[key] = value end
                    entries[#entries + 1] = updated
                end
            else
                entries[#entries + 1] = entry
            end
        end
    end
    if not updated then updated = {}; entries[#entries + 1] = updated end
    -- Preserve independent fields such as read-next and disposition state from the fresh book.
    for _, field in ipairs({ "syncId", "fileHash", "startedReadingAt", "finishedReadingAt", "totalReadingSeconds",
        "readNextAddedAt", "readNextUpdatedAt", "readNextPinned", "readingDisposition", "dispositionReason",
        "dispositionUpdatedAt" }) do updated[field] = book[field] end
    updated.lastLocator, updated.readingPercent = locator, fraction
    if type(finished_at) == "number" and finished_at > 0 and not updated.finishedReadingAt then
        updated.finishedReadingAt = math.min(finished_at, timestamp)
        updated.startedReadingAt = updated.startedReadingAt or updated.finishedReadingAt
    end
    updated.lastReadAt, updated.updatedAt = timestamp, math.max(timestamp, tonumber(book.updatedAt) or 0)
    local result = {}
    for key, value in pairs(previous or {}) do result[key] = value end
    result.exportedAt, result.books = timestamp, entries
    return result
end

return P

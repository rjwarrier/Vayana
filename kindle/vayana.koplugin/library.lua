-- Presentation state: only books, local availability, and reading progress.
local L = {}
function L.percent(book)
    local n = tonumber(book.readingPercent) or 0
    if n ~= n then n = 0 end
    return math.floor(math.max(0, math.min(1, n)) * 100 + .5)
end
-- Finished: a finish date from any device, or read to the end.
function L.finished(book)
    return (tonumber(book.finishedReadingAt) or 0) > 0 or L.percent(book) >= 100
end

-- Series numbers can be fractions ("1.5" for a novella between 1 and 2).
function L.seriesNumber(book)
    local n = tonumber(type(book.seriesNumber) == "string" and book.seriesNumber:match("^%s*(.-)%s*$") or book.seriesNumber)
    if n and n == n then return n end
end

local function seriesKey(book)
    local name = type(book.series) == "string" and book.series:match("^%s*(.-)%s*$"):lower() or ""
    return name ~= "" and name or nil
end

-- The book after this one in its series: the lowest number above it. Nil without a numbered series.
function L.nextInSeries(books, book)
    local key, number = seriesKey(book), L.seriesNumber(book)
    if not key or not number then return nil end
    local best, best_number
    for _, other in ipairs(books) do
        local n = L.seriesNumber(other)
        if other ~= book and other.isDeleted ~= true and seriesKey(other) == key and n and n > number
            and (not best_number or n < best_number) then
            best, best_number = other, n
        end
    end
    return best
end

-- Downloaded books that are finished: candidates for freeing storage.
function L.finishedDownloads(books, downloaded, path_for)
    local result = {}
    for _, book in ipairs(books) do
        if L.finished(book) and downloaded[path_for(book)] then result[#result + 1] = book end
    end
    return result
end

-- A book's tags from Android's comma-separated tagsCsv, trimmed, in their own case.
function L.tags(book)
    local tags, seen = {}, {}
    local csv = type(book) == "table" and type(book.tagsCsv) == "string" and book.tagsCsv or ""
    for tag in csv:gmatch("[^,]+") do
        tag = tag:match("^%s*(.-)%s*$")
        if tag ~= "" and not seen[tag:lower()] then seen[tag:lower()] = true; tags[#tags + 1] = tag end
    end
    return tags
end

-- Every tag in the library with how many books carry it: most used first, then A-Z.
-- Tags that differ only in case count as one, shown as first seen.
function L.tagCounts(books)
    local counts, names, list = {}, {}, {}
    for _, book in ipairs(books or {}) do
        if type(book) == "table" and book.isDeleted ~= true then
            for _, tag in ipairs(L.tags(book)) do
                local key = tag:lower()
                if not counts[key] then counts[key] = 0; names[key] = tag; list[#list + 1] = key end
                counts[key] = counts[key] + 1
            end
        end
    end
    table.sort(list, function(a, b)
        if counts[a] ~= counts[b] then return counts[a] > counts[b] end
        return a < b
    end)
    local result = {}
    for i, key in ipairs(list) do result[i] = { tag = names[key], count = counts[key] } end
    return result
end

local function hasTag(book, wanted)
    for _, tag in ipairs(L.tags(book)) do if tag:lower() == wanted then return true end end
    return false
end

-- "added" is the order the Android library opens in; "recent" is by last read, unread books by when they were added.
L.SORTS = { "added", "recent", "title", "rating", "series" }
L.SORT_LABELS = { added = "Recently added", recent = "Recently read", title = "Title A-Z", rating = "Top rated", series = "By series" }
function L.nextSort(sort)
    for i, name in ipairs(L.SORTS) do if name == sort then return L.SORTS[i % #L.SORTS + 1] end end
    return L.SORTS[1]
end

function L.select(books, state, downloaded, bindings, path_for)
    local result, query = {}, (state.query or ""):lower()
    local tag = type(state.tag) == "string" and state.tag:lower() or ""
    for _, source in ipairs(books) do
        local book = source
        local binding = bindings[path_for(source)]
        if binding and type(binding.local_read_at) == "number" and binding.local_read_at > (tonumber(source.lastReadAt) or 0) then
            book = {}; for k,v in pairs(source) do book[k]=v end
            book.lastReadAt = binding.local_read_at
            book.readingPercent = binding.local_fraction or source.readingPercent
        end
        local local_file = downloaded[path_for(book)] == true
        local percent = L.percent(book)
        local matches = query == "" or (book.title or ""):lower():find(query, 1, true)
            or (book.author or ""):lower():find(query, 1, true)
        if matches and tag ~= "" then matches = hasTag(book, tag) end
        local filter = state.filter or "all"
        if matches and (filter == "all" or (filter == "downloaded" and local_file)
                or (filter == "reading" and (tonumber(book.lastReadAt) or 0) > 0 and percent < 100)
                or (filter == "readnext" and (tonumber(book.readNextAddedAt) or 0) > 0 and not L.finished(book))
                or (filter == "finished" and L.finished(book))) then
            result[#result+1] = book
        end
    end
    -- Sort keys computed once per book, not on every comparison.
    local stamp, added, title, rating, series, number = {}, {}, {}, {}, {}, {}
    for _, book in ipairs(result) do
        stamp[book] = tonumber(book.lastReadAt) or 0
        added[book] = tonumber(book.createdAt) or 0
        title[book] = (book.title or ""):lower()
        rating[book] = tonumber(book.goodreadsRating) or tonumber(book.rating) or 0
        series[book] = seriesKey(book)
        number[book] = L.seriesNumber(book) or math.huge
    end
    local sort = state.sort
    -- Read next follows the queue order: pinned first, then as added.
    local queue = state.filter == "readnext"
    table.sort(result, function(a,b)
        if queue then
            local pa, pb = a.readNextPinned == true, b.readNextPinned == true
            if pa ~= pb then return pa end
            local qa, qb = tonumber(a.readNextAddedAt) or 0, tonumber(b.readNextAddedAt) or 0
            if qa ~= qb then return qa < qb end
        end
        if sort == "recent" and stamp[a] ~= stamp[b] then return stamp[a] > stamp[b] end
        if (sort == "added" or sort == "recent") and added[a] ~= added[b] then return added[a] > added[b] end
        if sort == "rating" and rating[a] ~= rating[b] then return rating[a] > rating[b] end
        if sort == "series" then
            -- Books in a series first, grouped by series and in reading order; the rest by title.
            local sa, sb = series[a], series[b]
            if (sa == nil) ~= (sb == nil) then return sa ~= nil end
            if sa and sa ~= sb then return sa < sb end
            if sa and number[a] ~= number[b] then return number[a] < number[b] end
        end
        if title[a] ~= title[b] then return title[a] < title[b] end
        return a.syncId < b.syncId
    end)
    return result
end
function L.continueBook(books)
    local current,latest
    for _,book in ipairs(books) do
        local stamp=tonumber(book.lastReadAt) or 0
        if stamp>0 and L.percent(book)<100 and (not latest or stamp>latest) then current,latest=book,stamp end
    end
    return current
end
function L.page(books, requested, page_size)
    local pages=math.max(1,math.ceil(#books/page_size))
    local page=math.max(1,math.min(pages,math.floor(tonumber(requested) or 1)))
    local items={}
    for i=(page-1)*page_size+1,math.min(page*page_size,#books) do items[#items+1]=books[i] end
    return items,page,pages
end
-- Companion downloads are named <sha256>.epub/.pdf. Anything else in the folder is left alone.
function L.orphans(names, books)
    local wanted = {}
    for _, book in ipairs(books) do
        if type(book.fileAsset) == "table" and type(book.fileAsset.sha256) == "string" then
            wanted[book.fileAsset.sha256 .. (book.format == "PDF" and ".pdf" or ".epub")] = true
        end
    end
    local result = {}
    for _, name in ipairs(names) do
        local hash = name:match("^(%x+)%.epub$") or name:match("^(%x+)%.pdf$")
        if hash and #hash == 64 and hash == hash:lower() and not wanted[name] then result[#result+1] = name end
    end
    table.sort(result)
    return result
end
-- Local file sizes, including sidecars and partial downloads; never follow symbolic links.
-- Missing folders are normal before the first download. An unreadable folder is not zero usage.
function L.storageBytes(fs, roots)
    local total, seen = 0, {}
    local function visit(path)
        if seen[path] then return end
        seen[path] = true
        local attr, reason, code = fs.symlinkattributes(path)
        if not attr then
            if code == 2 then return end -- ENOENT: absent, or removed by a background download.
            error(reason or "Could not read storage")
        end
        if attr.mode == "file" then
            total = total + attr.size
        elseif attr.mode == "directory" then
            for name in fs.dir(path) do
                if name ~= "." and name ~= ".." then visit(path .. "/" .. name) end
            end
        end
    end
    local ok = pcall(function()for _,path in ipairs(roots)do visit(path)end end)
    return ok and total or nil
end

function L.storageText(bytes)
    if type(bytes) ~= "number" then return "Storage unavailable" end
    if bytes >= 1073741824 then return string.format("%.1f GB on Kindle", bytes / 1073741824) end
    if bytes >= 1048576 then return string.format("%.1f MB on Kindle", bytes / 1048576) end
    if bytes >= 1024 then return string.format("%.1f KB on Kindle", bytes / 1024) end
    return string.format("%d B on Kindle", bytes)
end

function L.progress(done, total)
    local function mib(bytes) return string.format("%.1f", bytes / 1048576) end
    if type(done) ~= "number" or type(total) ~= "number" or total <= 0 then return "" end
    local percent = math.floor(math.max(0, math.min(1, done / total)) * 100)
    return percent .. "%  (" .. mib(math.min(done, total)) .. " of " .. mib(total) .. " MB)"
end
return L

-- Presentation state: only books, local availability, and reading progress.
local L = {}
function L.percent(book)
    local n = tonumber(book.readingPercent) or 0
    if n ~= n then n = 0 end
    return math.floor(math.max(0, math.min(1, n)) * 100 + .5)
end
function L.select(books, state, downloaded, bindings, path_for)
    local result, query = {}, (state.query or ""):lower()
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
        local filter = state.filter or "all"
        if matches and (filter == "all" or (filter == "downloaded" and local_file)
                or (filter == "reading" and (tonumber(book.lastReadAt) or 0) > 0 and percent < 100)) then
            result[#result+1] = book
        end
    end
    -- Sort keys computed once per book, not on every comparison.
    local stamp, title = {}, {}
    for _, book in ipairs(result) do
        stamp[book] = tonumber(book.lastReadAt) or 0
        title[book] = (book.title or ""):lower()
    end
    local recent = state.sort == "recent"
    table.sort(result, function(a,b)
        if recent and stamp[a] ~= stamp[b] then return stamp[a] > stamp[b] end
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

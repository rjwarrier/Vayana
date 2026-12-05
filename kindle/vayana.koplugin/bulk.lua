-- Download all covers or all books, on request. Pure selection, sizing and storage logic; main.lua
-- runs the downloads one at a time in a background subprocess and shows the progress.
local B = { MAX_FAILURES = 3, MARGIN = 50 * 1024 * 1024, PROGRESS = "bulk-progress.json" }

-- Most recently read first, then by title: the books you are likeliest to open come down first.
local function ordered(list)
    local stamp, title = {}, {}
    for _, book in ipairs(list) do
        stamp[book] = tonumber(book.lastReadAt) or 0
        title[book] = (book.title or ""):lower()
    end
    table.sort(list, function(a, b)
        if stamp[a] ~= stamp[b] then return stamp[a] > stamp[b] end
        if title[a] ~= title[b] then return title[a] < title[b] end
        return tostring(a.syncId) < tostring(b.syncId)
    end)
    return list
end

-- Books with an uploaded cover that is not cached yet. cached(book) -> true when it is.
function B.covers(library, reference, cached)
    local wanted, seen = {}, {}
    for _, book in ipairs(library or {}) do
        local asset = reference(book)
        if asset and not seen[asset.sha256] and not cached(book) then
            seen[asset.sha256] = true
            wanted[#wanted + 1] = book
        end
    end
    return ordered(wanted)
end

-- Readable books (EPUB or PDF with an uploaded file) not on this Kindle yet.
function B.books(library, path_for, downloaded)
    local wanted = {}
    for _, book in ipairs(library or {}) do
        local asset = type(book.fileAsset) == "table" and book.fileAsset
        if asset and (book.format == "EPUB" or book.format == "PDF") and type(asset.sha256) == "string"
            and tonumber(asset.sizeBytes) and not downloaded(path_for(book)) then
            wanted[#wanted + 1] = book
        end
    end
    return ordered(wanted)
end

function B.bytes(books)
    local total = 0
    for _, book in ipairs(books) do total = total + (tonumber(book.fileAsset and book.fileAsset.sizeBytes) or 0) end
    return total
end

-- Free bytes on the filesystem from `df -k <path>` output (the last line's fourth column), or nil.
function B.freeBytes(output)
    if type(output) ~= "string" then return end
    local last
    for line in output:gmatch("[^\n]+") do if line:match("%d") then last = line end end
    if not last then return end
    local fields = {}
    for field in last:gmatch("%S+") do fields[#fields + 1] = field end
    -- A long device name wraps df's line: the numbers then start at the first field.
    local available = #fields >= 6 and fields[4] or (#fields == 5 and fields[3]) or nil
    available = tonumber(available)
    return available and available * 1024 or nil
end

-- A download needs room for the encrypted copy and the decrypted book at once, plus a margin.
function B.fits(size, free)
    if not free then return true end
    return free >= 2 * (tonumber(size) or 0) + B.MARGIN
end

function B.size(bytes)
    bytes = tonumber(bytes) or 0
    if bytes >= 1024 * 1024 * 1024 then return string.format("%.1f GB", bytes / 1024 / 1024 / 1024) end
    if bytes >= 1024 * 1024 then return string.format("%.0f MB", bytes / 1024 / 1024) end
    return string.format("%.0f KB", math.max(1, bytes / 1024))
end

function B.label(kind)
    return kind == "covers" and "covers" or "books"
end

-- Progress line for menus: "12 of 80 books" (and failures), from the progress file's fields.
function B.progressText(progress, kind)
    if type(progress) ~= "table" then return "starting" end
    local text = (tonumber(progress.done) or 0) .. " of " .. (tonumber(progress.total) or 0) .. " " .. B.label(kind)
    if (tonumber(progress.failed) or 0) > 0 then text = text .. ", " .. progress.failed .. " failed" end
    return text
end

-- Final message for a finished or stopped run.
function B.summary(result, kind)
    if type(result) ~= "table" then return "Downloading all " .. B.label(kind) .. " stopped. It continues the next time you start it." end
    local done, failed, total = tonumber(result.done) or 0, tonumber(result.failed) or 0, tonumber(result.total) or 0
    local lines = {}
    if total == 0 then
        lines[1] = "All " .. B.label(kind) .. " are already on this Kindle."
    else
        lines[1] = "Downloaded " .. done .. " of " .. total .. " " .. B.label(kind) .. "."
    end
    if failed > 0 then lines[#lines + 1] = failed .. " could not be downloaded; they are tried again next time." end
    if result.stopped == "storage" then
        lines[#lines + 1] = "Stopped: the Kindle is nearly full. Remove downloads or other files, then start again."
    elseif result.stopped == "failures" then
        lines[#lines + 1] = "Stopped after repeated failures. Check Wi-Fi, then start again; finished downloads are kept."
    end
    return table.concat(lines, "\n")
end

return B

-- Highlights and notes across the Vayana books on this Kindle, for the Highlights page.
-- Pure: main.lua reads each book's KOReader annotations and hands them in.
--
-- Page bookmarks and Goodreads popular quotes are left out: the page is for the reader's own
-- passages. Books are listed with the most recently highlighted first; a book's passages keep
-- KOReader's order, which is their order in the book.
local HL = {}

local function bookmark(item)
    return not item.drawer and item.page ~= nil and item.pos0 == nil
end

local function community(item)
    if item.vayana_community then return true end
    return item.drawer == "underscore" and type(item.note) == "string" and item.note:match("^Goodreads: ") ~= nil
end

-- One line of plain text, cut to at most max characters (UTF-8 safe), with an ellipsis.
function HL.snippet(text, max)
    if type(text) ~= "string" then return "" end
    text = text:gsub("%s+", " "):match("^%s*(.-)%s*$")
    max = tonumber(max) or 140
    if #text <= max then return text end
    local cut = max
    -- Do not end inside a multi-byte character.
    while cut > 0 and text:byte(cut + 1) and text:byte(cut + 1) >= 0x80 and text:byte(cut + 1) < 0xC0 do cut = cut - 1 end
    return text:sub(1, cut):gsub("%s+%S*$", "") .. "…"
end

-- The reader's own highlights of one book, in KOReader's order.
function HL.items(annotations)
    local result = {}
    for _, item in ipairs(type(annotations) == "table" and annotations or {}) do
        if type(item) == "table" and not bookmark(item) and not community(item)
            and type(item.text) == "string" and item.text:match("%S") then
            result[#result + 1] = { text = item.text, note = type(item.note) == "string" and item.note:match("%S") and item.note or nil,
                chapter = type(item.chapter) == "string" and item.chapter ~= "" and item.chapter or nil,
                pos0 = item.pos0, page = item.page, datetime = type(item.datetime) == "string" and item.datetime or "" }
        end
    end
    return result
end

-- entries: { { title, author, path, book, annotations } }. Returns the books that have highlights,
-- each with items, count, notes and latest (its newest datetime), most recent first, and the total.
function HL.groups(entries)
    local groups, total = {}, 0
    for _, entry in ipairs(type(entries) == "table" and entries or {}) do
        local items = HL.items(entry.annotations)
        if #items > 0 then
            local latest, notes = "", 0
            for _, item in ipairs(items) do
                if item.datetime > latest then latest = item.datetime end
                if item.note then notes = notes + 1 end
            end
            groups[#groups + 1] = { title = entry.title or "Untitled", author = entry.author, path = entry.path,
                book = entry.book, items = items, count = #items, notes = notes, latest = latest }
            total = total + #items
        end
    end
    table.sort(groups, function(a, b)
        if a.latest ~= b.latest then return a.latest > b.latest end
        return a.title:lower() < b.title:lower()
    end)
    return groups, total
end

function HL.countText(count, notes)
    local text = count .. (count == 1 and " highlight" or " highlights")
    if (notes or 0) > 0 then text = text .. " · " .. notes .. (notes == 1 and " note" or " notes") end
    return text
end

return HL

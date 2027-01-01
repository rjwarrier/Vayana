-- Turns a dictionary result into the short, plain meaning shown on Vayana's word card. KOReader's own
-- window still shows the entry as published. GCIDE (KOReader's usual English dictionary) mixes the
-- meanings with pronunciation keys, word origins and old quotations, so its markup is read specially.
local W = {}
W.MAX_TEXT = 6000

local KINDS = {
    ["n."] = "noun", ["a."] = "adjective", ["adj."] = "adjective", ["adv."] = "adverb", ["v."] = "verb",
    ["v. t."] = "verb", ["v. i."] = "verb", ["v. t. & i."] = "verb", ["v. i. & t."] = "verb", ["prep."] = "preposition",
    ["conj."] = "conjunction", ["pron."] = "pronoun", ["interj."] = "interjection", ["n. pl."] = "plural noun",
    ["prop. n."] = "name", ["p. p."] = "past participle", ["p. a."] = "adjective", ["imp."] = "past tense",
}

local function basicEntities(text)
    return (text:gsub("&(%a+);", { lt = "<", gt = ">", quot = '"', apos = "'", nbsp = " ", amp = "&" }))
end

local function plain(text, decode)
    text = (decode or basicEntities)((text:gsub("<[^>]*>", "")))
    return (text:gsub("%s+", " "):gsub("^ ", ""):gsub(" $", ""))
end

-- Long entries stop at a line or word end, never inside a UTF-8 character.
local function shorten(text)
    if #text <= W.MAX_TEXT then return text end
    local cut = text:sub(1, W.MAX_TEXT)
    cut = cut:match("^(.*)\n") or cut:match("^(.*) ") or cut:gsub("[\192-\255]?[\128-\191]*$", "")
    return cut .. "\n\n… Tap Full entry for the rest."
end

local HEAD = '<b style="color: #00b">(.-)</b>'
local KIND = '<i style="color: #a00">(.-)</i>'
local QUOTATION = '^%s*<i style="color: #33f">'

-- Word origins, inflections and cross references stand in brackets; notes such as [Obs.] are kept.
local function dropOrigins(text)
    return (text:gsub("%b[]", function(part)
        if part:find("#8B4513", 1, true) or part:find("#a00", 1, true) or part:find("bword://", 1, true) then return "" end
    end))
end

local function gcide(word, html, decode)
    local blocks, block = {}, nil
    for paragraph in html:gsub("%s+", " "):gmatch("<p>(.-)</p>") do
        local heading = paragraph:match("^%s*" .. HEAD)
        if heading then
            local kind = paragraph:match(KIND)
            kind = kind and plain(kind, decode)
            block = { word = plain(heading, decode), kind = kind and (KINDS[kind] or kind), lines = {} }
            blocks[#blocks + 1] = block
            -- The heading's own line: what is left after the word, its pronunciation, kind and origin.
            paragraph = dropOrigins((paragraph:gsub(HEAD, "", 1))):gsub("<i>%s*%(.-%)%s*</i>", "", 1):gsub(KIND, "", 1)
            paragraph = paragraph:gsub("^[%s,;.]+", "")
        end
        -- Quotations, phrases and synonym lists stay in the full entry.
        if block and not paragraph:find(QUOTATION) and (heading or paragraph:find("^%s*<b>%s*%(?%w%w?[%.%)]")) then
            local line = plain(dropOrigins(paragraph):gsub("<small>.-</small>", ""), decode)
            line = line:gsub("%[Obs%.%]", "(obsolete)"):gsub("%[Archaic%]", "(archaic)"):gsub("%[R%.%]", "(rare)"):gsub("%[Obs%. & R%.%]", "(obsolete, rare)")
                :gsub("%[Colloq%.%]", "(informal)")
            -- A plural given before the first meaning, and a quotation run on after one.
            line = line:gsub("^pl%. [^%.]-%. ", ""):gsub("([%.%)]) “[^”]*”$", "%1")
            if line:find("%w") then block.lines[#block.lines + 1] = line end
        end
    end
    if not blocks[1] then return end
    -- An entry can run on into the words after it ("happy" also holds "haptic"): keep the one asked for.
    local wanted = {}
    for _, candidate in ipairs(blocks) do
        if candidate.word:lower() == word:lower() and candidate.lines[1] then wanted[#wanted + 1] = candidate end
    end
    if not wanted[1] then
        for _, candidate in ipairs(blocks) do if candidate.lines[1] then wanted[1] = candidate; break end end
    end
    if not wanted[1] then return end
    if #wanted == 1 then return table.concat(wanted[1].lines, "\n\n"), wanted[1].kind end
    -- Everyday meanings before a proper name spelt the same ("set" before the god Set).
    local ordered = {}
    for _, part in ipairs(wanted) do if part.kind ~= "name" then ordered[#ordered + 1] = part end end
    for _, part in ipairs(wanted) do if part.kind == "name" then ordered[#ordered + 1] = part end end
    local parts = {}
    for _, part in ipairs(ordered) do
        parts[#parts + 1] = (part.kind and part.kind:upper() .. "\n" or "") .. table.concat(part.lines, "\n\n")
    end
    return table.concat(parts, "\n\n")
end

local function html(text, decode)
    text = text:gsub("%s+", " "):gsub("<[sS][tT][yY][lL][eE].-</[sS][tT][yY][lL][eE]>", "")
    text = text:gsub("<[lL][iI]%f[^%w][^>]*>", "\n• ")
    text = text:gsub("</?(%a+%d?)[^>]*>", function(tag)
        tag = tag:lower()
        if tag == "p" or tag == "br" or tag == "div" or tag == "dt" or tag == "dd" or tag == "tr" or tag:find("^h%d$") then return "\n" end
        return ""
    end)
    text = (decode or basicEntities)(text)
    return (text:gsub("[ \t]+", " "):gsub(" ?\n ?", "\n"):gsub("\n\n\n+", "\n\n"):gsub("\n+•", "\n•"):gsub("^%s+", ""):gsub("%s+$", ""))
end

-- result: one entry of KOReader's lookup results. decode: KOReader's util.htmlEntitiesToUtf8.
function W.page(result, decode)
    local word = tostring(result.word or "")
    if result.no_result then return { word = word, dict = "", text = "No meaning found in your dictionaries.", missing = true } end
    local source = tostring(result.definition or "")
    local text, kind
    if result.is_html then
        if source:find('<b style="color: #00b">', 1, true) then text, kind = gcide(word, source, decode) end
        text = text or html(source, decode)
    else
        text = source:gsub("^%s+", ""):gsub("%s+$", "")
    end
    if text == "" then text = "No short meaning here. Tap Full entry to see everything." end
    return { word = word, dict = tostring(result.dict or ""), kind = kind, text = shorten(text) }
end

return W

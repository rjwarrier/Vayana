-- Compare source-document EPUB CFIs, not renderer-specific page numbers.
local C = { PROBE = 8 }

function C.steps(cfi)
    if type(cfi) ~= "string" or #cfi > 16384 or not cfi:match("^epubcfi%(.+%)$") then
        return nil, "This position is not an EPUB CFI"
    end
    local body, cleaned, in_assertion, escaped = cfi:sub(9, -2), {}, false, false
    for i = 1, #body do
        local ch = body:sub(i, i)
        if escaped then
            escaped = false
        elseif ch == "^" then
            escaped = true
        elseif ch == "[" then
            if in_assertion then return nil, "Invalid CFI assertion" end
            in_assertion = true
        elseif ch == "]" then
            if not in_assertion then return nil, "Invalid CFI assertion" end
            in_assertion = false
        elseif not in_assertion then
            cleaned[#cleaned + 1] = ch
        end
    end
    if in_assertion or escaped then return nil, "Incomplete CFI" end
    body = table.concat(cleaned)
    local common, start = body:match("^([^,]+),([^,]+),[^,]+$")
    if common then body = common .. start end
    body = body:gsub(";s=[ab]", "")
    local steps, pos = {}, 1
    while pos <= #body do
        local ch = body:sub(pos, pos)
        if ch == "!" then
            steps[#steps + 1] = -1
            pos = pos + 1
        elseif ch == "/" or ch == ":" then
            local value = body:match("^(%d+)", pos + 1)
            if not value or #value > 10 then return nil, "Invalid CFI step" end
            steps[#steps + 1] = tonumber(value)
            pos = pos + 1 + #value
        else
            return nil, "Unsupported CFI component"
        end
    end
    if #steps < 3 then return nil, "Incomplete CFI" end
    return steps
end

function C.compare(a, b)
    for i = 1, math.min(#a, #b) do
        if a[i] ~= b[i] then return a[i] < b[i] and -1 or 1 end
    end
    if #a == #b then return 0 end
    return #a < #b and -1 or 1
end

-- Locate the page containing the incoming source location with O(log pages) native calls.
-- The page before the first greater page-start CFI contains the target location.
function C.pageFor(target_cfi, page_count, page_cfi)
    local target, reason = C.steps(target_cfi)
    if not target then return nil, reason end
    if type(page_count) ~= "number" or page_count < 1 or page_count > 1000000 then
        return nil, "The book has not finished rendering"
    end
    local low, high, result, compared = 1, math.floor(page_count), 1, false
    -- A page with no exportable CFI (an image-only page, say) stands in with the next one that
    -- has one: that start is at or after its own, so the search keeps its order.
    local function steps_at(page)
        for candidate = page, math.min(page + C.PROBE - 1, high) do
            local ok, cfi = pcall(page_cfi, candidate)
            local steps = ok and C.steps(cfi)
            if steps then return steps end
        end
    end
    while low <= high do
        local page = math.floor((low + high) / 2)
        local current = steps_at(page)
        if current then compared = true end
        if current and C.compare(current, target) <= 0 then
            result, low = page, page + 1
        else
            -- Greater, or nothing exportable from here on: the target is in the earlier half.
            high = page - 1
        end
    end
    if not compared then return nil, "KOReader cannot export this page's CFI" end
    return result
end

-- Foliate uses its documented fake package-CFI spine index for PDF pages.
function C.pdfLocator(page)
    if type(page) ~= "number" or page < 1 or page > 1000000 or page % 1 ~= 0 then return nil end
    return "epubcfi(/6/" .. string.format("%.0f", page * 2) .. ")"
end

function C.pdfPage(locator, page_count)
    if type(locator) ~= "string" or #locator > 16384 then return nil, "Invalid PDF position" end
    local legacy = locator:match("^pdf:page:(%d+)$")
    local step, tail = locator:match("^epubcfi%(/6/(%d+)(.*)%)$")
    local page
    if legacy then
        page = tonumber(legacy)
    elseif step and (#tail == 0 or tail:sub(1, 1) == "!" or tail:sub(1, 1) == "[") then
        step = tonumber(step)
        if step and step % 2 == 0 then page = step / 2 end
    end
    if not page or page < 1 or page > page_count then return nil, "PDF position is outside this book" end
    return page
end

return C

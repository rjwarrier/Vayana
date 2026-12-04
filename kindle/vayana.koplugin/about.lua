-- About content for the companion. Pure: callers gather the live status, and aboutview.lua lays it out.
local A = {
    SOURCE = "https://github.com/rjwarrier/Vayana",
    GUIDE = "https://github.com/rjwarrier/Vayana/blob/main/kindle/README.md",
    SUPPORT = "https://www.buymeacoffee.com/ranjithj",
}

-- info: version, koreader, cfi (bool), checked (bool), connection ("connected"|"locked"|"none"),
-- device, interval (minutes), auto (bool), prefetch (bool)
function A.model(info)
    local connection = ({ connected = "Connected", locked = "Saved, locked for this session",
        none = "Not set up" })[info.connection] or "Not set up"
    return {
        title = "Vayana",
        subtitle = "for Kindle  ·  v" .. tostring(info.version),
        credits = { "From the Labs of RJ  ·  Vibe Coded", "Made in India" },
        description = "Read the books in your Vayana library on Kindle. Reading position and reading time stay in step with the Android app through your private GitHub sync.",
        rows = {
            { "KOReader", info.koreader or "unknown" },
            { "EPUB position sync", info.cfi and "Supported" or "Needs a CFI-capable KOReader nightly" },
            { "Companion check", info.checked and "Passed" or "Not run for this version" },
            { "Connection", connection },
            { "Device name", tostring(info.device) },
            { "Automatic sync", info.auto and ("On, every " .. tostring(info.interval) .. " min") or "Off" },
            { "Background downloads", info.prefetch and "On" or "Off" },
        },
        license = "Free software under the GNU GPL v3 or later",
    }
end

-- Plain-text version, used when KOReader cannot build the laid-out panel.
function A.text(info)
    local model = A.model(info)
    local lines = { model.title .. " for Kindle", "v" .. tostring(info.version) }
    for _, credit in ipairs(model.credits) do lines[#lines + 1] = credit end
    lines[#lines + 1] = ""
    lines[#lines + 1] = model.description
    lines[#lines + 1] = ""
    for _, row in ipairs(model.rows) do lines[#lines + 1] = row[1] .. ": " .. row[2] end
    lines[#lines + 1] = ""
    lines[#lines + 1] = model.license .. "."
    return table.concat(lines, "\n")
end

return A

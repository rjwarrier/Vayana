-- About text and links for the companion. Pure: callers gather the live status.
local A = {
    SOURCE = "https://github.com/rjwarrier/Vayana",
    GUIDE = "https://github.com/rjwarrier/Vayana/blob/main/kindle/README.md",
    SUPPORT = "https://www.buymeacoffee.com/ranjithj",
}

local function line(label, value) return label .. ": " .. tostring(value) end

-- info: version, koreader, cfi (bool), checked (bool), connection ("connected"|"locked"|"none"),
-- device, interval (minutes), auto (bool), prefetch (bool)
function A.text(info)
    local connection = ({ connected = "Connected", locked = "Saved, locked for this session",
        none = "Not set up" })[info.connection] or "Not set up"
    return table.concat({
        "Vayana for Kindle",
        "v" .. tostring(info.version) .. "  ·  KOReader companion",
        "From the Labs of RJ | Vibe Coded",
        "Made in India",
        "",
        "Reads the books in your Vayana library on Kindle and keeps your reading position and reading time in step with the Android app, through your private GitHub sync repository.",
        "",
        line("KOReader", info.koreader or "unknown"),
        line("EPUB position sync", info.cfi and "Supported" or "Needs a CFI-capable KOReader nightly"),
        line("Companion check", info.checked and "Passed" or "Not run for this version"),
        line("Connection", connection),
        line("Device name", info.device),
        line("Automatic sync", info.auto and ("On, every " .. tostring(info.interval) .. " min") or "Off"),
        line("Download books I'm reading", info.prefetch and "On" or "Off"),
        "",
        "Free software under the GNU GPL v3 or later.",
    }, "\n")
end

return A

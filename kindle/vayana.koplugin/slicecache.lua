-- Decoded snapshot slices on Kindle storage. Slice paths are write-once, so a cached slice
-- stays valid while the manifest references it; keep() drops the rest after each snapshot.
local lfs = require("libs/libkoreader-lfs")
local S = {}

function S.new(directory, encode)
    local cache = {}
    local function file(key) return directory .. "/" .. encode(key) .. ".json" end
    function cache.read(key)
        local handle = io.open(file(key), "rb")
        if not handle then return end
        local text = handle:read("*a")
        handle:close()
        return text
    end
    function cache.write(key, text)
        if lfs.attributes(directory, "mode") ~= "directory" and not lfs.mkdir(directory) then return false end
        local target = file(key)
        local temporary = target .. ".tmp"
        local handle = io.open(temporary, "wb")
        if not handle then return false end
        local written = handle:write(text)
        local closed = handle:close()
        if not written or not closed or not os.rename(temporary, target) then os.remove(temporary); return false end
        return true
    end
    function cache.keep(keys)
        if lfs.attributes(directory, "mode") ~= "directory" then return end
        local wanted = {}
        for key in pairs(keys) do wanted[encode(key) .. ".json"] = true end
        for name in lfs.dir(directory) do
            if name ~= "." and name ~= ".." and not wanted[name] then os.remove(directory .. "/" .. name) end
        end
    end
    return cache
end

return S

-- Download all covers / books: which items, in what order, sizes and free space.
local function book(id, fields)
    local value = { syncId = id, title = id, format = "EPUB", lastReadAt = 0,
        fileAsset = { sha256 = id .. "-sha", sizeBytes = 1000 } }
    for key, field in pairs(fields or {}) do value[key] = field end
    return value
end
local library = {
    book("old", { lastReadAt = 1 }),
    book("recent", { lastReadAt = 9 }),
    book("Alpha"), book("beta"),
    book("pdf", { format = "PDF", lastReadAt = 5 }),
    book("mobi", { format = "MOBI" }),
    book("nofile", { fileAsset = false }),
    book("here", { lastReadAt = 20 }),
}
local wanted = Bulk.books(library, function(b) return "/books/" .. b.fileAsset.sha256 end,
    function(path) return path == "/books/here-sha" end)
local order = {}
for _, b in ipairs(wanted) do order[#order + 1] = b.syncId end
assert(table.concat(order, ",") == "recent,pdf,old,Alpha,beta", table.concat(order, ","))
assert(Bulk.bytes(wanted) == 5000)

-- Covers: one per cover file, only those not cached.
local covers = Bulk.covers({
    { syncId = "a", coverAsset = "c1", lastReadAt = 1 }, { syncId = "b", coverAsset = "c1" },
    { syncId = "c", coverAsset = "c2", lastReadAt = 3 }, { syncId = "d" }, { syncId = "e", coverAsset = "c3" },
}, function(b) return b.coverAsset and { sha256 = b.coverAsset } end, function(b) return b.syncId == "e" end)
assert(#covers == 2 and covers[1].syncId == "c" and covers[2].syncId == "a")

-- Free space from df -k, including a wrapped device line.
assert(Bulk.freeBytes("Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/loop/0 3022080 1052160 1969920 35% /mnt/us\n")
    == 1969920 * 1024)
assert(Bulk.freeBytes("Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/a/very/long/device/name\n"
    .. "  3022080 1052160 1969920 35% /mnt/us\n") == 1969920 * 1024)
assert(Bulk.freeBytes("") == nil and Bulk.freeBytes(nil) == nil)
assert(Bulk.fits(10 * 1024 * 1024, 80 * 1024 * 1024))
assert(not Bulk.fits(20 * 1024 * 1024, 80 * 1024 * 1024))
assert(Bulk.fits(10 ^ 12, nil), "an unknown free space blocked downloads")

assert(Bulk.size(1536) == "2 KB" and Bulk.size(5 * 1024 * 1024) == "5 MB" and Bulk.size(3 * 1024 ^ 3) == "3.0 GB")
assert(Bulk.progressText({ done = 3, total = 10 }, "books") == "3 of 10 books")
assert(Bulk.progressText({ done = 3, total = 10, failed = 1 }, "covers") == "3 of 10 covers, 1 failed")
assert(Bulk.summary({ done = 0, failed = 0, total = 0 }, "covers"):find("already", 1, true))
assert(Bulk.summary({ done = 4, failed = 1, total = 5 }, "books"):find("Downloaded 4 of 5 books", 1, true))
assert(Bulk.summary({ done = 1, total = 5, stopped = "storage" }, "books"):find("nearly full", 1, true))
assert(Bulk.summary({ done = 0, failed = 3, total = 5, stopped = "failures" }, "books"):find("repeated failures", 1, true))
print("PASS: download all covers and books selection, order and storage")

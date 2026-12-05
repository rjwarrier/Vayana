-- Reading one book's highlights and publishing Kindle highlight changes through the GitHub client.
local json = require("json")
local old_encode = json.encode
local encoded = {}
json.encode = function(value) encoded[#encoded + 1] = value; return "fixture-json" end

local function client(documents)
    local c = GitHub.new({ owner = "reader", repository = "library", branch = "main", token = "fixture" }, Protocol, function(s) return s end)
    c.reads = {}
    function c:document(path) self.reads[#self.reads + 1] = path; return assert(documents[path], "unexpected read " .. path) end
    function c:commitDocuments(_, sent, message) self.sent, self.message = sent, message end
    return c
end

local shard = Highlights.shardKey("book")
local documents = {
    ["vayana/snapshot-slices/100/annotations.zip"] = { annotations = {
        { syncId = "a", bookSyncId = "book", type = "HIGHLIGHT", colorKey = "yellow", locator = "epubcfi(/6/2)",
            selectedText = "Phone highlight", createdAt = 1, updatedAt = 2 },
    } },
    ["vayana/snapshot-slices/100/community-quotes-x.zip"] = { annotations = {
        { syncId = "q", bookSyncId = "book", type = "UNDERLINE", colorKey = "popular", locator = "goodreads-quote:1",
            selectedText = "A popular sentence", readerNote = "5 highlights", createdAt = 1, updatedAt = 2 },
    } },
    ["vayana/snapshot-slices/100/tombstones.zip"] = { tombstones = { { syncId = "z", entityType = "annotation", deletedAt = 9 } } },
}
local function state()
    local slices = { books = "vayana/snapshot-slices/100/books.zip", annotations = "vayana/snapshot-slices/100/annotations.zip",
        tombstones = "vayana/snapshot-slices/100/tombstones.zip", readingSessions = "keep" }
    slices[shard] = "vayana/snapshot-slices/100/community-quotes-x.zip"
    return { commit = "parent", manifest = { formatVersion = 1, sliceVersion = 2, exportedAt = 100, slices = slices },
        books = { books = {} }, library = { { syncId = "book" } } }
end

local c = client(documents)
local remote = c:bookAnnotations(state(), "book", Highlights)
assert(remote.personal.a and remote.community.q and remote.tombstones.z == 9)
assert(#c.reads == 3)

-- Legacy manifests keep annotations inline.
local legacy = c:bookAnnotations({ commit = "c", manifest = { annotations = documents["vayana/snapshot-slices/100/annotations.zip"].annotations } }, "book", Highlights)
assert(legacy.personal.a)

local s = state()
local settled = c:publishAnnotations(s, {
    { key = "repo|k", record = { syncId = "k", bookSyncId = "book", type = "HIGHLIGHT", colorKey = "yellow",
        locator = "epubcfi(/6/4!/4/2,/1:0,/1:5)", selectedText = "Kindle", createdAt = 5, updatedAt = 6 } },
    { key = "repo|a", record = { syncId = "a", bookSyncId = "book", isDeleted = true, updatedAt = 7 } },
}, "Paperwhite", Highlights)
assert(#settled == 2 and c.message == "Sync Kindle highlights" and #c.sent == 3)
local folder = s.manifest.slices.annotations:match("^vayana/snapshot%-slices/(%d+)/annotations%.json$")
assert(folder and s.manifest.slices.tombstones == "vayana/snapshot-slices/" .. folder .. "/tombstones.json")
assert(Protocol.snapshotPath(s.manifest.slices.annotations) and s.manifest.slices.readingSessions == "keep")
assert(c.sent[3].path == "vayana/snapshot-latest.json" and s.manifest.deviceLabel == "Paperwhite")
local slice = encoded[1]
assert(slice.deviceLabel == "Paperwhite" and slice.formatVersion == 1 and #slice.annotations == 2)
assert(slice.annotations[1].isDeleted == true and slice.annotations[2].syncId == "k")

-- Nothing to write: no commit.
local quiet = client(documents)
quiet.sent = nil
assert(#quiet:publishAnnotations(state(), { { key = "x", record = { syncId = "x", bookSyncId = "gone", updatedAt = 1 } } }, "Paperwhite", Highlights) == 1)
assert(quiet.sent == nil)

local ok, reason = pcall(c.publishAnnotations, c, { manifest = { sliceVersion = 1 }, library = {} }, {}, "Paperwhite", Highlights)
assert(not ok and tostring(reason):find("full sync", 1, true))
json.encode = old_encode
print("PASS: book highlight reads and atomic highlight publication")

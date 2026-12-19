local json = require("json")
local https = require("ssl.https")
local ltn12 = require("ltn12")
local socketutil = require("socketutil")
local Client = { user_agent = "Vayana-Kindle" }
Client.__index = Client
local MANIFEST = "vayana/snapshot-latest.json"

-- cache is optional: { read(key), write(key, text), keep(keys) }. Slice paths are write-once,
-- so a decoded slice can be reused for as long as the manifest still references it.
function Client.new(config, protocol, unzip, cache)
    protocol.repository(config.owner, config.repository, config.branch)
    return setmetatable({ config = config, protocol = protocol, unzip = unzip, cache = cache,
        base = "https://api.github.com/repos/" .. protocol.encode(config.owner)
            .. "/" .. protocol.encode(config.repository) .. "/" }, Client)
end

function Client:request(method, endpoint, body, maximum, output_file, raw)
    local chunks, bytes, sink_error = {}, 0, nil
    local payload = body and json.encode(body)
    local file = output_file and assert(io.open(output_file, "wb"))
    local function sink(chunk)
        if chunk then
            bytes = bytes + #chunk
            if bytes > maximum then sink_error = "Response exceeds the download limit"; return nil, sink_error end
            if file then
                local ok = file:write(chunk)
                if not ok then sink_error = "Could not write the download"; return nil, sink_error end
            else
                chunks[#chunks + 1] = chunk
            end
        end
        return 1
    end
    local request = {
        url = self.base .. endpoint, method = method, redirect = false,
        verify = "peer", cafile = "data/ca-bundle.crt",
        headers = { ["Authorization"] = "Bearer " .. self.config.token,
            ["Accept"] = raw and "application/vnd.github.raw" or "application/vnd.github+json",
            ["X-GitHub-Api-Version"] = "2022-11-28", ["User-Agent"] = self.user_agent,
            ["Accept-Encoding"] = "identity" },
        sink = sink,
    }
    if payload then
        request.headers["Content-Type"], request.headers["Content-Length"] = "application/json", tostring(#payload)
        request.source = ltn12.source.string(payload)
    end
    socketutil:set_timeout(socketutil.FILE_BLOCK_TIMEOUT or 30, socketutil.FILE_TOTAL_TIMEOUT or 180)
    local ok, result, code = pcall(https.request, request)
    socketutil:reset_timeout()
    if file then file:close() end
    if not ok or not result or type(code) ~= "number" then
        if output_file then os.remove(output_file) end
        error(sink_error or "GitHub connection failed. Check Wi-Fi and KOReader's TLS support.", 0)
    end
    if code < 200 or code >= 300 then
        if output_file then os.remove(output_file) end
        -- Only a rejected non-forced ref update means another device committed first; a 422 from
        -- tree or commit creation is a validation failure that retrying cannot fix.
        if (code == 409 or code == 422) and method == "PATCH" and endpoint:match("^git/refs/") then error("SYNC_RACE", 0) end
        if code == 409 or code == 422 then error("GitHub rejected the sync update (HTTP " .. code .. ")", 0) end
        local reason = ({ [401] = "The GitHub token was rejected", [403] = "GitHub denied access or its rate limit was reached",
            [404] = "The repository, branch, or synced file was not found" })[code]
        error(reason or ("GitHub returned HTTP " .. code), 0)
    end
    if output_file then return bytes end
    return table.concat(chunks)
end

function Client:api(method, endpoint, body)
    local text = self:request(method, endpoint, body, self.protocol.MAX_JSON)
    local ok, decoded = pcall(json.decode, text)
    if not ok or type(decoded) ~= "table" then error("GitHub returned invalid JSON", 0) end
    return decoded
end

function Client:read(path, commit, maximum, output_file)
    if path ~= "vayana/snapshot-latest.json" and not path:match("^vayana/assets/") then
        self.protocol.snapshotPath(path)
    end
    local encoded = self.protocol.encode(path):gsub("%%2F", "/")
    return self:request("GET", "contents/" .. encoded .. "?ref=" .. self.protocol.encode(commit), nil,
        maximum or self.protocol.MAX_JSON, output_file, true)
end

local function cacheKey(path, commit)
    -- The manifest path is rewritten by every sync; only its commit identifies a version.
    return path == MANIFEST and (path .. "@" .. commit) or path
end

function Client:document(path, commit)
    local key = cacheKey(path, commit)
    if self.cache then
        local ok, cached = pcall(self.cache.read, key)
        if ok and type(cached) == "string" and #cached <= self.protocol.MAX_JSON then
            local decoded, value = pcall(json.decode, cached)
            if decoded and type(value) == "table" then return value end
        end
    end
    local bytes = self:read(path, commit, self.protocol.MAX_JSON + 65536)
    if path:sub(-4) == ".zip" then bytes = self.unzip(bytes, self.protocol.MAX_JSON) end
    if #bytes > self.protocol.MAX_JSON then error("Snapshot exceeds the size limit", 0) end
    local ok, value = pcall(json.decode, bytes)
    if not ok or type(value) ~= "table" then error("Invalid Vayana snapshot JSON", 0) end
    if self.cache then pcall(self.cache.write, key, bytes) end
    return value
end

function Client:snapshot()
    local ref = self:api("GET", "git/ref/heads/" .. self.protocol.encode(self.config.branch))
    local commit = ref.object and ref.object.sha
    assert(type(commit) == "string" and #commit == 40 and commit:match("^[a-f0-9]+$"), "Invalid GitHub commit")
    local manifest = self:document(MANIFEST, commit)
    local books_path = self.protocol.manifest(manifest)
    local books = books_path and self:document(books_path, commit) or manifest
    local progress
    if type(manifest.slices) == "table" and manifest.slices.readingProgress then
        progress = self:document(self.protocol.snapshotPath(manifest.slices.readingProgress), commit)
        self.protocol.overlay(books, progress)
    end
    if self.cache then
        local keep = { [cacheKey(MANIFEST, commit)] = true }
        for _, path in pairs(type(manifest.slices) == "table" and manifest.slices or {}) do
            if type(path) == "string" then keep[path] = true end
        end
        pcall(self.cache.keep, keep)
    end
    return { commit = commit, manifest = manifest, books = books, progress = progress,
        library = self.protocol.library(books) }
end

-- Fetch only for an explicit library refresh, not on every progress checkpoint.
function Client:readingHistory(state)
    local slices=state.manifest.slices or {}
    local sessions=slices.readingSessions and self:document(self.protocol.snapshotPath(slices.readingSessions),state.commit)
        or (state.manifest.readingSessions and state.manifest)
    if not sessions then return end
    local tombstones=slices.tombstones and self:document(self.protocol.snapshotPath(slices.tombstones),state.commit)
    return sessions,tombstones
end

-- Run a publication against a fresh snapshot when another device moved the branch first.
-- publish(state) must re-check its own preconditions; a newer position still fails as a conflict.
function Client:retrying(state, publish, attempts)
    attempts = attempts or 3
    for attempt = 1, attempts do
        local ok, result = pcall(publish, state)
        if ok then return result end
        if tostring(result) ~= "SYNC_RACE" or attempt == attempts then error(result, 0) end
        state = self:snapshot()
    end
end

function Client.findBook(state, sync_id, file_hash, sha256)
    for _, book in ipairs(state.library) do
        if book.syncId == sync_id then
            if book.fileHash ~= file_hash or book.fileAsset.sha256 ~= sha256 then
                error("This book's source changed. Refresh and download the current version.", 0)
            end
            return book
        end
    end
    error("This book is no longer in the synced library", 0)
end

function Client:download(reference, commit, destination, maximum)
    local path = self.protocol.asset(reference)
    return self:read(path, commit, math.min(maximum or (self.protocol.MAX_BOOK + 53), self.protocol.MAX_BOOK + 53), destination)
end

-- Automatic and manual sends publish related slices in one commit.
-- A non-fast-forward ref update fails, so a concurrent phone sync cannot be overwritten.
function Client:timeDocuments(state,incoming,timer,timestamp)
    if not incoming or #incoming==0 then return {} end
    local slices=state.manifest.slices or {}
    local previous=slices.readingSessions and self:document(slices.readingSessions,state.commit) or {readingSessions={}}
    local tombstones=slices.tombstones and self:document(slices.tombstones,state.commit) or {tombstones={}}
    local merged=timer.merge(previous,incoming,tombstones,state.books.books)
    merged.exportedAt=timestamp
    local path="vayana/snapshot-slices/"..string.format("%.0f",timestamp).."/reading-sessions.json"
    state.manifest.slices.readingSessions=path
    -- Session sums reconcile independent offline reading; never lower a legacy book total.
    local totals={}
    for _,s in ipairs(merged.readingSessions)do totals[s.bookSyncId]=(totals[s.bookSyncId] or 0)+(tonumber(s.durationSeconds) or 0)end
    for _,book in ipairs(state.library)do
        book.totalReadingSeconds=math.max(tonumber(book.totalReadingSeconds) or 0,totals[book.syncId] or 0)
        if book.totalReadingSeconds>=300 and not book.startedReadingAt then
            for _,s in ipairs(merged.readingSessions)do
                if s.bookSyncId==book.syncId then book.startedReadingAt=math.min(book.startedReadingAt or s.startedAt,s.startedAt)end
            end
        end
    end
    return {{path=path,content=json.encode(merged)}}
end

function Client:commitDocuments(state,documents,message)
    local entries={}
    -- Inline UTF-8 tree contents avoid one blob request per changed file.
    for _,document in ipairs(documents)do
        assert(#document.content<=self.protocol.MAX_JSON,"Updated snapshot exceeds Vayana's size limit")
        entries[#entries+1]={path=document.path,mode="100644",type="blob",content=document.content}
    end
    local parent=self:api("GET","git/commits/"..state.commit)
    local tree=self:api("POST","git/trees",{base_tree=parent.tree.sha,tree=entries})
    local commit=self:api("POST","git/commits",{message=message,tree=tree.sha,parents={state.commit}})
    self:api("PATCH","git/refs/heads/"..self.protocol.encode(self.config.branch),{sha=commit.sha,force=false})
end

-- One book's annotation records: personal highlights from the annotations slice, Goodreads quotes
-- from the book's quote shard (or the legacy single slice), and annotation tombstones.
-- Names the cloud files bookAnnotations reads for a book: when it is unchanged since a complete
-- pull, the book's cloud highlights are too, and the pull can skip downloading and searching.
function Client:annotationSource(state, book_sync_id, highlights)
    local slices = type(state.manifest.slices) == "table" and state.manifest.slices or {}
    local annotations = slices.annotations
        or (type(state.manifest.annotations) == "table" and ("inline:" .. tostring(state.manifest.exportedAt)))
    local quotes = slices[highlights.shardKey(book_sync_id)] or slices.communityQuotes
    return table.concat({ tostring(annotations or "-"), tostring(quotes or "-"), tostring(slices.tombstones or "-") }, "|")
end

function Client:bookAnnotations(state, book_sync_id, highlights)
    local slices = type(state.manifest.slices) == "table" and state.manifest.slices or {}
    local documents = {}
    if slices.annotations then
        documents[#documents + 1] = self:document(self.protocol.snapshotPath(slices.annotations), state.commit)
    elseif type(state.manifest.annotations) == "table" then
        documents[#documents + 1] = state.manifest
    end
    local quotes = slices[highlights.shardKey(book_sync_id)] or slices.communityQuotes
    if quotes then documents[#documents + 1] = self:document(self.protocol.snapshotPath(quotes), state.commit) end
    local tombstones = slices.tombstones and self:document(self.protocol.snapshotPath(slices.tombstones), state.commit)
    return highlights.collect(documents, tombstones, book_sync_id)
end

-- Merge queued Kindle highlight changes into fresh annotations and tombstones slices, in one commit.
-- Returns the settled queue entries (written, or superseded by newer cloud changes).
function Client:publishAnnotations(state, entries, device_name, highlights)
    device_name = self.protocol.deviceName(device_name)
    local slices = state.manifest.slices
    if state.manifest.sliceVersion ~= 2 or type(slices) ~= "table" or not slices.books then
        error(highlights.ANNOTATIONS_UNSUPPORTED, 0)
    end
    local annotations = slices.annotations and self:document(self.protocol.snapshotPath(slices.annotations), state.commit)
    local tombstones = slices.tombstones and self:document(self.protocol.snapshotPath(slices.tombstones), state.commit)
    local books = {}
    for _, book in ipairs(state.library) do books[book.syncId] = true end
    local result = highlights.publish(annotations, tombstones, entries, books, os.time() * 1000,
        { annotations = slices.annotations, tombstones = slices.tombstones })
    if not result.annotations and not result.tombstones then return result.settled end
    local folder = "vayana/snapshot-slices/" .. string.format("%.0f", result.timestamp) .. "/"
    local documents = {}
    for _, key in ipairs({ "annotations", "tombstones" }) do
        local document = result[key]
        if document then
            document.exportedAt, document.deviceLabel = result.timestamp, device_name
            if document.formatVersion == nil then document.formatVersion = 1 end
            slices[key] = folder .. key .. ".json"
            documents[#documents + 1] = { path = slices[key], content = json.encode(document) }
        end
    end
    state.manifest.exportedAt = math.max(tonumber(state.manifest.exportedAt) or 0, result.timestamp)
    state.manifest.deviceLabel, state.manifest.appBuild = device_name, nil
    documents[#documents + 1] = { path = "vayana/snapshot-latest.json", content = json.encode(state.manifest) }
    self:commitDocuments(state, documents, "Sync Kindle highlights")
    return result.settled
end

function Client:publishTime(state,incoming,device_name,timer)
    assert(state.manifest.sliceVersion==2 and type(state.manifest.slices)=="table","Update Android Vayana and run full sync first")
    local now=os.time()*1000
    local documents=self:timeDocuments(state,incoming,timer,now)
    if #documents==0 then return now end
    state.manifest.exportedAt=now
    state.manifest.deviceLabel,state.manifest.appBuild=self.protocol.deviceName(device_name),nil
    documents[#documents+1]={path="vayana/snapshot-latest.json",content=json.encode(state.manifest)}
    self:commitDocuments(state,documents,"Sync Kindle reading time")
    return now
end

function Client:publishPosition(state, book, locator, fraction, baseline, device_name, incoming_sessions, timer, finished_at)
    device_name = self.protocol.deviceName(device_name)
    if state.manifest.sliceVersion ~= 2 or type(state.manifest.slices) ~= "table" or not state.manifest.slices.books then
        error("Run a full sync with current Android Vayana before sending a Kindle position", 0)
    end
    local stamp = self.protocol.progressStamp(book)
    if stamp > (baseline or 0) then error("REMOTE_POSITION_CHANGED", 0) end
    local now = os.time() * 1000
    if stamp > now + 300000 then error("Correct the Kindle's clock before sending a reading position", 0) end
    local timestamp = math.max(now, stamp + 1)
    local documents = self:timeDocuments(state,incoming_sessions,timer,timestamp)
    local progress = self.protocol.progressDocument(state.progress, book, locator, fraction, timestamp, finished_at)
    local path = "vayana/snapshot-slices/" .. string.format("%.0f", timestamp) .. "/reading-progress.json"
    local manifest = state.manifest
    manifest.slices.readingProgress, manifest.exportedAt = path, timestamp
    manifest.deviceLabel, manifest.appBuild = device_name, nil
    progress.deviceLabel = device_name
    documents[#documents+1]={path=path,content=json.encode(progress)}
    documents[#documents+1]={path="vayana/snapshot-latest.json",content=json.encode(manifest)}
    self:commitDocuments(state,documents,"Sync Kindle reading position and time")
    return timestamp
end

-- Ratings set on this Kindle, in their own commit of the progress slice. Returns the ratings now in the cloud
-- (sent, or already there), for the queue to forget.
function Client:publishRatings(state, ratings, device_name)
    return self:publishBookChanges(state, ratings, {}, device_name).ratings
end

-- Ratings and Read next changes from this Kindle, in one progress-slice commit.
-- Returns {ratings = sent, readNext = sent}: what can leave the Kindle's queues.
function Client:publishBookChanges(state, ratings, read_next, device_name)
    if state.manifest.sliceVersion ~= 2 or type(state.manifest.slices) ~= "table" or not state.manifest.slices.books then
        error("Run a full sync with current Android Vayana before sending ratings or Read next", 0)
    end
    device_name = self.protocol.deviceName(device_name)
    local timestamp = os.time() * 1000
    local progress, sent = state.progress, { ratings = {}, readNext = {} }
    local changed = false
    if #(ratings or {}) > 0 then
        local document
        document, sent.ratings = self.protocol.ratingDocument(progress, ratings, timestamp)
        if document then progress, changed = document, true end
    end
    if #(read_next or {}) > 0 then
        local document
        document, sent.readNext = self.protocol.readNextDocument(progress, read_next, timestamp)
        if document then progress, changed = document, true end
    end
    if not changed then return sent end
    local path = "vayana/snapshot-slices/" .. string.format("%.0f", timestamp) .. "/reading-progress.json"
    local manifest = state.manifest
    manifest.slices.readingProgress, manifest.exportedAt = path, math.max(tonumber(manifest.exportedAt) or 0, timestamp)
    manifest.deviceLabel, manifest.appBuild = device_name, nil
    progress.deviceLabel = device_name
    local message = #(read_next or {}) > 0 and (#(ratings or {}) > 0 and "Sync Kindle ratings and Read next" or "Sync Kindle Read next")
        or "Sync Kindle book ratings"
    self:commitDocuments(state, {
        { path = path, content = json.encode(progress) },
        { path = "vayana/snapshot-latest.json", content = json.encode(manifest) },
    }, message)
    return sent
end

return Client

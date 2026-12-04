local json = require("json")
local https = require("ssl.https")
local ltn12 = require("ltn12")
local mime = require("mime")
local socketutil = require("socketutil")
local Client = {}
Client.__index = Client

function Client.new(config, protocol, unzip)
    protocol.repository(config.owner, config.repository, config.branch)
    return setmetatable({ config = config, protocol = protocol, unzip = unzip,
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
            ["X-GitHub-Api-Version"] = "2022-11-28", ["User-Agent"] = "Vayana-Kindle/0.1",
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
        if code == 409 or code == 422 then error("SYNC_RACE", 0) end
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

function Client:document(path, commit)
    local bytes = self:read(path, commit, self.protocol.MAX_JSON + 65536)
    if path:sub(-4) == ".zip" then bytes = self.unzip(bytes, self.protocol.MAX_JSON) end
    if #bytes > self.protocol.MAX_JSON then error("Snapshot exceeds the size limit", 0) end
    local ok, value = pcall(json.decode, bytes)
    if not ok or type(value) ~= "table" then error("Invalid Vayana snapshot JSON", 0) end
    return value
end

function Client:snapshot()
    local ref = self:api("GET", "git/ref/heads/" .. self.protocol.encode(self.config.branch))
    local commit = ref.object and ref.object.sha
    assert(type(commit) == "string" and #commit == 40 and commit:match("^[a-f0-9]+$"), "Invalid GitHub commit")
    local manifest = self:document("vayana/snapshot-latest.json", commit)
    local books_path = self.protocol.manifest(manifest)
    local books = books_path and self:document(books_path, commit) or manifest
    local progress
    if type(manifest.slices) == "table" and manifest.slices.readingProgress then
        progress = self:document(self.protocol.snapshotPath(manifest.slices.readingProgress), commit)
        self.protocol.overlay(books, progress)
    end
    return { commit = commit, manifest = manifest, books = books, progress = progress,
        library = self.protocol.library(books) }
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
    for _,document in ipairs(documents)do
        assert(#document.content<=self.protocol.MAX_JSON,"Updated snapshot exceeds Vayana's size limit")
        local blob=self:api("POST","git/blobs",{content=mime.b64(document.content),encoding="base64"})
        entries[#entries+1]={path=document.path,mode="100644",type="blob",sha=blob.sha}
    end
    local parent=self:api("GET","git/commits/"..state.commit)
    local tree=self:api("POST","git/trees",{base_tree=parent.tree.sha,tree=entries})
    local commit=self:api("POST","git/commits",{message=message,tree=tree.sha,parents={state.commit}})
    self:api("PATCH","git/refs/heads/"..self.protocol.encode(self.config.branch),{sha=commit.sha,force=false})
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

function Client:publishPosition(state, book, locator, fraction, baseline, device_name, incoming_sessions, timer)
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
    local progress = self.protocol.progressDocument(state.progress, book, locator, fraction, timestamp)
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

return Client

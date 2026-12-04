-- Active-reading checkpoints, with a stable ID for idempotent Android imports.
local T = { IDLE_SECONDS = 120 }
function T.start(binding,id,now,device_name)
    return {session={syncId="kindle-"..id,bookSyncId=binding.syncId,bookFileHash=binding.fileHash,
        startedAt=now*1000,endedAt=now*1000,durationSeconds=0,deviceName=device_name},
        last_tick=now,last_activity=now,elapsed=0,intervals={},paused=false}
end
function T.checkpoint(tracker,now,activity,pause)
    if not tracker or now<tracker.last_tick then return end
    if not tracker.paused and now>=tracker.last_tick then
        local finish=math.min(now,tracker.last_activity+T.IDLE_SECONDS)
        local added=math.max(0,finish-tracker.last_tick)
        tracker.elapsed=tracker.elapsed+added
        if added>0 then
            tracker.active_ended=finish
            local last=tracker.intervals[#tracker.intervals]
            if last and last[2]==tracker.last_tick*1000 then last[2]=finish*1000
            else tracker.intervals[#tracker.intervals+1]={tracker.last_tick*1000,finish*1000}end
        end
    end
    tracker.last_tick=now
    if activity then tracker.last_activity=now;tracker.paused=false end
    if pause then tracker.paused=true end
    local seconds=math.floor(tracker.elapsed)
    if seconds<1 or now*1000<tracker.session.startedAt then return end
    tracker.session.durationSeconds=seconds
    tracker.session.endedAt=math.max(tracker.session.endedAt,(tracker.active_ended or now)*1000)
    local encoded={}
    for _,interval in ipairs(tracker.intervals)do
        encoded[#encoded+1]=string.format("%.0f:%.0f",interval[1],interval[2])
    end
    tracker.session.activeIntervals=table.concat(encoded,",")
    local copy={};for k,v in pairs(tracker.session)do copy[k]=v end
    return copy
end
function T.merge(previous,incoming,tombstones,books)
    local result={};for k,v in pairs(previous or {})do result[k]=v end
    local sessions,index,bybook,deleted,resets={},{},{},{},{}
    for _,book in ipairs(books or {})do bybook[book.syncId]=book end
    for _,tombstone in ipairs(tombstones and tombstones.tombstones or {})do
        if tombstone.entityType=="reading_session" then deleted[tombstone.syncId]=true end
        if tombstone.entityType=="reading_progress_reset" then
            local id=(tombstone.syncId or ""):match("^reset:(.+)$")
            if id then resets[id]=math.max(resets[id] or 0,tonumber(tombstone.deletedAt) or 0)end
        end
    end
    for _,s in ipairs(previous and previous.readingSessions or {})do
        if not deleted[s.syncId] and (s.startedAt or 0)>(resets[s.bookSyncId] or 0) then
            sessions[#sessions+1]=s;index[s.syncId]=#sessions
        end
    end
    assert(#sessions<=200000,"Reading history exceeds Vayana's session limit")
    for _,s in ipairs(incoming)do
        assert(type(s.syncId)=="string" and #s.syncId<=120 and type(s.bookSyncId)=="string"
            and type(s.startedAt)=="number" and s.startedAt>0 and s.endedAt>=s.startedAt
            and type(s.durationSeconds)=="number" and s.durationSeconds>0
            and s.durationSeconds<=math.floor((s.endedAt-s.startedAt)/1000),"Invalid Kindle reading session")
        local book=bybook[s.bookSyncId]
        if book and book.fileHash==s.bookFileHash and book.isDeleted~=true and not deleted[s.syncId]
            and s.startedAt>(resets[s.bookSyncId] or 0) then
            local at=index[s.syncId];local old=at and sessions[at]
            if not old or (old.bookSyncId==s.bookSyncId and old.startedAt==s.startedAt
                and s.durationSeconds>old.durationSeconds and s.endedAt>=old.endedAt) then
                assert(old or #sessions<200000,"Reading history exceeds Vayana's session limit")
                local copy={};for k,v in pairs(old or {})do copy[k]=v end
                for k,v in pairs(s)do copy[k]=v end
                if not at then at=#sessions+1;index[s.syncId]=at end
                sessions[at]=copy
            end
        end
    end
    result.readingSessions=sessions
    return result
end
function T.pending(queue,repository)
    local items={}
    for _,entry in pairs(queue)do
        if entry.repository==repository then items[#items+1]=entry.session end
    end
    table.sort(items,function(a,b)return a.startedAt==b.startedAt and a.syncId<b.syncId or a.startedAt<b.startedAt end)
    while #items>64 do table.remove(items)end
    return items
end
function T.ack(queue,sent)
    for _,s in ipairs(sent)do
        local current=queue[s.syncId]
        if current and current.session.durationSeconds<=s.durationSeconds and current.session.endedAt<=s.endedAt then queue[s.syncId]=nil end
    end
end
return T

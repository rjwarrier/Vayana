-- Active-reading checkpoints, with a stable ID for idempotent Android imports.
--
-- Time counts only between page turns, so a reader left open (or a book opened and put
-- down, or a Kindle woken and left) adds nothing. A gap longer than IDLE_SECONDS counts as
-- one typical page. After the last turn, closing, sleeping or pausing adds at most one
-- typical page: the median of recent page times, PAGE_SECONDS until there are some.
local T = { IDLE_SECONDS = 120, MIN_TURN = 2, PAGE_SECONDS = 30, HISTORY = 8 }
function T.start(binding,id,now,device_name)
    return {session={syncId="kindle-"..id,bookSyncId=binding.syncId,bookFileHash=binding.fileHash,
        startedAt=now*1000,endedAt=now*1000,durationSeconds=0,deviceName=device_name},
        last_tick=now,last_activity=now,elapsed=0,intervals={},paused=false,turns=0,gaps={}}
end
function T.typical(tracker)
    local gaps=tracker.gaps or {}
    if #gaps==0 then return T.PAGE_SECONDS end
    local sorted={};for i,gap in ipairs(gaps)do sorted[i]=gap end
    table.sort(sorted)
    return sorted[math.ceil(#sorted/2)]
end
local function credit(tracker,from,to)
    if to<=from then return end
    tracker.elapsed=tracker.elapsed+(to-from)
    tracker.active_ended=to
    local last=tracker.intervals[#tracker.intervals]
    if last and last[2]==from*1000 then last[2]=to*1000
    else tracker.intervals[#tracker.intervals+1]={from*1000,to*1000}end
end
-- activity: a page turn at now. pause: reading stops now (close, sleep, library, foreground job).
function T.checkpoint(tracker,now,activity,pause)
    if not tracker or now<tracker.last_tick then return end
    tracker.last_tick=now
    tracker.turns,tracker.gaps=tracker.turns or 0,tracker.gaps or {}
    local anchor=tracker.last_activity
    if activity then
        if tracker.paused then
            tracker.paused=false;tracker.last_activity=now
        else
            local gap=now-anchor
            -- A page update right after opening or waking is the reader settling, not a turn.
            if gap>=T.MIN_TURN or tracker.turns>0 then
                if gap<=T.IDLE_SECONDS then
                    credit(tracker,anchor,now)
                    if gap>=T.MIN_TURN then
                        table.insert(tracker.gaps,gap)
                        while #tracker.gaps>T.HISTORY do table.remove(tracker.gaps,1)end
                    end
                else
                    credit(tracker,anchor,anchor+math.min(T.typical(tracker),T.IDLE_SECONDS))
                end
                if gap>=T.MIN_TURN then tracker.turns=tracker.turns+1 end
                tracker.last_activity=now
            end
        end
    elseif pause and not tracker.paused then
        if tracker.turns>0 then credit(tracker,anchor,anchor+math.min(now-anchor,T.typical(tracker),T.IDLE_SECONDS))end
        tracker.last_activity=now
    end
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
-- Seconds to show now: what is credited, plus the page being read up to one typical page.
-- Never more than a page turn now would credit, and never time the reader was left open.
function T.preview(tracker,now)
    if not tracker then return 0 end
    local seconds=tracker.elapsed or 0
    local gap=now-(tracker.last_activity or now)
    if not tracker.paused and gap>0 and (gap>=T.MIN_TURN or (tracker.turns or 0)>0) then
        seconds=seconds+math.min(gap,T.typical(tracker),T.IDLE_SECONDS)
    end
    return seconds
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
function T.hasPending(queue,repository)
    for _,entry in pairs(queue)do if entry.repository==repository then return true end end
    return false
end
function T.ack(queue,sent)
    for _,s in ipairs(sent)do
        local current=queue[s.syncId]
        if current and current.session.durationSeconds<=s.durationSeconds and current.session.endedAt<=s.endedAt then queue[s.syncId]=nil end
    end
end
return T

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
-- Time left: seconds per page from this session's page times once there are PACE_TURNS of them,
-- else the pace saved for the book when it was last put down. Nil while neither is known: no
-- guess from a default page time.
T.PACE_TURNS=3
function T.pace(tracker,saved)
    if tracker and #(tracker.gaps or {})>=T.PACE_TURNS then return T.typical(tracker) end
    saved=tonumber(saved)
    if saved and saved>0 and saved==saved then return saved end
end
-- Seconds to read pages at a pace; nil when either is unknown.
function T.left(pages,pace)
    pages,pace=tonumber(pages),tonumber(pace)
    if not pages or not pace or pages~=pages or pace~=pace then return end
    return math.max(0,pages)*pace
end
-- A closed book: its pace and page count saved together (same layout), and the part still unread.
function T.bookLeft(binding,fraction)
    if type(binding)~="table" then return end
    local count,pace,f=tonumber(binding.page_count),tonumber(binding.page_seconds),tonumber(fraction)
    if not count or count<1 or not pace or pace<=0 or not f or f~=f then return end
    return math.max(0,1-math.min(1,f))*count*pace
end
-- "<1m", "8m", "3h10m": short enough for a status bar.
function T.shortLeft(seconds)
    seconds=tonumber(seconds)
    if not seconds or seconds~=seconds then return end
    local minutes=math.floor(seconds/60+0.5)
    if minutes<1 then return "<1m" end
    if minutes<60 then return minutes.."m" end
    return string.format("%dh%02dm",math.floor(minutes/60),minutes%60)
end
-- "About 3 h 10 min left": for Desk and Book details.
function T.longLeft(seconds)
    seconds=tonumber(seconds)
    if not seconds or seconds~=seconds then return end
    local minutes=math.floor(seconds/60+0.5)
    if minutes<1 then return "Under a minute left" end
    if minutes<60 then return "About "..minutes.." min left" end
    local hours,rest=math.floor(minutes/60),minutes%60
    return "About "..hours.." h"..(rest>0 and (" "..rest.." min") or "").." left"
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

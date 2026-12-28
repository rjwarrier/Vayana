-- Reading-session history for Desk: this Kindle's sessions one by one, and the daily totals of every
-- other device. Never replay old Git commits.
local H={}
function H.window(now)
    local date=os.date("*t",now)
    local days={}
    for offset=13,0,-1 do
        local start=os.time{year=date.year,month=date.month,day=date.day-offset,hour=0}
        local finish=os.time{year=date.year,month=date.month,day=date.day-offset+1,hour=0}
        days[#days+1]={key=os.date("%Y-%m-%d",start),start=start*1000,finish=finish*1000}
    end
    return days
end
local function allowed(id,book,started,policy)
    return not policy.deleted[id] and (not book or (started or 0)>(policy.resets[book] or 0))
end
-- threshold: the seconds a day needs to count towards the streak.
function H.collect(document,tombstones,device,now,threshold)
    assert(type(document)=="table" and type(document.readingSessions)=="table","Invalid reading history")
    assert(#document.readingSessions<=200000,"Reading history exceeds Vayana's session limit")
    local result={days={},others={},deleted={},resets={},device=device}
    for _,t in ipairs(tombstones and tombstones.tombstones or {})do
        if t.entityType=="reading_session" and type(t.syncId)=="string" then result.deleted[t.syncId]=true end
        if t.entityType=="reading_progress_reset" then
            local id=type(t.syncId)=="string" and t.syncId:match("^reset:(.+)$")
            if id then result.resets[id]=math.max(result.resets[id] or 0,tonumber(t.deletedAt) or 0)end
        end
    end
    local window=H.window(now)
    for _,day in ipairs(window)do result.days[day.key]={};result.others[day.key]={seconds=0,kindles={}}end
    local latest={}
    for _,s in ipairs(document.readingSessions)do
        -- Kelvi (audiobook) time stays out of the day's reading, as on the phone's Desk by default.
        if type(s.syncId)=="string" and s.syncId:sub(1,6)~="kelvi-"
            and type(s.startedAt)=="number" and type(s.endedAt)=="number" and type(s.durationSeconds)=="number"
            and s.startedAt>0 and s.endedAt>s.startedAt and s.endedAt<=now*1000+300000 and s.durationSeconds>0
            and s.startedAt<window[#window].finish then
            local old=latest[s.syncId]
            if not old or s.durationSeconds>old.durationSeconds
                or (s.durationSeconds==old.durationSeconds and s.endedAt>old.endedAt)then latest[s.syncId]=s end
        end
    end
    -- Days before the window have one total each: for the streak that was running, and for the statistics page.
    local earlier,first={},window[1].start
    local function addEarlier(s,intervals,factor)
        local at=s.startedAt
        while at<first and at<s.endedAt do
            local d=os.date("*t",math.floor(at/1000))
            local finish=os.time{year=d.year,month=d.month,day=d.day+1,hour=0}*1000
            local key=string.format("%04d-%02d-%02d",d.year,d.month,d.day)
            for _,range in ipairs(intervals)do
                local credit=math.min(range[2],finish)-math.max(range[1],at)
                if credit>0 then earlier[key]=(earlier[key] or 0)+credit*factor/1000 end
            end
            at=finish
        end
    end
    for id,s in pairs(latest)do
        if allowed(id,s.bookSyncId,s.startedAt,result)then
            local intervals,total={},0
            local valid=type(s.activeIntervals)=="string" and #s.activeIntervals<=60000
            if valid then
                local previous=s.startedAt
                for part in s.activeIntervals:gmatch("[^,]+")do
                    local a,b=part:match("^(%d+):(%d+)$");a,b=tonumber(a),tonumber(b)
                    if not a or not b or b<=a or a<previous or a<s.startedAt or b>s.endedAt or #intervals>=1000 then valid=false;break end
                    intervals[#intervals+1]={a,b};total=total+b-a;previous=b
                end
            end
            if not valid then intervals={{s.startedAt,s.endedAt}};total=s.endedAt-s.startedAt end
            local duration=math.min(s.durationSeconds,(s.endedAt-s.startedAt)/1000)
            -- Active intervals give pause placement; legacy records distribute their duration
            -- across the recorded span. Cap interval credit at the recorded session duration.
            local factor=valid and math.min(1,duration*1000/math.max(1,total)) or duration*1000/total
            if s.startedAt<first then addEarlier(s,intervals,factor)end
            if s.endedAt>first then for _,day in ipairs(window)do
                local credit=0
                if s.endedAt>day.start and s.startedAt<day.finish then
                    for _,range in ipairs(intervals)do
                        credit=credit+math.max(0,math.min(range[2],day.finish,now*1000)-math.max(range[1],day.start))*factor/1000
                    end
                end
                if credit>0 then
                    local kindle=id:sub(1,7)=="kindle-"
                    local other=result.others[day.key]
                    if kindle and s.deviceName==device then
                        result.days[day.key][id]={seconds=credit,bookSyncId=s.bookSyncId,startedAt=s.startedAt}
                    elseif kindle then other.kindles[id]=math.floor(credit)
                    else other.seconds=other.seconds+credit end
                end
            end end
        end
    end
    -- The streak that ended the day before the window, on every device together.
    local date,count=os.date("*t",math.floor(first/1000)),0
    local function before(n)return os.date("%Y-%m-%d",os.time{year=date.year,month=date.month,day=date.day-n,hour=12})end
    while (earlier[before(count+1)] or 0)>=(threshold or 60) do count=count+1 end
    result.prior={count=count,day=count>0 and before(1) or nil}
    -- Kept in a file of its own (see Vayana:saveReadingHistory), not in the settings.
    result.history={}
    for day,seconds in pairs(earlier)do if seconds>=60 then result.history[day]=math.floor(seconds)end end
    return result
end
-- Seconds read on the other devices that day; nil when no sync covered it. A session this Kindle
-- uploaded under an earlier device name is still its own, and is not counted a second time.
function H.other(entry,local_sessions)
    if type(entry)~="table" then return end
    local total=tonumber(entry.seconds) or 0
    for id,seconds in pairs(entry.kindles or {})do
        if not (local_sessions and local_sessions[id])then total=total+seconds end
    end
    return math.floor(total)
end
function H.total(remote,local_sessions,policy)
    local total=0
    for _,s in pairs(remote or {})do total=total+s.seconds end
    for id,s in pairs(local_sessions or {})do
        local synced=remote and remote[id]
        if allowed(id,s.bookSyncId,s.startedAt,policy) and (s.startedAt or synced)then
            total=total+math.max(0,s.seconds-(synced and synced.seconds or 0))
        end
    end
    return math.floor(total)
end
return H

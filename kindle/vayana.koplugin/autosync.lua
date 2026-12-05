-- Durable latest-position queue. This module never performs network or UI operations.
local A = {}
function A.repository(config)
    return config.owner .. "/" .. config.repository .. "/" .. config.branch
end
function A.enqueue(queue, path, binding, locator, fraction, timestamp, repository)
    if type(repository)~="string" or repository=="" or type(locator)~="string" or #locator==0
        or #locator>16384 or type(fraction)~="number" or fraction~=fraction or fraction<0 or fraction>1 then return false end
    local old=queue[path]
    if old and (old.repository~=repository or old.syncId~=binding.syncId or old.fileHash~=binding.fileHash or old.sha256~=binding.sha256) then old=nil end
    -- A finish marked in KOReader travels with the position, even when the page did not change.
    local finished=binding.finished_at
    if old and old.repository==repository and old.locator==locator and old.fraction==fraction and old.finishedAt==finished then return false end
    if not old and binding.last_synced_cfi==locator and (finished==nil or binding.finish_synced==finished) then return false end
    local sequence=old and (old.sequence or 0)+1 or 1
    queue[path]={repository=repository,syncId=binding.syncId,fileHash=binding.fileHash,sha256=binding.sha256,
        locator=locator,fraction=fraction,capturedAt=timestamp,baseline=old and old.baseline or binding.baseline or 0,
        sequence=sequence,blocked=old and old.blocked or nil,finishedAt=finished}
    return true
end
function A.next(queue, repository)
    local selected,path
    for file,entry in pairs(queue) do
        if entry.repository==repository and not entry.blocked
            and (not selected or entry.capturedAt<selected.capturedAt
                or (entry.capturedAt==selected.capturedAt and file<path)) then selected,path=entry,file end
    end
    if selected then
        local copy={};for k,v in pairs(selected)do copy[k]=v end
        return path,copy
    end
end
function A.ack(queue,path,sent,timestamp)
    local current=queue[path]
    if not current or current.repository~=sent.repository or current.sha256~=sent.sha256 or current.syncId~=sent.syncId or current.fileHash~=sent.fileHash then return false end
    if current.sequence==sent.sequence and current.locator==sent.locator then queue[path]=nil;return true end
    current.baseline=math.max(current.baseline or 0,timestamp)
    return false
end
function A.count(queue)
    local count,blocked=0,0
    for _,entry in pairs(queue)do count=count+1;if entry.blocked then blocked=blocked+1 end end
    return count,blocked
end
function A.prepare(state,entry,protocol)
    local book
    for _,candidate in ipairs(state.library)do if candidate.syncId==entry.syncId then book=candidate;break end end
    if not book or book.fileHash~=entry.fileHash or book.fileAsset.sha256~=entry.sha256 then return nil,"source_changed" end
    local stamp=protocol.progressStamp(book)
    if book.lastLocator==entry.locator and math.abs((tonumber(book.readingPercent) or 0)-entry.fraction)<0.00001
        and stamp>=entry.baseline and (entry.finishedAt==nil or book.finishedReadingAt~=nil) then return book,"already_synced" end
    if stamp>(entry.baseline or 0) then return nil,"conflict" end
    if (tonumber(book.dispositionUpdatedAt) or 0)>(entry.baseline or 0)
        and book.readingDisposition~="ACTIVE" and book.readingDisposition~="READING" then return nil,"conflict" end
    return book,"send"
end
return A

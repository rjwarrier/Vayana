local noon=os.time{year=2026,month=12,day=19,hour=12}
local midnight=os.time{year=2026,month=12,day=19,hour=0}*1000
local yesterday="2026-12-18"
local today="2026-12-19"
local function session(id,start,finish,seconds,device,intervals)
 return {syncId=id,bookSyncId="book",deviceName=device or "Paperwhite",startedAt=start,endedAt=finish,
  durationSeconds=seconds,activeIntervals=intervals}
end
local base=session("kindle-a",midnight-120000,midnight+120000,120,"Paperwhite",
 string.format("%.0f:%.0f,%.0f:%.0f",midnight-60000,midnight,midnight+60000,midnight+120000))
local records={base,base,
 session("phone-a",midnight,midnight+60000,60),
 session("kindle-other",midnight,midnight+60000,60,"Other Kindle"),
 session("kindle-deleted",midnight,midnight+60000,60),
 session("kindle-reset",midnight-3600000,midnight-3000000,600),
 session("kindle-legacy",midnight-120000,midnight+120000,120)}
local tombstones={tombstones={{entityType="reading_session",syncId="kindle-deleted"}}}
local h=DeskHistory.collect({readingSessions=records},tombstones,"Paperwhite",noon)
assert(DeskHistory.total(h.days[yesterday],nil,h)==720 and DeskHistory.total(h.days[today],nil,h)==120)
assert(h.days[today]["kindle-other"]==nil and h.days[today]["phone-a"]==nil)
assert(h.days[today]["kindle-deleted"]==nil)
assert(DeskHistory.total(h.days[today],{["kindle-a"]={seconds=60,startedAt=base.startedAt,bookSyncId="book"},
 ["kindle-new"]={seconds=30,startedAt=midnight+200000,bookSyncId="book"},
 ["kindle-deleted"]={seconds=60,startedAt=midnight,bookSyncId="book"}},h)==150,"Duplicate or deleted sessions were added")
local reset=DeskHistory.collect({readingSessions=records},{tombstones={{entityType="reading_progress_reset",syncId="reset:book",deletedAt=midnight}}},"Paperwhite",noon)
assert(reset.days[yesterday]["kindle-reset"]==nil and reset.days[today]["kindle-a"]==nil)
assert(DeskHistory.total(reset.days[today],{old={seconds=600,startedAt=midnight-1000,bookSyncId="book"}},reset)==0)
-- Replacing a snapshot removes deleted history; it must not take max(old day, new day).
local empty=DeskHistory.collect({readingSessions={}},tombstones,"Paperwhite",noon)
assert(DeskHistory.total(empty.days[today],nil,empty)==0)
local count=0;for _ in pairs(h.days)do count=count+1 end;assert(count==14)
-- Other devices: phone and other Kindles by day, split at midnight; not this Kindle, Kelvi, deleted or reset sessions.
records[#records+1]=session("session-late",midnight-60000,midnight+180000,240,"Pixel")
records[#records+1]=session("session-late",midnight-60000,midnight+60000,120,"Pixel") -- an older checkpoint of the same session
records[#records+1]=session("session-old",midnight,midnight+60000,60,nil)
records[#records].deviceName=nil
records[#records+1]=session("kelvi-a",midnight,midnight+600000,600,"Pixel")
records[#records+1]=session("session-deleted",midnight,midnight+600000,600,"Pixel")
local both=DeskHistory.collect({readingSessions=records},{tombstones={{entityType="reading_session",syncId="kindle-deleted"},
 {entityType="reading_session",syncId="session-deleted"}}},"Paperwhite",noon)
assert(DeskHistory.other(both.others[yesterday])==60)
assert(DeskHistory.other(both.others[today])==180+60+60+60,DeskHistory.other(both.others[today]))
assert(DeskHistory.total(both.days[today],nil,both)==120,"Other devices changed this Kindle's own total")
-- Uploaded by this Kindle under an earlier name: already in its own sessions.
assert(DeskHistory.other(both.others[today],{["kindle-other"]={seconds=60}})==300)
assert(DeskHistory.other(nil)==nil,"A day no sync covered became zero")
local after_reset=DeskHistory.collect({readingSessions=records},{tombstones={{entityType="reading_progress_reset",syncId="reset:book",deletedAt=midnight+1}}},"Paperwhite",noon)
assert(DeskHistory.other(after_reset.others[today])==0,"Reset reading still counted on other devices")
print("PASS: other devices' reading is totalled by day without Kelvi, deleted, reset or repeated sessions")
print("PASS: synced Desk history splits at midnight, deduplicates IDs, scopes devices and honors deletes/resets")

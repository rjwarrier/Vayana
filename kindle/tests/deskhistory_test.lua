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
print("PASS: synced Desk history splits at midnight, deduplicates IDs, scopes devices and honors deletes/resets")

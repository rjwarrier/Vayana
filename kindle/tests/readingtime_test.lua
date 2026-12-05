local count=0
local function test(name,fn)local ok,reason=pcall(fn);assert(ok,name..": "..tostring(reason));count=count+1 end
local binding={syncId="book",fileHash="hash"}
local function start()return ReadingTime.start(binding,"unique",100,"Paperwhite")end
local function record(seconds)return {syncId="kindle-unique",bookSyncId="book",bookFileHash="hash",startedAt=100000,
 endedAt=100000+seconds*1000,durationSeconds=seconds,deviceName="Paperwhite"}end
local books={{syncId="book",fileHash="hash"}}
test("active time",function()local s=ReadingTime.checkpoint(start(),160,true,false);assert(s.durationSeconds==60 and s.deviceName=="Paperwhite")end)
test("stable checkpoint ID",function()local t=start();local a=ReadingTime.checkpoint(t,160,true,false);local b=ReadingTime.checkpoint(t,220,true,false);assert(a.syncId==b.syncId and b.durationSeconds==120 and a.durationSeconds==60)end)
test("left open counts nothing",function()local t=start();assert(ReadingTime.checkpoint(t,500,false,false)==nil);assert(ReadingTime.checkpoint(t,4000,false,true)==nil)end)
test("settling page update is not a turn",function()local t=start();ReadingTime.checkpoint(t,101,true,false);assert(ReadingTime.checkpoint(t,900,false,true)==nil)end)
test("long gap counts one typical page",function()local t=start();ReadingTime.checkpoint(t,140,true,false);ReadingTime.checkpoint(t,180,true,false)
 assert(ReadingTime.checkpoint(t,5000,true,false).durationSeconds==120)end)
test("long gap before any history uses the default page",function()local t=start();ReadingTime.checkpoint(t,500,true,false);local s=ReadingTime.checkpoint(t,530,true,false)
 assert(s.durationSeconds==ReadingTime.PAGE_SECONDS+30)end)
test("tail after last turn is one typical page",function()local t=start()
 for _,at in ipairs({120,140,160,190})do ReadingTime.checkpoint(t,at,true,false)end
 local s=ReadingTime.checkpoint(t,3000,false,true);assert(s.durationSeconds==90+20,s.durationSeconds)
 assert(ReadingTime.checkpoint(t,4000,false,true).durationSeconds==110,"a second pause credited again")end)
test("short tail counts as read",function()local t=start();ReadingTime.checkpoint(t,160,true,false);assert(ReadingTime.checkpoint(t,170,false,true).durationSeconds==70)end)
test("typical page is the median",function()local t=start()
 for _,at in ipairs({110,120,130,240})do ReadingTime.checkpoint(t,at,true,false)end;assert(ReadingTime.typical(t)==10)end)
test("pause excludes elapsed",function()local t=start();ReadingTime.checkpoint(t,130,false,true);ReadingTime.checkpoint(t,500,true,false);assert(ReadingTime.checkpoint(t,530,true,false).durationSeconds==30)end)
test("clock rollback",function()local t=start();ReadingTime.checkpoint(t,160,true,false);assert(ReadingTime.checkpoint(t,140,true,false)==nil);assert(ReadingTime.checkpoint(t,170,true,false).durationSeconds==70)end)
test("zero-time not exported",function()assert(ReadingTime.checkpoint(start(),100,false,false)==nil)end)
test("Android interval encoding",function()local s=ReadingTime.checkpoint(start(),160,true,false);assert(s.activeIntervals=="100000:160000")end)
test("contiguous intervals merged",function()local t=start();ReadingTime.checkpoint(t,160,true,false);local s=ReadingTime.checkpoint(t,180,true,false);assert(s.activeIntervals=="100000:180000")end)
test("idle gap explicit",function()local t=start();ReadingTime.checkpoint(t,500,true,false);local s=ReadingTime.checkpoint(t,530,true,false);assert(s.activeIntervals=="100000:130000,500000:530000")end)
test("new session merged",function()local m=ReadingTime.merge({readingSessions={}}, {record(60)},nil,books);assert(#m.readingSessions==1)end)
test("retry does not duplicate",function()local a=ReadingTime.merge(nil,{record(60)},nil,books);local b=ReadingTime.merge(a,{record(60)},nil,books);assert(#b.readingSessions==1 and b.readingSessions[1].durationSeconds==60)end)
test("checkpoint extends same session",function()local a=ReadingTime.merge(nil,{record(60)},nil,books);local b=ReadingTime.merge(a,{record(120)},nil,books);assert(#b.readingSessions==1 and b.readingSessions[1].durationSeconds==120)end)
test("older checkpoint ignored",function()local a=ReadingTime.merge(nil,{record(120)},nil,books);local b=ReadingTime.merge(a,{record(60)},nil,books);assert(b.readingSessions[1].durationSeconds==120)end)
test("other device history preserved",function()local other=record(60);other.syncId="phone";local m=ReadingTime.merge({readingSessions={other},future="kept"},{record(60)},nil,books);assert(#m.readingSessions==2 and m.readingSessions[1]==other and m.future=="kept")end)
test("session tombstone respected",function()local m=ReadingTime.merge(nil,{record(60)},{tombstones={{syncId="kindle-unique",entityType="reading_session",deletedAt=200000}}},books);assert(#m.readingSessions==0)end)
test("stats reset respected",function()local m=ReadingTime.merge(nil,{record(60)},{tombstones={{syncId="reset:book",entityType="reading_progress_reset",deletedAt=200000}}},books);assert(#m.readingSessions==0)end)
test("deleted book excluded",function()local m=ReadingTime.merge(nil,{record(60)},nil,{});assert(#m.readingSessions==0)end)
test("changed source excluded",function()local s=record(60);s.bookFileHash="other";assert(#ReadingTime.merge(nil,{s},nil,books).readingSessions==0)end)
test("wrong identity cannot extend",function()local s=record(120);s.bookSyncId="other";local m=ReadingTime.merge({readingSessions={record(60)}},{s},nil,{{syncId="other",fileHash="hash"}});assert(m.readingSessions[1].bookSyncId=="book")end)
test("ack retains later checkpoint",function()local q={id={session=record(120)}};local s=record(60);s.syncId="id";ReadingTime.ack(q,{s});assert(q.id)end)
test("ack removes sent checkpoint",function()local q={["kindle-unique"]={session=record(60)}};ReadingTime.ack(q,{record(60)});assert(next(q)==nil)end)
test("hasPending matches pending without building it",function()
 local q={a={repository="a",session=record(60)}}
 assert(ReadingTime.hasPending(q,"a")==true and ReadingTime.hasPending(q,"b")==false and ReadingTime.hasPending({},"a")==false)
end)
test("pending respects repository",function()local q={a={repository="a",session=record(60)},b={repository="b",session=record(60)}};assert(#ReadingTime.pending(q,"a")==1)end)
test("idle does not extend active end timestamp",function()local t=start();ReadingTime.checkpoint(t,160,true,false);local s=ReadingTime.checkpoint(t,1000,false,true);assert(s.endedAt==220000)end)
test("prior tombstoned session removed from totals",function()local m=ReadingTime.merge({readingSessions={record(60)}},{},{tombstones={{syncId="kindle-unique",entityType="reading_session",deletedAt=200000}}},books);assert(#m.readingSessions==0)end)
test("prior reset session removed from totals",function()local m=ReadingTime.merge({readingSessions={record(60)}},{},{tombstones={{syncId="reset:book",entityType="reading_progress_reset",deletedAt=200000}}},books);assert(#m.readingSessions==0)end)
print("PASS: "..count.." reading-time, Android session merge and deduplication tests")

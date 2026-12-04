local count=0
local function test(name,fn)local ok,reason=pcall(fn);assert(ok,name..": "..tostring(reason));count=count+1 end
local binding={syncId="book",fileHash="hash"}
local function start()return ReadingTime.start(binding,"unique",100,"Paperwhite")end
local function record(seconds)return {syncId="kindle-unique",bookSyncId="book",bookFileHash="hash",startedAt=100000,
 endedAt=100000+seconds*1000,durationSeconds=seconds,deviceName="Paperwhite"}end
local books={{syncId="book",fileHash="hash"}}
test("active time",function()local s=ReadingTime.checkpoint(start(),160,true,false);assert(s.durationSeconds==60 and s.deviceName=="Paperwhite")end)
test("stable checkpoint ID",function()local t=start();local a=ReadingTime.checkpoint(t,160,true,false);local b=ReadingTime.checkpoint(t,220,true,false);assert(a.syncId==b.syncId and b.durationSeconds==120 and a.durationSeconds==60)end)
test("idle cap",function()local s=ReadingTime.checkpoint(start(),500,false,false);assert(s.durationSeconds==120)end)
test("idle recovery",function()local t=start();ReadingTime.checkpoint(t,500,true,false);local s=ReadingTime.checkpoint(t,530,true,false);assert(s.durationSeconds==150)end)
test("no repeated idle credit",function()local t=start();ReadingTime.checkpoint(t,500,false,false);assert(ReadingTime.checkpoint(t,600,false,false).durationSeconds==120)end)
test("pause excludes elapsed",function()local t=start();ReadingTime.checkpoint(t,130,false,true);ReadingTime.checkpoint(t,500,true,false);assert(ReadingTime.checkpoint(t,530,true,false).durationSeconds==60)end)
test("clock rollback",function()local t=start();ReadingTime.checkpoint(t,160,true,false);assert(ReadingTime.checkpoint(t,140,true,false)==nil);assert(ReadingTime.checkpoint(t,170,true,false).durationSeconds==70)end)
test("zero-time not exported",function()assert(ReadingTime.checkpoint(start(),100,false,false)==nil)end)
test("Android interval encoding",function()local s=ReadingTime.checkpoint(start(),160,true,false);assert(s.activeIntervals=="100000:160000")end)
test("contiguous intervals merged",function()local t=start();ReadingTime.checkpoint(t,160,true,false);local s=ReadingTime.checkpoint(t,180,true,false);assert(s.activeIntervals=="100000:180000")end)
test("idle gap explicit",function()local t=start();ReadingTime.checkpoint(t,500,true,false);local s=ReadingTime.checkpoint(t,530,true,false);assert(s.activeIntervals=="100000:220000,500000:530000")end)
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
test("pending respects repository",function()local q={a={repository="a",session=record(60)},b={repository="b",session=record(60)}};assert(#ReadingTime.pending(q,"a")==1)end)
test("idle does not extend active end timestamp",function()local s=ReadingTime.checkpoint(start(),500,false,false);assert(s.endedAt==220000)end)
test("prior tombstoned session removed from totals",function()local m=ReadingTime.merge({readingSessions={record(60)}},{},{tombstones={{syncId="kindle-unique",entityType="reading_session",deletedAt=200000}}},books);assert(#m.readingSessions==0)end)
test("prior reset session removed from totals",function()local m=ReadingTime.merge({readingSessions={record(60)}},{},{tombstones={{syncId="reset:book",entityType="reading_progress_reset",deletedAt=200000}}},books);assert(#m.readingSessions==0)end)
print("PASS: "..count.." reading-time, Android session merge and deduplication tests")

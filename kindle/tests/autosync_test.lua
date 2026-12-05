local count=0
local function test(name,fn)local ok,reason=pcall(fn);assert(ok,name..": "..tostring(reason));count=count+1 end
local repo="reader/library/main"
local binding={syncId="book",fileHash=string.rep("a",64),sha256=string.rep("b",64),baseline=10}
local function enqueue(queue,locator,stamp,path,repository)
 return AutoSync.enqueue(queue,path or "book.epub",binding,locator or "position1",.3,stamp or 20,repository or repo)
end
local function state(stamp,locator)
 return {library={{syncId="book",fileHash=binding.fileHash,fileAsset={sha256=binding.sha256},
 lastReadAt=stamp or 10,lastLocator=locator or "remote",readingPercent=.3,readingDisposition="ACTIVE"}}}
end
test("repository identity includes branch",function()assert(AutoSync.repository{owner="reader",repository="library",branch="main"}==repo)end)
test("enqueue position",function()local q={};assert(enqueue(q));assert(q["book.epub"].baseline==10 and q["book.epub"].sequence==1)end)
test("same position coalesced",function()local q={};enqueue(q);assert(not enqueue(q));assert(q["book.epub"].sequence==1)end)
test("latest page replaces old queued page",function()local q={};enqueue(q);enqueue(q,"position2",30);assert(q["book.epub"].locator=="position2" and q["book.epub"].sequence==2)end)
test("baseline preserved across page turns",function()local q={};enqueue(q);q["book.epub"].baseline=50;enqueue(q,"position2",30);assert(q["book.epub"].baseline==50)end)
test("invalid fraction rejected",function()assert(not AutoSync.enqueue({},"file",binding,"position",0/0,20,repo))end)
test("missing repository rejected",function()assert(not AutoSync.enqueue({},"file",binding,"position",.3,20,nil))end)
test("already sent position not queued",function()local t={};for k,v in pairs(binding)do t[k]=v end;t.last_synced_cfi="position1";assert(not AutoSync.enqueue({},"file",t,"position1",.3,20,repo))end)
test("different repo never selected",function()local q={};enqueue(q);assert(AutoSync.next(q,"other/library/main")==nil)end)
test("oldest book first",function()local q={};enqueue(q,"two",30,"two");enqueue(q,"one",20,"one");assert(AutoSync.next(q,repo)=="one")end)
test("selection copies snapshot",function()local q={};enqueue(q);local _,e=AutoSync.next(q,repo);e.locator="changed";assert(q["book.epub"].locator=="position1")end)
test("successful upload removes matching queue item",function()local q={};enqueue(q);local path,e=AutoSync.next(q,repo);assert(AutoSync.ack(q,path,e,40));assert(next(q)==nil)end)
test("page turn during upload stays queued with advanced baseline",function()local q={};enqueue(q);local path,e=AutoSync.next(q,repo);enqueue(q,"position2",30);assert(not AutoSync.ack(q,path,e,40));assert(q[path].locator=="position2" and q[path].baseline==40)end)
test("returned-to-same-page is still a newer revision",function()local q={};enqueue(q);local path,e=AutoSync.next(q,repo);enqueue(q,"position2",30);enqueue(q,"position1",31);assert(not AutoSync.ack(q,path,e,40));assert(q[path].sequence==3)end)
test("ack from prior repository cannot remove new item",function()local q={};enqueue(q);local path,e=AutoSync.next(q,repo);enqueue(q,"position2",30,nil,"other/repo/main");assert(not AutoSync.ack(q,path,e,40));assert(q[path])end)
test("blocked conflicts do not loop",function()local q={};enqueue(q);q["book.epub"].blocked="conflict";assert(AutoSync.next(q,repo)==nil);enqueue(q,"position2",30);assert(q["book.epub"].blocked=="conflict")end)
test("queue status counts blocked",function()local q={};enqueue(q);enqueue(q,"other",21,"other");q.other.blocked="conflict";local n,k=AutoSync.count(q);assert(n==2 and k==1)end)
test("unchanged remote can publish",function()local q={};enqueue(q);local _,e=AutoSync.next(q,repo);local book,decision=AutoSync.prepare(state(),e,Protocol);assert(book and decision=="send")end)
test("newer remote requires review",function()local q={};enqueue(q);local _,e=AutoSync.next(q,repo);local book,decision=AutoSync.prepare(state(11),e,Protocol);assert(not book and decision=="conflict")end)
test("lost upload response is idempotent",function()local q={};enqueue(q);local _,e=AutoSync.next(q,repo);local book,decision=AutoSync.prepare(state(20,"position1"),e,Protocol);assert(book and decision=="already_synced")end)
test("file replacement blocks upload",function()local q={};enqueue(q);local _,e=AutoSync.next(q,repo);local s=state();s.library[1].fileAsset.sha256="other";local book,decision=AutoSync.prepare(s,e,Protocol);assert(not book and decision=="source_changed")end)
test("deleted book blocks upload",function()local q={};enqueue(q);local _,e=AutoSync.next(q,repo);local book,decision=AutoSync.prepare({library={}},e,Protocol);assert(not book and decision=="source_changed")end)
test("new paused disposition is protected",function()local q={};enqueue(q);local _,e=AutoSync.next(q,repo);local s=state();s.library[1].readingDisposition="PAUSED";s.library[1].dispositionUpdatedAt=15;local book,decision=AutoSync.prepare(s,e,Protocol);assert(not book and decision=="conflict")end)
test("changed repository does not inherit old conflicts or clock",function()
 local q={};enqueue(q);q["book.epub"].baseline=500;q["book.epub"].blocked="conflict"
 enqueue(q,"other",30,nil,"different/library/main")
 assert(q["book.epub"].baseline==10 and not q["book.epub"].blocked)
end)
test("changed identity cannot be acknowledged by old upload",function()
 local q={};enqueue(q);local path,e=AutoSync.next(q,repo)
 q[path].syncId="replacement"
 assert(not AutoSync.ack(q,path,e,40) and q[path])
end)
-- A finish marked in KOReader is queued with the position, even when the page has not changed.
local function finishing(fields)
 local t={};for k,v in pairs(binding)do t[k]=v end
 for k,v in pairs(fields or {})do t[k]=v end
 return t
end
test("finish queues an already-sent page",function()
 local q={}
 local b=finishing{last_synced_cfi="position1",finished_at=500}
 assert(AutoSync.enqueue(q,"book.epub",b,"position1",.3,20,repo) and q["book.epub"].finishedAt==500)
end)
test("finish already sent is not queued again",function()
 local b=finishing{last_synced_cfi="position1",finished_at=500,finish_synced=500}
 assert(not AutoSync.enqueue({},"book.epub",b,"position1",.3,20,repo))
end)
test("finish on a queued page updates the entry",function()
 local q={};enqueue(q)
 local b=finishing{finished_at=500}
 assert(AutoSync.enqueue(q,"book.epub",b,"position1",.3,21,repo) and q["book.epub"].finishedAt==500 and q["book.epub"].sequence==2)
 assert(not AutoSync.enqueue(q,"book.epub",b,"position1",.3,22,repo),"an unchanged finish was queued twice")
end)
test("unsent finish is not already synced",function()
 local q={};AutoSync.enqueue(q,"book.epub",finishing{finished_at=500},"remote",.3,20,repo)
 local _,e=AutoSync.next(q,repo)
 local s=state(10,"remote")
 local book,decision=AutoSync.prepare(s,e,Protocol)
 assert(book and decision=="send","a finish missing from the cloud counted as synced")
 s.library[1].finishedReadingAt=400
 book,decision=AutoSync.prepare(s,e,Protocol)
 assert(decision=="already_synced")
end)
print("PASS: "..count.." automatic-sync queue and conflict tests")

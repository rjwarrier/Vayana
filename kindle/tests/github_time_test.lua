local json=require("json")
local old_encode=json.encode
local encoded={}
json.encode=function(value)encoded[#encoded+1]=value;return "fixture-json" end
local function setup()
 local c=GitHub.new({owner="reader",repository="library",branch="main",token="fixture"},Protocol,function(s)return s end)
 local book={syncId="book",fileHash="hash",lastReadAt=10,totalReadingSeconds=0}
 local state={commit="parent",manifest={sliceVersion=2,slices={books="books",annotations="keep"}},
  books={books={book}},library={book}}
 function c:commitDocuments(s,documents)self.sent=documents end
 return c,state,book
end
local session={syncId="kindle-session",bookSyncId="book",bookFileHash="hash",startedAt=1000,endedAt=301000,
 durationSeconds=300,deviceName="Paperwhite",activeIntervals="1000:301000"}
local c,s,b=setup()
c:publishPosition(s,b,"epubcfi(/6/2!/4/2/1:0)",.2,10,"Paperwhite",{session},ReadingTime)
assert(#c.sent==3 and s.manifest.slices.readingSessions and s.manifest.slices.readingProgress)
assert(s.manifest.slices.annotations=="keep" and b.totalReadingSeconds==300 and b.startedReadingAt==1000)
local c2,s2=setup()
c2:publishTime(s2,{session},"Paperwhite",ReadingTime)
assert(#c2.sent==2 and s2.manifest.slices.readingSessions and not s2.manifest.slices.readingProgress)
assert(s2.manifest.deviceLabel=="Paperwhite")
json.encode=old_encode
-- History is fetched explicitly from the same pinned snapshot as the library.
local historyPath="vayana/snapshot-slices/1000/reading-sessions.json"
local tombstonePath="vayana/snapshot-slices/1000/tombstones.json"
local fetched={}
local history,tombstones={readingSessions={}},{tombstones={}}
function c:document(path,commit)
 assert(commit=="parent");fetched[#fetched+1]=path
 if path==historyPath then return history end
 assert(path==tombstonePath);return tombstones
end
s.manifest.slices.readingSessions=historyPath;s.manifest.slices.tombstones=tombstonePath
local h,t=c:readingHistory(s)
assert(h==history and t==tombstones and #fetched==2)
assert(c:readingHistory({manifest={}})==nil)
print("PASS: atomic position/time publication and independent reading-time publication")

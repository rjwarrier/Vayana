local count=0
local function test(name,fn)
    local ok,reason=pcall(fn);assert(ok,name..": "..tostring(reason));count=count+1
end
local function book(id,title,percent,stamp)
    return {syncId=id,title=title,author="Author",readingPercent=percent,lastReadAt=stamp}
end
local books={book("a","Zulu",.4,100),book("b","Alpha",0,0),book("c","Finished",1,200)}
local function path(b)return b.syncId end
local function select(state,bindings)return Library.select(books,state,{a=true},bindings or {},path)end
test("title order",function()local s=select{sort="title"};assert(s[1].syncId=="b" and s[3].syncId=="a")end)
test("recent order",function()assert(select{sort="recent"}[1].syncId=="c")end)
test("reading filter",function()local s=select{filter="reading"};assert(#s==1 and s[1].syncId=="a")end)
test("downloaded filter",function()local s=select{filter="downloaded"};assert(#s==1 and s[1].syncId=="a")end)
test("case insensitive search",function()assert(select{query="ALP"}[1].syncId=="b")end)
test("author search",function()assert(#select{query="AUTHOR"}==3)end)
test("literal search",function()assert(#select{query=".*"}==0)end)
test("search and filter",function()assert(#select{query="alpha",filter="downloaded"}==0)end)
test("continue skips finished",function()assert(Library.continueBook(select{}) .syncId=="a")end)
test("local progress",function()
    local s=select({sort="recent"},{a={local_read_at=300,local_fraction=.7}})
    assert(s[1].syncId=="a" and Library.percent(s[1])==70)
    assert(books[1].readingPercent==.4 and books[1].lastReadAt==100)
end)
test("newer cloud progress wins",function()assert(select({}, {a={local_read_at=50,local_fraction=.7}})[3].readingPercent==.4)end)
test("clamped progress",function()assert(Library.percent{readingPercent=2}==100 and Library.percent{readingPercent=-1}==0 and Library.percent{readingPercent=0/0}==0)end)
test("paging",function()local items,page,pages=Library.page(books,2,2);assert(#items==1 and page==2 and pages==2)end)
test("paging boundary",function()local items,page,pages=Library.page(books,99,2);assert(page==2 and pages==2 and #items==1)end)
test("empty library",function()local items,page,pages=Library.page({},-5,4);assert(#items==0 and page==1 and pages==1)end)
test("orphan downloads",function()
 local hash=string.rep("a",64)
 local list={{format="EPUB",fileAsset={sha256=hash}},{format="PDF",fileAsset={sha256=string.rep("b",64)}}}
 local names={".","..",hash..".epub",string.rep("b",64)..".pdf",string.rep("c",64)..".epub",string.rep("b",64)..".epub",
  "notes.txt","personal.epub",string.rep("D",64)..".pdf",hash..".epub.sdr"}
 local orphans=Library.orphans(names,list)
 assert(#orphans==2 and orphans[1]==string.rep("b",64)..".epub" and orphans[2]==string.rep("c",64)..".epub",table.concat(orphans,","))
end)
test("download progress text",function()
 assert(Library.progress(1048576,4194304)=="25%  (1.0 of 4.0 MB)")
 assert(Library.progress(9e9,1048576)=="100%  (1.0 of 1.0 MB)" and Library.progress(nil,1)=="")
end)
test("storage includes actual books, sidecars, cache and partial files once",function()
 local files={
  ["/books"]={mode="directory"},["/books/book.epub"]={mode="file",size=1048576},
  ["/books/book.sdr"]={mode="directory"},["/books/book.sdr/metadata.lua"]={mode="file",size=200},
  ["/books/link"]={mode="link",size=100},["/cache"]={mode="directory"},
  ["/cache/cover.png"]={mode="file",size=300},["/cache/download.part"]={mode="file",size=400},
 }
 local children={["/books"]={".","..","book.epub","book.sdr","link"},["/books/book.sdr"]={"metadata.lua"},
  ["/cache"]={"cover.png","download.part"}}
 local fs={symlinkattributes=function(path)return files[path],"missing",2 end,
  dir=function(path)local i=0;return function()i=i+1;return children[path][i]end end}
 assert(Library.storageBytes(fs,{"/books","/cache","/books"})==1049476)
 assert(Library.storageBytes(fs,{"/missing"})==0)
 fs.dir=function()error("Permission denied")end
 assert(Library.storageBytes(fs,{"/books"})==nil,"unreadable storage was shown as empty")
 fs.symlinkattributes=function()return nil,"Permission denied",13 end
 assert(Library.storageBytes(fs,{"/books"})==nil)
end)
test("storage text units and unavailable state",function()
 assert(Library.storageText(0)=="0 B on Kindle")
 assert(Library.storageText(1024)=="1.0 KB on Kindle")
 assert(Library.storageText(2621440)=="2.5 MB on Kindle")
 assert(Library.storageText(1610612736)=="1.5 GB on Kindle")
 assert(Library.storageText(nil)=="Storage unavailable")
end)
print("PASS: "..count.." library presentation tests")

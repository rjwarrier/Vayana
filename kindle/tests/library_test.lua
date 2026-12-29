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
test("read next and finished filters",function()
 local list={{syncId="q1",title="Queued",readNextAddedAt=20,readingPercent=0},
  {syncId="q2",title="Pinned",readNextAddedAt=30,readNextPinned=true,readingPercent=0},
  {syncId="q3",title="Queued done",readNextAddedAt=10,readingPercent=1},
  {syncId="f1",title="Dated",finishedReadingAt=5,readingPercent=.5},
  {syncId="n",title="None",readingPercent=.3}}
 local q=Library.select(list,{filter="readnext",sort="title"},{},{},path)
 assert(#q==2 and q[1].syncId=="q2" and q[2].syncId=="q1","read next: pinned first, then as added; finished left out")
 local f=Library.select(list,{filter="finished",sort="title"},{},{},path)
 assert(#f==2 and f[1].syncId=="f1" and f[2].syncId=="q3")
end)
test("rating and series sorts",function()
 local list={{syncId="r1",title="B",goodreadsRating=3.9},{syncId="r2",title="A",goodreadsRating=4.4},{syncId="r3",title="C"},
  {syncId="s2",title="Two",series="Rama",seriesNumber="2"},{syncId="s1",title="One",series=" rama ",seriesNumber="1.5"}}
 local r=Library.select(list,{sort="rating"},{},{},path)
 assert(r[1].syncId=="r2" and r[2].syncId=="r1","top rated first")
 local s=Library.select(list,{sort="series"},{},{},path)
 assert(s[1].syncId=="s1" and s[2].syncId=="s2" and s[3].title=="A","series grouped in reading order, then the rest by title")
 assert(Library.nextSort("added")=="recent" and Library.nextSort("recent")=="title" and Library.nextSort("series")=="added" and Library.nextSort(nil)=="added")
 assert(Library.SORT_LABELS.rating=="Top rated")
end)
test("recently added and recently read",function()
 local list={{syncId="old",title="A",createdAt=1000,lastReadAt=9000},{syncId="new",title="Z",createdAt=3000},
  {syncId="mid",title="M",createdAt=2000},{syncId="undated",title="B"}}
 local function order(sort)local ids={};for _,b in ipairs(Library.select(list,{sort=sort},{},{},path))do ids[#ids+1]=b.syncId end;return table.concat(ids," ")end
 assert(order("added")=="new mid old undated",order("added"))
 assert(order("recent")=="old new mid undated",order("recent"))
end)
test("next in series",function()
 local list={{title="Rama",series="Rama",seriesNumber="1"},{title="Rama II",series="Rama",seriesNumber="2"},
  {title="Bridge",series="RAMA",seriesNumber="1.5"},{title="Four",series="Rama",seriesNumber="4"},
  {title="Other",series="Other",seriesNumber="2"},{title="Loose",series="Rama"}}
 assert(Library.nextInSeries(list,list[1]).title=="Bridge")
 assert(Library.nextInSeries(list,list[2]).title=="Four")
 assert(Library.nextInSeries(list,list[4])==nil and Library.nextInSeries(list,list[6])==nil)
 assert(Library.nextInSeries(list,{title="No series"})==nil)
end)
test("finished downloads",function()
 local list={{syncId="d1",readingPercent=1},{syncId="d2",finishedReadingAt=9,readingPercent=.2},{syncId="d3",readingPercent=.5},{syncId="d4",readingPercent=1}}
 local done=Library.finishedDownloads(list,{d1=true,d2=true,d3=true},path)
 assert(#done==2 and done[1].syncId=="d1" and done[2].syncId=="d2")
end)
test("tags trimmed and deduplicated",function()
 local t=Library.tags({tagsCsv=" Fantasy , ,fantasy,Sci-Fi ,"})
 assert(#t==2 and t[1]=="Fantasy" and t[2]=="Sci-Fi")
 assert(#Library.tags({})==0 and #Library.tags({tagsCsv=7})==0)
end)
test("tag counts",function()
 local list={{tagsCsv="Fantasy,Kids"},{tagsCsv="fantasy"},{tagsCsv="Zen"},{tagsCsv="Kids",isDeleted=true},{tagsCsv="Art"}}
 local c=Library.tagCounts(list)
 assert(#c==4 and c[1].tag=="Fantasy" and c[1].count==2,"most used first")
 assert(c[2].tag=="Art" and c[3].tag=="Kids" and c[3].count==1 and c[4].tag=="Zen","then A-Z, deleted books left out")
end)
test("tag filter",function()
 local list={{syncId="t1",title="One",tagsCsv="Fantasy, Kids",readingPercent=.5,lastReadAt=5},
  {syncId="t2",title="Two",tagsCsv="Kids"},{syncId="t3",title="Three"}}
 local function sel(state)return Library.select(list,state,{},{},path)end
 local s=sel{tag="kids",sort="title"};assert(#s==2 and s[1].syncId=="t1" and s[2].syncId=="t2")
 assert(#sel{tag="KIDS",filter="reading"}==1,"the tag combines with the filter")
 assert(#sel{tag="kids",query="two"}==1,"the tag combines with the search")
 assert(#sel{tag="Kid"}==0,"a tag matches whole, not as a prefix")
 assert(#sel{tag=""}==3)
end)
print("PASS: "..count.." library presentation tests")

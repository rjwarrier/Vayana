local count=0
local function test(name,fn)
    local ok,reason=pcall(fn);assert(ok,name..": "..tostring(reason));count=count+1
end
test("own highlights only",function()
 local items=HighlightList.items({
  {text="A passage",drawer="lighten",pos0="/body/p[1]",pos1="/body/p[1].5",datetime="2026-12-01 10:00:00",chapter="One"},
  {page="/body/p[3]",text="in One",datetime="2026-12-02 10:00:00"},                 -- bookmark
  {text="Quote",drawer="underscore",note="Goodreads: 120 highlights",pos0="x"},     -- Goodreads quote
  {text="Flagged quote",drawer="lighten",vayana_community=true,pos0="y"},
  {text="  ",drawer="lighten",pos0="z"},
  {text="Noted",drawer="underscore",note="  my note ",pos0={page=4},page=4},
  "junk",
 })
 assert(#items==2 and items[1].text=="A passage" and items[1].chapter=="One" and items[1].note==nil)
 assert(items[2].note=="  my note " and items[2].page==4,"an underline with the reader's note was dropped")
 assert(#HighlightList.items(nil)==0)
end)
test("books by latest highlight",function()
 local groups,total=HighlightList.groups({
  {title="Older",path="a",annotations={{text="x",drawer="lighten",pos0="p",datetime="2026-11-01 08:00:00"}}},
  {title="Empty",path="b",annotations={{page=3}}},
  {title="Newer",path="c",annotations={{text="y",drawer="lighten",pos0="p",datetime="2026-12-01 08:00:00",note="n"},
   {text="z",drawer="lighten",pos0="q",datetime="2026-10-01 08:00:00"}}},
  {title="No sidecar",path="d"},
 })
 assert(#groups==2 and total==3 and groups[1].title=="Newer" and groups[1].count==2 and groups[1].notes==1)
 assert(groups[1].items[1].text=="y","book order changed")
 assert(groups[2].title=="Older" and groups[2].path=="a")
end)
test("snippet",function()
 assert(HighlightList.snippet("  a\n\n b  ",50)=="a b")
 local s=HighlightList.snippet("one two three four five",12);assert(s=="one two…",s)
 local u=HighlightList.snippet(("é"):rep(10),5);assert(u:sub(-3)=="…" and not u:find("\xC3…",1,true),"cut inside a character")
 assert(HighlightList.snippet(nil)=="")
end)
test("count text",function()
 assert(HighlightList.countText(1,0)=="1 highlight" and HighlightList.countText(3,1)=="3 highlights · 1 note"
  and HighlightList.countText(2,2)=="2 highlights · 2 notes")
end)
print("PASS: "..count.." Highlights page tests")

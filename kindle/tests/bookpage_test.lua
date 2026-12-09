-- Book details page text: what a library record shows, and which button opens it.
local B=BookPage

assert(B.stars(4)=="★★★★☆" and B.stars(3.5)=="★★★½☆" and B.stars(0)=="☆☆☆☆☆" and B.stars(9)=="★★★★★")
assert(B.duration(30)==nil and B.duration(42*60)=="42 min" and B.duration(5*3600+12*60)=="5 h 12 min")
assert(B.plainText("<div><p>Bean&#39;s past &amp; future.</p><p>Second<br/>line &hellip;</p></div>")
 =="Bean's past & future.\n\nSecond\nline …",B.plainText("<div><p>Bean&#39;s past &amp; future.</p><p>Second<br/>line &hellip;</p></div>"))
assert(B.plainText(nil)=="" and B.plainText("  plain  ")=="plain")

-- A full record, started and downloaded.
local book={title="Shadow of the Giant",author="Orson Scott Card",format="EPUB",series="Ender's Game",seriesNumber="1",
 readingPercent=0.423,lastReadAt=1793206274861,totalReadingSeconds=7500,goodreadsRating=4.123,goodreadsRatingsCount=74213,
 originalPublicationYear=2005,rating=4.5,tagsCsv="Science Fiction, Fiction ,, Adventure",startedReadingAt=1790000000000,
 description="<p>Bean&#39;s past was a battle.</p>"}
local m=B.model(book,{downloaded=true})
assert(m.title=="Shadow of the Giant" and m.author=="Orson Scott Card")
assert(m.series=="Series: Ender's Game #1",m.series)
assert(m.status=="EPUB  ·  42% read  ·  2 h 5 min  ·  On this Kindle",m.status)
assert(m.goodreads=="★ 4.12 on Goodreads  ·  74,213 ratings  ·  First published 2005",m.goodreads)
assert(m.rating=="Your rating  ★★★★½  4.5 / 5",m.rating)
assert(m.tags=="Science Fiction  ·  Fiction  ·  Adventure",m.tags)
assert(m.dates:find("^Started ") and m.dates:find("Last read "),m.dates)
assert(m.description=="Bean's past was a battle.")
assert(m.primary=="Resume reading  ·  42%",m.primary)
local keys={}
for _,line in ipairs(B.lines(m))do keys[#keys+1]=line.key end
assert(table.concat(keys,",")=="author,series,status,goodreads,rating,tags,dates",table.concat(keys,","))

-- The button follows the book's state: download, read, resume or open.
assert(B.model(book,{downloaded=false}).primary=="Download and resume  ·  42%")
local fresh={title="New",format="PDF",readingPercent=0}
local f=B.model(fresh,{downloaded=false})
assert(f.primary=="Download and read" and f.status=="PDF  ·  Not started  ·  In the cloud",f.status)
assert(B.model(fresh,{downloaded=true}).primary=="Read")
assert(f.series==nil and f.goodreads==nil and f.rating==nil and f.tags==nil and f.dates==nil)
assert(f.description=="No description added yet.")
local done=B.model({title="Done",format="EPUB",readingPercent=1,finishedReadingAt=1795000000000},{downloaded=true})
assert(done.primary=="Open book" and done.status:find("Finished",1,true) and done.dates:find("^Finished "))
-- Goodreads year alone, and an unrated book shows no rating line.
local year=B.model({title="Old",format="EPUB",originalPublicationYear=1851,rating=0},{})
assert(year.goodreads=="First published 1851" and year.rating==nil)
print("PASS: book details page shows the record's details and the right Read / Resume button")

-- The page itself, built from stand-ins that cache their layout on getSize like KOReader's groups:
-- every child must have a position when painted (a child added after getSize crashed KOReader).
do
 local saved={}
 local function stub(name,module)saved[name]=package.loaded[name];package.loaded[name]=module end
 local function class(size)
  local C={}
  C.__index=C
  function C:new(o)o=setmetatable(o or {},self);if o.init then o:init()end;return o end
  function C:extend(o)o=o or {};o.__index=o;return setmetatable(o,{__index=self})end
  function C:getSize()return {w=self.width or 10,h=size or self.height or 10}end
  function C:free()end
  function C:paintTo()self.painted=true end
  return C
 end
 local function group(vertical)
  local G=class()
  function G:getSize()
   if not self._size then
    self._size,self._offsets={w=0,h=0},{}
    for i,child in ipairs(self)do
     local s=child:getSize()
     self._offsets[i]={x=s.w,y=self._size.h}
     if vertical then self._size.h=self._size.h+s.h else self._size.w=self._size.w+s.w end
    end
   end
   return self._size
  end
  function G:resetLayout()self._size,self._offsets=nil,nil end
  function G:paintTo()
   self:getSize()
   for i,child in ipairs(self)do assert(self._offsets[i],"child "..i.." has no layout position");child:paintTo()end
  end
  return G
 end
 local Frame=class()
 function Frame:getSize()return self[1]:getSize()end
 function Frame:paintTo()self[1]:paintTo()end
 local Title=class(40);function Title:getHeight()return 40 end
 local shown
 stub("ffi/blitbuffer",{COLOR_WHITE=0})
 stub("ui/widget/buttontable",class(120))
 stub("device",{screen={getWidth=function()return 1072 end,getHeight=function()return 1448 end,scaleBySize=function(_,n)return n end},
  hasKeys=function()return false end,isTouchDevice=function()return true end,input={group={}}})
 stub("ui/font",{getFace=function()return {} end})
 local Focus=class()
 function Focus:new(o)o=setmetatable(o or {},self);o.key_events,o.ges_events={},{};if o.init then o:init()end;return o end
 function Focus:paintTo(bb,x,y)self[1]:paintTo(bb,x,y)end
 stub("ui/widget/focusmanager",Focus)
 stub("ui/widget/container/framecontainer",Frame)
 stub("ui/geometry",{new=function(_,o)return o end})
 stub("ui/gesturerange",{new=function(_,o)return o end})
 stub("ui/widget/horizontalgroup",group(false))
 stub("ui/widget/verticalgroup",group(true))
 stub("ui/widget/horizontalspan",class(1))
 stub("ui/widget/verticalspan",class())
 stub("ui/widget/imagewidget",class(240))
 stub("ui/widget/scrolltextwidget",class())
 stub("ui/widget/textboxwidget",class(30))
 stub("ui/widget/titlebar",Title)
 stub("ui/uimanager",{show=function(_,w)shown=w end,close=function()end,setDirty=function()end})
 local opened
 local page=B.show(book,{downloaded=true,cover="cover.png"},{primary=function()opened=true end,remove=function()end,back=function()end})
 assert(shown==page)
 page[1]:paintTo()
 -- Next in series gets its own button; a page that fails to draw closes and shows the details another way.
 local ButtonTable=package.loaded["ui/widget/buttontable"]
 local made
 local saved_new=ButtonTable.new
 ButtonTable.new=function(self,o)made=o;return saved_new(self,o)end
 local went,failed
 local later
 package.loaded["ui/uimanager"].nextTick=function(_,fn)later=fn end
 local closed_page
 package.loaded["ui/uimanager"].close=function(_,w)closed_page=w end
 local next_book={title="Xenocide",seriesNumber="3"}
 local page2=B.show(book,{downloaded=true,next=next_book},{primary=function()end,back=function()end,
  next=function()went=true end,failed=function()failed=true end})
 ButtonTable.new=saved_new
 assert(made.buttons[2][1].text=="Next in series: Xenocide (#3)",made.buttons[2][1].text)
 made.buttons[2][1].callback()
 assert(went and page2.closed)
 local page3=B.show(book,{downloaded=true},{primary=function()end,back=function()end,failed=function()failed=true end})
 page3[1].paintTo=function()error("broken widget")end
 page3:paintTo({},0,0)
 assert(not failed and later,"the failure was handled during painting instead of after it")
 later()
 assert(failed and closed_page==page3 and page3.closed,"a page that failed to draw did not fall back")
 for name,module in pairs(saved)do package.loaded[name]=module end
 for _,name in ipairs({"ffi/blitbuffer","ui/widget/buttontable","ui/widget/focusmanager","ui/widget/container/framecontainer",
  "ui/geometry","ui/gesturerange","ui/widget/horizontalgroup","ui/widget/verticalgroup","ui/widget/horizontalspan",
  "ui/widget/verticalspan","ui/widget/imagewidget","ui/widget/scrolltextwidget","ui/widget/textboxwidget","ui/widget/titlebar"})do
  if saved[name]==nil then package.loaded[name]=nil end
 end
end
print("PASS: book details page lays out and paints every part")

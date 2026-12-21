-- The Highlights page: books from this Kindle's sidecars and the open book, a passage preview that
-- keeps the list, and going to the passage in the open book or by opening its book.
local plugin=LoadMain()
local ui=require("ui/uimanager")
local fs=require("libs/libkoreader-lfs")
local saved={show=ui.show,close=ui.close,nextTick=ui.nextTick,scheduleIn=ui.scheduleIn,attributes=fs.attributes,
 menu=package.loaded["ui/widget/menu"],docsettings=package.loaded["docsettings"]}
local shown,closed={},{}
ui.show=function(_,w)shown[#shown+1]=w end
ui.close=function(_,w)closed[#closed+1]=w end
ui.nextTick=function(_,fn)fn()end
ui.scheduleIn=function()end
fs.attributes=function(p,key)if p=="/k/missing.epub" then return nil end;return key and "file" or {mode="file"} end
package.loaded["ui/widget/menu"]={new=function(_,o)return o end}
local sidecars={
 ["/k/older.epub"]={{text="An older passage",drawer="lighten",pos0="/body/p[2]",datetime="2026-11-01 09:00:00"}},
 ["/k/missing.epub"]={{text="Not on the Kindle",drawer="lighten",pos0="x",datetime="2026-12-20 09:00:00"}},
}
package.loaded["docsettings"]={open=function(_,path)return {readSetting=function(_,key)assert(key=="annotations");return sidecars[path]end}end}
local events,opened={},nil
local open_annotations={{text="Live passage",drawer="lighten",pos0="/body/p[9]",datetime="2026-12-10 10:00:00",note="mine",chapter="Nine"},
 {page="/body/p[1]",text="in One"}}
local c=setmetatable({settings={readSetting=function(_,k,d)return d end,saveSetting=function()end,flush=function()end},
 bindings={["/k/open.epub"]={syncId="open"},["/k/older.epub"]={syncId="older"},["/k/missing.epub"]={syncId="gone"}},
 cachedLibrary=function()return {{syncId="open",title="Open Book"},{syncId="older",title="Older Book",author="A"}} end,
 ui={document={file="/k/open.epub"},annotation={annotations=open_annotations},
  handleEvent=function(_,e)events[#events+1]=e end,link={addCurrentLocationToStack=function()events.stacked=true end}},
 onReadingResumed=function()events.resumed=true end,
 openBook=function(_,book,path)opened={book=book,path=path}end},{__index=plugin})
local menu=c:highlightsPage()
assert(menu and shown[#shown]==menu and menu.title=="Highlights · 2 in 2 books",tostring(menu and menu.title))
assert(menu.item_table[1].text=="Open Book" and menu.item_table[1].mandatory=="1 highlight · 1 note","newest book first, live annotations used")
assert(menu.item_table[2].text=="Older Book" and #menu.item_table[2].sub_item_table==1)
-- A passage: a preview over the list; KOReader's close after a choice keeps the list open.
local passage=menu.item_table[1].sub_item_table[1]
assert(passage.text=="Live passage" and passage.mandatory=="✎")
menu:onMenuChoice(passage);menu.close_callback()
local preview=shown[#shown]
assert(preview~=menu and preview.text:find("Nine",1,true) and preview.text:find("✎ mine",1,true),"Preview lacks chapter or note")
for _,w in ipairs(closed)do assert(w~=menu,"The list closed when a passage was previewed")end
-- Go to highlight in the open book: the list and Desk close, the reader goes there and resumes.
c.close_desk=function()events.desk_closed=true end
preview.ok_callback()
assert(closed[#closed]==menu and events.desk_closed and events.resumed and events.stacked)
assert(events[1][1]=="GotoXPointer" and events[1][2]=="/body/p[9]",tostring(events[1] and events[1][1]))
-- Another book: opened, then once ready the passage is shown without the cloud position question.
events={};c.close_desk=nil
menu=c:highlightsPage();menu:onMenuChoice(menu.item_table[2].sub_item_table[1]);shown[#shown].ok_callback()
assert(opened and opened.path=="/k/older.epub" and opened.book.syncId=="older")
for _,name in ipairs({"keepWifi","scheduleReadingLight","resetSessionProgress","startReadingTimer","rememberObservedPosition",
  "scheduleAutoSync","scheduleHighlightPull","applyTopBarChoice","installStatusItems","offerReaderTips"})do c[name]=function()end end
c.ui.document={file="/k/older.epub"}
c:onReaderReady()
assert(events[1] and events[1][1]=="GotoXPointer" and events[1][2]=="/body/p[2]","The opened book did not go to the passage")
events={};c:onReaderReady();assert(#events==0,"The jump was repeated on the next opening")
-- A jump whose opening never happened (cancelled, failed) is dropped, not used days later.
do
 c.bindings={["/k/older.epub"]={syncId="older"}}
 c.ui.document={file="/k/open.epub"}
 menu=c:highlightsPage();menu:onMenuChoice(menu.item_table[1].sub_item_table[1]);shown[#shown].ok_callback()
 assert(opened.path=="/k/older.epub")
 local real_time=os.time;local later=real_time()+300
 os.time=function(t)if t then return real_time(t)end;return later end
 events={};c.ui.document={file="/k/older.epub"};c:onReaderReady()
 os.time=real_time
 assert(#events==0,"A stale jump moved the reader")
end
-- PDF passages go to their page.
events={};c:gotoHighlight({pos0={page=7,x=1,y=2},page=7})
assert(events[1][1]=="GotoPage" and events[1][2]==7)
-- Nothing highlighted: a message, no empty page.
c.bindings={};local before=#shown;assert(c:highlightsPage()==nil and #shown==before+1 and shown[#shown].text:find("No highlights yet",1,true))
ui.show,ui.close,ui.nextTick,ui.scheduleIn,fs.attributes=saved.show,saved.close,saved.nextTick,saved.scheduleIn,saved.attributes
package.loaded["ui/widget/menu"],package.loaded["docsettings"]=saved.menu,saved.docsettings
print("PASS: Highlights page lists this Kindle's passages, previews without closing and goes to the passage")

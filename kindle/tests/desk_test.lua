local saved_ui=package.loaded["ui/uimanager"]
local shown,closed={},{}
local next_tick
package.loaded["ui/uimanager"]={show=function(_,p)shown[#shown+1]=p end,close=function(_,p)closed[#closed+1]=p end,
 nextTick=function(_,fn)next_tick=fn end}
local desk=LoadDesk()
local available=1400
local Page={availableHeight=function()return available end,
 measure=function(rows)local h=0;for _,r in ipairs(rows)do h=h+r[1].height end;return h end,
 new=function(_,p)return p end}
local events={}
local controller={bindings={},panel_class=Page,bookPath=function(_,b)return b.syncId end,
 isDownloaded=function(_,p)return p=="reading" end,
 deskReadingStats=function()return {today=1200,session=300,days={{label="Mon",seconds=1200},{label="Tue"}}}end,
 lastSyncText=function()return "Last sync 12:30" end,statusSync=function()return "2 unsent"end,
 browse=function(self)events.library=self.library_view or true end,
 connectionMenu=function()events.connection=true end,refresh=function()events.refresh=true end,
 openBook=function(_,b,_,ready)events.open=b.syncId;events.ready=ready end,bookDetails=function(_,b)events.details=b.syncId end,
 quickPanel=function()events.status=true end,onReadingResumed=function()events.resumed=(events.resumed or 0)+1 end}
local books={{syncId="reading",title="Current book",author="Writer",format="EPUB",lastReadAt=10,readingPercent=.52},
 {syncId="finished",title="Finished",format="PDF",lastReadAt=20,readingPercent=1},
 {syncId="q",title="Next book",format="EPUB",readNextAddedAt=30,readingPercent=0}}
local function show()desk.show(controller,books,Library);return shown[#shown]end
local function find(p,id)
 for _,row in ipairs(p.buttons)do for _,b in ipairs(row)do if b.id==id then return b end end end
end
local p=show()
assert(p.title=="Vayana · Desk" and p.subtitle=="On this Kindle")
assert(p.bottom_navigation and p.buttons[#p.buttons][1].text=="Library" and p.buttons[#p.buttons][2].text=="Connection")
assert(find(p,"desk-current").text:find("52%%") and not find(p,"desk-current").text:find("Finished",1,true))
assert(find(p,"desk-week").text:find("Tue —",1,true),"Unknown history was shown as zero")
find(p,"desk-current").callback();assert(events.open=="reading" and not events.resumed and #closed==0,"Opening hid Desk before the reader was ready")
events.ready();assert(#closed==1)
p=show();p.buttons[#p.buttons][1].callback();assert(events.library and not events.resumed,"Desk navigation resumed reading")
p=show();find(p,"desk-next-1").callback();assert(events.details=="q")
p=show();p.buttons[4][1].callback();assert(events.library.filter=="readnext" and events.library.query=="")
p=show()
local closed_before_sync=#closed
p.buttons[#p.buttons-1][2].callback()
assert(events.refresh and events.resumed==1 and #closed==closed_before_sync,"Sync hid Desk or resumed the underlying reader")
-- A failed/cancelled refresh leaves the page in place; a completed one replaces it once.
assert(controller.close_desk)
local previous=p
p=show()
assert(closed[#closed]==previous and #closed==closed_before_sync+1,"Refreshing stacked Desk pages")
p.close_callback();assert(events.resumed==2)
-- Compact screens retain navigation, the current book and sync; optional sections must fit.
available=650;p=show()
assert(Page.measure(p.buttons)<=available and find(p,"desk-current") and not find(p,"desk-week"))
assert(p.buttons[#p.buttons][2].text=="Connection" and p.buttons[#p.buttons-1][2].text=="Sync library")
-- Empty libraries still open Desk without forcing a network request.
desk.show(controller,{},Library);p=shown[#shown]
assert(p.buttons[1][1].text:find("WELCOME",1,true))
-- A late cover completion must not reopen Desk after leaving it.
available=1400
local completed,stillOpen
controller.loadCovers=function(_,visible,done,all,open)
 completed=done;stillOpen=open;assert(#visible==2 and all==nil,"Desk requested a background fill of the whole library")
end
p=show();next_tick();p.buttons[#p.buttons][1].callback()
local count=#shown
assert(not stillOpen());completed();assert(#shown==count,"Late cover callback reopened Desk")
-- A cover redraw must not scan a large library or repeat filtering, stats and layout work.
local checks,selects,stats_calls,measurements=0,0,0,0
local counted={};for k,v in pairs(Library)do counted[k]=v end
counted.select=function(...)selects=selects+1;return Library.select(...)end
local original_measure=Page.measure
Page.measure=function(rows)measurements=measurements+1;return original_measure(rows)end
controller.isDownloaded=function(_,path)checks=checks+1;return path=="reading"end
local original_stats=controller.deskReadingStats
controller.deskReadingStats=function(...)stats_calls=stats_calls+1;return original_stats(...)end
local large={};for _,b in ipairs(books)do large[#large+1]=b end
for i=1,1000 do large[#large+1]={syncId="unseen-"..i,title="Unread "..i,format="EPUB",readingPercent=0}end
desk.show(controller,large,counted);next_tick()
assert(checks==2 and selects==2 and stats_calls==1,"Desk scanned the library for download status")
local first_measurements=measurements
completed();next_tick()
assert(checks==2 and selects==2 and stats_calls==1 and measurements==first_measurements,
 "Cover redraw repeated filesystem, selection, history or layout work")
desk.show(controller,large,counted)
assert(checks==4 and stats_calls==2,"A fresh open reused stale download/history data")
Page.measure=original_measure
package.loaded["ui/uimanager"]=saved_ui
print("PASS: Desk resume, Library navigation, queue, sync, compact layout and stale cover callbacks")
print("PASS: 1,003-book Desk probes only two displayed books; cover redraw repeats no selection or measurement work")

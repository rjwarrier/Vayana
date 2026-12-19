local plugin=LoadMain()
local ui=require("ui/uimanager")
local saved_show,saved_close=ui.show,ui.close
local shown,closed,events=nil,nil,{}
ui.show=function(_,p)shown=p end;ui.close=function(_,p)closed=p end
local c=setmetatable({deviceName=function()return "Paperwhite"end,
 onReadingPaused=function()events.paused=true end,onReadingResumed=function()events.resumed=true end,
 autoEnabled=function()return true end,autoMinutes=function()return 10 end,
 highlightsEnabled=function()return true end,goodreadsEnabled=function()return false end,
 prefetchEnabled=function()return true end,bulkButton=function(_,kind)return kind end,
 showDesk=function()events.desk=true end,browse=function()events.library=true end},{__index=plugin})
c.vayana_page="desk";c:connectionMenu()
assert(shown.buttons[1][1].text=="Close" and shown.buttons[1][1].id=="close","Close is not visible in the first row")
local dialog=shown;shown.buttons[1][1].callback()
assert(closed==dialog and events.desk and not events.resumed)
events={};c.vayana_page="library";c:connectionMenu();shown.buttons[1][1].callback();assert(events.library)
events={};c.vayana_page=nil;c:connectionMenu();shown.buttons[1][1].callback();assert(events.resumed)
ui.show,ui.close=saved_show,saved_close
print("PASS: Connection Close is visible immediately and returns to Desk, Library or the reader")

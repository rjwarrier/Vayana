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
-- Every option of the Connection dialog is on the Settings page (Close and Back to library are the
-- page's close button and tab bar).
c.storageUsage=function()return "78 MB on Kindle"end;c.gestureManager=function()return nil end
c.aboutInfo=function()return {connection="connected"}end;c.selfTestPassed=function()return true end
c.wifiOffEnabled=function()return false end;c.cornerShortcutOn=function()return false end
c.classicLayout=function()return false end;c.readingLightLabel=function()return "Reading light: 6"end
c.bulkKind=function()return nil end
local goal_data={}
c.settings={readSetting=function(_,k,d)if goal_data[k]==nil then return d end;return goal_data[k]end,
 saveSetting=function(_,k,v)goal_data[k]=v end,flush=function()end}
local labels={}
for _,section in ipairs({"connection","sync","downloads","display","about"})do
 for _,row in ipairs(c:settingsRows(section))do
  labels[row.label]=row
  if row.value then assert(type(row.value())=="string","Settings value is not text: "..row.label)end
 end
end
for _,label in ipairs({"Automatic reading sync","Upload interval","Highlight sync","Goodreads popular highlights",
  "Download books I'm reading","Download all covers","Download all books","Remove finished downloads","Sync status",
  "Device name","Import Android sync setup","Check companion","Lock connection for this session","Forget saved connection",
  "About Vayana for Kindle","Wi-Fi off after closing a book","Reading light","Status bar","Customization",
  "Hold top-right corner opens Vayana","Classic Desk and Library layout","All Vayana settings"})do
 assert(labels[label],"Settings is missing "..label)
end
assert(labels["Daily reading goal"] and labels["Daily reading goal"].value()=="Off","Settings is missing the daily goal")
goal_data.reading_days={["2000-01-01"]=600}
local refreshes=0
c.vayana_page="settings";c.live_panel={refreshValues=function()refreshes=refreshes+1 end}
local function choose(row,text)
 row.action()
 local picker=shown
 for _,buttons in ipairs(picker.buttons)do for _,button in ipairs(buttons)do
  if button.text==text then button.callback();assert(closed==picker);return end
 end end
 error("No picker option: "..text)
end
labels["Daily reading goal"].action()
assert(goal_data.daily_goal_minutes==nil and shown.buttons[1][1].text=="✓ Off","Opening the picker changed the goal or lost the current selection")
shown.buttons[#shown.buttons][1].callback();assert(goal_data.daily_goal_minutes==nil,"Cancel changed the goal")
choose(labels["Daily reading goal"],"10 minutes");assert(labels["Daily reading goal"].value()=="10 min" and goal_data.daily_goal_minutes==10 and refreshes==1)
assert(goal_data.reading_streak and goal_data.reading_streak.day=="2000-01-01","A new goal did not recount the kept days")
-- A streak already running keeps its days when the goal changes (its older totals are gone).
goal_data.reading_streak={count=30,day="2000-01-01"}
choose(labels["Daily reading goal"],"20 minutes")
assert(goal_data.reading_streak.count==30 and goal_data.daily_goal_minutes==20,"Changing the goal cut a long streak")
c.autoMinutes=nil;c.scheduleAutoSync=function()events.scheduled=true end;c.message=function()end
choose(labels["Upload interval"],"30 minutes")
assert(goal_data.auto_sync_minutes==30 and labels["Upload interval"].value()=="30 min" and events.scheduled,"Upload picker did not save and apply 30 minutes")
labels["Upload interval"].action();assert(shown.buttons[4][1].text=="✓ 30 minutes")
shown.buttons[#shown.buttons][1].callback();assert(goal_data.auto_sync_minutes==30,"Cancel changed the upload interval")
assert(labels["Hold top-right corner opens Vayana"].enabled==false,"Corner shortcut offered without the gesture manager")
assert(labels["Download all books"].value()=="Start" and labels["Reading light"].value()=="6")
-- Forget asks first.
local asked;ui.show=function(_,p)asked=p end;c.forgetConnection=function()error("forgot without asking")end
labels["Forget saved connection"].action();assert(asked and asked.ok_text=="Forget")
ui.show,ui.close=saved_show,saved_close
print("PASS: Connection Close is visible immediately and returns to Desk, Library or the reader")
print("PASS: Settings sections hold every Connection option and the main Vayana switches; Forget asks first")

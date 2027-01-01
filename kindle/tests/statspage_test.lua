-- The statistics page's data and ways in and out, and the card over KOReader's sleep screen.
local saved={}
local function put(name,value)saved[name]=package.loaded[name];package.loaded[name]=value end
local plugin=LoadMain()
local ui=require("ui/uimanager")
local old_show,old_close,old_tick,old_time,old_global=ui.show,ui.close,ui.nextTick,os.time,G_reader_settings
local stack,log={}, {}
ui.show=function(_,w)stack[#stack+1]=w end
ui.close=function(_,w)for i=#stack,1,-1 do if stack[i]==w then table.remove(stack,i);if w.model and w.model.on_closed then w.model.on_closed()end end end end
ui.nextTick=function(_,fn)fn()end
local now=old_time{year=2026,month=12,day=28,hour=12}
os.time=function(t)if t then return old_time(t)end;return now end
local values={daily_goal_minutes=0,reading_days={["2026-12-28"]=1200,["2026-12-27"]=600},
 desk_synced_history={repository="r",device="K",synced_at=now,days={["2026-12-26"]={}},others={["2026-12-26"]={seconds=900,kindles={}}},deleted={},resets={},prior={count=0}},repository_key="r",
 reading_streak={count=2,day="2026-12-28"}}
local history={days={["2026-10-05"]=3000,["2026-10-06"]=60,["2026-10-07"]=60,["2026-10-08"]=60,["2026-10-09"]=60},
 finished={{syncId="paper",title="Paper",author="A",finishedReadingAt=old_time{year=2026,month=3,day=9,hour=12}*1000.0}}}
local messages,went={}, {}
local covers
local c=setmetatable({cache_dir="cache",ui={},settings={readSetting=function(_,k,d)if values[k]==nil then return d end;return values[k]end,
  saveSetting=function(_,k,v)values[k]=v end,flush=function()end},deviceName=function()return "K"end,readingHistory=function()return history end,
 rememberReadingDay=function()end,classicLayout=function()return false end,librarySyncLabel=function()return "Sync"end,onReadingPaused=function()end,
 coverPath=function()end,loadCovers=function(_,books)covers=#books end,message=function(_,t)messages[#messages+1]=t end,logError=function(_,t)log[#log+1]=t end,
 cachedLibrary=function()return {{syncId="ebook",title="Ebook",finishedReadingAt=old_time{year=2026,month=12,day=2,hour=12}*1000.0},{syncId="now",title="Now"}}end,
 showDesk=function(s)went[#went+1]="desk";s.vayana_page="desk"end,browse=function()went[#went+1]="library"end,settingsPage=function(_,section)went[#went+1]="settings "..tostring(section)end,
 bookDetails=function(s,b)went[#went+1]="book "..b.syncId.." "..tostring(s.vayana_page)end,syncLibrary=function()end,
 redesignModule=function()return {STATS_COVERS=8,stats=function(m)return {model=m}end,sleepOverlay=function(picture,m)return {picture=picture,model=m}end}end},{__index=plugin})
local function top()return stack[#stack] and stack[#stack].model end
c.vayana_page="desk";local desk_closed=0;c.close_desk=function()desk_closed=desk_closed+1;c.close_desk=nil end
c:statsPage()
local m=top()
assert(#stack==1 and desk_closed==1 and c.vayana_page=="stats" and c.live_panel==stack[1])
assert(m.month.title=="December 2026" and m.month.seconds==2700 and m.month.read_days==3,"Other devices' days are missing: "..m.month.seconds)
assert(m.streak==3 and m.longest==5 and m.subtitle=="All devices as of 12:00" and not m.note,m.streak.." "..m.longest)
assert(m.finished==2 and #m.books==2 and m.books[1].title=="Ebook" and covers==2)
assert(m.on_previous and not m.on_next,"Showed months to come")
m.on_previous();assert(#stack==1 and top().month.title=="November 2026" and top().on_next and c.vayana_page=="stats" and c.live_panel==stack[1])
top().on_previous();assert(top().month.seconds==3240 and not top().on_previous,"Went back before the first reading")
m=top();m.books[2].on_tap();assert(#stack==1 and messages[#messages]:find("Finished 09 Mar 2026",1,true),"A paper book opened a page")
m.books[1].on_tap();assert(#stack==0 and went[#went]=="book ebook desk")
c.vayana_page="desk";c:statsPage();top().on_close();assert(#stack==0 and went[#went]=="desk" and not c.close_stats)
c.vayana_page="settings";c:statsPage();top().on_previous();top().on_close();assert(#stack==0 and went[#went]=="settings display","Changing the month lost the way back")
c.vayana_page="desk";c:statsPage();top().on_all();assert(#stack==0 and went[#went]=="library" and c.library_view.filter=="finished")
c.vayana_page="desk";c:statsPage();for _,tab in ipairs(top().tabs)do if tab.id=="library" then tab.callback()end end;assert(#stack==0 and went[#went]=="library")
history=nil;c.vayana_page="desk";c:statsPage();assert(top().note and not top().on_previous and top().finished==1);top().on_close()
c.classicLayout=function()return true end;c:statsPage();assert(#stack==0 and messages[#messages]:find("Longest streak: 3 days",1,true));c.classicLayout=function()return false end
assert(#log==0,log[1])
print("PASS: statistics page counts every device, keeps its way back over months and opens books and Library")

-- The sleep card: only over a cover, only when chosen, once per sleep; any failure leaves KOReader's screen.
local g={screensaver_type="cover",lastfile="/b/last.epub"}
G_reader_settings={readSetting=function(_,k)return g[k]end,saveSetting=function(_,k,v)g[k]=v end,flush=function()end}
local shows=0
local saver={show=function(self)shows=shows+1;self.screensaver_widget={{"picture"}};return "shown"end}
put("ui/screensaver",saver)
local doc={percent_finished=.42,doc_props={title="Last"},annotations={{drawer="lighten",text="First words",page=1,pos0="a"},{drawer="lighten",text="Second words",page=2,pos0="b"}}}
put("docsettings",{open=function()return {readSetting=function(_,k)return doc[k]end}end})
local function sleep(kind,prefix)saver.screensaver_type,saver.prefix=kind or "cover",prefix or "";assert(saver:show()=="shown");return saver.screensaver_widget[1][1]end
c.bindings={};c:installSleepCard();assert(not saver.vayana_card and sleep()=="picture","The card was installed without being chosen")
values.sleep_details="both";c:installSleepCard();c:installSleepCard();shows=0
local card=sleep();assert(shows==1 and card.picture=="picture" and card.model.title=="Last" and card.model.percent==42 and card.model.streak==3)
values.sleep_details="progress";card=sleep();assert(card.model.percent==42 and not card.model.streak)
values.sleep_details="streak";card=sleep();assert(card.model.streak==3 and not card.model.percent)
-- The session being read counts before the card is drawn: KOReader pauses it only afterwards.
local counted=c.rememberReadingDay
c.reading_timer={};c.checkpointReadingTime=function(_,activity,pause)assert(activity==false and not pause);values.reading_today={fresh=true}end
c.rememberReadingDay=function(_,today)if today and today.fresh then values.reading_streak={count=40,day="2026-12-28"}end end
values.sleep_details="streak";assert(sleep().model.streak==40,"The card showed yesterday's streak")
c.reading_timer,c.checkpointReadingTime,c.rememberReadingDay,values.reading_today=nil,nil,counted,nil
values.sleep_details="quote";local a,b=sleep().model.quote,sleep().model.quote;assert(a~=b and (a=="First words" or a=="Second words") and sleep().model.quote==a,"Highlights do not take turns")
doc.annotations=nil;assert(sleep().model.percent==42,"A book without highlights got an empty card")
assert(sleep("disable")=="picture" and sleep("cover","poweroff_")=="picture")
g.screensaver_type="disable";assert(sleep()=="picture");g.screensaver_type="cover"
-- The open book: its page, and the time left at this reader's pace.
c.ui={document={file="/b/open.epub",getPageCount=function()return 200 end},doc_props={display_title="Open"},annotation={annotations={}}}
c.quickPanelPages=function()return 50 end;c.timeLeft=function()return 60,5400 end;values.sleep_details="progress"
card=sleep();assert(card.model.title=="Open" and card.model.percent==25 and card.model.time_left=="About 1 h 30 min left")
-- Today's reading beside it: without a goal, with one, with the other devices, and nothing before the first minute.
assert(not card.model.today,"An unread day was mentioned")
values.reading_today={day="2026-12-28",sessions={a=780}}
assert(sleep().model.today=="13m read today",tostring(sleep().model.today))
values.daily_goal_minutes=20;assert(sleep().model.today=="13 of 20 min today")
values.desk_synced_history.others["2026-12-28"]={seconds=600,kindles={}};assert(sleep().model.today=="Goal reached · 20 min today","The goal left out the other devices")
assert(c:deskReadingStats(now).goal_text==sleep().model.today,"Desk and the sleep screen disagree")
local text=c.todayText;c.todayText=function()error("x")end;assert(sleep().model.percent==25 and not sleep().model.today);c.todayText=text
values.sleep_details="both";assert(sleep().model.today and sleep().model.streak);values.sleep_details="progress"
c.redesignModule=function()error("broken")end;assert(sleep()=="picture" and log[#log]:find("Sleep screen",1,true),"A failure reached KOReader")
values.sleep_details="none";assert(sleep()=="picture")
-- Choosing a card turns the cover on.
local pick;g.screensaver_type="disable";put("device",{supportsScreensaver=function()return true end})
c.settingPicker=function(_,_,choices,_,label,select)for _,v in ipairs(choices)do assert(type(label(v))=="string")end;pick=select end
c:chooseSleepDetails();pick("streak");assert(values.sleep_details=="streak" and g.screensaver_type=="cover")
print("PASS: sleep screen card shows progress, streak or highlights over the cover only, and never breaks KOReader's screen")

ui.show,ui.close,ui.nextTick,os.time,G_reader_settings=old_show,old_close,old_tick,old_time,old_global
for name in pairs({["ui/screensaver"]=1,docsettings=1,device=1})do package.loaded[name]=saved[name]end

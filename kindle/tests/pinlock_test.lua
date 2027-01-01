-- Vayana's PIN and the sleep-screen cover, through the plugin's own code with a fake screen and storage.
local function sha(text)
 local a,b=7,11
 for i=1,#text do a=(a*31+text:byte(i))%1000003;b=(b*37+text:byte(i)+a)%1000033 end
 return (string.format("%08x%08x",a,b)):rep(4)
end
local salts=0
local crypto={sha256=sha,randomId=function()salts=salts+1;return "salt"..salts end}

-- Rules
for _,bad in ipairs({"","123","123456789","12a4"," 1234"})do assert(not PinLock.valid(bad),"Accepted PIN "..bad)end
assert(not PinLock.valid(nil) and PinLock.valid("0000") and PinLock.valid("12345678"))
local r=PinLock.create("0420",crypto)
assert(PinLock.validRecord(r) and r.ask=="sleep")
for _,value in pairs(r)do assert(value~="0420","The PIN itself was saved")end
assert(PinLock.create("0420",crypto).hash~=r.hash,"The same PIN gave the same hash twice")
assert(PinLock.check(r,"0420",crypto,1000))
local ok,why=PinLock.check(r,"",crypto,1000)
assert(not ok and why=="Enter 4 to 8 digits." and r.failed==0,"An empty OK counted as a wrong try")
for i=1,4 do ok,why=PinLock.check(r,"9999",crypto,1000);assert(not ok and why=="Wrong PIN. Try again.")end
ok,why=PinLock.check(r,"9999",crypto,1000);assert(not ok and why:find("30 seconds",1,true),why)
ok=PinLock.check(r,"0420",crypto,1029);assert(not ok,"The right PIN skipped the wait")
ok,why=PinLock.check(r,"9999",crypto,1030);assert(not ok and why:find("1 minute.",1,true),why)
for i=1,20 do PinLock.check(r,"9999",crypto,100000*i)end
assert(r.wait_until-2000000==900,"The wait grew past 15 minutes")
assert(PinLock.wait(r,5)==900,"A clock set back locked the reader out for longer")
assert(PinLock.check(r,"0420",crypto,2000900) and r.failed==0 and not r.wait_until)
assert(PinLock.asksAfter({ask="sleep"},0) and not PinLock.asksAfter({ask="start"},99999))
assert(not PinLock.asksAfter({ask="long"},899) and PinLock.asksAfter({ask="long"},900) and PinLock.asksAfter({ask="long"},-5))
for _,bad in ipairs({{},{version=1,salt="s",hash="short",rounds=1},{version=1,salt="s",hash=("a"):rep(64),rounds=1e9}})do
 assert(not PinLock.validRecord(bad))end

-- The plugin
local saved,files,values={}, {}, {}
local function put(name,value)saved[name]=package.loaded[name];package.loaded[name]=value end
local stack={}
local ui={_window_stack=stack,scheduleIn=function()end,unschedule=function()end,setDirty=function()end,
 nextTick=function(_,fn)fn()end,show=function(_,w)stack[#stack+1]={widget=w}end,
 close=function(_,w)for i=#stack,1,-1 do if stack[i].widget==w then table.remove(stack,i)end end end}
put("ui/uimanager",ui)
local serial,encoded=0,{}
put("json",{encode=function(v)serial=serial+1;local copy={};for k,x in pairs(v)do copy[k]=x end;encoded["j"..serial]=copy;return "j"..serial end,
 decode=function(t)local copy={};for k,x in pairs(assert(encoded[t],"bad json"))do copy[k]=x end;return copy end})
put("libs/libkoreader-lfs",{attributes=function(p)return files[p] and "file" or nil end})
local ads=false
put("device",{supportsScreensaver=function()return not ads end})
local old_open,old_rename,old_remove,old_dofile,old_time,old_global=io.open,os.rename,os.remove,dofile,os.time,G_reader_settings
io.open=function(p,mode)
 if mode=="wb" then return {write=function(_,t)files[p]=t;return true end,close=function()return true end}end
 return files[p] and {read=function()return files[p]end,close=function()end} or nil
end
os.rename=function(a,b)files[b],files[a]=files[a],nil;return true end
os.remove=function(p)files[p]=nil;return true end
local now=50000
os.time=function()return now end
local loaded={protocol=Protocol,cfi=CFI,library=Library,autosync=AutoSync,readingtime=ReadingTime,deskhistory=DeskHistory,
 battery=Battery,goal=Goal,readingstyle=ReadingStyle,dictionaries=Dictionaries,wordlookup=WordLookup,malayalamfonts=MalayalamFonts,pinlock=PinLock,readingstats=ReadingStats,
 highlightlist=HighlightList,highlights=Highlights,placement=Placement,bulk=Bulk,about=About,_meta={version="test"},
 crypto=crypto,github={},zip={},connection={},covers={},home={},aboutview={},slicecache={new=function()return {}end}}
dofile=function(path)local name=path:match("([%w_]+)%.lua$");return assert(loaded[name],"Unexpected file load: "..path)end
-- A fresh copy of the plugin, as after restarting KOReader.
local function start()
 package.loaded.main_for_test=nil
 return LoadMain()
end
local opened,events,messages={}, {}, {}
local function controller(plugin,fields)
 local c={settings={readSetting=function(_,k,d)if values[k]==nil then return d end;return values[k]end,
   saveSetting=function(_,k,v)values[k]=v end,flush=function()end},
  ui={handleEvent=function(_,e)events[#events+1]=e end},currentBinding=function()end,
  message=function(_,t)messages[#messages+1]=t end,logError=function(_,t)error("Logged: "..t)end,friendlyError=function(_,t)return tostring(t)end,
  refreshSettingsValues=function()end,redesignModule=function()return {pinPage=function(m)
   local p={model=m};p.back=function()ui:close(p);m.on_cancel()end;return p end}end}
 for k,v in pairs(fields or {})do c[k]=v end
 return setmetatable(c,{__index=plugin})
end
local function top()return stack[#stack] and stack[#stack].widget end
local function clear()for i=#stack,1,-1 do stack[i]=nil end end

local plugin=start()
local c=controller(plugin)
assert(not c:pinLocked(),"Locked without a PIN")
-- Choosing: too short, a mismatch, then saved; Vayana stays open for the person who set it.
c:pinSettings()
assert(top().model.title=="Choose a Vayana PIN" and top().model.on_submit("12")=="Use 4 to 8 digits.")
top().model.on_submit("1234");assert(top().model.title=="Enter the PIN again" and #stack==1)
top().model.on_submit("1235");assert(top().model.message:find("different",1,true) and not c:pinRecord())
top().model.on_submit("1234");top().model.on_submit("1234")
assert(#stack==0 and files["settings/vayana-pin.json"] and not c:pinLocked() and messages[#messages]:find("vayana-pin.json",1,true))

-- After a restart every way in asks first, then goes on with what was asked for.
plugin=start();c=controller(plugin)
assert(c:pinLocked())
local ways={"showDesk","browse","settingsPage","connectionMenu","showSettingsMenu","quickPanel","bookDetails",
 "highlightsPage","batteryPage","statsPage","about","aboutPage","openBook"}
for _,name in ipairs(ways)do
 c[name](c,"argument");assert(top() and top().model.title=="Vayana is locked",name.." opened while locked")
 top().back();assert(#stack==0 and c:pinLocked(),name.." left something open")
end
local menu={};c.settingsItems=function()return {{text="All"}}end;c:addToMainMenu(menu)
local rows=menu.vayana.sub_item_table_func();assert(#rows==1 and rows[1].text=="Unlock Vayana")
-- Wrong tries survive a restart.
for i=1,5 do c:askPin{run=function()opened.wrong=true end};assert(top().model.on_submit("9999")~=true);clear();end
plugin=start();c=controller(plugin)
c:askPin{run=function()opened.now=true end}
assert(top().model.on_submit("1234"):find("Too many",1,true) and not opened.now,"Restarting skipped the wait")
now=now+31
assert(top().model.on_submit("1234")==true and opened.now and not opened.wrong and #stack==0 and not c:pinLocked())
assert(menu.vayana and (function()local m={};c.settingsItems=function()return {{text="All"},{text="B"}}end;c:addToMainMenu(m);return #m.vayana.sub_item_table_func()end)()==2)

-- Sleep: over a Vayana page, a Vayana book, another book, and a menu of Vayana's.
local function sleep(who,seconds)
 local slept=now
 for _,name in ipairs({"recordBattery","cancelReadingLight","checkpointReadingTime","cancelHighlightTasks","queueCurrentPosition",
  "savePending","stopAutomaticWorker","stopBackground","scheduleBattery","resetSessionProgress","scheduleReadingLight","startReadingTimer",
  "scheduleAutoSync","bulkKind","scanHighlights"})do who[name]=function()end end
 who:onSuspend();now=slept+seconds;who:onResume()
end
local function unlock()if c:pinLocked()then c:askPin{};assert(top().model.on_submit("1234")==true)end end
local desk={vayana_window=true};ui:show(desk)
sleep(c,60);assert(top()~=desk and top().model.cancel_text=="Close Vayana","Desk was readable after sleep")
sleep(c,60);assert(#stack==2,"A second sleep stacked keypads")
top().model.on_submit("1234");assert(top()==desk and #stack==1,"Unlocking did not return to Desk")
sleep(c,60);top().back();assert(#stack==0,"Leaving the keypad showed Desk")
unlock()
local book=controller(plugin,{ui={document={file="b"},handleEvent=function(_,e)events[#events+1]=e end},currentBinding=function()return {}end,
 reader_ready=true})
local paused=0
book.onReadingPaused=function(s)s.reading_paused=true;paused=paused+1 end
book.onReadingResumed=function(s)s.reading_paused=false;paused=paused-1 end
sleep(book,60);assert(top().model.cancel_text=="Close book" and book.reading_paused,"A Vayana book was readable after sleep")
top().model.on_submit("1234");assert(#stack==0 and paused==0 and not book.reading_paused,"Reading time stayed paused")
sleep(book,60);top().back();assert(#events==1 and #stack==0,"The book stayed open behind the keypad")
unlock();book.currentBinding=function()end
sleep(book,60);assert(#stack==0 and book:pinLocked(),"A book that is not Vayana's was covered")
unlock();ui:show(desk);book.reading_paused=true
sleep(book,60);top().back();assert(#stack==0 and not book.reading_paused,"Reading time stopped in the other book")
-- When to ask.
local record=c:pinRecord()
unlock();record.ask="long";ui:show(desk)
sleep(c,899);assert(top()==desk,"Asked after a short sleep");sleep(c,900);assert(top()~=desk);top().model.on_submit("1234")
record.ask="start";sleep(c,99999);assert(top()==desk and not c:pinLocked());clear()
-- The keypad on the sleep screen's cover.
do
 record.ask="sleep"
 local g={screensaver_type="cover"}
 G_reader_settings={readSetting=function(_,k)return g[k]end,saveSetting=function(_,k,v)g[k]=v end,flush=function()end}
 local made,painted=0,0
 put("ffi/blitbuffer",{COLOR_WHITE=255,new=function(w,h,kind)assert(w==1072 and h==1448 and kind=="grey");made=made+1;return {fill=function()end,n=made}end})
 package.loaded.device.screen={getWidth=function()return 1072 end,getHeight=function()return 1448 end,bb={getType=function()return "grey"end}}
 local saver={screensaver_type="cover",prefix="",show=function(s)s.screensaver_widget={{"picture",paintTo=function()painted=painted+1 end}}end}
 put("ui/screensaver",saver)
 local reader=controller(plugin,{ui={document={file="b"},handleEvent=function(_,e)events[#events+1]=e end},currentBinding=function()return {}end,reader_ready=true,
  onReadingPaused=function(s)s.reading_paused=true end,onReadingResumed=function(s)s.reading_paused=false end,
  redesignModule=function()return {pinPage=function(m)local p={model=m,on_cover=m.cover~=nil,shown=0}
   p.showKeypad=function(q)q.shown=q.shown+1 end;return p end}end})
 local function night()saver:show();sleep(reader,60)end
 c:askPin{};top().model.on_submit("1234");clear()
 reader:installSleepCard();assert(saver.vayana_card,"The cover is not kept without a card on it")
 night();assert(made==1 and painted==1 and top().model.cover.bb.n==1 and top().model.cover.w==1072 and top().model.cancel_text=="Close book")
 -- Asleep again with the keypad open: the same page, keypad showing, no second copy.
 local page=top();night();assert(top()==page and page.shown==1 and made==1 and #stack==1)
 page.model.on_submit("1234");assert(#stack==0 and not reader.reading_paused and not reader:pinLocked())
 -- No copy when no PIN will be asked for, when the sleep screen is another one, or for power off.
 g.screensaver_type="disable";night();assert(made==1 and top().model.cover==nil);top().model.on_submit("1234");g.screensaver_type="cover"
 saver.prefix="poweroff_";night();assert(made==1 and top().model.cover==nil);top().model.on_submit("1234");saver.prefix=""
 record.ask="start";night();assert(made==1 and #stack==0);record.ask="sleep"
 reader.currentBinding=function()end;night();assert(made==1 and #stack==0);reader.currentBinding=function()return {}end
 -- A plain keypad that was open moves onto the cover and still goes on with what was asked for.
 local went=false
 reader:askPin{run=function()went=true end};assert(not top().on_cover);night()
 assert(#stack==1 and top().on_cover and made==2);top().model.on_submit("1234");assert(went and #stack==0 and not reader.reading_paused)
 -- A picture that cannot be copied leaves the plain keypad.
 local logged;reader.logError=function(_,t)logged=t end
 package.loaded["ffi/blitbuffer"].new=function()error("no memory")end
 night();assert(logged:find("no memory",1,true) and #stack==1 and not top().on_cover);top().model.on_submit("1234")
 for _,name in ipairs({"ffi/blitbuffer","ui/screensaver"})do package.loaded[name]=saved[name]end
 G_reader_settings=nil;record.ask="start"
end
-- A keypad replaced by another keeps one pause, ended once.
paused=0;book.reading_paused=false
book:showPinPage{title="A",submit=function()return true end};book:showPinPage{title="B",submit=function()return true end}
assert(#stack==1 and paused==1);top().model.on_submit("1");assert(paused==0)

-- The keypad is lit at 10. Afterwards the light goes back, unless it was changed or the Kindle woke.
do
 local on,level=false,4
 local powerd={fl_min=0,fl_max=24,isFrontlightOn=function()return on end,frontlightIntensity=function()return on and level or 0 end,
  setIntensity=function(_,n)level=n;on=true end,turnOffFrontlight=function()on=false end}
 package.loaded.device.hasFrontlight=function()return true end;package.loaded.device.getPowerDevice=function()return powerd end
 local yes=function()return true end
 c:showPinPage{title="A",submit=yes,done=function()c:showPinPage{title="B",submit=yes}end};assert(on and level==10)
 top().model.on_submit("1");assert(top().model.title=="B" and on and level==10,"Dark between two keypads")
 top().model.on_submit("1");assert(#stack==0 and not on,"The light did not go off again")
 on,level=true,4;c:showPinPage{title="A",submit=yes};assert(level==10);top().back();assert(on and level==4)
 c:showPinPage{title="A",submit=yes};level=15;top().back();assert(level==15,"A change made at the keypad was lost")
 -- A book opened behind the keypad gets its own light after it.
 on,level=true,4;book:showPinPage{title="A",submit=yes};book.ui.document=book.ui.document or {file="b"}
 book:applyReadingLight(6);assert(level==10,"The keypad lost its light");top().model.on_submit("1");assert(level==6)
 -- Asleep with the keypad open: after waking the light stays at 10.
 on,level=false,4;c:showPinPage{title="A",submit=yes};on=false;c:wakeLight();assert(on and level==10)
 top().model.on_submit("1");assert(on and level==10,"The light went off after waking")
 package.loaded.device.hasFrontlight,package.loaded.device.getPowerDevice=nil,nil
end

-- Settings rows, with the PIN on and off.
for name,value in pairs({deviceName="K",selfTestPassed=true,connectionStatus="connected"})do c[name]=function()return value end end
local function row(section,label)for _,x in ipairs(c:settingsRows(section))do
 if x.value then assert(type(x.value())=="string",x.label)end;if x.label==label then return x end end end
assert(row("connection","Vayana PIN").value()=="On" and row("connection","Ask for the PIN").value()=="Only when KOReader starts")
c.settingPicker=function(_,_,choices,_,label,select)for _,v in ipairs(choices)do assert(type(label(v))=="string")end;c.pick=select end
row("connection","Ask for the PIN").action();c.pick("sleep");assert(row("connection","Ask for the PIN").value()=="After every sleep")
row("connection","Vayana PIN").action();c.pick("off")
assert(top().model.on_submit("0000")~=true and c:pinRecord(),"Turned off with a wrong PIN")
top().model.on_submit("1234")
assert(not files["settings/vayana-pin.json"] and not c:pinLocked() and row("connection","Vayana PIN").value()=="Off")
row("connection","Ask for the PIN").action();assert(top().model.title=="Choose a Vayana PIN");clear()
-- A damaged file opens Vayana, and says so in the log.
files["settings/vayana-pin.json"]="damaged";plugin=start();local logged
c=controller(plugin,{logError=function(_,t)logged=t end});assert(not c:pinLocked() and logged);files["settings/vayana-pin.json"]=nil
print("PASS: Vayana PIN guards every page, covers books and pages after sleep, limits guesses and turns off only with the PIN")

-- The cover while asleep: KOReader's own setting, put back as it was.
local g={screensaver_type="disable",screensaver_show_message=true}
G_reader_settings={readSetting=function(_,k)return g[k]end,saveSetting=function(_,k,v)g[k]=v end,flush=function()end}
c:toggleSleepCover();assert(c:sleepCoverOn() and g.screensaver_type=="cover" and g.screensaver_show_message==false)
c:toggleSleepCover();assert(not c:sleepCoverOn() and g.screensaver_type=="disable" and g.screensaver_show_message==true)
ads=true;c:toggleSleepCover();assert(g.screensaver_type=="disable" and messages[#messages]:find("Special Offers",1,true))
print("PASS: Book cover while asleep turns on, restores the earlier sleep screen and refuses with Amazon's ads")

io.open,os.rename,os.remove,dofile,os.time,G_reader_settings=old_open,old_rename,old_remove,old_dofile,old_time,old_global
for name in pairs({["ui/uimanager"]=1,json=1,["libs/libkoreader-lfs"]=1,device=1})do package.loaded[name]=saved[name]end
package.loaded.main_for_test=nil

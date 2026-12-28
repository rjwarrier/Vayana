-- Run actual plugin lifecycle hooks with a deterministic scheduler and fake network subprocess.
local old_dofile=dofile
local random_counter=0
local remembered
local memory_connection={load=function()return remembered end,save=function(_,config)remembered=config end,forget=function()remembered=nil end}
local actual={Protocol=Protocol,CFI=CFI,Library=Library,AutoSync=AutoSync,ReadingTime=ReadingTime}
dofile=function(path)
 if path:match("/protocol.lua$")then return actual.Protocol end
 if path:match("/cfi.lua$")then return actual.CFI end
 if path:match("/library.lua$")then return actual.Library end
 if path:match("/autosync.lua$")then return actual.AutoSync end
 if path:match("/covers.lua$")then return {}end
 if path:match("/connection.lua$")then return memory_connection end
 if path:match("/readingtime.lua$")then return actual.ReadingTime end
 if path:match("/deskhistory.lua$")then return DeskHistory end
 if path:match("/battery.lua$")then return Battery end
 if path:match("/goal.lua$")then return Goal end
 if path:match("/readingstyle.lua$")then return ReadingStyle end
 if path:match("/dictionaries.lua$")then return Dictionaries end
 if path:match("/malayalamfonts.lua$")then return MalayalamFonts end
 if path:match("/wordlookup.lua$")then return WordLookup end
 if path:match("/pinlock.lua$")then return PinLock end
 if path:match("/readingstats.lua$")then return ReadingStats end
 if path:match("/highlightlist.lua$")then return HighlightList end
 if path:match("/highlights.lua$")then return Highlights end
 if path:match("/placement.lua$")then return Placement end
 if path:match("/home.lua$")then return {}end
 if path:match("/bulk.lua$")then return Bulk end
 if path:match("/crypto.lua$")then return {fileHash=function()return "sha"end,randomId=function()random_counter=random_counter+1;return "fixture-session-"..random_counter end}end
 if path:match("/zip.lua$")then return {}end
 if path:match("/_meta.lua$")then return {version="test"}end
 if path:match("/about.lua$")then return About end
 if path:match("/aboutview.lua$")then return {build=function(model,width,icon)return {kind="view",model=model,width=width,icon=icon}end}end
 if path:match("/slicecache.lua$")then return {new=function()return {}end}end
 if path:match("/github.lua$")then return {new=function()return FakeClient end}end
 error("Unexpected file load: "..path)
end
local scheduled,published,processes={},0,{}
local function schedule(_,delay,fn)scheduled[fn]=delay end
local function unschedule(_,fn)scheduled[fn]=nil end
local ui={scheduleIn=schedule,unschedule=unschedule,nextTick=function(_,fn)fn()end,show=function()end,close=function()end}
local function widget()return {new=function(_,args)return args end,extend=function(_,args)return args end}end
for _,name in ipairs({"ui/widget/container/widgetcontainer","ui/widget/infomessage","ui/widget/inputdialog",
 "ui/widget/confirmbox","ui/widget/menu","ui/widget/pathchooser"})do package.loaded[name]=widget()end
package.loaded["ui/uimanager"]=ui
package.loaded["datastorage"]={getSettingsDir=function()return "settings"end}
local data={bindings={},position_queue={},selftest_version="0.1.0-preview",repository_key="reader/library/main"}
local flushes=0
local settings={readSetting=function(_,key,default)if data[key]==nil then return default end;return data[key]end,
 saveSetting=function(_,key,value)data[key]=value end,flush=function()flushes=flushes+1 end}
package.loaded["luasettings"]={open=function()return settings end}
local online=true
package.loaded["ui/network/manager"]={isOnline=function()return online end,willRerunWhenOnline=function()return false end}
package.loaded["ui/trapper"]={}
package.loaded["ui/event"]={new=function(_,...)return {...}end}
package.loaded["libs/libkoreader-lfs"]={attributes=function()return "file"end}
local values,serial={},0
package.loaded.json={encode=function(value)serial=serial+1;values[tostring(serial)]=value;return tostring(serial)end,
 decode=function(text)assert(values[text],"Unknown result");return values[text]end}
local output,pid_counter
pid_counter=0
package.loaded["ffi/util"]={runInSubProcess=function(fn)
 pid_counter=pid_counter+1;processes[pid_counter]={fn=fn};return pid_counter,pid_counter
 end,
 writeToFD=function(fd,text)processes[fd].output=text end,
 readAllFromFD=function(fd)return processes[fd].output end,
 isSubProcessDone=function(pid)return processes[pid].done==true end,
 terminateSubProcess=function(pid)processes[pid].done=true end}
local original_time=os.time
local now=2000
os.time=function()return now end
local synced_time=0
local remote_stamp=10
FakeClient={snapshot=function()return {library={{syncId="book",fileHash="hash",fileAsset={sha256="sha"},
 lastReadAt=remote_stamp,lastLocator="remote",readingPercent=.1}}}end,
 retrying=function(_,state,publish)return publish(state)end,
 publishTime=function(_,state,sessions)for _,s in ipairs(sessions)do synced_time=math.max(synced_time,s.durationSeconds)end;return 50 end,
 publishPosition=function(_,state,book,locator,fraction,baseline,name,sessions)
  for _,s in ipairs(sessions or {})do synced_time=math.max(synced_time,s.durationSeconds)end
  assert(remote_stamp<=baseline);assert(name=="Paperwhite");published=published+1;return 50+published
 end}
local plugin=LoadMain()
local function setSession(value)
 for i=1,30 do local name=debug.getupvalue(plugin.flushAutoSync,i);if name=="session"then debug.setupvalue(plugin.flushAutoSync,i,value);return end end
 error("Session upvalue not found")
end
setSession({owner="reader",repository="library",branch="main",token="fixture"})
package.loaded.random={uuid=function()return "fixture-session-id"end}
local page=1
local doc={file="book.epub",info={has_pages=false},getEPubCFI=function()return "epubcfi(/6/2!/4/"..(page*2).."/1:0)"end}
local reader={ui={document=doc,rolling={getLastPercent=function()return page/100 end},menu={registerToMainMenu=function()end}}}
setmetatable(reader,{__index=plugin})
reader:init()
reader.bindings[doc.file]={syncId="book",fileHash="hash",sha256="sha",format="EPUB",baseline=10,repository="reader/library/main"}
data.device_name="Paperwhite"
reader:onReaderReady()
local function runDelay(delay)
 local ready={};for fn,d in pairs(scheduled)do if d==delay then ready[#ready+1]=fn end end
 for _,fn in ipairs(ready)do if scheduled[fn]then scheduled[fn]=nil;fn()end end
end
now=2030;page=2;reader:onPageUpdate(2);assert(next(data.position_queue)==nil)
runDelay(2)
assert(data.position_queue[doc.file].locator==doc:getEPubCFI())
assert(published==0 and pid_counter==0)
-- Offline attempt neither powers up Wi-Fi nor invokes network tasks.
online=false;reader:flushAutoSync();assert(pid_counter==0 and next(data.position_queue))
online=true;reader:flushAutoSync();assert(pid_counter==1 and published==0)
-- Another page turn arrives while the first upload is in flight.
now=2040;page=3;reader:checkpointReadingTime(true,false);reader:queueCurrentPosition()
processes[1].fn(1,1);processes[1].done=true
runDelay(1)
assert(published==1 and data.position_queue[doc.file].locator==doc:getEPubCFI())
assert(data.position_queue[doc.file].baseline==51)
-- Final close captures and queues the current location; no document access needed after closing.
now=2050;page=4;reader:onCloseDocument();reader.ui.document=nil
assert(data.position_queue["book.epub"].locator=="epubcfi(/6/2!/4/8/1:0)")
runDelay(1);assert(pid_counter==2)
processes[2].fn(2,2);processes[2].done=true;runDelay(1)
assert(published==2 and next(data.position_queue)==nil)
assert(synced_time==50 and next(data.reading_time_queue)==nil)
-- User choice survives recreation and disables publication without deleting pending state.
reader:toggleAutoSync();assert(data.auto_position_sync==false)
local manager={ui={menu={registerToMainMenu=function()end}}};setmetatable(manager,{__index=plugin});manager:init()
assert(manager:autoEnabled()==false and manager.bindings==reader.bindings)
assert(flushes>0)
-- Page turns stage settings in memory and write flash once per batch; pausing writes at once.
do
 reader.ui.document=doc;reader.reader_ready=true
 local before=flushes
 page=8;reader.observed_position=nil;assert(reader:queueCurrentPosition(true))
 local task=reader.save_task
 page=9;reader.observed_position=nil;assert(reader:queueCurrentPosition(true))
 assert(flushes==before and task and reader.save_task==task and scheduled[task]==30,"Page turns wrote flash each time")
 assert(data.bindings[doc.file].local_fraction,"Staged settings missed the new position")
 reader:onReadingPaused()
 assert(flushes==before+1 and reader.save_task==nil and scheduled[task]==nil,"Pausing did not write pending settings")
 reader:savePending();assert(flushes==before+1,"An idle savePending wrote flash")
end
-- Manual sends acknowledge the exact queued revision, including conflict resolution.
reader.ui.document=doc;reader.reader_ready=true
page=5;reader:queueCurrentPosition()
data.position_queue[doc.file]={repository="reader/library/main",syncId="book",fileHash="hash",sha256="sha",
 locator=doc:getEPubCFI(),fraction=.05,capturedAt=2060000,baseline=52,sequence=1,blocked="conflict"}
reader.bindings[doc.file].baseline=52
local completion
function reader:job(_,task,done)completion=done end
reader:sendPosition(false)
assert(completion,"Manual send did not reach publisher")
completion({timestamp=60})
assert(data.position_queue[doc.file]==nil,"Manual send left an acknowledged conflict queued")
-- A newer page must survive completion of an older manual send.
page=6;reader.observed_position=nil;data.auto_position_sync=true;reader:queueCurrentPosition()
reader:sendPosition(false)
page=7;reader:queueCurrentPosition()
completion({timestamp=61})
assert(data.position_queue[doc.file] and data.position_queue[doc.file].baseline==61,
 "Manual send did not advance a newer queued page's baseline")
-- Failed process launch and timeout must retry without another page turn.
local ffiutil=package.loaded["ffi/util"]
local normal_spawn=ffiutil.runInSubProcess
ffiutil.runInSubProcess=function()return false,"fixture failure"end
scheduled={};reader:flushAutoSync()
assert(next(scheduled),"A failed worker launch stranded queued state")
ffiutil.runInSubProcess=function()error("fixture fork exception")end
reader:stopAutomaticWorker();scheduled={};assert(pcall(reader.flushAutoSync,reader) and next(scheduled),"A fork exception interrupted the reader")
ffiutil.runInSubProcess=normal_spawn
scheduled={};reader:flushAutoSync();local timed_pid=pid_counter
now=now+181;runDelay(1);runDelay(1)
assert(processes[timed_pid].done and next(scheduled),"A timed-out worker stranded queued state")
-- Locking cancels an in-flight sender, and suspension prevents late events restarting it.
scheduled={};reader:flushAutoSync();local locked_pid=pid_counter
reader:lockConnection();runDelay(1)
assert(processes[locked_pid].done,"Lock connection left an authenticated sender running")
setSession({owner="reader",repository="library",branch="main",token="fixture"})
reader:onSuspend();reader:onNetworkConnected();scheduled={};local before=pid_counter
reader:flushAutoSync();reader:onPageUpdate(99)
assert(pid_counter==before and reader.reading_timer==nil,"Suspended reader restarted background work")

-- Restart restores the connection without opening the password UI or needing the export.
reader:rememberConnection({owner="reader",repository="library",branch="main",token="dummy-token",passphrase="dummy-password"},"fixture-export")
assert(remembered and remembered.passphrase=="dummy-password")
local restarted_plugin=package.preload["main_for_test"]()
local restarted={ui={menu={registerToMainMenu=function()end}}}
setmetatable(restarted,{__index=restarted_plugin});restarted:init()
local connected_calls=0
restarted:connected(function()connected_calls=connected_calls+1 end)
assert(connected_calls==1,"Restart asked for password instead of restoring saved connection")
restarted:lockConnection()
local other={ui={menu={registerToMainMenu=function()end}}};setmetatable(other,{__index=restarted_plugin});other:init()
assert(not other:flushAutoSync(),"Locked connection was reloaded by another plugin instance")
restarted:forgetConnection();assert(remembered==nil)
local fresh_plugin=package.preload["main_for_test"]()
local fresh={ui={menu={registerToMainMenu=function()end}}};setmetatable(fresh,{__index=fresh_plugin});fresh:init()
assert(not fresh:restoreConnection(),"Forgotten credentials returned after restart")
print("PASS: remembered connection across restart, same-session lock and permanent forget lifecycle")
-- Foreground operations must not count network wait as reading, even if the wrapper fails.
fresh.ui.document=doc;fresh.ui.rolling=reader.ui.rolling;fresh:onReaderReady()
local trapper=package.loaded["ui/trapper"]
trapper.wrap=function(_,fn)fn()end
trapper.dismissableRunInSubprocess=function()now=now+500;error("fixture subprocess failure")end
now=now+30;fresh:job("fixture",function()return true end,function()error("Unexpected success")end)
assert(fresh.reading_timer and not fresh.reading_paused,"Foreground failure left reading paused")
now=now+20;local record=ReadingTime.checkpoint(fresh.reading_timer,now,true,false)
assert(record.durationSeconds==20,"Network wait was counted as reading time")
trapper.dismissableRunInSubprocess=function(_,task)return true,task()end
local finished=false
fresh:job("fixture",function()return true end,function(result)finished=result end)
assert(finished and fresh.reading_timer,"A prior foreground failure left operations stuck")
-- Opening a cached book checks a newer cloud position; network errors still allow local reading.
fresh:rememberConnection({owner="reader",repository="library",branch="main",token="dummy-token",passphrase="dummy-password"},"fixture-export")
local cached={syncId="book",fileHash="hash",fileAsset={sha256="sha"},format="EPUB",lastReadAt=10}
local cloud={syncId="book",fileHash="hash",fileAsset={sha256="sha"},format="EPUB",lastReadAt=900,lastLocator="remote"}
local switching=0;local offered
package.loaded["apps/reader/readerui"]={instance={document=doc,vayana={onReaderReady=function()offered=true end},
 switchDocument=function()switching=switching+1 end}}
FakeClient.snapshot=function()return {library={cloud}}end
function fresh:job(_,task,done)done(task())end
fresh:openBook(cached,doc.file)
assert(offered and switching==0,"Continue Reading restarted the same document")
local pending
for i=1,40 do local name,value=debug.getupvalue(fresh_plugin.onReaderReady,i);if name=="pending_open"then pending=value end end
assert(pending and pending.book.lastReadAt==900,"Cached book ignored a newer cloud position")
FakeClient.snapshot=function()error("fixture offline")end
fresh:openBook(cached,doc.file)
assert(switching==0,"Network failure prevented cached book opening")
-- Explicitly keeping Kindle's position accepts the seen cloud revision, without uploading immediately.
fresh.awaiting_resume=true
fresh:keepKindlePosition(cloud)
assert(fresh.bindings[doc.file].baseline==900 and not fresh.awaiting_resume and not fresh.reading_paused)
-- Sleep does not restart a timer while the library is still visible.
fresh:onReadingPaused();fresh:onSuspend();now=now+3600;fresh:onResume()
assert(fresh.reading_timer==nil,"Waking while browsing counted library time as reading")
fresh:onReadingResumed();now=now+20
local wake_record=ReadingTime.checkpoint(fresh.reading_timer,now,true,false)
assert(wake_record.durationSeconds==20,"Sleep time entered the reading session")
-- Brief lid closes keep the displayed session; two minutes asleep ends it.
do
 local id=fresh.reading_timer.session.syncId
 local epoch=fresh.status_epoch or 0
 fresh:onSuspend()
 local saved=data.reading_time_queue[id].session.durationSeconds
 local today=fresh:todaySeconds(now)
 assert(saved==20 and today>=saved,"Sleep lost credited reading time")
 assert(fresh:sessionSeconds(now)==saved,"Sleep discarded the session before the grace period")
 assert((fresh.status_epoch or 0)>epoch,"Sleep left cached session time visible")
 now=now+10;fresh:onResume()
 assert(fresh:sessionSeconds(now)==saved and fresh:todaySeconds(now)==today,
  "A ten-second lid close reset the session or counted sleep time")
 assert(fresh.reading_timer.session.syncId~=id,"Wake reused the previous reading session")
 now=now+30;page=page+1;fresh:onPageUpdate(page)
 assert(fresh:sessionSeconds(now)==saved+30,"Brief sleep lost earlier reading or added sleep time")
 fresh:onSuspend();local before=fresh:sessionSeconds(now)
 now=now+119;fresh:onResume()
 assert(fresh:sessionSeconds(now)==before,"Sleep under two minutes reset the session")
 fresh:onSuspend();today=fresh:todaySeconds(now);epoch=fresh.status_epoch or 0
 now=now+120;fresh:onResume()
 assert(fresh:sessionSeconds(now)==0 and fresh:todaySeconds(now)==today,
  "Two-minute sleep did not reset the session while preserving today's reading")
 assert((fresh.status_epoch or 0)>epoch,"Wake left cached session time visible")
 now=now+30;page=page+1;fresh:onPageUpdate(page)
 assert(fresh:sessionSeconds(now)==30,"New session includes reading from before the buffer")
 fresh:onSuspend();now=now+86400;fresh:onResume()
 assert(fresh:sessionSeconds(now)==0 and fresh:todaySeconds(now)==0,
  "Next-day wake carried over yesterday's reading")
 now=now+20;page=page+1;fresh:onPageUpdate(page)
 assert(fresh:sessionSeconds(now)==20 and fresh:todaySeconds(now)==20,
  "Next-day reading continued the previous session")
 assert(data.reading_time_queue[id].session.durationSeconds==saved,"Reset lost pending history")
 data.reading_sleep_buffer=300
 fresh:onSuspend();local before=fresh:sessionSeconds(now);now=now+120;fresh:onResume()
 assert(fresh:sessionSeconds(now)==before,"Configured five-minute buffer was ignored")
 data.reading_sleep_buffer=0
 fresh:onSuspend();fresh:onResume()
 assert(fresh:sessionSeconds(now)==0,"Immediate reset option was ignored")
 data.reading_sleep_buffer=nil
end
-- Waking the Kindle and leaving the book open counts nothing, now or when it sleeps again.
fresh:onSuspend();now=now+60;fresh:onResume()
assert(fresh.reading_timer,"Waking did not restart the reading timer")
now=now+600
assert(ReadingTime.checkpoint(fresh.reading_timer,now,false,true)==nil,"A reader left open was counted as reading")
fresh:onSuspend();now=now+60;fresh:onResume()
-- The cloud-resume prompt holds position uploads and excludes time until a choice.
local prompt
ui.show=function(_,widget)prompt=widget end
function fresh:fetchCurrent(_,done)done(cloud)end
fresh:pullPosition();local old_pid=pid_counter
fresh:flushAutoSync()
assert(pid_counter==old_pid and fresh.awaiting_resume and not fresh.reading_timer,
 "Resume prompt allowed uploads or continued counting")
assert(prompt.cancel_callback);prompt.cancel_callback()
assert(not fresh.awaiting_resume and fresh.reading_timer,"Dismissing cloud resume left the reader paused")
print("PASS: reading recovery after worker errors, network-wait exclusion, cached/cloud opening and keep-Kindle resolution")
-- Without a passed companion check, uploads hold and the status explains why; a passing check releases them.
local shown
function fresh:message(text)shown=text end
data.selftest_version=nil
data.position_queue[doc.file]={repository="reader/library/main",syncId="book",fileHash="hash",sha256="sha",
 locator="epubcfi(/6/2!/4/20/1:0)",fraction=.2,capturedAt=now*1000,baseline=900,sequence=1}
local held_pid=pid_counter
fresh:flushAutoSync()
assert(pid_counter==held_pid,"Uploads ran before the companion check passed")
fresh:syncStatus()
assert(shown:find("Check companion",1,true),"Sync status hid the missing companion check")
data.auto_position_sync=true;fresh:toggleAutoSync();fresh:toggleAutoSync()
assert(shown:find("Check companion",1,true),"Enabling automatic sync hid the missing companion check")
local released
function fresh:scheduleAutoSync(final)released=final end
package.loaded["datastorage"].getDataDir=function()return "data"end
local real_open=io.open
io.open=function()return nil end
function fresh:job(_,_,done)done("fixture report")end
fresh:selfTest()
io.open=real_open
assert(data.selftest_version=="0.1.0-preview" and released==true,"A passing check did not release queued uploads")
fresh:syncStatus()
assert(not shown:find("Check companion",1,true),"Sync status still asked for a passed companion check")
print("PASS: uploads held until the companion check passes, with the reason shown in sync status")
-- Upload interval choices cycle and reject unknown stored values.
data.auto_sync_minutes=nil;assert(fresh:autoMinutes()==10)
fresh:cycleAutoMinutes();assert(data.auto_sync_minutes==30)
fresh:cycleAutoMinutes();assert(data.auto_sync_minutes==1)
data.auto_sync_minutes=7;assert(fresh:autoMinutes()==10)
data.auto_sync_minutes=nil
-- Named background workers deliver results and errors, and refuse a duplicate while running.
local got
assert(fresh:background("fixture",function()return {n=1}end,function(result,ok)got={result,ok}end))
local worker_pid=pid_counter
assert(not fresh:background("fixture",function()end,function()end),"Duplicate background worker started")
processes[worker_pid].fn(worker_pid,worker_pid);processes[worker_pid].done=true;runDelay(1)
assert(got[2]==true and got[1].n==1,"Background result was not delivered")
assert(fresh:background("fixture",function()error("fixture failure",0)end,function(result,ok,reason)got={result,ok,reason}end))
worker_pid=pid_counter;processes[worker_pid].fn(worker_pid,worker_pid);processes[worker_pid].done=true;runDelay(1)
assert(got[2]==false and got[3]=="fixture failure","Background failure reason was lost")
-- A cancelled download kills its worker, then removes partial files; done never runs.
local cleaned,completed=false,false
fresh:progressJob("Downloading",function()return {}end,function()completed=true end,function()cleaned=true end,function()return "50%"end)
worker_pid=pid_counter
local progress_message=prompt
assert(progress_message.text:find("Tap to cancel",1,true))
progress_message.dismiss_callback()
assert(processes[worker_pid].done,"Cancelling left the download running")
runDelay(1)
assert(cleaned and not completed,"Cancelled download was not cleaned up")
fresh:progressJob("Downloading",function()return {title="done"}end,function(result)completed=result end,function()cleaned="again"end)
worker_pid=pid_counter;processes[worker_pid].fn(worker_pid,worker_pid);processes[worker_pid].done=true;runDelay(1)
assert(type(completed)=="table" and completed.title=="done" and cleaned=="again","Finished download did not complete")
-- Removing a download refuses the open book and deletes only the chosen file.
local removed_path,browsed
local real_remove=os.remove
os.remove=function(path)removed_path=path;return true end
function fresh:browse()browsed=true end
package.loaded["apps/reader/readerui"]={instance={document=doc}}
fresh:removeDownload({title="Open"},doc.file)
assert(shown:find("Close this book",1,true) and removed_path==nil)
fresh:removeDownload({title="Other"},"other.epub");prompt.ok_callback()
os.remove=real_remove
assert(removed_path=="other.epub" and browsed)
-- Remove finished downloads: only finished books on this Kindle, never the open one, after asking.
do
 local removed={}
 os.remove=function(path)removed[#removed+1]=path;return true end
 local saved_cached,saved_path,saved_downloaded,saved_open=fresh.cachedLibrary,fresh.bookPath,fresh.isDownloaded,fresh.isOpen
 fresh.cachedLibrary=function()return {{syncId="done",title="Done",readingPercent=1},{syncId="open",title="Open done",finishedReadingAt=5},
  {syncId="reading",title="Reading",readingPercent=.4},{syncId="cloud",title="Cloud done",readingPercent=1}}end
 fresh.bookPath=function(_,b)return b.syncId..".epub" end
 fresh.isDownloaded=function(_,path)return path~="cloud.epub" end
 fresh.isOpen=function(_,path)return path=="open.epub" end
 prompt=nil
 fresh:removeFinishedDownloads()
 assert(prompt and prompt.text:find("Remove 1 finished book",1,true) and prompt.text:find("Done",1,true),prompt and prompt.text)
 assert(#removed==0,"removed before asking")
 prompt.ok_callback()
 assert(#removed==1 and removed[1]=="done.epub",table.concat(removed,","))
 fresh.isDownloaded=function()return false end
 fresh:removeFinishedDownloads()
 assert(shown:find("No finished books",1,true))
 os.remove=real_remove
 fresh.cachedLibrary,fresh.bookPath,fresh.isDownloaded,fresh.isOpen=saved_cached,saved_path,saved_downloaded,saved_open
end
-- Prefetch downloads only unfinished books you are reading that are missing locally.
local lfs_stub=package.loaded["libs/libkoreader-lfs"]
local real_attributes=lfs_stub.attributes
lfs_stub.attributes=function(path)if tostring(path):find("missing",1,true) then return nil end;return "file" end
lfs_stub.mkdir=function()return true end
local prefetched={}
function fresh:downloadVerified(_,book,commit,_,suffix)prefetched[#prefetched+1]=book.syncId..":"..commit..":"..suffix end
local library={
 {syncId="reading",title="R",format="EPUB",fileAsset={sha256="missing-r"},lastReadAt=50,readingPercent=.3},
 {syncId="unread",title="U",format="EPUB",fileAsset={sha256="missing-u"},lastReadAt=0,readingPercent=0},
 {syncId="finished",title="F",format="EPUB",fileAsset={sha256="missing-f"},lastReadAt=60,readingPercent=1},
 {syncId="local",title="L",format="EPUB",fileAsset={sha256="present"},lastReadAt=70,readingPercent=.5}}
fresh:prefetchReading({commit="fixture-commit",library=library})
worker_pid=pid_counter;processes[worker_pid].fn(worker_pid,worker_pid);processes[worker_pid].done=true;runDelay(1)
assert(#prefetched==1 and prefetched[1]=="reading:fixture-commit:.prefetch",table.concat(prefetched,","))
assert(prompt.text:find("Downloaded 1 book",1,true),"Prefetch result was not reported")
data.prefetch_reading=false;local before_prefetch=pid_counter
fresh:prefetchReading({commit="fixture-commit",library=library})
assert(pid_counter==before_prefetch,"Prefetch ran while turned off")
data.prefetch_reading=nil
lfs_stub.attributes=real_attributes
-- A saved connection without a passed check asks once per KOReader start.
data.selftest_version=nil;prompt=nil
local started_plugin=package.preload["main_for_test"]()
local first={ui={menu={registerToMainMenu=function()end}}};setmetatable(first,{__index=started_plugin});first:init()
assert(prompt and prompt.ok_text=="Check now","Missing companion check was not offered at startup")
prompt=nil
local second={ui={menu={registerToMainMenu=function()end}}};setmetatable(second,{__index=started_plugin});second:init()
assert(prompt==nil,"Companion check was offered twice in one start")
data.selftest_version="0.1.0-preview"
print("PASS: upload interval, background workers, cancellable downloads, removal, prefetch and startup check prompt")
-- Sleep during a download kills it, removes partial files and releases uploads and the reading timer.
local function upvalue(fn,wanted)
 for i=1,80 do local name,value=debug.getupvalue(fn,i);if name==nil then break end;if name==wanted then return value end end
end
cleaned=false;completed=false
fresh:progressJob("Downloading",function()return {}end,function()completed=true end,function()cleaned=true end)
worker_pid=pid_counter
assert(upvalue(fresh_plugin.progressJob,"active_jobs")==1,"Download did not hold uploads")
fresh:onSuspend()
assert(processes[worker_pid].done,"Sleep left the download running")
runDelay(1)
assert(cleaned and not completed,"Sleep left partial download files")
assert(upvalue(fresh_plugin.progressJob,"active_jobs")==0,"A download stopped by sleep kept uploads paused")
assert(shown:find("stopped before it finished",1,true),"The stopped download was not explained")
fresh:onResume()
assert(fresh:background("foreground",function()end,function()end),"A stopped download blocked the next one")
worker_pid=pid_counter;processes[worker_pid].fn(worker_pid,worker_pid);processes[worker_pid].done=true;runDelay(1)
-- Prefetch looks only at the three most recent unfinished books.
lfs_stub.attributes=function(path)if tostring(path):find("missing",1,true) then return nil end;return "file" end
local recent={}
for i=1,3 do recent[i]={syncId="r"..i,title="R"..i,format="EPUB",fileAsset={sha256="present"..i},lastReadAt=100-i,readingPercent=.5}end
recent[4]={syncId="old",title="Old",format="EPUB",fileAsset={sha256="missing-old"},lastReadAt=1,readingPercent=.5}
local before_recent=pid_counter
fresh:prefetchReading({commit="fixture-commit",library=recent})
assert(pid_counter==before_recent,"Prefetch reached past the three most recent books")
lfs_stub.attributes=real_attributes
-- The first file manager start removes partial files left by a killed worker.
local deleted={}
lfs_stub.dir=function(folder)
 local names={".","..","slices","a.encrypted.part","b.plain.part","book.prefetch.encrypted.part","library.json","library.json.tmp","c.png","c.png.tmp"}
 local i=0;return function()i=i+1;return names[i]end
end
os.remove=function(path)deleted[#deleted+1]=path;return true end
local cleaning_plugin=package.preload["main_for_test"]()
local cleaner={ui={menu={registerToMainMenu=function()end}}};setmetatable(cleaner,{__index=cleaning_plugin});cleaner:init()
os.remove=real_remove;lfs_stub.dir=nil
local joined=table.concat(deleted,",")
assert(joined:find("a.encrypted.part",1,true) and joined:find("book.prefetch.encrypted.part",1,true) and joined:find("c.png.tmp",1,true) and joined:find("library.json.tmp",1,true),joined)
assert(not (joined..","):find("/library.json,",1,true) and not joined:find("slices",1,true) and not joined:find("c.png,",1,true),joined)
print("PASS: downloads stopped by sleep release the reader, prefetch window and stale partial cleanup")
-- About shows live status, pauses reading while open, and returns from a QR code to itself.
package.loaded["ui/widget/buttondialog"]={new=function(_,args)return args end}
package.loaded["ui/widget/qrmessage"]={new=function(_,args)return args end}
package.loaded["version"]={getShortVersion=function()return "2026.07.2-362"end}
package.loaded["document/credocument"]={getPageEPubCFI=function()end}
fresh.reader_ready=true;fresh.reading_paused=false
fresh:about()
local about_panel=prompt
assert(about_panel.title:find("Vayana for Kindle",1,true) and about_panel.title:find("KOReader: 2026.07.2-362",1,true))
assert(about_panel.title:find("Connection: Connected",1,true) and about_panel.title:find("Companion check: Passed",1,true))
assert(fresh.reading_paused,"About did not pause the reading timer")
about_panel.buttons[1][1].callback()
assert(prompt.text=="https://github.com/rjwarrier/Vayana" and prompt.dismiss_callback)
prompt.dismiss_callback()
assert(prompt.title and prompt.title:find("Vayana for Kindle",1,true),"Closing the QR code did not return to About")
prompt.buttons[2][2].callback()
assert(not fresh.reading_paused,"Closing About left reading paused")
-- With KOReader's dialog widgets, the Vayana mark renders above the status text.
local added={}
package.loaded["ui/widget/buttondialog"]={new=function(_,args)
 args.addWidget=function(self,widget)added[#added+1]=widget end
 args.getAddedWidgetAvailableWidth=function()return 400 end
 return args end}
fresh:about()
assert(prompt.title==nil and #added==1 and added[1].kind=="view","About did not add the laid-out view")
assert(added[1].icon:match("/vayana%-icon%.svg$") and added[1].width==400 and added[1].model.title=="Vayana")
assert(added[1].model.rows[4][2]=="Connected")
prompt.buttons[2][2].callback()
assert(not fresh.reading_paused,"Closing the laid-out About left reading paused")
print("PASS: about panel status, reading pause, QR links and Vayana icon")

-- Sync from Desk/Library runs in the background: the page stays, its Sync tab shows progress,
-- the result comes back through a file, and tapping Sync again stops it.
do
 local syncer=setmetatable({ui={menu={registerToMainMenu=function()end}}},{__index=plugin})
 syncer:init()
 local saved_state,applied,percent={},nil,0
 FakeClient.snapshot=function()return {library={{syncId="book"}}}end
 local tabs,lines={},{}
 syncer.cachedLibrary=function()return {{syncId="book"}}end
 syncer.saveSyncResult=function(_,_,state)saved_state=state end
 syncer.loadSyncResult=function()return saved_state end
 syncer.syncPercent=function()return percent end
 syncer.applyLibraryState=function(_,state,redraw)applied={state=state,redraw=redraw}end
 syncer.live_panel={setSyncStatus=function(_,tab,line)tabs[#tabs+1]=tab;lines[#lines+1]=line end}
 local shown_before=pid_counter
 syncer:syncLibrary()
 local worker=pid_counter
 assert(worker==shown_before+1 and syncer:librarySyncRunning(),"Sync did not start in the background")
 assert(tabs[#tabs]=="Syncing 0%" and lines[#lines]:find("Syncing library",1,true))
 syncer:syncLibrary()
 assert(pid_counter==worker,"A second tap started another sync instead of stopping")
 assert(not syncer:librarySyncRunning() and tabs[#tabs]=="Sync","Stopping did not reset the Sync tab")
 runDelay(1)
 syncer:syncLibrary();worker=pid_counter
 percent=70;runDelay(1);assert(tabs[#tabs]=="Syncing 70%","Progress did not reach the Sync tab")
 processes[worker].fn(worker,worker);processes[worker].done=true;runDelay(1)
 assert(applied and applied.state.library[1].syncId=="book" and applied.redraw==true,"The synced library was not applied to the open page")
 assert(not syncer:librarySyncRunning())
 -- With the page closed meanwhile, the result is kept without opening a page.
 syncer:syncLibrary();worker=pid_counter;syncer.live_panel=nil
 processes[worker].fn(worker,worker);processes[worker].done=true;runDelay(1)
 assert(applied.redraw==false,"A finished sync reopened a closed page")
 -- No saved library yet: the usual progress dialog.
 local refreshed;syncer.cachedLibrary=function()end;syncer.refresh=function()refreshed=true end
 syncer:syncLibrary();assert(refreshed)
 print("PASS: Desk/Library Sync runs in the background with progress on the page and stops on a second tap")
end

dofile=old_dofile
os.time=original_time
print("PASS: actual plugin page-turn/close hooks, offline queue, background completion and shared state")

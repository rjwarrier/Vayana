-- The plugin's highlight sync end to end: pull from a fake cloud, place in a fake document,
-- draw in KOReader's annotation list, queue Kindle changes and publish them with automatic sync.
local modules={Protocol=Protocol,CFI=CFI,Library=Library,AutoSync=AutoSync,ReadingTime=ReadingTime,
 Highlights=Highlights,Placement=Placement,Bulk=Bulk,Covers=Covers}
local FakeClient,FakeGitHub
local saved_dofile=dofile
dofile=function(path)
 for name,module in pairs({protocol="Protocol",cfi="CFI",library="Library",autosync="AutoSync",
  readingtime="ReadingTime",highlights="Highlights",placement="Placement",bulk="Bulk",covers="Covers"})do
  if path:match("/"..name.."%.lua$")then return modules[module]end
 end
 if path:match("/battery.lua$")then return Battery end
 if path:match("/goal.lua$")then return Goal end
 if path:match("/highlightlist.lua$")then return HighlightList end
 if path:match("/_meta.lua$")then return {version="test"}end
 if path:match("/crypto.lua$")then return {fileHash=function()return "sha"end,randomId=function()return "rand"..tostring(os.time())end,
  decryptFile=function(_,partial)DecryptedTo=partial end}end
 if path:match("/github.lua$")then return FakeGitHub end
 if path:match("/slicecache.lua$")then return {new=function()return {}end}end
 if path:match("/connection.lua$")then return {load=function()end}end
 return {}
end
local scheduled={}
local ui_manager={scheduleIn=function(_,delay,fn)scheduled[fn]=delay end,unschedule=function(_,fn)scheduled[fn]=nil end,
 nextTick=function(_,fn)fn()end,show=function(_,widget)ShownMessage=widget and widget.text end,close=function()end,setDirty=function()end}
local function widget()return {new=function(_,args)return args end,extend=function(_,args)return args end}end
for _,name in ipairs({"ui/widget/container/widgetcontainer","ui/widget/infomessage","ui/widget/inputdialog",
 "ui/widget/confirmbox","ui/widget/menu","ui/widget/pathchooser"})do package.loaded[name]=widget()end
package.loaded["ui/uimanager"]=ui_manager
package.loaded["datastorage"]={getSettingsDir=function()return "settings"end,getDataDir=function()return "data"end}
local stores,flushes={},{}
package.loaded["luasettings"]={open=function(_,path)
 if not stores[path]then
  local data={}
  stores[path]={data=data,readSetting=function(_,key,default)if data[key]==nil then return default end;return data[key]end,
   saveSetting=function(_,key,value)data[key]=value end,delSetting=function(_,key)data[key]=nil end,flush=function()flushes[path]=(flushes[path] or 0)+1 end}
 end
 return stores[path]
end}
package.loaded["ui/network/manager"]={isOnline=function()return true end,willRerunWhenOnline=function()return false end}
package.loaded["ui/trapper"]={}
package.loaded["ui/event"]={new=function(_,name,args)return {name=name,args=args}end}
package.loaded["libs/libkoreader-lfs"]={attributes=function()return "directory"end,mkdir=function()return true end,dir=function()return function()end end}
local values,serial={},0
package.loaded.json={encode=function(value)serial=serial+1;values["v"..serial]=value;return "v"..serial end,
 decode=function(text)return assert(values[text],"unknown json "..tostring(text))end}
local processes,pid=({}),0
package.loaded["ffi/util"]={runInSubProcess=function(fn)pid=pid+1;processes[pid]={fn=fn};return pid,pid end,
 writeToFD=function(fd,text)processes[fd].output=text end,readAllFromFD=function(fd)return processes[fd].output end,
 isSubProcessDone=function(p)return processes[p].done==true end,terminateSubProcess=function(p)processes[p].done=true end}
local files={}
local saved_open,saved_remove,saved_time=io.open,os.remove,os.time
io.open=function(path,mode)
 if mode:sub(1,1)=="w" then
  local parts={}
  return {write=function(_,text)parts[#parts+1]=text;return true end,close=function()files[path]=table.concat(parts);return true end}
 end
 if not files[path]then return nil end
 local text=files[path]
 return {read=function()return text end,close=function()end}
end
os.remove=function(path)files[path]=nil;return true end
local clock=1800000000
os.time=function(t)if t then return saved_time(t)end;return clock end

-- The cloud: one phone highlight, one Goodreads quote and the book.
local text="Chapter one. The quick brown fox jumps over the lazy dog. Then it was gone, as foxes go. The end of it all."
local cloud={
 annotations={{syncId="phone-1",bookSyncId="book",type="HIGHLIGHT",colorKey="green",
  locator="epubcfi(/6/4!/4/2,/1:13,/1:57)",selectedText="The quick brown fox jumps over the lazy dog.",readerNote="From the phone",
  createdAt=1700000000000,updatedAt=1700000000000,isDeleted=false}},
 quotes={{syncId="gr-1",bookSyncId="book",type="UNDERLINE",colorKey="popular",locator="goodreads-quote:1",
  selectedText="\226\128\156Then it was gone, as foxes go.\226\128\157",readerNote="7 highlights",createdAt=1,updatedAt=1}},
 tombstones={},commits=0,reads=0,
}
FakeClient={
 snapshot=function()return {commit="c"..cloud.commits,manifest={sliceVersion=2,slices={books="b"}},library={{syncId="book"}}}end,
 retrying=function(self,state,publish)return publish(state)end,
 annotationSource=function()return "slices@"..cloud.commits end,
 bookAnnotations=function(_,_,book,H)
  cloud.reads=cloud.reads+1
  return H.collect({{annotations=cloud.annotations},{annotations=cloud.quotes}},{tombstones=cloud.tombstones},book)
 end,
 publishAnnotations=function(_,_,entries,name,H)
  assert(name=="Paperwhite")
  local result=H.publish({annotations=cloud.annotations},{tombstones=cloud.tombstones},entries,{book=true},clock*1000)
  if result.annotations then cloud.annotations=result.annotations.annotations end
  if result.tombstones then cloud.tombstones=result.tombstones.tombstones end
  if result.annotations or result.tombstones then cloud.commits=cloud.commits+1 end
  return result.settled
 end,
}
FakeGitHub={new=function()return FakeClient end,findBook=function(state,id)assert(id=="book")return state.library[1]end}

-- A document that finds text by character offsets ("/t.N"), like the placement test double.
local function offset(xp)return tonumber(xp:match("^/t%.(%d+)$"))end
local doc={file="/mnt/us/documents/Vayana/sha.epub",info={has_pages=false}}
function doc:getEPubCFI()return "epubcfi(/6/4!/4/2/1:0)"end
local searches=0
function doc:findAllText(pattern,_,_,max)
 searches=searches+1
 local hits,from={},1
 while #hits<max do
  local s,e=text:find(pattern,from,true);if not s then break end
  hits[#hits+1]={start="/t."..(s-1),["end"]="/t."..e};from=s+1
 end
 return #hits>0 and hits or nil
end
function doc:getTextFromXPointers(a,b)return text:sub(offset(a)+1,offset(b))end
function doc:compareXPointers(a,b)local x,y=offset(a),offset(b);return x<y and 1 or (x==y and 0 or -1)end
function doc:getEPubCFIRangeFromXPointers(a,b)return "epubcfi(/6/4!/4/2,/1:"..offset(a)..",/1:"..offset(b)..")"end
local stale={}
function doc:isXPointerInDocument(xp)return offset(xp)~=nil and not stale[xp] end

local annotations={}
local events,saves={},0
local reader_ui={document=doc,rolling={getLastPercent=function()return .1 end},menu={registerToMainMenu=function()end},
 annotation={annotations=annotations,addItem=function(self,item)self.annotations[#self.annotations+1]=item;return #self.annotations end},
 bookmark={removeItemByIndex=function(_,index)table.remove(annotations,index)end},
 highlight={getHighlightChapter=function()return "Chapter one"end},
 view={footer={maybeUpdateFooter=function()end}},
 saveSettings=function()saves=saves+1 end}
function reader_ui:handleEvent(event)events[#events+1]=event;if event.name=="AnnotationsModified" then Reader:onAnnotationsModified()end end

local plugin=package.preload["main_for_test"]()
Reader=setmetatable({ui=reader_ui},{__index=plugin})
for i=1,40 do
 local name=debug.getupvalue(plugin.flushAutoSync,i)
 if name=="session" then debug.setupvalue(plugin.flushAutoSync,i,{owner="reader",repository="library",branch="main",token="t"});break end
 assert(name,"session upvalue not found")
end
local settings=stores["settings/vayana-companion.lua"] or package.loaded.luasettings:open("settings/vayana-companion.lua")
settings.data.selftest_version="0.1.0-preview"
settings.data.device_name="Paperwhite"
settings.data.repository_key="reader/library/main"
Reader:init()
Reader.bindings[doc.file]={syncId="book",fileHash="hash",sha256="sha",format="EPUB",baseline=0,repository="reader/library/main"}
local function run(delay)
 local ready={};for fn,d in pairs(scheduled)do if d==delay then ready[#ready+1]=fn end end
 for _,fn in ipairs(ready)do if scheduled[fn]then scheduled[fn]=nil;fn()end end
end
local function finish(p)processes[p].fn(p,p);processes[p].done=true;run(1)end
local highlight_store=stores["settings/vayana-highlights.lua"].data

-- A highlight made on the Kindle before the first sync.
annotations[1]={drawer="lighten",color="gray",text="The end of it all.",pos0="/t.90",pos1="/t.108",datetime="2027-01-15 08:00:00"}

-- Opening the book pulls in the background: the phone highlight and the Goodreads quote are drawn.
Reader:onReaderReady()
run(5)
assert(pid==1,"opening a book should start the highlight pull")
assert(Reader:statusSync()=="Syncing highlights… 0%")
Reader:writeSyncPercent("highlights",57)
assert(Reader:statusSync()=="Syncing highlights… 57%")
finish(1)
assert(#annotations==3,"phone highlight and Goodreads quote were not drawn")
local phone,quote,mine
for _,item in ipairs(annotations)do
 if item.vayana_id=="phone-1" then phone=item elseif item.vayana_id=="gr-1" then quote=item else mine=item end
end
assert(phone and phone.pos0=="/t.13" and phone.pos1=="/t.57" and phone.color=="green" and phone.note=="From the phone")
assert(phone.chapter=="Chapter one" and phone.epubcfi=="epubcfi(/6/4!/4/2,/1:13,/1:57)" and phone.page=="/t.13")
assert(quote and quote.vayana_community and quote.drawer=="underscore" and quote.note=="Goodreads: 7 highlights")
assert(quote.pos0=="/t.58" and quote.pos1=="/t.88")
assert(mine.vayana_id and mine.vayana_id:find("^kindle%-"),"the Kindle highlight was not given a sync ID")
assert(saves>0,"new sync IDs were not saved to the book's sidecar")
local queue=highlight_store.queue
assert(Highlights.queued(queue,"reader/library/main")==1)
assert(files["settings/vayana-cache/highlights-pull.json"]==nil)

-- Automatic sync uploads the Kindle highlight with its CFI.
run(1)
assert(pid==2,"queued highlight did not start an upload")
assert(Reader:statusSync()=="Syncing to Vayana… 0%")
Reader:writeSyncPercent("upload",60)
assert(Reader:statusSync()=="Syncing to Vayana… 60%")
finish(2)
assert(Highlights.queued(queue,"reader/library/main")==0 and cloud.commits==1)
local uploaded
for _,record in ipairs(cloud.annotations)do if record.syncId==mine.vayana_id then uploaded=record end end
assert(uploaded and uploaded.locator=="epubcfi(/6/4!/4/2,/1:90,/1:108)" and uploaded.selectedText=="The end of it all.")
assert(uploaded.colorKey=="yellow" and uploaded.chapterTitle==nil and uploaded.updatedAt==clock*1000)

-- Pulling again changes nothing.
clock=clock+60
local before=#events
ShownMessage=nil
-- Active progress is visible even with Sync state off and the normal footer hidden.
local progress_footer=reader_ui.view.footer
progress_footer.mode=0;progress_footer.has_no_mode=true
progress_footer.mode_list={off=0,additional_content=9}
reader_ui.view.footer_visible=false
local painted_progress
progress_footer.applyFooterMode=function(self,mode)
 self.mode=mode;reader_ui.view.footer_visible=mode~=0
 self.genFooterText=function()return "Normal footer"end
end
progress_footer.onUpdateFooter=function(self)
 if reader_ui.view.footer_visible and not self.has_no_mode then painted_progress=self:genFooterText()end
end
settings.data.status_sync="off"
Reader:syncHighlights(true)
assert(painted_progress=="Syncing highlights… 0%","active progress was hidden by footer settings")
Reader:writeSyncPercent("highlights",57);Reader:statusChanged()
assert(painted_progress=="Syncing highlights… 57%","progress was not repainted")
finish(3)
assert(painted_progress=="Highlights synced · 100%","highlight completion was hidden")
clock=clock+5;Reader:statusChanged()
assert(progress_footer.mode==0 and reader_ui.view.footer_visible==false and progress_footer.has_no_mode,
 "sync did not restore the original footer")
progress_footer.applyFooterMode=nil;progress_footer.onUpdateFooter=nil;progress_footer.mode_list=nil
settings.data.status_sync=nil
assert(ShownMessage==nil,"successful highlight sync opened a dialog")
assert(#annotations==3 and #events==before and Highlights.queued(queue,"reader/library/main")==0)
assert(Reader:statusSync()=="")

-- Nothing changed in the cloud since that complete pull: the next one downloads and searches nothing.
local reads,searched,flushed=cloud.reads,searches,flushes["settings/vayana-highlights.lua"] or 0
Reader:syncHighlights(true)
finish(pid)
assert(cloud.reads==reads and searches==searched,"an unchanged cloud was downloaded or searched again")
assert(Reader:statusSync()=="Highlights synced · 100%" and #annotations==3)
assert((flushes["settings/vayana-highlights.lua"] or 0)==flushed,"a scan that changed nothing rewrote the state file")

-- The scan run on close and suspend does not rewrite the state file when nothing changed.
local before_saves=saves
assert(Reader:scanHighlights(true)==0)
assert((flushes["settings/vayana-highlights.lua"] or 0)==flushed and saves==before_saves)

-- Removing the phone highlight on the Kindle deletes it everywhere; removing the quote only hides it.
for i=#annotations,1,-1 do if annotations[i]==phone or annotations[i]==quote then table.remove(annotations,i)end end
Reader:onAnnotationsModified()
run(3)
assert(Highlights.queued(queue,"reader/library/main")==1,"only the personal deletion is queued")
-- A pull before the deletion is sent must not bring the highlight back from the older cloud copy.
cloud.commits=cloud.commits+1
local pulls=pid
Reader:syncHighlights(false)
assert(pid==pulls+1)
finish(pid)
assert(#annotations==1,"a queued deletion was undone by a pull")
assert(Highlights.queued(queue,"reader/library/main")==1)
for fn in pairs(scheduled)do scheduled[fn]=nil end
Reader:flushAutoSync()
finish(pid)
local deleted,grave
for _,record in ipairs(cloud.annotations)do if record.syncId=="phone-1" then deleted=record end end
for _,t in ipairs(cloud.tombstones)do if t.syncId=="phone-1" then grave=t end end
assert(deleted.isDeleted==true and grave and grave.entityType=="annotation")
clock=clock+60
Reader:syncHighlights(false)
finish(pid)
assert(#annotations==1,"a hidden Goodreads quote or deleted highlight came back")

-- An edit on the phone reaches the Kindle highlight.
for _,record in ipairs(cloud.annotations)do
 if record.syncId==mine.vayana_id then record.readerNote="Added on the phone";record.updatedAt=clock*1000+5 end
end
cloud.commits=cloud.commits+1
clock=clock+60
Reader:syncHighlights(false)
finish(pid)
assert(mine.note=="Added on the phone" and Highlights.queued(queue,"reader/library/main")==0)

-- A highlight KOReader refuses to draw is remembered as unplaced, so later pulls do not search for it again.
cloud.annotations[#cloud.annotations+1]={syncId="phone-2",bookSyncId="book",type="HIGHLIGHT",colorKey="blue",
 locator="epubcfi(/6/4!/4/2,/1:0,/1:12)",selectedText="Chapter one.",createdAt=clock*1000,updatedAt=clock*1000,isDeleted=false}
cloud.commits=cloud.commits+1
stale["/t.0"]=true
Reader:syncHighlights(false)
finish(pid)
assert(#annotations==1,"a highlight outside the document was drawn")
local book_state
for _,state in pairs(highlight_store.books)do book_state=state end
assert(book_state.unplaced["phone-2"] and not book_state.records["phone-2"])
cloud.commits=cloud.commits+1
searched=searches
Reader:syncHighlights(false)
finish(pid)
assert(searches==searched,"an unplaced highlight was searched for again")
stale["/t.0"]=nil

-- A repository Android has not upgraded keeps Kindle changes queued and says why.
mine.note="Edited on the Kindle";mine.datetime_updated="2027-02-01 08:00:00"
assert(Reader:scanHighlights()==1)
local publish=FakeClient.publishAnnotations
FakeClient.publishAnnotations=function()error(Highlights.ANNOTATIONS_UNSUPPORTED,0)end
for fn in pairs(scheduled)do scheduled[fn]=nil end
Reader:flushAutoSync()
finish(pid)
assert(Highlights.queued(queue,"reader/library/main")==1)
assert(settings.data.highlight_error=="Highlight changes queued: "..Highlights.ANNOTATIONS_UNSUPPORTED..".",
 tostring(settings.data.highlight_error))
-- Any other failure keeps its details out of the status.
FakeClient.publishAnnotations=function()error("HTTP 500 <html>server body</html>",0)end
for fn in pairs(scheduled)do scheduled[fn]=nil end
Reader:flushAutoSync()
finish(pid)
assert(not settings.data.highlight_error:find("server body",1,true))
FakeClient.publishAnnotations=publish
for fn in pairs(scheduled)do scheduled[fn]=nil end
Reader:flushAutoSync()
finish(pid)
assert(Highlights.queued(queue,"reader/library/main")==0 and settings.data.highlight_error==nil)
cloud.commits=cloud.commits+1

-- Turning Goodreads highlights off and on.
Reader:toggleGoodreads()
assert(settings.data.goodreads_highlights==false)
Reader:toggleGoodreads()
-- Re-enabling forgets the last complete pull, so the cloud is read again for the quotes.
reads=cloud.reads
finish(pid)
assert(cloud.reads==reads+1,"re-enabling Goodreads quotes did not read the cloud again")
assert(#annotations==1,"a hidden quote stays hidden after re-enabling")

-- Light: 10 on waking, whatever the reading light is; left alone while reading.
local light={on=false,intensity=0}
local powerd={fl_min=0,fl_max=24}
function powerd:frontlightIntensity()return light.on and light.intensity or 0 end
function powerd:isFrontlightOn()return light.on end
function powerd:setIntensity(n)light.intensity=n;light.on=n>0;return true end
function powerd:turnOnFrontlight()light.on=true end
function powerd:updateResumeFrontlightState()light.saved=light.on end
package.loaded.device={hasFrontlight=function()return true end,getPowerDevice=function()return powerd end}
assert(Reader:daytimeLightOff() and Reader:readingLightLabel()=="Reading light: 6, off 9–18","daytime light off is on by default")
settings.data.light_off_daytime=false
assert(Reader:readingLight()==6 and Reader:readingLightLabel()=="Reading light: 6")
Reader:onSuspend();Reader:onResume()
assert(light.on and light.intensity==10 and light.saved,"waking did not set light 10 at once")
-- The Kindle's own software puts an older level back: sent again, but not over a change made here.
local sent;function powerd:setIntensityHW(n)sent=n end
run(2);assert(sent==10,"light 10 was not sent again")
Reader:onSuspend();Reader:onResume();light.intensity=3;sent=nil;run(2);assert(sent==nil)
Reader:applyReadingLight();assert(light.intensity==6,"opening a book did not set the reading light")
light.intensity=3;run(2)
assert(light.intensity==3,"a brightness change while reading was overridden")
-- Sleeping before the delay cancels it.
Reader:onSuspend();Reader:onResume();Reader:onSuspend();sent=nil;run(2);assert(sent==nil)
light.intensity=3;Reader:onResume();run(2);assert(light.intensity==10)
-- Choosing a level from the menu applies and remembers it; "Don't change" leaves the light alone.
local chosen
for _,entry in ipairs(Reader:readingLightMenu())do if entry.text=="Light 8" then chosen=entry end end
chosen.callback()
assert(light.intensity==8 and settings.data.reading_light==8 and chosen.checked_func())
light.intensity=10
local current
for _,entry in ipairs(Reader:readingLightMenu())do if entry.text=="Use current brightness (10)" then current=entry end end
current.callback();assert(settings.data.reading_light==10)
Reader:readingLightMenu()[1].callback()
assert(Reader:readingLight()==nil and Reader:readingLightLabel()=="Reading light: don't change")
light.on=false;Reader:onSuspend();Reader:onResume();run(2)
assert(light.on and light.intensity==10,"waking with \"Don't change\" did not set light 10")
light.on=false;Reader:applyReadingLight();assert(not light.on,"opening a book changed the light with \"Don't change\" selected")
-- Out-of-range levels are clamped to the device's scale.
settings.data.reading_light=40;Reader:applyReadingLight();assert(light.on and light.intensity==24)
-- Daytime (9:00 to 18:00): opening a book turns the light off; at night it is set to the level. Waking gives 10.
do
 local real_date,hour=os.date,10
 os.date=function(format,t)if format=="*t" then return {hour=hour} end return real_date(format,t)end
 function powerd:turnOffFrontlight()light.on=false end
 settings.data.reading_light=10
 local toggle
 for _,entry in ipairs(Reader:readingLightMenu())do if entry.text_func and entry.text_func()=="Light off from 9:00 to 18:00" then toggle=entry end end
 assert(toggle and not toggle.checked_func())
 toggle.callback()
 assert(toggle.checked_func() and settings.data.light_off_daytime==true)
 assert(light.on,"turning on the daytime rule changed the light at once")
 Reader:applyReadingLight();assert(not light.on and light.saved==false,"opening a book at 10:00 left the light on")
 Reader:onSuspend();Reader:onResume();run(2)
 assert(light.on and light.intensity==10,"waking at 10:00 did not set light 10")
 -- A level picked from the menu in the daytime is shown at once; the next book turns it off again.
 local ten
 for _,entry in ipairs(Reader:readingLightMenu())do if entry.text=="Light 10" then ten=entry end end
 ten.callback()
 assert(light.on and light.intensity==10,"picking Light 10 at 10:00 did not set light 10")
 Reader:applyReadingLight();assert(not light.on)
 hour=8;Reader:applyReadingLight()
 assert(light.on and light.intensity==10,"opening at 8:00 did not set light 10")
 hour=18;light.on=false;Reader:applyReadingLight()
 assert(light.on and light.intensity==10,"opening at 18:00 did not set light 10")
 hour=17;Reader:applyReadingLight()
 assert(not light.on,"opening at 17:00 left the light on")
 -- With "Don't change", daytime still turns it off and night leaves it alone.
 settings.data.reading_light=0;light.on=true;Reader:applyReadingLight();assert(not light.on)
 hour=22;Reader:applyReadingLight();assert(not light.on)
 -- Hours can change, including a span across midnight; the label follows.
 settings.data.reading_light=10
 settings.data.light_day_start,settings.data.light_day_end=22,7
 assert(Reader:readingLightLabel()=="Reading light: 10, off 22–7",Reader:readingLightLabel())
 hour=23;assert(Reader:lightTarget()=="off");hour=3;assert(Reader:lightTarget()=="off")
 hour=7;assert(Reader:lightTarget()==10);hour=12;assert(Reader:lightTarget()==10)
 settings.data.light_day_start,settings.data.light_day_end=99,-4
 assert(Reader:daytimeText()=="9:00 to 18:00","out-of-range hours fall back to 9 to 18")
 settings.data.light_day_start,settings.data.light_day_end=nil,nil
 -- The quick panel's light button: off when on, the reading level when off.
 light.on,light.intensity=true,6
 assert(Reader:lightIsOn());Reader:toggleLight();assert(not light.on)
 Reader:toggleLight();assert(light.on and light.intensity==10)
 settings.data.reading_light=0;light.on=false;Reader:toggleLight();assert(light.on and light.intensity==10)
 toggle.callback();assert(not Reader:daytimeLightOff())
 os.date=real_date;powerd.turnOffFrontlight=nil
end
package.loaded.device=nil

-- Page bookmarks travel both ways: a Kindle bookmark uploads at its page's CFI, an Android one is placed by page.
do
 local pages={"epubcfi(/6/2!/4/2/1:0)","epubcfi(/6/4!/4/2/1:0)","epubcfi(/6/6!/4/2/1:0)"}
 doc.getPageCount=function()return #pages end
 doc.getPageEPubCFI=function(_,n)return pages[n] end
 doc.getPageXPointer=function(_,n)return "/t."..(n*10) end
 doc.getEPubCFIFromXPointer=function(_,xp)return "epubcfi(/6/"..math.floor(offset(xp)/5).."!/4/2/1:0)" end
 local dogear=0
 reader_ui.bookmark.setDogearVisibility=function()dogear=dogear+1 end
 Reader.reader_ready=true;Reader.awaiting_resume=false
 annotations[#annotations+1]={page="/t.20",text="in Chapter one",chapter="Chapter one",datetime="2027-01-16 08:00:00"}
 local mark=annotations[#annotations]
 Reader:onAnnotationsModified();run(3)
 assert(mark.vayana_id,"the Kindle bookmark was not linked")
 Reader:flushAutoSync();finish(pid)
 local uploaded
 for _,record in ipairs(cloud.annotations)do if record.syncId==mark.vayana_id then uploaded=record end end
 assert(uploaded and uploaded.type=="BOOKMARK" and uploaded.locator=="epubcfi(/6/4!/4/2/1:0)","Kindle bookmark not uploaded")
 assert(uploaded.colorKey=="bookmark" and uploaded.selectedText=="" and uploaded.chapterTitle=="Chapter one")
 -- An Android bookmark arrives on its page, with KOReader's chapter label, and shows the dog-ear.
 cloud.annotations[#cloud.annotations+1]={syncId="phone-mark",bookSyncId="book",type="BOOKMARK",colorKey="bookmark",
  locator=pages[3],selectedText="",chapterTitle="Chapter three",readerNote="Reread",createdAt=1700000000000,
  updatedAt=1700000000000,isDeleted=false}
 cloud.commits=cloud.commits+1
 local seen=dogear
 Reader:syncHighlights(false);finish(pid)
 local arrived
 for _,item in ipairs(annotations)do if item.vayana_id=="phone-mark" then arrived=item end end
 assert(arrived and arrived.page=="/t.30" and not arrived.drawer and not arrived.pos0,"Android bookmark not placed by page")
 assert(arrived.text=="in Chapter three" and arrived.note=="Reread" and dogear>seen)
 assert(Highlights.queued(highlight_store.queue,"reader/library/main")==0,"a bookmark from Android was queued to send back")
 -- Removing it on the Kindle deletes it everywhere.
 for i=#annotations,1,-1 do if annotations[i]==arrived then table.remove(annotations,i)end end
 Reader:onAnnotationsModified();run(3)
 Reader:flushAutoSync();finish(pid)
 local gone
 for _,grave in ipairs(cloud.tombstones)do if grave.syncId=="phone-mark" then gone=grave end end
 assert(gone,"removing an Android bookmark on the Kindle did not delete it")
 -- Leave the bookmarks out of the checks that follow.
 for i=#annotations,1,-1 do if annotations[i]==mark then table.remove(annotations,i)end end
 Reader:onAnnotationsModified();run(3);Reader:flushAutoSync();finish(pid)
end

-- Finishing the book in KOReader (Book status: Finished) sends the finish date with the position.
do
 local summary={status="reading"}
 reader_ui.doc_settings={readSetting=function(_,key)if key=="summary" then return summary end end}
 local sent,saved_snapshot,saved_publish=nil,FakeClient.snapshot,FakeClient.publishPosition
 FakeClient.snapshot=function()return {commit="c"..cloud.commits,manifest={sliceVersion=2,slices={books="b"}},
  library={{syncId="book",fileHash="hash",fileAsset={sha256="sha"},lastReadAt=0,lastLocator="earlier",readingPercent=0}}}end
 FakeClient.publishPosition=function(_,_,_,locator,_,_,_,_,_,finished)sent={locator=locator,finished=finished};return clock*1000 end
 local binding=Reader.bindings[doc.file]
 binding.last_synced_cfi=doc:getEPubCFI();binding.finished_at,binding.finish_synced=nil,nil
 Reader.observed_position=doc:getEPubCFI()
 -- Not finished: the same page is not queued.
 Reader:queueCurrentPosition()
 assert(settings.data.position_queue[doc.file]==nil)
 -- Marked finished on the same page: queued with the time it was first seen, and sent.
 summary.status="complete"
 local marked=clock*1000
 Reader:queueCurrentPosition()
 local entry=settings.data.position_queue[doc.file]
 assert(entry and entry.finishedAt==marked,"a finish on an unchanged page was not queued")
 clock=clock+30
 Reader:queueCurrentPosition()
 assert(settings.data.position_queue[doc.file].finishedAt==marked,"the finish time moved")
 Reader:flushAutoSync();finish(pid)
 assert(sent and sent.finished==marked,"the finish date was not sent with the position")
 assert(settings.data.position_queue[doc.file]==nil and binding.finish_synced==marked)
 -- Already sent: not queued again.
 sent=nil
 Reader:queueCurrentPosition()
 assert(settings.data.position_queue[doc.file]==nil)
 -- Marked as reading again: forgotten here (Android keeps its finish).
 summary.status="reading"
 Reader:queueCurrentPosition()
 assert(binding.finished_at==nil)
 FakeClient.snapshot,FakeClient.publishPosition=saved_snapshot,saved_publish
 reader_ui.doc_settings=nil
end

-- Status bars: session time at the top, today's time and sync state at the bottom, for Vayana books.
local header,footer_items,broadcasts={},{},{}
reader_ui.crelistener={page_number=1,addAdditionalHeaderContent=function(_,fn)header[#header+1]=fn end,
 removeAdditionalHeaderContent=function(_,fn)for i,v in ipairs(header)do if v==fn then table.remove(header,i)return end end end}
reader_ui.view.footer.addAdditionalFooterContent=function(_,fn)footer_items[#footer_items+1]=fn end
reader_ui.view.footer.removeAdditionalFooterContent=function(_,fn)for i,v in ipairs(footer_items)do if v==fn then table.remove(footer_items,i)return end end end
reader_ui.view.view_mode="page"
doc.configurable={status_line=0}
ui_manager.broadcastEvent=function(_,event)broadcasts[#broadcasts+1]=event.name end
local function texts(list)local t={};for i,fn in ipairs(list)do t[i]=fn()end;return table.concat(t,"|")end
Reader:cancelHighlightTasks();Reader.reading_timer=nil;Reader.session_counts={};settings.data.reading_today=nil
settings.data.highlight_error=nil;settings.data.auto_sync_error=nil
Reader.reading_paused=false;Reader.awaiting_resume=false;Reader.suppress_capture=false
Reader:startReadingTimer()
Reader:installStatusItems()
assert(#header==1 and #footer_items==2,"default places: session top, today and sync bottom")
assert(broadcasts[#broadcasts]=="RefreshAdditionalContent")
assert(texts(header)=="0m" and texts(footer_items)=="Today 0m|")
-- Three pages of 50 seconds, then the reader is left open: shown time grows by one page at most.
for page=2001,2003 do clock=clock+50;Reader:onPageUpdate(page)end
assert(texts(header)=="2m",texts(header))
clock=clock+3000
assert(texts(header)=="3m" and texts(footer_items)=="Today 3m|","a reader left open was shown as reading time")
clock=clock+20;Reader:onPageUpdate(2004)
assert(texts(header)=="3m")
-- A session started before midnight counts only its time after midnight in today's total.
local live=Reader.reading_timer.session.syncId
local before_midnight=math.floor(Reader.reading_timer.elapsed)
assert(before_midnight==200,"a long gap should count one 50-second page")
settings.data.reading_today={day="2000-01-01",sessions={[live]=before_midnight}}
assert(Reader:todaySeconds(clock)<=5,"yesterday's reading counted today")
clock=clock+30;Reader:onPageUpdate(2005)
assert(settings.data.reading_today.base[live]==before_midnight and Reader:todaySeconds(clock)==30)
assert(texts(header)=="3m")
-- Sync state appears only when something needs attention.
settings.data.highlight_error="Highlight changes queued"
assert(texts(footer_items)=="Today 0m|Sync retrying")
settings.data.highlight_error=nil
-- The Top and Bottom status bar menus move an item between top, bottom and off.
local function menuEntry(menu,text)for _,entry in ipairs(menu)do if entry.text==text then return entry end end end
local status_menu=Reader:statusMenu()
assert(status_menu[1].text=="Top status bar" and status_menu[2].text=="Bottom status bar")
local top_session=menuEntry(status_menu[1].sub_item_table_func(),"Session time (Vayana)")
local bottom_session=menuEntry(status_menu[2].sub_item_table_func(),"Session time (Vayana)")
assert(top_session.checked_func() and not bottom_session.checked_func())
bottom_session.callback()
assert(#header==0 and #footer_items==3 and bottom_session.checked_func() and not top_session.checked_func())
bottom_session.callback()
assert(#header==0 and #footer_items==2 and not bottom_session.checked_func() and not top_session.checked_func())
top_session.callback()
assert(#header==1 and #footer_items==2 and top_session.checked_func())
-- KOReader's own items join each bar's menu, taken from the menus KOReader builds (its About entry left out).
do
 local footer=reader_ui.view.footer
 local saved_alt,saved_add,saved_titles=reader_ui.crelistener.getAltStatusBarMenu,footer.addToMainMenu,footer.textOptionTitles
 assert(menuEntry(Reader:topStatusMenu(),"Open an EPUB to choose KOReader's top bar items"),"no note without KOReader's top items")
 assert(menuEntry(Reader:bottomStatusMenu(),"Open a book to choose KOReader's bottom bar items"),"no note without KOReader's bottom items")
 local title={text="Book title",checked_func=function()return true end,callback=function()end}
 reader_ui.crelistener.getAltStatusBarMenu=function()return {sub_item_table={{text="About alt status bar"},title}} end
 local clock={text_func=function()return "Current time" end}
 local page={text_func=function()return "Current page (/)" end}
 local arranged=0
 local arrange={text="Arrange items in status bar",callback=function()arranged=arranged+1 end}
 footer.textOptionTitles=function(_,option)return option=="page_progress" and "Current page (/)" or option end
 footer.addToMainMenu=function(_,menu)menu.status_bar={sub_item_table={{text="Progress bar",sub_item_table={{text="Show progress bar"}}},
  {text="Status bar items",sub_item_table={page,clock}},
  {text="Configure items",sub_item_table={arrange}}}} end
 local top=Reader:topStatusMenu()
 assert(top[#top]==title and not menuEntry(top,"About alt status bar") and top[#top-1].separator)
 local bottom=Reader:bottomStatusMenu()
 assert(bottom[#bottom]==clock and bottom[#bottom-1]==page and bottom[#bottom-2].separator)
 -- KOReader's progress bar is not a text item: its own submenu sits under the all-at-once switch.
 assert(bottom[2].text=="Progress bar" and bottom[2].sub_item_table[1].text=="Show progress bar")
 assert(menuEntry(bottom,"Arrange items in status bar")==arrange,"Native bottom arranger was not exposed")
 menuEntry(bottom,"Arrange items in status bar").callback();assert(arranged==1)
 -- A KOReader whose menus fail to build still shows Vayana's items.
 footer.addToMainMenu=function()error("changed menu") end
 assert(menuEntry(Reader:bottomStatusMenu(),"Today's reading (Vayana)"))
 reader_ui.crelistener.getAltStatusBarMenu,footer.addToMainMenu,footer.textOptionTitles=saved_alt,saved_add,saved_titles
end
-- Each bar remembers its Vayana order; the sorter changes rendered output and survives reinstallation.
do
 local saved_show,saved_sort=ui_manager.show,package.loaded["ui/widget/sortwidget"]
 local sorter
 ui_manager.show=function(_,widget)sorter=widget end
 package.loaded["ui/widget/sortwidget"]={new=function(_,args)return args end}
 local saved_places={settings.data.status_session,settings.data.status_today,settings.data.status_sync}
 local saved_orders={settings.data.status_order_top,settings.data.status_order_bottom}
 local function keys(place)
  local result={};for _,item in ipairs(Reader:orderedStatusItems(place))do result[#result+1]=item.key end
  return table.concat(result,",")
 end
 assert(not menuEntry(Reader:topStatusMenu(),"Arrange Vayana items").enabled_func())
 settings.data.status_session="bottom"
 Reader:installStatusItems()
 local arrange=menuEntry(Reader:bottomStatusMenu(),"Arrange Vayana items")
 assert(arrange.enabled_func());arrange.callback()
 assert(#sorter.item_table==3)
 sorter.item_table[1],sorter.item_table[3]=sorter.item_table[3],sorter.item_table[1]
 sorter.callback()
 assert(keys("bottom")=="status_sync,status_today,status_session")
 settings.data.highlight_error="Queued"
 assert(footer_items[1]()=="Sync retrying","Bottom order did not reach the rendered bar")
 Reader:installStatusItems();assert(footer_items[1]()=="Sync retrying","Reinstallation lost bottom order")
 settings.data.status_session="top";settings.data.status_today="top";settings.data.status_sync="top"
 menuEntry(Reader:topStatusMenu(),"Arrange Vayana items").callback()
 sorter.item_table[1],sorter.item_table[2]=sorter.item_table[2],sorter.item_table[1];sorter.callback()
 assert(keys("top")=="status_today,status_session,status_sync")
 assert(header[1]():find("Today ",1,true)==1,"Top order did not reach the rendered bar")
 assert(settings.data.status_order_bottom[1]=="status_sync","Top ordering overwrote bottom preference")
 doc.configurable.status_line=1;Reader:installStatusItems()
 assert(#header==0 and footer_items[1]():find("Today ",1,true)==1,"Top fallback lost its order")
 doc.configurable.status_line=0
 -- Unknown and duplicate saved keys cannot duplicate an item or drop newly enabled ones.
 settings.data.status_order_top={"removed","status_sync","status_sync"}
 assert(keys("top")=="status_sync,status_session,status_today")
 settings.data.highlight_error=nil
 settings.data.status_session,settings.data.status_today,settings.data.status_sync=saved_places[1],saved_places[2],saved_places[3]
 settings.data.status_order_top,settings.data.status_order_bottom=saved_orders[1],saved_orders[2]
 ui_manager.show=saved_show;package.loaded["ui/widget/sortwidget"]=saved_sort
 Reader:installStatusItems()
end
-- With KOReader's top bar off, top items show at the bottom instead.
doc.configurable.status_line=1
Reader:onSetStatusLine()
assert(#header==0 and #footer_items==3,"top items were lost with the top bar off")
doc.configurable.status_line=0;Reader:onSetStatusLine()
assert(#header==1 and #footer_items==2)
-- Scroll mode has no top bar: switching modes moves top items down and back.
reader_ui.view.view_mode="scroll";Reader:onSetViewMode("scroll")
assert(#header==0 and #footer_items==3,"session time lost in scroll mode")
reader_ui.view.view_mode="page";Reader:onSetViewMode("page")
assert(#header==1 and #footer_items==2)
-- Without KOReader's page number or count in the top bar, the item brings its own spacing.
reader_ui.crelistener.page_number=0
assert(texts(header):match("^%d+m  $"),"top item runs into the next one: '"..texts(header).."'")
reader_ui.crelistener.page_number=1
-- Reading times are worked out once per page turn (and at most once a minute), not on every redraw.
do
 local calls,saved_session=0,Reader.sessionSeconds
 Reader.sessionSeconds=function(self,now)calls=calls+1;return plugin.sessionSeconds(self,now)end
 Reader:installStatusItems()
 texts(header);texts(header);texts(header)
 assert(calls==1,"session time recomputed on every redraw: "..calls)
 clock=clock+30;texts(header);assert(calls==1)
 Reader:onPageUpdate(3001);texts(header);assert(calls==2,"a page turn did not update the session time")
 clock=clock+60;texts(header);assert(calls==3,"a minute without page turns kept an old time")
 Reader.sessionSeconds=saved_session
end
-- The sync state redraws the bottom bar when it changes, and only then; with nothing queued it is free.
do
 local footer=reader_ui.view.footer
 local refreshes,scans=0,0
 footer.onRefreshAdditionalContent=function()refreshes=refreshes+1 end
 local saved_queued=Highlights.queued
 Highlights.queued=function(...)scans=scans+1;return saved_queued(...)end
 Reader.reader_ready=true;Reader:installStatusItems()
 for k in pairs(highlight_store.queue or {})do highlight_store.queue[k]=nil end
 Reader:scheduleAutoSync(false);Reader:scheduleAutoSync(false)
 assert(refreshes==0 and scans==0,"an empty queue was scanned or redrawn")
 Highlights.enqueue(highlight_store.queue,"reader/library/main",{{syncId="bar-1",bookSyncId="book",type="BOOKMARK",
  colorKey="bookmark",locator="epubcfi(/6/4!/4/2/1:0)",selectedText="",createdAt=clock*1000,updatedAt=clock*1000,isDeleted=false}})
 Reader:scheduleAutoSync(false)
 assert(refreshes==1 and texts(footer_items):find("1 unsent",1,true),"a new unsent change was not shown")
 Reader:scheduleAutoSync(false);assert(refreshes==1,"the bar was redrawn with nothing changed")
 for k in pairs(highlight_store.queue)do highlight_store.queue[k]=nil end
 Reader:scheduleAutoSync(false);assert(refreshes==2,"the bar kept showing a sent change")
 -- In the top bar it waits for the next page turn: no whole-page redraw.
 settings.data.status_sync="top";Reader:installStatusItems()
 Highlights.enqueue(highlight_store.queue,"reader/library/main",{{syncId="bar-2",bookSyncId="book",type="BOOKMARK",
  colorKey="bookmark",locator="epubcfi(/6/4!/4/2/1:0)",selectedText="",createdAt=clock*1000,updatedAt=clock*1000,isDeleted=false}})
 Reader:scheduleAutoSync(false);assert(refreshes==2)
 for k in pairs(highlight_store.queue)do highlight_store.queue[k]=nil end
 settings.data.status_sync=nil;Reader:installStatusItems()
 Highlights.queued=saved_queued;footer.onRefreshAdditionalContent=nil
end
-- KOReader's top bar is off by default: offered once, and a Status bar switch, both like KOReader's own.
do
 local shown,seen,global={},{},{}
 local saved_show,saved_handle,saved_global=ui_manager.show,reader_ui.handleEvent,G_reader_settings
 ui_manager.show=function(_,w)shown[#shown+1]=w end
 reader_ui.handleEvent=function(_,event)seen[#seen+1]=event.name..":"..tostring(event.args)
  if event.name=="SetStatusLine" then Reader:onSetStatusLine()end end
 G_reader_settings={saveSetting=function(_,k,v)global[k]=v end}
 settings.data.top_bar_offered=nil;settings.data.status_bar_offered=true
 doc.configurable.status_line=1;Reader:onSetStatusLine()
 Reader.awaiting_resume=true;Reader:offerStatusBarFix();assert(#shown==0,"top bar offered over the resume prompt")
 Reader.awaiting_resume=false;Reader:offerStatusBarFix()
 assert(#shown==1 and shown[1].ok_text=="Turn on","top bar not offered")
 Reader:offerStatusBarFix();assert(#shown==1,"top bar offered twice")
 shown[1].ok_callback()
 assert(doc.configurable.status_line==0 and global.copt_status_line==0 and seen[#seen]=="SetStatusLine:0")
 assert(#header==1 and #footer_items==2,"session time did not move to the top bar")
 local switch
 for _,entry in ipairs(Reader:topStatusMenu())do if entry.text=="Show top status bar (EPUB)" then switch=entry end end
 assert(switch and switch.enabled_func() and switch.checked_func())
 switch.callback()
 assert(doc.configurable.status_line==1 and global.copt_status_line==1 and #header==0 and #footer_items==3)
 switch.callback();assert(#header==1 and switch.checked_func())
 -- Not offered without top items, or in scroll mode.
 settings.data.top_bar_offered=nil;doc.configurable.status_line=1
 settings.data.status_session="bottom";assert(not Reader:offerTopBar())
 settings.data.status_session=nil;reader_ui.view.view_mode="scroll";assert(not Reader:offerTopBar())
 assert(not switch.enabled_func())
 reader_ui.view.view_mode="page";doc.configurable.status_line=0;Reader:onSetStatusLine()
 settings.data.top_bar_offered=true;settings.data.status_bar_offered=nil
 ui_manager.show,reader_ui.handleEvent,G_reader_settings=saved_show,saved_handle,saved_global
 assert(#header==1 and #footer_items==2)
end
-- KOReader's default bottom bar shows one item at a time: the Vayana items are hidden behind a tap.
do
 local footer=reader_ui.view.footer
 local calls={}
 footer.settings={all_at_once=false}
 footer.mode_list={off=0,page_progress=1,additional_content=22}
 footer.mode=1
 footer.updateFooterTextGenerator=function()calls[#calls+1]="generator"end
 footer.set_has_no_mode=function()calls[#calls+1]="has_no_mode"end
 footer.applyFooterMode=function(self,mode)if mode~=nil then self.mode=mode end;reader_ui.view.footer_visible=self.mode~=0 end
 footer.refreshFooter=function(_,refresh,signal)calls[#calls+1]="refresh:"..tostring(refresh)..":"..tostring(signal)end
 reader_ui.view.footer_visible=true
 assert(Reader:bottomItemsHidden(),"one-item-at-a-time bar not detected")
 footer.mode=22;assert(not Reader:bottomItemsHidden(),"the External content page shows the items")
 footer.mode=1
 -- Asked once; "Not now" changes nothing and is not asked again.
 local shown={}
 local saved_show=ui_manager.show
 ui_manager.show=function(_,w)shown[#shown+1]=w end
 settings.data.status_bar_offered=nil
 Reader.awaiting_resume=true;Reader:offerStatusBarFix();assert(#shown==0,"asked over the resume prompt")
 Reader.awaiting_resume=false;Reader:offerStatusBarFix()
 assert(#shown==1 and shown[1].ok_text=="Show all" and settings.data.status_bar_offered==true)
 Reader:offerStatusBarFix();assert(#shown==1,"asked twice")
 assert(footer.settings.all_at_once==false and #calls==0)
 -- "Show all" turns on KOReader's all-at-once setting and redraws the bar.
 shown[1].ok_callback()
 assert(footer.settings.all_at_once==true and not Reader:bottomItemsHidden())
 assert(calls[1]=="has_no_mode" and calls[2]=="generator" and calls[#calls]=="refresh:true:false")
 -- A hidden bar counts as hidden, and showing all items also shows the bar.
 footer.mode=0;reader_ui.view.footer_visible=false
 assert(Reader:bottomItemsHidden())
 local saved_global=G_reader_settings
 local saved_mode
 G_reader_settings={saveSetting=function(_,k,v)if k=="reader_footer_mode"then saved_mode=v end end}
 Reader:setAllFooterItems(true)
 assert(reader_ui.view.footer_visible and footer.mode==1 and saved_mode==1 and calls[#calls]=="refresh:true:true")
 G_reader_settings=saved_global
 -- The Status bar menu switch reflects and toggles the same setting.
 local switch
 for _,entry in ipairs(Reader:bottomStatusMenu())do if entry.text=="Show all bottom bar items at once" then switch=entry end end
 assert(switch and switch.enabled_func() and switch.checked_func()==true)
 switch.callback();assert(footer.settings.all_at_once==false and switch.checked_func()==false)
 switch.callback();assert(footer.settings.all_at_once==true)
 -- Turning it off while the bar is hidden: when KOReader shows the bar again, the page is re-laid out.
 footer.mode=0;reader_ui.view.footer_visible=false
 footer.updateFooterTextGenerator=function(self)if not self.settings.all_at_once then self.mode=1 end end
 G_reader_settings={saveSetting=function(_,k,v)if k=="reader_footer_mode"then saved_mode=v end end}
 saved_mode=nil;switch.callback()
 assert(footer.settings.all_at_once==false and reader_ui.view.footer_visible and saved_mode==1)
 assert(calls[#calls]=="refresh:true:true","a bar that reappeared was not re-laid out")
 G_reader_settings=saved_global
 footer.updateFooterTextGenerator=function()calls[#calls+1]="generator"end
 switch.callback();assert(footer.settings.all_at_once==true and calls[#calls]=="refresh:true:false")
 -- With no bottom items there is nothing to offer.
 settings.data.status_bar_offered=nil;footer.settings.all_at_once=false
 local saved_places={settings.data.status_today,settings.data.status_sync}
 settings.data.status_today="off";settings.data.status_sync="off"
 Reader:installStatusItems();assert(not Reader:bottomItemsHidden())
 Reader:offerStatusBarFix();assert(#shown==1)
 settings.data.status_today,settings.data.status_sync=saved_places[1],saved_places[2]
 Reader:installStatusItems()
 ui_manager.show=saved_show
 footer.settings=nil
end
-- Closing the book removes them; books outside Vayana get none.
Reader:onCloseDocument()
assert(#header==0 and #footer_items==0)
local saved_binding=Reader.bindings[doc.file];Reader.bindings[doc.file]=nil
Reader:installStatusItems();assert(#header==0 and #footer_items==0)
Reader.bindings[doc.file]=saved_binding

-- Wi-Fi off after closing a book: opt-in, after the closing upload, and never while Vayana still needs it.
do
 local network=package.loaded["ui/network/manager"]
 local off,wifi_on=0,true
 network.isWifiOn=function()return wifi_on end
 network.disableWifi=function(_,_,interactive)off=off+1;wifi_on=false;assert(interactive==false,"turned off as if by the user")end
 local function close()Reader.reader_ready=true;Reader:onCloseDocument()end
 -- Start with nothing waiting to upload (earlier checks leave reading time queued).
 for key in pairs(settings.data.reading_time_queue or {})do settings.data.reading_time_queue[key]=nil end
 for key in pairs(settings.data.position_queue or {})do settings.data.position_queue[key]=nil end
 -- No reading in progress: closing must not queue a reading session here.
 Reader.reading_timer=nil;Reader.observed_position=doc:getEPubCFI()
 -- Off by default: closing leaves Wi-Fi alone.
 assert(not Reader:wifiOffEnabled())
 close();run(5);assert(off==0)
 -- On: nothing to send, so Wi-Fi goes off shortly after closing.
 Reader:toggleWifiOff();assert(Reader:wifiOffEnabled() and settings.data.wifi_off_after_close==true)
 close();run(5)
 -- A prompt upload still scheduled from before finds nothing to send: Wi-Fi goes off once it has run.
 run(1);assert(off==1,"Wi-Fi was not turned off after closing")
 -- Already off: nothing to do.
 close();run(5);assert(off==1)
 wifi_on=true
 -- Something to send: it waits for the closing upload, then turns off.
 local function queueOne(id)
  Highlights.enqueue(highlight_store.queue,"reader/library/main",{{syncId=id,bookSyncId="book",type="BOOKMARK",
   colorKey="bookmark",locator="epubcfi(/6/4!/4/2/1:0)",selectedText="",createdAt=clock*1000,updatedAt=clock*1000,isDeleted=false}})
 end
 queueOne("wifi-1")
 close();run(5)
 assert(off==1,"Wi-Fi went off before the closing upload")
 run(1);assert(processes[pid] and not processes[pid].done,"the closing upload did not start")
 run(5);assert(off==1,"Wi-Fi went off during the closing upload")
 finish(pid)
 assert(off==2,"Wi-Fi stayed on after the closing upload")
 wifi_on=true
 -- Opening the library or another book first keeps it on.
 close();Reader:keepWifi();run(5);assert(off==2)
 close();Reader:onSuspend();Reader:onResume();run(5);assert(off==2,"sleeping left Wi-Fi to be turned off on waking")
 -- Turning the option off cancels a pending turn-off.
 close();Reader:toggleWifiOff();run(5);assert(off==2 and not Reader:wifiOffEnabled())
 network.isWifiOn,network.disableWifi=nil,nil
end

-- Download all books: on request only, in the background, most recent first, skipping what is here;
-- it survives sleep, can be stopped, and stops when storage runs low or downloads keep failing.
do
 local lfs_stub=package.loaded["libs/libkoreader-lfs"]
 local saved_attributes,saved_rename,saved_show,saved_snapshot=lfs_stub.attributes,os.rename,ui_manager.show,FakeClient.snapshot
 local shown
 ui_manager.show=function(_,widget)shown=widget;ShownMessage=widget and widget.text end
 os.rename=function(from,to)files[to]=files[from] or "book";files[from]=nil;return true end
 lfs_stub.attributes=function(path,key)
  if key=="mode" and files[path] then return "file" end
  if key=="mode" and (path:match("%.epub$") or path:match("%.pdf$")) then return nil end
  return "directory"
 end
 local function asset(n,size)return {id=string.rep("a",15)..n,sha256=string.rep(tostring(n),64),sizeBytes=size or 1000}end
 local library={
  {syncId="b1",title="One",format="EPUB",lastReadAt=1,fileAsset=asset(1)},
  {syncId="b2",title="Two",format="PDF",lastReadAt=5,fileAsset=asset(2)},
  {syncId="b3",title="Three",format="EPUB",lastReadAt=0,fileAsset=asset(3)},
  {syncId="b4",title="Four",format="MOBI",lastReadAt=9,fileAsset=asset(4)},
 }
 Reader.state={commit="c0",library=library}
 FakeClient.snapshot=function()return {commit="c9",library=library}end
 local downloads,fail={},{}
 FakeClient.download=function(_,ref,commit,path)
  assert(commit=="c9","downloaded from an old commit")
  downloads[#downloads+1]=ref.sha256:sub(1,1)
  if fail[ref.sha256:sub(1,1)] then error("network down") end
 end
 local function reset()
  for _,b in ipairs(library)do files[Reader:bookPath(b)]=nil end
  downloads,fail={},{}
 end
 local function start()
  shown=nil
  Reader:bulkAction("books")
  assert(shown and shown.ok_callback,"no confirmation before downloading all books")
  shown.ok_callback()
  return pid
 end
 assert(Reader:bulkButton("books")=="Download all books")
 -- Start: confirmation with count and size; then a background run with progress.
 Reader:bulkAction("books")
 assert(shown.text:find("Download 3 books (3 KB)",1,true),shown.text)
 shown.ok_callback()
 local job=pid
 assert(processes[job] and not processes[job].done and settings.data.bulk_download=="books")
 assert(Reader:bulkButton("books")=="Downloading all books: 0 of 3 books. Tap to stop",Reader:bulkButton("books"))
 Reader:bulkAction("covers")
 assert(ShownMessage:find("still running",1,true),"a second download-all started alongside the first")
 finish(job)
 assert(table.concat(downloads,",")=="2,1,3","not most recently read first: "..table.concat(downloads,","))
 assert(files[Reader:bookPath(library[2])],"the book was not saved")
 assert(ShownMessage=="Downloaded 3 of 3 books.",ShownMessage)
 assert(settings.data.bulk_download==nil and files["settings/vayana-cache/"..Bulk.PROGRESS]==nil)
 -- Nothing left: says so, no run.
 local before=pid
 Reader:bulkAction("books")
 assert(pid==before and ShownMessage:find("already",1,true))
 -- Sleep interrupts it; waking resumes it, skipping what finished.
 reset()
 files[Reader:bookPath(library[2])]="book"
 job=start()
 Reader:onSuspend();run(1)
 assert(processes[job].done and settings.data.bulk_download=="books","sleep cancelled the request")
 Reader:onResume();run(15)
 assert(pid>job,"waking did not resume downloading all books")
 finish(pid)
 assert(table.concat(downloads,",")=="1,3" and ShownMessage=="Downloaded 2 of 2 books.",ShownMessage)
 -- Stop: asks, stops the run, keeps the request cleared.
 reset()
 job=start()
 Reader:bulkAction("books")
 assert(shown.ok_text=="Stop");shown.ok_callback();run(1)
 assert(processes[job].done and settings.data.bulk_download==nil and ShownMessage:find("Stopped downloading all books",1,true))
 Reader:onResume();run(15);assert(pid==job,"a stopped download-all resumed")
 -- Storage: stops before a book that does not fit.
 reset()
 io.popen=function()return {read=function()return "Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/a 100 50 1000 5% /mnt/us\n" end,close=function()end}end
 job=start();finish(job)
 assert(#downloads==0 and ShownMessage:find("nearly full",1,true),ShownMessage)
 io.popen=nil
 -- Repeated failures stop it; finished downloads stay.
 reset()
 fail={["2"]=true,["1"]=true,["3"]=true}
 job=start();finish(job)
 assert(ShownMessage:find("repeated failures",1,true) and settings.data.bulk_download==nil,ShownMessage)
 -- Wi-Fi lost mid-run: the request is kept quietly and continues on reconnecting.
 local net=package.loaded["ui/network/manager"]
 reset();fail={["2"]=true,["1"]=true,["3"]=true}
 job=start();net.isOnline=function()return false end
 ShownMessage=nil;finish(job)
 assert(settings.data.bulk_download=="books" and ShownMessage==nil,"losing Wi-Fi ended the run: "..tostring(ShownMessage))
 net.isOnline=function()return true end;fail={}
 Reader:onNetworkConnected();assert(pid>job,"reconnecting did not continue");finish(pid)
 assert(ShownMessage=="Downloaded 3 of 3 books.",ShownMessage)
 -- The time limit on one run: it continues by itself, without an error.
 reset();job=start();ShownMessage=nil
 clock=clock+3*3600+5;run(1);run(1)
 assert(processes[job].done and settings.data.bulk_download=="books" and ShownMessage==nil)
 run(30);assert(pid>job,"a timed-out run did not continue");finish(pid)
 assert(ShownMessage=="Downloaded 3 of 3 books.",ShownMessage)
 reset()
 lfs_stub.attributes,os.rename,ui_manager.show,FakeClient.snapshot=saved_attributes,saved_rename,saved_show,saved_snapshot
 FakeClient.download=nil
 Reader.state=nil
end

-- The saved library is decoded once and reused until the file changes.
do
 local lfs_stub=package.loaded["libs/libkoreader-lfs"]
 local saved_attributes,saved_io=lfs_stub.attributes,io.open
 local stamp,opens=1,0
 local path="settings/vayana-cache/library.json"
 files[path]=package.loaded.json.encode({{syncId="cached"}})
 lfs_stub.attributes=function(p,key)
  if p==path then local a={mode="file",modification=stamp,size=10};if key then return a[key] end;return a end
  return saved_attributes(p,key)
 end
 io.open=function(p,mode)if p==path then opens=opens+1 end;return saved_io(p,mode)end
 Reader.state=nil
 local first=Reader:cachedLibrary()
 assert(first and first[1].syncId=="cached" and Reader:cachedLibrary()==first and opens==1,"the saved library was read again")
 stamp=2;files[path]=package.loaded.json.encode({{syncId="synced"}})
 assert(Reader:cachedLibrary()[1].syncId=="synced" and opens==2,"a changed library file was not read")
 lfs_stub.attributes,io.open=saved_attributes,saved_io
 files[path]=nil
end

-- A saved library is written beside the file and renamed over it: a failed write keeps the old one.
do
 local saved_rename=os.rename
 local path="settings/vayana-cache/library.json"
 os.rename=function(from,to)files[to]=files[from];files[from]=nil;return true end
 Reader:saveSyncResult(path,{books=1})
 local first=files[path]
 assert(first and files[path..".tmp"]==nil,"the library was not saved")
 os.rename=function()return nil,"No space left on device" end
 local ok,err=pcall(Reader.saveSyncResult,Reader,path,{books=2})
 assert(not ok and tostring(err):find("Could not save the library",1,true),"a failed save was not reported")
 assert(files[path]==first,"a failed save damaged the saved library")
 assert(files[path..".tmp"]==nil,"a failed save left its temporary file")
 os.rename=saved_rename
 files[path]=nil
end

-- Covers: the visible page first, then the rest of the library while the library screen stays open.
do
 local lfs_stub=package.loaded["libs/libkoreader-lfs"]
 local saved_attributes,saved_fetch=lfs_stub.attributes,Covers.fetch
 lfs_stub.attributes=function(path,key)if key=="mode" and files[path] then return "file" end;return saved_attributes(path,key)end
 local fetched={}
 Covers.fetch=function(book,_,directory)
  fetched[#fetched+1]=book.syncId;files[Covers.path(directory,book,Protocol)]="png";return true
 end
 local library={}
 for n=1,25 do
  local hex=string.format("%02x",n)
  library[n]={syncId="c"..n,coverAsset={id="cover_asset_id_"..hex.."xx",sha256=string.rep(hex,32),sizeBytes=100}}
 end
 local open,redraws=true,0
 local function show()Reader:loadCovers({library[1],library[2]},function()redraws=redraws+1 end,library,function()return open end)end
 local before=pid
 show()
 assert(pid==before+1,"the visible page's covers did not load")
 finish(pid)
 assert(table.concat(fetched,",")=="c1,c2" and redraws==1)
 -- Then, with the screen still open, the rest a batch at a time, without redrawing.
 run(2);assert(pid==before+2,"the rest of the library did not start filling");finish(pid)
 assert(#fetched==12 and fetched[3]=="c3" and fetched[12]=="c12" and redraws==1,table.concat(fetched,","))
 run(2);finish(pid)
 assert(#fetched==22 and redraws==1)
 -- Closing the library screen stops it.
 open=false;run(2)
 assert(pid==before+3,"covers kept downloading after the library closed")
 -- Reopening continues; a download-all of covers takes over instead.
 open=true;Reader.cover_fill=nil
 settings.data.bulk_download="covers";show();assert(pid==before+3,"filled covers alongside Download all covers")
 settings.data.bulk_download=nil;show();finish(pid)
 assert(#fetched==25,"the last covers were not fetched")
 run(2);assert(pid==before+4,"a finished fill kept spawning")
 -- A page with missing covers interrupts a background fill batch, which is then retried.
 local more={}
 for n=1,15 do
  local hex=string.format("%02x",n+64)
  more[n]={syncId="m"..n,coverAsset={id="cover_asset_id_"..hex.."xx",sha256=string.rep(hex,32),sizeBytes=100}}
 end
 fetched={};redraws=0;Reader.cover_fill=nil
 files[Covers.path(Reader.cover_dir,more[1],Protocol)]="png"
 Reader:loadCovers({more[1]},function()redraws=redraws+1 end,more,function()return open end)
 local batch=pid
 assert(Reader.cover_filling and processes[batch] and not processes[batch].done,"no fill batch")
 Reader:loadCovers({more[14]},function()redraws=redraws+1 end,more,function()return open end)
 assert(processes[batch].done,"the fill batch was not stopped for the visible page")
 run(1);assert(pid==batch+1,"the visible page was not fetched after stopping the batch");finish(pid)
 assert(table.concat(fetched,",")=="m14" and redraws==1,table.concat(fetched,","))
 run(2);finish(pid)
 assert(fetched[2]=="m2","the interrupted batch was not retried: "..table.concat(fetched,","))
 open=false
 lfs_stub.attributes,Covers.fetch=saved_attributes,saved_fetch
end

-- Deep debug pass, 0.6.7.
do
 local saved_show=ui_manager.show
 local widgets={}
 ui_manager.show=function(_,w)widgets[#widgets+1]=w;ShownMessage=w and w.text end
 -- The top bar choice reaches every Vayana EPUB, including ones whose own settings say off.
 local seen={}
 local saved_handle=reader_ui.handleEvent
 reader_ui.handleEvent=function(_,event)seen[#seen+1]=event.name..":"..tostring(event.args)end
 Reader.bindings[doc.file]=Reader.bindings[doc.file] or {syncId="book",fileHash="hash",sha256="sha",format="EPUB",baseline=0}
 reader_ui.view.view_mode="page"
 settings.data.top_bar=nil;doc.configurable.status_line=1
 assert(not Reader:applyTopBarChoice(),"applied a top bar nobody chose")
 settings.data.top_bar="on"
 assert(Reader:applyTopBarChoice() and doc.configurable.status_line==0 and seen[#seen]=="SetStatusLine:0",
  "a book opened before kept its top bar off")
 assert(not Reader:applyTopBarChoice(),"re-applied an unchanged top bar")
 local binding=Reader.bindings[doc.file];Reader.bindings[doc.file]=nil
 settings.data.top_bar="off";assert(not Reader:applyTopBarChoice(),"changed a book outside Vayana")
 Reader.bindings[doc.file]=binding
 assert(Reader:applyTopBarChoice() and doc.configurable.status_line==1)
 -- Choosing in Vayana is remembered; a choice made means no offer.
 settings.data.top_bar_offered=nil
 assert(not Reader:offerTopBar(),"offered the top bar after a choice was made")
 settings.data.top_bar=nil;doc.configurable.status_line=0
 reader_ui.handleEvent=saved_handle
 Reader:onSetStatusLine()
 -- Wi-Fi off waits for a background download that outlasts the closing upload, then goes off.
 local network=package.loaded["ui/network/manager"]
 local off,wifi_on=0,true
 network.isWifiOn=function()return wifi_on end
 network.disableWifi=function()off=off+1;wifi_on=false end
 settings.data.wifi_off_after_close=true
 Reader:background("test-download",function()return 1 end,function()end)
 local download=pid
 Reader.reader_ready=true;Reader:onCloseDocument();run(5)
 assert(off==0,"Wi-Fi went off during a download")
 finish(download)
 assert(off==1,"Wi-Fi stayed on after the download finished")
 settings.data.wifi_off_after_close=nil;network.isWifiOn,network.disableWifi=nil,nil
 -- A clean Download all closes its message by itself; one with failures waits for a tap.
 Reader:finishBulk("books",{done=3,failed=0,total=3})
 assert(widgets[#widgets].timeout==5,"a clean finish needs a tap")
 Reader:finishBulk("books",{done=2,failed=1,total=3})
 assert(widgets[#widgets].timeout==nil,"a finish with failures closed by itself")
 -- Stopping Download all covers removes partial cover files.
 local lfs_stub=package.loaded["libs/libkoreader-lfs"]
 local saved_attributes=lfs_stub.attributes
 lfs_stub.attributes=function(path,key)if key=="mode" and files[path] then return "file" end;return saved_attributes(path,key)end
 local cover={syncId="cv",title="Cover",format="EPUB",coverAsset={id="cover_asset_id_ffxx",sha256=string.rep("f",64),sizeBytes=100}}
 Reader.state={commit="c",library={cover}}
 settings.data.bulk_download="covers";Reader:runBulk()
 local target=Covers.path(Reader.cover_dir,cover,Protocol)
 files[target..".encrypted.part"]="x";files[target..".tmp"]="x"
 Reader:stopBulk();run(1)
 assert(files[target..".encrypted.part"]==nil and files[target..".tmp"]==nil,"partial cover files were left behind")
 lfs_stub.attributes=saved_attributes
 Reader.state=nil
 ui_manager.show=saved_show
end

dofile,io.open,os.remove,os.time=saved_dofile,saved_open,saved_remove,saved_time
print("PASS: plugin highlight pull, Goodreads quotes, Kindle uploads, deletions and phone edits")

-- The plugin's highlight sync end to end: pull from a fake cloud, place in a fake document,
-- draw in KOReader's annotation list, queue Kindle changes and publish them with automatic sync.
local modules={Protocol=Protocol,CFI=CFI,Library=Library,AutoSync=AutoSync,ReadingTime=ReadingTime,
 Highlights=Highlights,Placement=Placement}
local FakeClient,FakeGitHub
local saved_dofile=dofile
dofile=function(path)
 for name,module in pairs({protocol="Protocol",cfi="CFI",library="Library",autosync="AutoSync",
  readingtime="ReadingTime",highlights="Highlights",placement="Placement"})do
  if path:match("/"..name.."%.lua$")then return modules[module]end
 end
 if path:match("/_meta.lua$")then return {version="test"}end
 if path:match("/crypto.lua$")then return {fileHash=function()return "sha"end,randomId=function()return "rand"..tostring(os.time())end}end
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
   saveSetting=function(_,key,value)data[key]=value end,flush=function()flushes[path]=(flushes[path] or 0)+1 end}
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
finish(2)
assert(Highlights.queued(queue,"reader/library/main")==0 and cloud.commits==1)
local uploaded
for _,record in ipairs(cloud.annotations)do if record.syncId==mine.vayana_id then uploaded=record end end
assert(uploaded and uploaded.locator=="epubcfi(/6/4!/4/2,/1:90,/1:108)" and uploaded.selectedText=="The end of it all.")
assert(uploaded.colorKey=="yellow" and uploaded.chapterTitle==nil and uploaded.updatedAt==clock*1000)

-- Pulling again changes nothing.
clock=clock+60
local before=#events
Reader:syncHighlights(true)
finish(3)
assert(#annotations==3 and #events==before and Highlights.queued(queue,"reader/library/main")==0)
assert(ShownMessage=="Highlights are up to date.")

-- Nothing changed in the cloud since that complete pull: the next one downloads and searches nothing.
local reads,searched,flushed=cloud.reads,searches,flushes["settings/vayana-highlights.lua"] or 0
Reader:syncHighlights(true)
finish(pid)
assert(cloud.reads==reads and searches==searched,"an unchanged cloud was downloaded or searched again")
assert(ShownMessage=="Highlights are up to date." and #annotations==3)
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

-- Reading light: set on waking with a book open, after KOReader's own restore; left alone while reading.
local light={on=false,intensity=0}
local powerd={fl_min=0,fl_max=24}
function powerd:frontlightIntensity()return light.on and light.intensity or 0 end
function powerd:isFrontlightOn()return light.on end
function powerd:setIntensity(n)light.intensity=n;light.on=n>0;return true end
function powerd:turnOnFrontlight()light.on=true end
function powerd:updateResumeFrontlightState()light.saved=light.on end
package.loaded.device={hasFrontlight=function()return true end,getPowerDevice=function()return powerd end}
assert(Reader:readingLight()==6 and Reader:readingLightLabel()=="Reading light: 6")
Reader:onSuspend();Reader:onResume()
assert(not light.on,"the light changed before KOReader's own restore")
run(2)
assert(light.on and light.intensity==6 and light.saved,"waking with a book open did not set the reading light")
light.intensity=3;run(2)
assert(light.intensity==3,"a brightness change while reading was overridden")
-- Sleeping before the delay cancels it; the next wake sets it again.
Reader:onSuspend();Reader:onResume();Reader:onSuspend();run(2)
assert(light.intensity==3)
Reader:onResume();run(2)
assert(light.intensity==6)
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
assert(not light.on,"the light changed with \"Don't change\" selected")
-- Out-of-range levels are clamped to the device's scale.
settings.data.reading_light=40;Reader:applyReadingLight();assert(light.on and light.intensity==24)
package.loaded.device=nil

-- Status bars: session time at the top, today's time and sync state at the bottom, for Vayana books.
local header,footer_items,broadcasts={},{},{}
reader_ui.crelistener={addAdditionalHeaderContent=function(_,fn)header[#header+1]=fn end,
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
-- The menu moves an item between top, bottom and off.
local status_menu=Reader:statusMenu()
assert(status_menu[1].text_func()=="Session time: top")
status_menu[1].callback()
assert(#header==0 and #footer_items==3 and status_menu[1].text_func()=="Session time: bottom")
status_menu[1].callback()
assert(#header==0 and #footer_items==2 and status_menu[1].text_func()=="Session time: off")
status_menu[1].callback()
assert(#header==1 and #footer_items==2)
-- With KOReader's top bar off, top items show at the bottom instead.
doc.configurable.status_line=1
Reader:onSetStatusLine()
assert(#header==0 and #footer_items==3,"top items were lost with the top bar off")
doc.configurable.status_line=0;Reader:onSetStatusLine()
assert(#header==1 and #footer_items==2)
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
 for _,entry in ipairs(Reader:statusMenu())do if entry.text=="Show all bottom bar items at once" then switch=entry end end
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

dofile,io.open,os.remove,os.time=saved_dofile,saved_open,saved_remove,saved_time
print("PASS: plugin highlight pull, Goodreads quotes, Kindle uploads, deletions and phone edits")

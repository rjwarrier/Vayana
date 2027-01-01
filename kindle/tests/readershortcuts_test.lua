-- Sync and library access from the reading screen: KOReader actions, the reader menu, the quick
-- panel, Sync now and the corner shortcut. Runs after launch_test.lua, reusing its stubs.
local plugin=LoadMain()
local UIManager=require("ui/uimanager")
local saved_show,saved_close=UIManager.show,UIManager.close
local shown,closed={},{}
UIManager.show=function(_,widget)shown[#shown+1]=widget end
UIManager.close=function(_,widget)closed[#closed+1]=widget end
package.loaded["ui/widget/buttondialog"]={new=function(_,args)return args end}
local function last()return shown[#shown] end
local function button(dialog,text)
 for _,row in ipairs(dialog.buttons)do for _,b in ipairs(row)do if b.text==text then return b end end end
 error("No button "..text)
end

-- KOReader actions for gestures, QuickMenus and Profiles.
local registered={}
package.loaded["dispatcher"]={registerAction=function(_,id,definition)registered[id]=definition end}
local calls={}
local reader=setmetatable({ui={document={file="book.epub"},menu={registerToMainMenu=function()end}},
 settings={readSetting=function(_,_,default)return default end,saveSetting=function()end,flush=function()end}},{__index=plugin})
reader:onDispatcherRegisterActions()
assert(registered.vayana_quick_panel.event=="ShowVayanaQuickPanel" and registered.vayana_sync_now.event=="VayanaSyncNow")
reader.quickPanel=function()calls[#calls+1]="panel" end
reader.syncNow=function()calls[#calls+1]="sync" end
assert(reader:onShowVayanaQuickPanel()==true and reader:onVayanaSyncNow()==true)
assert(calls[1]=="panel" and calls[2]=="sync")
reader.quickPanel,reader.syncNow=nil,nil
print("PASS: Vayana quick panel and Sync now KOReader actions")

-- Reader menu: Vayana library and Sync with Vayana at the top of the main tab, once.
local order={main={"history","open_previous_document"}}
package.loaded["ui/elements/reader_menu_order"]=order
local binding
reader.currentBinding=function()return binding end
local items={}
reader:addToMainMenu(items)
reader:addToMainMenu({})
assert(order.main[1]=="vayana_reader_library" and order.main[2]=="vayana_reader_sync" and order.main[4]=="history" and #order.main==5,
 table.concat(order.main,","))
assert(items.vayana_reader_library and items.vayana_reader_sync and items.vayana_reader_sync.text_func()=="Sync Vayana library")
binding={format="EPUB"}
assert(items.vayana_reader_sync.text_func()=="Sync with Vayana (not synced yet)")
-- The file manager keeps its own menu: no reader items there.
local manager=setmetatable({ui={menu={}}},{__index=reader})
local fm_items={}
manager:addToMainMenu(fm_items)
assert(fm_items.vayana and not fm_items.vayana_reader_library)
print("PASS: reader menu puts Vayana library and Sync with Vayana first, once")

-- Quick panel: a Vayana book offers Sync now and the library, and pauses reading while open.
local paused,resumed=0,0
reader.onReadingPaused=function()paused=paused+1 end
reader.onReadingResumed=function()resumed=resumed+1 end
reader.statusSync=function()return "2 unsent" end
reader.browse=function()calls[#calls+1]="browse" end
reader.refresh=function()calls[#calls+1]="refresh" end
calls={}
reader:quickPanel()
local panel=last()
assert(panel.title=="Vayana\nNot synced yet · 2 unsent\nLast synced page: Not synced yet\nCurrent page: Unavailable",panel.title)
assert(paused==1)
button(panel,"Library").callback()
assert(calls[1]=="browse" and resumed==1 and closed[#closed]==panel)
local saved_desk=reader.showDesk
reader.showDesk=function()calls[#calls+1]="desk" end
reader:quickPanel();button(last(),"Desk").callback()
assert(calls[2]=="desk" and resumed==2,"Desk button did not open Desk")
reader.showDesk=saved_desk
calls={"browse"}
binding=nil
reader:quickPanel()
button(last(),"Sync library").callback()
assert(calls[2]=="refresh")
print("PASS: quick panel offers sync and the library, and resumes reading when closed")

-- The redesigned in-book menu gets the same buttons, sorted into the card's places, in the
-- Customization order and without hidden ones; Close becomes the card's own ✕.
do
 local model
 local fake={inBookMenu=function(m)model=m;return {taps={},card=true}end}
 local saved_cached,saved_settings=reader.cachedLibrary,reader.settings
 local store={quick_button_hidden={["Sync status"]=true},quick_button_order={"Vayana library","Exit KOReader"}}
 reader.settings={readSetting=function(_,key,default)if store[key]==nil then return default end return store[key] end,
  saveSetting=function()end,flush=function()end}
 reader.redesign_class=fake
 reader.cachedLibrary=function()return {{syncId="b",title="The Blacktongue Thief"}}end
 binding={syncId="b",format="EPUB"}
 paused,resumed=0,0
 reader:quickPanel()
 local card=last()
 assert(card.card and model.title=="Vayana" and model.subtitle=="The Blacktongue Thief" and paused==1)
 assert(model.stats[1].label=="CURRENT PAGE" and model.stats[2].value=="Not synced yet" and model.stats[3].label=="LAST SYNC")
 assert(model.note=="2 unsent" and model.primary.text=="Sync now" and model.primary.icon=="sync")
 local grid={};for _,item in ipairs(model.grid)do grid[#grid+1]=item.text end
 local device={};for _,item in ipairs(model.device)do device[#device+1]=item.text end
 -- The saved order still uses the old "Vayana library" label.
 assert(table.concat(grid,",")=="Library,Resume cloud position,Contents,Bookmarks,Go to page,Search,Reading settings,Desk,Settings",table.concat(grid,","))
 assert(model.grid[1].icon=="library" and model.grid[7].icon=="settings" and model.grid[8].icon=="desk" and model.grid[9].icon=="settings")
 assert(model.grid[3].icon=="list" and model.grid[4].icon=="bookmark" and model.grid[5].icon=="goto" and model.grid[6].icon=="search")
 assert(table.concat(device,",")=="Exit KOReader,Screenshot,Light on" or table.concat(device,",")=="Exit KOReader,Screenshot,Light off",
  table.concat(device,","))
 -- A button closes the card, resumes reading, then acts.
 calls={}
 model.grid[1].callback()
 assert(calls[1]=="browse" and closed[#closed]==card and resumed==1)
 model.on_close();assert(resumed==2)
 local saved_page,opened=reader.settingsPage
 reader.settingsPage=function(_,section)opened=section end
 reader:quickPanel();local reading_card=last();model.grid[7].callback()
 assert(opened=="reading" and resumed==3 and closed[#closed]==reading_card,"Reading settings did not close the card and open the Reading section")
 reader:quickPanel();model.grid[9].callback();assert(opened=="connection" and resumed==4,"Settings did not open the Settings page")
 reader.settingsPage=saved_page
 -- Contents, Bookmarks, Go to page and Search send the reader's own events once the card has gone.
 do
  local saved_tick,saved_handle=UIManager.nextTick,reader.ui.handleEvent
  local later,sent={},{}
  UIManager.nextTick=function(_,fn)later[#later+1]=fn end
  reader.ui.handleEvent=function(_,event)sent[#sent+1]=event.name or event[1] end
  for i,expected in ipairs({"ShowToc","ShowBookmark","ShowGotoDialog","ShowFulltextSearchInput"})do
   reader:quickPanel();local item=model.grid[i+2]
   item.callback()
   assert(#sent==i-1,"the view opened with the menu still showing")
   later[#later]()
   assert(sent[i]==expected,item.text.." sent "..tostring(sent[i]))
  end
  UIManager.nextTick,reader.ui.handleEvent=saved_tick,saved_handle
 end
 -- Over Desk the book's views are left out: they would open under the page.
 reader.live_panel={};reader:quickPanel()
 for _,item in ipairs(model.grid)do assert(item.text~="Contents" and item.text~="Bookmarks" and item.text~="Reading settings","book views offered over Desk")end
 local function has(text)for _,item in ipairs(model.grid)do if item.text==text then return true end end return false end
 local saved_vayana_page=reader.vayana_page
 reader.vayana_page="library";reader:quickPanel();assert(has("Desk") and has("Library"))
 reader.vayana_page="desk";reader:quickPanel();assert(not has("Desk") and has("Library"),"Desk offered over Desk")
 reader.vayana_page=saved_vayana_page
 reader.live_panel=nil
 -- Not a Vayana book: Sync library is the main button and there is no synced page.
 binding=nil;reader:quickPanel()
 assert(model.primary.text=="Sync library" and #model.stats==2 and model.subtitle=="Not opened from the Vayana library")
 for _,item in ipairs(model.grid)do assert(item.text~="Reading settings","Reading controls offered for a non-Vayana book")end
 binding={format="PDF"};reader:quickPanel()
 for _,item in ipairs(model.grid)do assert(item.text~="Reading settings","Reflow controls offered for PDF")end
 binding=nil
 -- Over Desk (a Vayana page is open): closing the menu leaves reading paused under the page, and
 -- Sync library runs in the background so the page stays.
 local saved_sync=reader.syncLibrary
 reader.syncLibrary=function()calls[#calls+1]="background sync" end
 reader.live_panel={}
 resumed=0;reader:quickPanel();model.on_close();assert(resumed==0,"Closing the menu over Desk resumed reading")
 calls={};reader:quickPanel();model.primary.callback();assert(calls[1]=="background sync" and resumed==0)
 reader.live_panel,reader.syncLibrary=nil,saved_sync
 -- Classic layout keeps the dialog.
 store.classic_layout=true;reader:quickPanel();assert(last().buttons and last().title)
 reader.redesign_class,reader.cachedLibrary,reader.settings=nil,saved_cached,saved_settings
 binding={format="EPUB"}
end
print("PASS: in-book menu card keeps the quick panel's buttons, Customization order and hidden buttons")

-- Page numbers are resolved in the active layout, without navigating or using queued progress.
do
 local saved_document,saved_paging=reader.ui.document,reader.ui.paging
 local layout=1
 local function cfi(page)return "epubcfi(/6/2!/4/"..string.format("%.0f",page*2).."/1:0)"end
 reader.ui.document={file="book.epub",info={has_pages=false},getCurrentPage=function()return 17*layout end,
  getPageCount=function()return 100*layout end,getPageEPubCFI=function(_,page)return cfi(page/layout)end}
 binding={format="EPUB",last_synced_cfi=cfi(12)}
 reader:quickPanel()
 assert(last().title:find("Last synced page: 12\nCurrent page: 17",1,true),last().title)
 -- Reflow (font/rotation/view change) changes both page numbers for the same source positions.
 layout=2;reader:quickPanel()
 assert(last().title:find("Last synced page: 24\nCurrent page: 34",1,true),last().title)
 binding.last_synced_cfi="invalid";reader:quickPanel()
 assert(last().title:find("Last synced page: Unavailable\nCurrent page: 34",1,true),last().title)
 binding.last_synced_cfi=nil;reader:quickPanel()
 assert(last().title:find("Last synced page: Not synced yet",1,true),last().title)
 reader.ui.document={file="book.pdf",info={has_pages=true},getPageCount=function()return 100 end}
 reader.ui.paging={getLastProgress=function()return "23"end}
 binding={format="PDF",last_synced_cfi=CFI.pdfLocator(19)}
 reader:quickPanel()
 assert(last().title:find("Last synced page: 19\nCurrent page: 23",1,true),last().title)
 binding=nil;reader:quickPanel()
 assert(last().title:find("Current page: 23",1,true) and not last().title:find("Last synced page:",1,true))
 reader.ui.document=nil;reader:quickPanel()
 assert(not last().title:find("Current page:",1,true),"File browser showed a stale page")
 reader.ui.document,reader.ui.paging=saved_document,saved_paging
end
print("PASS: long-press quick panel shows synced and current pages in the active EPUB layout and PDF view")

-- Quick panel: Settings opens every Tools → Vayana item; Screenshot waits for the panel to go;
-- Exit KOReader sends KOReader's own Exit event.
do
 local saved_in,saved_tick,saved_broadcast=UIManager.scheduleIn,UIManager.nextTick,UIManager.broadcastEvent
 local later,events={},{}
 UIManager.scheduleIn=function(_,delay,fn)later[#later+1]={delay=delay,fn=fn}end
 UIManager.nextTick=function(_,fn)later[#later+1]={delay=0,fn=fn}end
 UIManager.broadcastEvent=function(_,event)events[#events+1]=event end
 local saved_device,saved_touch,saved_center=package.loaded.device,package.loaded["ui/widget/touchmenu"],package.loaded["ui/widget/container/centercontainer"]
 package.loaded.device={screen={getSize=function()return {w=600,h=800}end,getWidth=function()return 600 end}}
 package.loaded["ui/widget/touchmenu"]={new=function(_,args)return args end}
 package.loaded["ui/widget/container/centercontainer"]={new=function(_,args)return args end}
 paused,resumed=0,0
 reader:quickPanel()
 local panel=last()
 button(panel,"Settings").callback()
 local container=last()
 local menu=container[1]
 local tab=menu.tab_item_table[1]
 assert(tab.icon=="appbar.tools" and tab[1].text=="Open Vayana Desk" and tab[2].text=="Open Vayana library"
  and #tab==#reader:settingsItems(),"settings menu lacks Vayana's items")
 -- Like Tools → Vayana, the menu leaves reading alone: KOReader closes it after an item opens the library.
 assert(paused==1 and resumed==1)
 menu.close_callback()
 assert(closed[#closed]==container and paused==1 and resumed==1,"closing the settings menu resumed reading")
 reader:quickPanel()
 local shots=0
 reader.ui.screenshot={onScreenshot=function()shots=shots+1 end}
 button(last(),"Screenshot").callback()
 assert(shots==0 and later[#later].delay>=1,"the screenshot was taken with the panel still showing")
 later[#later].fn()
 assert(shots==1)
 reader:quickPanel()
 button(last(),"Exit KOReader").callback()
 later[#later].fn()
 local exit=events[#events]
 assert(exit and (exit.name=="Exit" or exit[1]=="Exit"),"Exit KOReader did not send KOReader's Exit event ("..#events.." events, "..#later.." scheduled)")
 reader.ui.screenshot=nil
 UIManager.scheduleIn,UIManager.nextTick,UIManager.broadcastEvent=saved_in,saved_tick,saved_broadcast
 package.loaded.device,package.loaded["ui/widget/touchmenu"],package.loaded["ui/widget/container/centercontainer"]=saved_device,saved_touch,saved_center
end
print("PASS: quick panel opens Settings, takes a screenshot and exits KOReader")

-- End of a Vayana book: Vayana's prompt replaces KOReader's pop-up, only when KOReader is set to ask.
do
 local saved_top,saved_binding,saved_cached,saved_queue,saved_details=UIManager.getTopmostVisibleWidget,reader.currentBinding,
  reader.cachedLibrary,reader.queueCurrentPosition,reader.bookDetails
 local koreader_popup={name="end_document"}
 UIManager.getTopmostVisibleWidget=function()return koreader_popup end
 local end_action
 _G.G_reader_settings={readSetting=function(_,key)if key=="end_document_action" then return end_action end end}
 local summary={status="reading"}
 local marked,queued,shown_status,details=0,0,0,nil
 reader.ui.doc_settings={readSetting=function()return summary end}
 reader.ui.status={markBook=function(_,read)marked=marked+1;summary.status="complete" end,
  onEndOfBook=function()shown_status=shown_status+1;reader:onEndOfBook()end}
 reader.queueCurrentPosition=function()queued=queued+1 end
 reader.bookDetails=function(_,b)details=b end
 reader.cachedLibrary=function()return {{syncId="one",title="Rama",series="Rama",seriesNumber="1"},
  {syncId="two",title="Rama II",series="Rama",seriesNumber="2"}}end
 -- Not a Vayana book: KOReader's pop-up stays.
 reader.currentBinding=function()return nil end
 closed={}
 reader:onEndOfBook()
 assert(#closed==0,"replaced KOReader's pop-up in a book that is not Vayana's")
 reader.currentBinding=function()return {syncId="one"} end
 end_action="nothing";reader:onEndOfBook();assert(#closed==0,"ignored KOReader's end-of-book setting")
 end_action=nil
 reader:onEndOfBook()
 local panel=last()
 assert(closed[#closed]==koreader_popup and panel.name=="vayana_end_document","KOReader's pop-up was not replaced")
 assert(panel.title=="You've reached the end of Rama.")
 button(panel,"Next in series: Rama II (#2)").callback()
 assert(details and details.syncId=="two" and marked==1 and queued==1,"next in series did not mark the book finished first")
 -- Finished already: no Mark finished; More options shows KOReader's own pop-up, once.
 reader:onEndOfBook()
 panel=last()
 local has_mark=pcall(button,panel,"Mark finished")
 assert(not has_mark)
 local before=#shown
 button(panel,"More options").callback()
 assert(shown_status==1 and #shown==before,"More options did not hand over to KOReader")
 summary.status="reading"
 reader:onEndOfBook();button(last(),"Mark finished").callback()
 assert(marked==2 and queued==2 and summary.status=="complete")
 _G.G_reader_settings=nil
 reader.ui.status,reader.ui.doc_settings=nil,nil
 UIManager.getTopmostVisibleWidget,reader.currentBinding,reader.cachedLibrary,reader.queueCurrentPosition,reader.bookDetails=
  saved_top,saved_binding,saved_cached,saved_queue,saved_details
end
print("PASS: end of a Vayana book offers Mark finished, the next in series and KOReader's own options")

-- Rating a book: queued with its time, shown on the page until sent, and forgotten once the cloud has it.
do
 local saved_settings,saved_details,saved_auto,saved_save=reader.settings,reader.bookDetails,reader.autoEnabled,reader.save
 local store={repository_key="me/lib/main"}
 reader.settings={readSetting=function(_,key,default)if store[key]==nil then return default end return store[key] end,
  saveSetting=function(_,key,value)store[key]=value end,flush=function()end}
 reader.save=function()end
 reader.autoEnabled=function()return false end
 local reopened
 reader.bookDetails=function(_,b)reopened=b end
 local book={syncId="one",fileHash="h1",title="Rama",rating=2,ratingUpdatedAt=100}
 reader:rateBook(book)
 local dialog=last()
 assert(dialog.title=="Your rating for Rama")
 dialog.buttons[2][1].callback() -- 4 stars
 local queued=store.rating_queue.one
 assert(queued and queued.rating==4 and queued.at>100 and queued.repository=="me/lib/main" and reopened==book)
 local shown_book=reader:withMyRating(book)
 assert(shown_book.rating==4 and book.rating==2,"queued rating not shown, or the library copy changed")
 assert(#reader:pendingRatings("me/lib/main")==1 and #reader:pendingRatings("other")==0)
 -- A newer rating from the cloud wins over the queued one on the page.
 assert(reader:withMyRating({syncId="one",rating=5,ratingUpdatedAt=queued.at+1}).rating==5)
 -- Rated again before the upload finished: the old acknowledgement keeps the new rating queued.
 local first={syncId="one",at=queued.at}
 reader:setRating(book,3)
 reader:ackRatings({first})
 assert(store.rating_queue.one and store.rating_queue.one.rating==3)
 reader:ackRatings({{syncId="one",at=store.rating_queue.one.at}})
 assert(store.rating_queue.one==nil)
 reader.settings,reader.bookDetails,reader.autoEnabled,reader.save=saved_settings,saved_details,saved_auto,saved_save
end
print("PASS: rating a book queues it with its time and shows it until the cloud has it")

-- Read next: queued by hand from the book page, or the next in a series when one is started.
do
 local saved={settings=reader.settings,save=reader.save,autoEnabled=reader.autoEnabled,cachedLibrary=reader.cachedLibrary,
  message=reader.message}
 local store={repository_key="me/lib/main"}
 reader.settings={readSetting=function(_,key,default)if store[key]==nil then return default end return store[key] end,
  saveSetting=function(_,key,value)store[key]=value end,flush=function()end}
 reader.save=function()end
 reader.autoEnabled=function()return false end
 local messages={};reader.message=function(_,text)messages[#messages+1]=text end
 local one={syncId="s1",fileHash="h1",title="Book One",series="Saga",seriesNumber=1,readingPercent=.2}
 local two={syncId="s2",fileHash="h2",title="Book Two",series="Saga",seriesNumber=2}
 local three={syncId="s3",fileHash="h3",title="Book Three",series="Saga",seriesNumber=3}
 local books={one,two,three}
 reader.cachedLibrary=function(self)return self:applyReadNext(books)end
 assert(reader:seriesQueueEnabled(),"Series queueing should be on by default")
 -- Starting book one queues book two, and the library shows it at once.
 assert(reader:queueNextInSeries(one)==two and reader:isQueued(two) and store.read_next_queue.s2.auto)
 assert(#reader:pendingReadNext("me/lib/main")==1 and #reader:pendingReadNext("other")==0)
 -- Already queued: nothing more.
 assert(reader:queueNextInSeries(one)==nil)
 -- Taken off by hand: starting book one again does not queue it back.
 assert(reader:setReadNext(two,false) and not reader:isQueued(two))
 assert(reader:queueNextInSeries(one)==nil and not reader:isQueued(two))
 -- Removed on Android (a change with no added time): not queued back either.
 three.readNextUpdatedAt=10
 assert(reader:queueNextInSeries(two)==nil and not reader:isQueued(three))
 three.readNextUpdatedAt=nil
 -- A finished next book is not queued; the switch turns the rule off.
 three.finishedReadingAt=5;assert(reader:queueNextInSeries(two)==nil);three.finishedReadingAt=nil
 store.queue_next_in_series=false;assert(reader:queueNextInSeries(two)==nil);store.queue_next_in_series=nil
 -- Acknowledged changes leave the queue unless changed again since.
 local first={syncId="s2",at=store.read_next_queue.s2.at}
 assert(reader:setReadNext(two,true) and reader:isQueued(two))
 reader:ackReadNext({first});assert(store.read_next_queue.s2 and store.read_next_queue.s2.queued)
 local at=store.read_next_queue.s2.at
 reader:ackReadNext({{syncId="s2",at=at}})
 -- Sent, but kept until a library sync brings it back: the saved library (after a restart, or in
 -- KOReader's other screen) does not have it yet, and Desk must still show it.
 assert(store.read_next_queue.s2 and store.read_next_queue.s2.sent and #reader:pendingReadNext("me/lib/main")==0)
 local reloaded={{syncId="s2",fileHash="h2",title="Book Two",series="Saga",seriesNumber=2}}
 reader:applyReadNext(reloaded);assert(reader:isQueued(reloaded[1]),"A sent Read next change vanished from a reloaded library")
 local selected=Library.select(reloaded,{filter="readnext"},{},{},function(b)return b.syncId end)
 assert(#selected==1 and selected[1].syncId=="s2","Desk's Read next list lost the book")
 -- The library sync that has the change settles it; an older cloud copy does not.
 reader:settleReadNext({{syncId="s2",readNextAddedAt=at-5,readNextUpdatedAt=at-5}});assert(store.read_next_queue.s2)
 reader:settleReadNext({{syncId="s2",readNextAddedAt=at,readNextUpdatedAt=at}});assert(store.read_next_queue.s2==nil)
 -- Not connected: a hand change says why; an automatic one is silent.
 store.repository_key=nil
 assert(not reader:setReadNext(three,true) and messages[#messages]:find("Connect",1,true))
 local count=#messages;assert(reader:queueNextInSeries(two)==nil and #messages==count)
 for key,value in pairs(saved)do reader[key]=value end
end
print("PASS: Read next queues by hand and the next in a series automatically, never undoing a removal")

-- Battery samples: the state from now on (reading, awake, asleep), the light level, and nothing
-- when the switch is off or KOReader cannot read the battery.
do
 local level,charging,light=81,false,true
 local saved_device=package.loaded.device
 package.loaded.device={getPowerDevice=function()return {getCapacityHW=function()return level end,
  isCharging=function()return charging end,isFrontlightOn=function()return light end,frontlightIntensity=function()return 7 end}end}
 local saved_settings,saved_samples=reader.settings,reader.batterySamples
 local store={}
 reader.settings={readSetting=function(_,key,default)if store[key]==nil then return default end return store[key] end,
  saveSetting=function(_,key,value)store[key]=value end,flush=function()end}
 local samples={}
 reader.batterySamples=function()return samples end
 reader.reader_ready,reader.reading_paused=true,false
 reader.ui.document={file="book.epub"}
 local asleep=false;reader.isSuspended=function()return asleep end
 reader:recordBattery()
 assert(#samples==1 and samples[1].s=="reading" and samples[1].p==81 and samples[1].l==7,"sample "..#samples.." "..tostring(samples[1] and samples[1].s))
 level=80;light=false;reader.reading_paused=true;reader:recordBattery()
 assert(#samples==2 and samples[2].s=="awake" and samples[2].l==nil)
 level=79;asleep=true;reader:recordBattery();assert(samples[3].s=="asleep");asleep=false
 charging=true;level=79;reader:recordBattery();assert(samples[4].c==true)
 store.battery_analytics=false;level=70;reader:recordBattery();assert(#samples==4,"Recorded with the switch off")
 store.battery_analytics=nil
 package.loaded.device={getPowerDevice=function()return {getCapacityHW=function()error("no battery")end}end}
 reader:recordBattery();assert(#samples==4)
 package.loaded.device=saved_device
 reader.settings,reader.batterySamples=saved_settings,saved_samples
 reader.reader_ready,reader.reading_paused,reader.isSuspended=nil,nil,nil
end
print("PASS: battery samples record reading, awake, asleep and charging, and stop when switched off")

-- No KOReader screen between Vayana pages: a dialog closing over a page does not resume reading,
-- and Library with no saved library yet syncs over the open page instead of closing it first.
do
 local saved={cachedLibrary=reader.cachedLibrary,refresh=reader.refresh,startReadingTimer=reader.startReadingTimer}
 local orig_resumed=plugin.onReadingResumed
 reader.onReadingResumed=orig_resumed
 reader.startReadingTimer=function()end
 reader.reading_paused=true;reader.live_panel={}
 reader:onReadingResumed();assert(reader.reading_paused==true,"A dialog over a Vayana page resumed reading")
 reader.live_panel=nil;reader:onReadingResumed();assert(reader.reading_paused==false)
 local desk_closed,refreshed=false,false
 reader.close_desk=function()desk_closed=true end
 reader.cachedLibrary=function()return nil end
 reader.refresh=function()refreshed=true end
 plugin.browse(reader)
 assert(refreshed and not desk_closed,"Library closed Desk before its first sync")
 reader.close_desk=nil;reader.vayana_page=nil
 for k,v in pairs(saved)do reader[k]=v end
 reader.onReadingResumed=function()resumed=resumed+1 end
end
print("PASS: dialogs over Vayana pages keep reading paused, and a first Library sync keeps the page")

-- About opens over whatever is on screen; closing it gives that back (a page, or the book).
do
 local model
 local fake={about=function(m)model=m;return {taps={}}end}
 local saved_settings=reader.settings
 reader.settings={readSetting=function(_,_,default)return default end,saveSetting=function()end,flush=function()end}
 reader.redesign_class=fake
 local saved_resumed=reader.onReadingResumed
 local resumes=0
 reader.onReadingResumed=function()resumes=resumes+1 end
 -- Over the book.
 reader.live_panel,reader.vayana_page=nil,nil
 reader:about()
 assert(model and model.status and model.qr_url:find("ranjithj.in/vayana",1,true) and #model.links==3,"About page model incomplete")
 assert(reader.vayana_page=="about" and reader.live_panel~=nil)
 model.on_close();model.on_closed()
 assert(reader.live_panel==nil and reader.vayana_page==nil and resumes==1,"Closing About over the book did not resume reading")
 -- Over Library: the page comes back and reading stays paused.
 local library_page={}
 reader.live_panel,reader.vayana_page=library_page,"library"
 reader:about();model.on_close();model.on_closed()
 assert(reader.live_panel==library_page and reader.vayana_page=="library" and resumes==1,"About did not give Library back")
 -- Details toggle redraws About with the rows shown.
 reader:about();assert(model.details==false);model.on_details();assert(model.details==true)
 model.on_close();model.on_closed();reader.about_details=nil
 reader.redesign_class,reader.settings,reader.onReadingResumed=nil,saved_settings,saved_resumed
 reader.live_panel,reader.vayana_page=nil,nil
end
print("PASS: About opens over the page or book and gives it back when closed")

-- Sync now outside a Vayana book refreshes the library.
calls={}
reader:syncNow()
assert(calls[1]=="refresh")
-- In a Vayana book: one send that may ask first, then highlights.
binding={format="EPUB",baseline=50}
local fetched_book={lastLocator="epubcfi(/6/4!/4/2)",readingPercent=0.42,lastReadAt=90}
local sent
reader.selfTestPassed=function()return true end
reader.highlightsEnabled=function()return true end
reader.sendPosition=function(_,replace,after,choose)sent={replace=replace,after=after,choose=choose}end
reader.syncHighlights=function(_,manual)calls[#calls+1]="highlights"..tostring(manual) end
reader.scheduleAutoSync=function()end
reader:syncNow()
assert(sent and sent.replace==false and sent.choose==true,"Sync now did not send in one step")
sent.after("Kindle position sent.")
assert(calls[#calls]=="highlightstrue")
local after=sent.after
-- Another device is ahead: ask; dismissing sends nothing.
sent=nil
reader:askNewerPosition(fetched_book,after)
local question=last()
assert(question.title:find("newer reading position (42%)",1,true),question.title)
question.tap_close_callback()
assert(sent==nil,"Dismissing the question sent the Kindle position")
-- Keep Kindle position replaces the cloud one.
reader:askNewerPosition(fetched_book,after)
button(last(),"Keep Kindle position and send").callback()
assert(sent and sent.replace==true)
-- Go to newer position moves there and syncs highlights.
sent=nil
local resumed_to
reader.resume=function(_,book)resumed_to=book end
reader.rememberObservedPosition=function()end
reader:askNewerPosition(fetched_book,after)
button(last(),"Go to newer position").callback()
assert(resumed_to==fetched_book and sent==nil and calls[#calls]=="highlightstrue")
reader.sendPosition=nil
print("PASS: Sync now sends, or asks which position wins when another device is ahead")

-- Corner shortcut: offered once in a Vayana book while the corner is free, and switchable.
local flushed=0
local gestures={gestures={},onFlushSettings=function(self)flushed=flushed+1;self.updated=false end}
reader.ui.gestures=gestures
local stored={}
reader.settings={readSetting=function(_,key,default)if stored[key]==nil then return default end return stored[key]end,
 saveSetting=function(_,key,value)stored[key]=value end,flush=function()end}
assert(reader:offerCornerShortcut()==true)
local offer=last()
offer.ok_callback()
assert(reader:cornerShortcutOn() and gestures.gestures.hold_top_right_corner.vayana_quick_panel==true and flushed==1)
assert(reader:offerCornerShortcut()==false,"The corner shortcut was offered twice")
assert(reader:setCornerShortcut(false) and gestures.gestures.hold_top_right_corner==nil)
-- Another action on the corner is never replaced silently, and turning off leaves it alone.
gestures.gestures.hold_top_right_corner={toggle_bookmark=true}
stored.corner_shortcut_offered=nil
assert(reader:offerCornerShortcut()==false)
reader:setCornerShortcut(false)
assert(gestures.gestures.hold_top_right_corner.toggle_bookmark==true)
-- Without the gesture manager (or in the file manager) nothing happens.
reader.ui.gestures=nil
assert(reader:setCornerShortcut(true)==false and not reader:cornerShortcutOn())
print("PASS: hold-corner shortcut is offered once, only on a free corner, and can be turned off")

UIManager.show,UIManager.close=saved_show,saved_close
package.loaded["dispatcher"]=nil
package.loaded["ui/elements/reader_menu_order"]=nil

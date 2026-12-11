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
button(panel,"Vayana library").callback()
assert(calls[1]=="browse" and resumed==1 and closed[#closed]==panel)
binding=nil
reader:quickPanel()
button(last(),"Sync library").callback()
assert(calls[2]=="refresh")
print("PASS: quick panel offers sync and the library, and resumes reading when closed")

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

-- Quick panel: Vayana settings opens every Tools → Vayana item; Screenshot waits for the panel to go;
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
 button(panel,"Vayana settings").callback()
 local container=last()
 local menu=container[1]
 local tab=menu.tab_item_table[1]
 assert(tab.icon=="appbar.tools" and tab[1].text=="Open Vayana library" and #tab==#reader:settingsItems(),"settings menu lacks Vayana's items")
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
print("PASS: quick panel opens Vayana settings, takes a screenshot and exits KOReader")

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
assert(calls[#calls]=="highlightstrue" and last().text:find("Checking highlights",1,true))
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

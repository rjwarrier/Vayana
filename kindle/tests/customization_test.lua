local plugin=LoadMain()
local data,flushes={},0
local settings={readSetting=function(_,key,default)if data[key]==nil then return default end;return data[key]end,
 saveSetting=function(_,key,value)data[key]=value end,flush=function()flushes=flushes+1 end}
local header,bottom={},{}
local function add(list)return function(_,fn)list[#list+1]=fn end end
local function remove(list)return function(_,fn)for i,v in ipairs(list)do if v==fn then table.remove(list,i);return end end end end
local page=20
local reader=setmetatable({settings=settings,ui={document={info={has_pages=true},getPageCount=function()return 100 end},
 paging={getLastProgress=function()return page end},view={view_mode="page",footer={
 addAdditionalFooterContent=add(bottom),removeAdditionalFooterContent=remove(bottom)}}}}, {__index=plugin})
reader.currentBinding=function()return {format="PDF"}end
reader.sessionSeconds=function()return 125 end
reader.todaySeconds=function()return 600 end
reader.statusSync=function()return ""end
reader.idleSyncText=function()return "Synced"end
reader.capturePosition=function()return CFI.pdfLocator(page),page/100 end
reader:resetSessionProgress();page=25
assert(reader:readingProgressText("read")=="Read 5p")
assert(reader:readingProgressText("remaining")=="75p left")
assert(reader:readingProgressText("percent")=="25%")
reader:resetSessionProgress();assert(reader:readingProgressText("read")=="Read 0p")
-- Time left: nothing until the pace is known, then the chapter (when KOReader can say) and the book.
do
 local binding={format="PDF"}
 reader.currentBinding=function()return binding end
 assert(reader:timeLeftText()=="","Time left shown without a pace")
 binding.page_seconds=30
 assert(reader:timeLeftText()=="Book 38m",reader:timeLeftText())
 reader.ui.toc={getChapterPagesLeft=function(_,p)assert(p==25);return 4 end}
 assert(reader:timeLeftText()=="Ch 2m · Book 38m",reader:timeLeftText())
 data.status_labels="full";assert(reader:timeLeftText()=="Chapter 2m left · Book 38m left")
 data.status_labels="compact";assert(reader:timeLeftText()=="2m · 38m")
 reader.ui.toc={getChapterPagesLeft=function()error("no toc")end};data.status_labels=nil
 assert(reader:timeLeftText()=="Book 38m","A failing chapter lookup hid the book time")
 reader.reading_timer={gaps={60,60,60}};assert(reader:timeLeftText()=="Book 1h15m","Session pace not preferred")
 -- Putting the book down keeps the pace and page count for Desk and Book details.
 local saves=0;reader.saveSoon=function()saves=saves+1 end
 reader:rememberPace();assert(binding.page_seconds==60 and binding.page_count==100 and saves==1)
 reader:rememberPace();assert(saves==1,"An unchanged pace was written again")
 reader.saveSoon=nil;reader.reading_timer=nil;reader.ui.toc=nil
 reader.bindings={["b1"]=binding};reader.bookPath=function()return "b1" end
 assert(reader:bookTimeLeftText({readingPercent=.5})=="About 50 min left")
 binding.local_read_at=10;binding.local_fraction=.75
 assert(reader:bookTimeLeftText({readingPercent=.5,lastReadAt=5})=="About 25 min left","Newer Kindle position not used")
 assert(reader:bookTimeLeftText({readingPercent=1})==nil,"Finished book shows time left")
 reader.bindings=nil;reader.bookPath=nil
 reader.currentBinding=function()return {format="PDF"}end
end

data.status_session="bottom";data.status_labels="full";data.status_separator=" | "
reader:installStatusItems()
assert(#bottom==1 and bottom[1]()=="Session 2m | Today 10m",bottom[1]())
data.status_labels="compact";data.status_show_synced=true;reader:installStatusItems()
assert(bottom[1]()=="S 2m | T 10m | Synced",bottom[1]())
data.status_hide_zero=true;reader.sessionSeconds=function()return 0 end;reader:installStatusItems()
assert(bottom[1]()=="T 10m | Synced","Hidden zero left a stray separator")

local rows={{{text="Sync now"}},{{text="Screenshot"},{text="Settings"}},{{text="Light off"},{text="Close"}}}
data.quick_button_order={"Screenshot","invalid","Screenshot","Light"}
data.quick_button_hidden={['Sync now']=true,['Vayana settings']=true}
local custom=reader:customizeQuickButtons(rows)
assert(custom[1][1].text=="Screenshot" and custom[1][2].text=="Light off")
assert(custom[2][1].text=="Settings" and custom[3][1].text=="Close")
-- Orders and hidden buttons saved under the old labels carry over.
do
 local order,hidden=data.quick_button_order,data.quick_button_hidden
 data.quick_button_order={"Vayana settings","Vayana library","Sync now"};data.quick_button_hidden={["Vayana library"]=true}
 assert(table.concat(reader:quickButtonOrder(),",")=="Settings,Library,Sync now")
 assert(reader:quickButtonsHidden().Library==true and reader:quickButtonsHidden()["Vayana library"]==nil)
 local moved=reader:customizeQuickButtons({{{text="Sync now"},{text="Library"}},{{text="Settings"},{text="Close"}}})
 assert(moved[1][1].text=="Settings" and moved[1][2].text=="Sync now" and moved[2][1].text=="Close")
 data.quick_button_order,data.quick_button_hidden=order,hidden
end

data.status_order_bottom={"status_today","status_session"};data.reading_sleep_buffer=300
reader:saveCustomizationPreset("minimal")
data.quick_button_order[1]="Sync now";data.status_order_bottom[1]="status_sync"
data.reading_sleep_buffer=0;reader:applyCustomizationPreset("minimal")
assert(data.reading_sleep_buffer==300 and data.quick_button_order[1]=="Screenshot")
assert(data.status_order_bottom[1]=="status_today","Preset held a mutable settings reference")
reader:applyCustomizationPreset("stats")
assert(data.status_percent=="bottom" and data.status_remaining=="bottom" and data.status_pages_read=="bottom")
assert(data.status_time_left=="bottom","Reading stats preset leaves out time left")
reader:applyCustomizationPreset("minimal");assert(data.status_time_left=="off")

local function entry(items,text)for _,item in ipairs(items)do if item.text==text then return item end end;error(text)end
local menu=reader:customizationMenu()
entry(entry(menu,"Sleep buffer").sub_item_table,"30 seconds").callback()
assert(data.reading_sleep_buffer==30 and flushes>0)
local ui
for i=1,30 do local name,value=debug.getupvalue(plugin.customizationMenu,i);if name=="UIManager" then ui=value;break end end
assert(ui,"Customization UI manager missing")
local saved_show,saved_sort=ui.show,package.loaded['ui/widget/sortwidget']
local sorter
ui.show=function(_,widget)sorter=widget end
package.loaded['ui/widget/sortwidget']={new=function(_,args)return args end}
local buttons=entry(menu,"Quick-panel buttons").sub_item_table
entry(buttons,"Arrange buttons").callback()
sorter.item_table[1],sorter.item_table[2]=sorter.item_table[2],sorter.item_table[1]
local first=sorter.item_table[1].label;sorter.callback();assert(data.quick_button_order[1]==first)
assert(entry(buttons,"Settings").enabled==false)
ui.show,package.loaded['ui/widget/sortwidget']=saved_show,saved_sort
reader:removeStatusItems()
-- An idle label must not claim queued/offline work was synced.
do
 local index,previous
 for i=1,20 do local name,value=debug.getupvalue(plugin.idleSyncText,i)
  if name=="session" then index,previous=i,value;break end
 end
 assert(index)
 debug.setupvalue(plugin.idleSyncText,index,{})
 reader.ui.document.file="fixture.pdf"
 reader.currentBinding=function()return {repository="fixture",last_synced_cfi="pdf:page:20"}end
 assert(plugin.idleSyncText(reader)=="Synced")
 data.position_queue={['fixture.pdf']={}}
 assert(plugin.idleSyncText(reader)=="Pending sync")
 data.position_queue={};data.reading_time_queue={id={repository="fixture"}}
 assert(plugin.idleSyncText(reader)=="Pending sync")
 debug.setupvalue(plugin.idleSyncText,index,nil)
 assert(plugin.idleSyncText(reader)=="Not connected")
 debug.setupvalue(plugin.idleSyncText,index,previous)
end
print("PASS: customization labels, separators, visibility, progress, button sorting, sleep choices and independent saved presets")

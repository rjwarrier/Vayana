-- Redesigned Desk and Library: layout fits the screen, sections drop on short screens, and every
-- tap reaches the same controller action as the button-table pages. Widgets are sized stand-ins.
local saved={}
local function stub(name,value)saved[name]=package.loaded[name];package.loaded[name]=value end
local W,H=1072,1448
local function class(parent)
 local C=setmetatable({},{__index=parent})
 C.__index=C
 function C:extend(o)o=o or {};o.__index=o;return setmetatable(o,{__index=self})end
 function C:new(o)o=setmetatable(o or {},self);if o._init then o:_init()end;if o.init then o:init()end;return o end
 function C:free()self.freed=true end
 return C
end
local Widget=class()
function Widget:getSize()return self.dimen end
local Container=class(Widget)
function Container:getSize()return self.dimen or (self[1] and self[1]:getSize()) or {w=0,h=0}end
local Input=class(Container)
function Input:_init()self.key_events=self.key_events or {};self.ges_events=self.ges_events or {}end
local Frame=class(Container)
function Frame:getSize()local s=self[1]:getSize();local b=self.bordersize or 0;local p=self.padding or 0
 return {w=s.w+2*(b+p),h=s.h+2*(b+p)}end
-- Like KOReader's groups, the size and child offsets are computed once and kept: a child added
-- after the first measurement has no offset, and painting it crashes on the device.
local function group(vertical)
 local G=class(Container)
 function G:getSize()
  if not self._size then
   local w,h=0,0
   for _,child in ipairs(self)do local s=child:getSize()
    if vertical then w=math.max(w,s.w);h=h+s.h else w=w+s.w;h=math.max(h,s.h)end end
   self._size={w=w,h=h};self._count=#self
  end
  return self._size
 end
 return G
end
-- Walk a page as KOReader paints it: every group must have been measured with all its children.
local function checkPaintable(widget,path)
 path=path or "page"
 if type(widget)~="table" then return end
 if widget._count and widget._count~=#widget then
  error(path..": group measured with "..widget._count.." children, painted with "..#widget)
 end
 for i,child in ipairs(widget)do checkPaintable(child,path.."/"..i)end
end
local HSpan=class(Widget);function HSpan:getSize()return {w=self.width,h=0}end
local VSpan=class(Widget);function VSpan:getSize()return {w=0,h=self.width}end
local Text=class(Widget)
function Text:getSize()
 local w=math.floor(#self.text*self.face.size*0.55)
 if self.max_width then w=math.min(w,self.max_width)end
 return {w=w,h=math.floor(self.face.size*1.35)}
end
function Text:getBaseline()return math.floor(self.face.size*1.07+0.5)end
local TextBox=class(Widget)
function TextBox:init()self.line_height_px=math.floor(self.face.size*(1+self.line_height))end
function TextBox:getSize()
 local lines=math.max(1,math.ceil(#self.text*self.face.size*0.55/self.width))
 return {w=self.width,h=self.height or lines*self.line_height_px}
end
local Image=class(Widget);function Image:getSize()return {w=self.width,h=self.height}end
local shown,closed,ticks={},{},{}
stub("ffi/blitbuffer",{COLOR_BLACK=0,COLOR_WHITE=255,COLOR_GRAY_5=85,COLOR_GRAY_D=221,COLOR_GRAY=170,COLOR_GRAY_E=238,
 COLOR_DARK_GRAY=136,COLOR_GRAY_7=119})
local screen={getWidth=function()return W end,getHeight=function()return H end,scaleBySize=function(_,n)return n end}
stub("device",{screen=screen,hasKeys=function()return true end,isTouchDevice=function()return true end,input={group={Back="Back"}}})
stub("ui/font",{getFace=function(_,name,size)return {name=name,size=size}end})
stub("ui/geometry",{new=function(_,o)return o end})
stub("ui/gesturerange",{new=function(_,o)return o end})
stub("ui/widget/container/inputcontainer",Input)
-- KOReader's ScrollableContainer, reduced to what Desk relies on.
local Scroll=class(Input)
Scroll.scroll_bar_width=6
function Scroll:getSize()return self.dimen end
function Scroll:setScrolledOffset(p)self._scroll_offset_y=p.y end
function Scroll:_scrollBy(_,dy)self._scroll_offset_y=math.max(0,math.min(self._max_scroll_offset_y or 0,(self._scroll_offset_y or 0)+dy))end
function Scroll:onScrollableSwipe(_,ges)self.swiped=ges.direction;return true end
stub("ui/widget/container/scrollablecontainer",Scroll)
stub("ui/widget/container/widgetcontainer",Container)
stub("ui/widget/container/framecontainer",Frame)
stub("ui/widget/container/centercontainer",class(Container))
stub("ui/widget/container/leftcontainer",class(Container))
stub("ui/widget/horizontalgroup",group(false))
stub("ui/widget/verticalgroup",group(true))
stub("ui/widget/horizontalspan",HSpan)
stub("ui/widget/verticalspan",VSpan)
stub("ui/widget/textwidget",Text)
stub("ui/widget/textboxwidget",TextBox)
stub("ui/widget/imagewidget",Image)
stub("ui/widget/widget",Widget)
stub("ui/widget/buttondialog",{new=function(_,o)return o end})
local inputs={}
stub("ui/widget/inputdialog",{new=function(_,o)o.onShowKeyboard=function()end;o.getInputText=function()return "second"end;inputs[#inputs+1]=o;return o end})
stub("ui/uimanager",{show=function(_,w)shown[#shown+1]=w end,close=function(_,w)closed[#closed+1]=w end,
 nextTick=function(_,fn)ticks[#ticks+1]=fn end,setDirty=function()end})
local R=LoadRedesign()

-- Every widget inside the page fits the screen width, and the stacked page is exactly one screen tall.
local function checkFits(page,label)
 page[1]:getSize();checkPaintable(page)
 local content=page[1][1]
 local s=content:getSize()
 assert(s.w<=W,label..": content is "..s.w.." wide on a "..W.." screen")
 assert(s.h==H,label..": content is "..s.h.." tall on a "..H.." screen")
end
local function ids(page)local list={};for id in pairs(page.taps)do list[#list+1]=id end;table.sort(list);return table.concat(list,",")end

local events={}
local function model(over)
 local m={subtitle="Desk · on this Kindle",sync_text="Synced 17:02",on_sync_status=function()events.status=true end,
  on_close=function()events.close=true end,
  hero={book={},title="The Blacktongue Thief",author="Christopher Buehlman",percent=63,format="EPUB",ready=true,
   on_open=function()events.open=true end},
  today=7260,session=0,week=38520,average=5503,
  days={{label="Sun",seconds=3660},{label="Mon",seconds=1380},{label="Tue"},{label="Wed",seconds=4740},
   {label="Thu",seconds=10320},{label="Fri",seconds=7080},{label="Sat",seconds=7260}},
  queue={count=3,items={{title="Blindsight",author="Peter Watts",on_tap=function()events.next=1 end},
   {title="The Daughters' War",author="Christopher Buehlman",on_tap=function()events.next=2 end}},
   on_all=function()events.all=true end,on_browse=function()events.browse=true end},
  tabs={{id="desk",label="Desk",icon="desk",current=true},{id="library",label="Library",icon="library",callback=function()events.library=true end},
   {id="sync",label="Sync",icon="sync",callback=function()events.sync=true end},
   {id="settings",label="Settings",icon="settings",callback=function()events.connection=true end}}}
 for k,v in pairs(over or {})do m[k]=v end
 return m
end
local page,shown_sections=R.desk(model{battery_text="100%",on_battery=function()events.battery=true end})
checkFits(page,"Desk portrait")
assert(shown_sections.stats and shown_sections.chart and shown_sections.queue,"Desk dropped a section on the Paperwhite screen")
assert(ids(page)=="chart-bars,chart-line,desk-battery,desk-close,desk-current,desk-next-1,desk-next-2,desk-queue,desk-resume,desk-sync,tab-library,tab-settings,tab-sync",ids(page))
page.taps["desk-battery"]();assert(events.battery,"Battery chip did not open battery stats")
do
 local function holder(w)
  if type(w)~="table" then return end
  if w.hold_callback then return w end
  for _,child in ipairs(w)do local found=holder(child);if found then return found end end
 end
 local ui=package.loaded["ui/uimanager"]
 local old_send,old_event=ui.sendEvent,package.loaded["ui/event"]
 local sent
 ui.sendEvent=function(_,event)sent=event.name end
 package.loaded["ui/event"]={new=function(_,name)return {name=name}end}
 local hold=holder(page)
 assert(hold and hold.ges_events.HoldVayanaItem,"Desk title has no screenshot hold gesture")
 local before=#closed
 assert(hold:onHoldVayanaItem());assert(sent==nil,"Screenshot ran before the hold event finished")
 ticks[#ticks]();assert(sent=="Screenshot" and #closed==before,"Screenshot closed Desk or sent the wrong event")
 sent=nil;hold:onTapVayanaItem();assert(sent==nil,"A short title tap took a screenshot")
 local picker=R.settingPicker{title="Font family",choices={"book","Custom Font"},current="book",
  label=tostring,on_select=function()error("Screenshot selected an option")end}
 sent=nil;before=#closed;holder(picker):onHoldVayanaItem();ticks[#ticks]()
 assert(sent=="Screenshot" and #closed==before,"Screenshot closed the picker")
 ui.sendEvent=old_send;package.loaded["ui/event"]=old_event
end
checkFits(R.desk(model{battery_text="100%",sync_text="Syncing library and reading history"}),"Desk battery and long sync status")
-- Goal bar, goal and streak line, and time left beside the format: the page still fits.
do
 local hero=model().hero;hero.time_left="About 3 h 10 min left"
 local goal_page,goal_shown=R.desk(model{goal_fraction=.4,goal_text="12 of 30 min today",streak=6,hero=hero})
 checkFits(goal_page,"Desk with a goal and streak")
 assert(goal_shown.stats and goal_shown.queue,"The goal line pushed a section off Desk")
 local hit=false
 local with_highlights=R.desk(model{battery_text="100%",sync_text="Syncing library and reading history",on_highlights=function()hit=true end})
 checkFits(with_highlights,"Desk header with Highlights, battery and a long sync status")
 with_highlights.taps["desk-highlights"]();assert(hit,"Highlights button did not open the page")
 W,H=1448,1072
 checkFits(R.desk(model{battery_text="100%",on_highlights=function()end}),"Desk landscape with Highlights")
 W,H=1072,1448
end
page.taps["desk-resume"]();page.taps["desk-next-2"]();page.taps["tab-sync"]();page.taps["desk-sync"]();page.taps["desk-close"]()
assert(events.open and events.next==2 and events.sync and events.status and events.close)
assert(page.key_events.Close and page.ges_events.Swipe and page.covers_fullscreen)
page:setSyncStatus("Syncing 40%","ignored on Desk")
assert(page.live_tab[1].text=="Syncing 40%" and not page.live_status,"Sync progress did not reach the Desk tab")
-- Landscape: nothing is dropped; the middle of Desk scrolls between the fixed header and tab bar.
W,H=1448,1072
page,shown_sections=R.desk(model())
checkFits(page,"Desk landscape")
assert(shown_sections.queue and shown_sections.chart and page.taps["desk-next-1"] and page.taps["chart-bars"],"Landscape dropped a section")
assert(page.taps["tab-library"] and page.taps["desk-current"],"Landscape lost navigation or Continue Reading")
do
 local sc=page.scroller
 local body=sc[1]:getSize()
 assert(body.h>sc.dimen.h,"Landscape Desk should be taller than its scrolling area")
 assert(body.w<=W-3*sc.scroll_bar_width,"Desk content would scroll sideways under the scroll bar")
 assert(page[1][1][1]==page[1][1][1] and page.cropping_widget==sc and sc.show_parent==page)
 -- Rows line up on sections and cover the content without gaps.
 local grid=sc.step_scroll_grid
 assert(#grid==4 and grid[1].top==0,"Desk scroll rows: "..#grid)
 for i=2,#grid do assert(grid[i].top==grid[i-1].bottom+1,"Gap between Desk scroll rows") end
 -- A downward swipe at the top closes Desk; elsewhere swipes scroll.
 sc._max_scroll_offset_y=body.h-sc.dimen.h
 assert(sc:onScrollableSwipe(nil,{direction="south"})==false,"Swipe down at the top no longer closes Desk")
 assert(sc:onScrollableSwipe(nil,{direction="west"})==false,"Desk took a sideways swipe")
 assert(sc:onScrollableSwipe(nil,{direction="north"})==true and sc.swiped=="north")
 local remembered
 sc.on_scroll=function(y)remembered=y end
 sc:_scrollBy(0,200);assert(remembered==200,"Desk did not report its scroll position")
 assert(sc:onScrollableSwipe(nil,{direction="south"})==true,"Could not scroll back up")
 sc._scroll_offset_y=sc._max_scroll_offset_y
 assert(sc:onScrollableSwipe(nil,{direction="north"})==false,"Swipe up at the bottom should be left to the page")
 local again=R.desk(model{scroll_y=180})
 assert(again.scroller._scroll_offset_y==180,"A redrawn Desk lost its scroll position")
end
W,H=1072,1448
-- Real Kindle fonts can run taller than these stubs: with text 25% taller, Desk still shows Read next.
do
 local text_size,box_size=Text.getSize,TextBox.getSize
 Text.getSize=function(self)local s=text_size(self);return {w=s.w,h=math.floor(s.h*1.25)}end
 TextBox.getSize=function(self)local s=box_size(self);return {w=s.w,h=self.height or math.floor(s.h*1.25)}end
 local tall,tall_shown=R.desk(model())
 checkFits(tall,"Desk with taller fonts")
 assert(tall_shown.queue and tall.taps["desk-next-1"],"Taller fonts pushed Read next off Desk")
 Text.getSize,TextBox.getSize=text_size,box_size
end
-- Empty library and empty queue.
events={}
page=R.desk(model{hero={empty_title="WELCOME TO VAYANA",empty_text="Open Library to connect and get your books",
 on_library=function()events.library=true end},queue={count=0,items={},on_all=function()end,on_browse=function()events.browse=true end}})
checkFits(page,"Desk empty")
page.taps["desk-current"]();page.taps["desk-queue"]()
assert(events.library and events.browse and not page.taps["desk-next-1"])
-- The chart switches between bars and a line from its own title row, or a tap on the chart.
local styles={}
local over={chart_style="bars",on_chart_style=function(style)styles[#styles+1]=style end,
 hero={book={},title="The Blacktongue Thief",author="Christopher Buehlman",percent=63,format="EPUB",ready=true,
  on_open=function()end,on_details=function()events.details=true end}}
page,shown_sections=R.desk(model(over));checkFits(page,"Desk bars with details")
assert(shown_sections.chart and page.taps["desk-details"] and page.taps["chart-flip"])
page.taps["chart-bars"]();assert(#styles==0,"Tapping the current style changed it")
page.taps["chart-line"]();page.taps["chart-flip"]();page.taps["desk-details"]()
assert(styles[1]=="line" and styles[2]=="line" and events.details)
over.chart_style="line";page,shown_sections=R.desk(model(over));checkFits(page,"Desk line chart")
assert(shown_sections.chart and shown_sections.queue,"The line chart pushed out a section")
-- The line's points: one per known day, none for the day with no data, today highest at the right.
local function find(widget,depth)
 if depth>40 or type(widget)~="table" then return nil end
 if widget.points then return widget end
 for _,child in ipairs(widget)do local hit=find(child,depth+1);if hit then return hit end end
end
local chart=find(page,0);assert(chart and #chart.points==7 and chart.points[3]==false and chart.points[5][2]<chart.points[7][2])
local painted=0
chart:paintTo({paintRect=function()painted=painted+1 end},0,0);assert(painted>50,"The line was not drawn")
page.taps["chart-bars"]();assert(styles[3]=="bars")
-- All devices: one bar a day in two sections under the day's total. Kindle only: one plain bar. Both with an average line.
do
 local function texts(widget,out)
  if type(widget)~="table" then return out end
  if rawget(widget,"text") then out[#out+1]=widget.text end
  for _,child in ipairs(widget)do texts(child,out)end
  return out
 end
 local flips=0
 local split={split=true,others_as_of="as of 28 Dec 14:38",today_scope="all",on_today_scope=function()flips=flips+1 end,days={{label="Sun"},{label="Mon",seconds=0,kindle=0,other=0},
  {label="Tue",seconds=118,kindle=59,other=59},{label="Wed",seconds=2220,kindle=0,other=2220},{label="Thu",seconds=2460,kindle=2460,other=0},
  {label="Fri",seconds=6060,kindle=6000,other=60},{label="Sat",seconds=5400,kindle=2580,other=2820}}}
 -- Filled bars by column: walk the plot for rectangles as wide as a column.
 local function bars(page)
  local layered
  local function seek(w)
   if type(w)~="table" or layered then return end
   if w.taps==nil and rawget(w,"id")=="chart-flip" then layered=w[1];return end
   for _,child in ipairs(w)do seek(child)end
  end
  seek(page)
  local columns={}
  for _,cell in ipairs(layered[1])do if cell.dimen then
   local found={}
   local function walk(w)if rawget(w,"color") and rawget(w,"height") and w.height>0 and not w.text then found[#found+1]=w end;for _,child in ipairs(w)do walk(child)end end
   walk(cell);columns[#columns+1]=found
  end end
  return columns,layered
 end
 for _,dims in ipairs({{1072,1448},{1448,1072},{600,800},{800,600}})do
  W,H=dims[1],dims[2]
  local p,s=R.desk(model(split));p[1]:getSize();checkPaintable(p)
  assert(p[1][1]:getSize().w<=W and p[1][1]:getSize().h==H,"Split chart does not fit "..W.."x"..H)
  if s.stats then p.taps["desk-today-scope"]();assert(flips>0)end
 end
 W,H=1072,1448
 local all=" "..table.concat(texts(R.desk(model(split)),{})," | ").." "
 for _,text in ipairs({"TODAY · ALL DEVICES","This Kindle","Other devices as of 28 Dec 14:38"," 37 "," 41 "," 101 "," 90 "})do
  assert(all:find(text,1,true),"Missing on Desk: "..text.." in "..all)end
 split.average=2710;split.on_chart_style=function()end
 local columns,layered=bars(R.desk(model(split)))
 assert(#columns==7 and #columns[4]==1 and columns[4][1].color==170 and #columns[5]==1 and columns[5][1].color==0,"One-device days are not one plain bar")
 assert(#columns[6]==2 and #columns[7]==2,"A day on both devices needs two sections in one bar")
 local other,kindle=columns[7][1],columns[7][2]
 assert(other.color==170 and kindle.color==0 and other.width==kindle.width and other.height>kindle.height,"Sections are not stacked by share")
 assert(columns[6][1].height>=3,"A one-minute section vanished")
 -- The average line: at its height, in dashes, never across a number.
 local line=layered[#layered]
 local tallest=columns[6][1].height+columns[6][2].height
 assert(math.abs((line.height-line.level)-2710/6060*tallest)<=3,"The average is drawn at the wrong height")
 local painted={}
 line:paintTo({paintRect=function(_,x,y,w,h,color)if color==0 then painted[#painted+1]={x,y,w,h}end end},0,0)
 assert(#painted>10)
 assert(line.dark[#line.dark][3]==line.height-kindle.height,"Black bars are not known to the line")
 line.dark={{0,line.width,0,line.height}};local white,black=0,0
 line:paintTo({paintRect=function(_,_,_,_,_,color)if color==255 then white=white+1 else black=black+1 end end},0,0)
 assert(white>=#painted and black==0,"The average is invisible on black bars");line.dark={};painted={}
 line.skip={};line:paintTo({paintRect=function(_,x)painted[#painted+1]=x end},0,0)
 line.skip={{100,300,0,line.height}};local before=#painted;painted={}
 line:paintTo({paintRect=function(_,x,_,w,_,color)assert(x+w<=100 or x>=300,"The average crossed out a number");if color==0 then painted[#painted+1]=x end end},0,0)
 assert(#painted>0 and #painted<before)
 -- Kindle only: the same days without the other devices, one bar each.
 local own={today_scope="kindle",on_today_scope=function()end,on_chart_style=function()end,average=1800,days={}}
 for i,day in ipairs(split.days)do own.days[i]={label=day.label,seconds=day.kindle,kindle=day.kindle,other=day.other}end
 local own_page=R.desk(model(own));columns,layered=bars(own_page)
 for i,found in ipairs(columns)do assert(#found<=1 and (not found[1] or found[1].color==0),"Kindle only drew another device on day "..i)end
 assert(#columns[7]==1 and #columns[4]==0 and layered[#layered].level,"Kindle only lost its bar or its average line")
 all=table.concat(texts(own_page,{})," | ")
 assert(not all:find("Other devices",1,true) and all:find("43",1,true) and not all:find("| 90 |",1,true),all)
 own.average=0;columns,layered=bars(R.desk(model(own)));assert(#layered==1,"An average line without an average")
 own.average=1800;own.chart_style="line";columns,layered=bars(R.desk(model(own)));assert(#layered==3 and layered[3].level,"The line chart has no average line")
 split.average=nil
 split.chart_style="line"
 assert(table.concat(texts(R.desk(model(split)),{})," | "):find("Other devices as of 28 Dec 14:38",1,true),"The line hid how old the time is")
 split.today_scope="kindle";split.others_as_of=nil
 all=table.concat(texts(R.desk(model(split)),{})," | ")
 assert(all:find("TODAY · KINDLE",1,true) and not all:find("Other devices",1,true),"The line chart was split")
end
-- Switching TODAY or the chart style moves and resizes nothing on Desk: same sections, same plot, same
-- numbers and average line, with and without a daily goal.
do
 local function seek(w,test)
  if type(w)~="table" then return end
  if test(w)then return w end
  for _,child in ipairs(w)do local hit=seek(child,test);if hit then return hit end end
 end
 for _,dims in ipairs({{1072,1448},{1236,1648},{1448,1072},{600,800},{800,600}})do
  W,H=dims[1],dims[2]
  for _,goal in ipairs({false,true})do
   local first
   for _,view in ipairs({{"all","bars"},{"all","line"},{"kindle","bars"},{"kindle","line"},{"all","bars",true}})do
    local all,unsynced=view[1]=="all",view[3]
    local days={}
    for i,minutes in ipairs({0,3,31,58,36,131,194})do
     days[i]={label="D"..i,seconds=minutes*60,kindle=minutes*30,other=not unsynced and minutes*30 or nil}end
    local p=R.desk(model{days=days,average=80*60,split=all and view[2]=="bars" and not unsynced,streak=39,today_scope=view[1],on_today_scope=function()end,
     others_as_of=all and not unsynced and "as of 20:43" or nil,chart_style=view[2],on_chart_style=function()end,
     goal_space=goal,goal_fraction=goal and all and .5 or nil,goal_text=goal and "12 of 30 min today" or nil})
    checkFits(p,"Desk view")
    local seen={}
    for _,row in ipairs(p.scroller.step_scroll_grid)do seen[#seen+1]=row.content_top..":"..row.content_bottom end
    local plot=seek(p[1],function(w)return rawget(w,"id")=="chart-flip"end)[1]
    local line=plot[#plot];assert(line.level and line.height==plot:getSize().h)
    seen[#seen+1]="plot "..plot:getSize().w.."x"..plot:getSize().h.." level "..line.level
    for _,box in ipairs(line.skip)do assert(box[3]>=-4,"A number left the plot: "..box[3]);seen[#seen+1]=table.concat(box,",")end
    local now=table.concat(seen," ")
    first=first or now
    assert(now==first,("Desk moved in %s/%s at %dx%d:\n%s\n%s"):format(view[1],view[2],W,H,first,now))
   end
  end
 end
 W,H=1072,1448
 print("PASS: Desk keeps one size and place for the graph across Kindle, all devices, bars and line")
end
-- "min" and "days" sit on the base line of the big number beside them.
do
 local units=0
 local function walk(w)
  if type(w)~="table" then return end
  if #w==2 and w[1].face and w[1].face.size and w[2][1] and w[2][1].text and ({[" min"]=1,[" days"]=1})[w[2][1].text] then
   local number,unit=w[1],w[2][1]
   local bottom=math.max(number:getSize().h,w[2]:getSize().h)
   local number_line=bottom-number:getSize().h+number:getBaseline()
   local unit_line=bottom-w[2]:getSize().h+unit:getBaseline()
   assert(number_line==unit_line,"A unit hangs "..(unit_line-number_line).." px under its number");units=units+1
  end
  for _,child in ipairs(w)do walk(child)end
 end
 walk(R.desk(model{today=60,week=600,session=0,streak=39}));assert(units==4,"Units checked: "..units)
 print("PASS: min and days share the base line of their number in all four sections")
end
-- The streak is the fourth number; every column stays inside its share of the row.
do
 local function find(widget,text)
  if type(widget)~="table" then return end
  if rawget(widget,"text")==text then return widget end
  for _,child in ipairs(widget)do local hit=find(child,text);if hit then return hit end end
 end
 for _,dims in ipairs({{1072,1448},{1448,1072},{600,800},{800,600}})do
  W,H=dims[1],dims[2]
  local p,s=R.desk(model{streak=128,today=86340,session=86340,week=86340,today_scope="kindle",on_today_scope=function()end})
  checkFits(p,"Desk with a streak")
  if s.stats then assert(find(p,"STREAK") and find(p,"128") and find(p," days"),"No streak at "..W.."x"..H)end
 end
 W,H=1072,1448
 local one=R.desk(model{streak=1});assert(find(one," day") and not find(one," days"))
 assert(find(R.desk(model{streak=0}),"STREAK"),"A streak of zero hid the number")
 assert(not find(R.desk(model()),"STREAK"))
 print("PASS: Desk shows the reading streak beside today, session and week")
end
print("PASS: Desk switches Today between this Kindle and all devices, stacks both in one bar a day, and marks the average")
print("PASS: redesigned Desk fits portrait and landscape, keeps Read next over the chart, and routes every tap")
print("PASS: Desk chart switches between bars and a line in place; Details sits beside Resume")

-- Desk through desk.lua: the model carries the controller's own actions.
local desk=LoadDesk()
local calls={}
local controller={bindings={},redesign_class=R,bookPath=function(_,b)return b.syncId end,
 batteryNow=function()return {p=81}end,batteryPage=function()calls.battery=true end,
 isDownloaded=function(_,p)return p=="reading" end,
 deskReadingStats=function()return {today=1200,session=300,days={{label="Mon",seconds=1200},{label="Tue"},{label="Wed",seconds=600}}}end,
 lastSyncText=function()return "Last sync 12:30" end,statusSync=function()return "" end,
 browse=function(self)calls.library=self.library_view and self.library_view.filter or "all" end,
 connectionMenu=function()calls.connection=true end,refresh=function()calls.refresh=true end,
 openBook=function(_,b,_,ready)calls.open=b.syncId;calls.ready=ready end,bookDetails=function(_,b)calls.details=b.syncId end,
 quickPanel=function()calls.status=true end,onReadingResumed=function()calls.resumed=(calls.resumed or 0)+1 end,
 coverPath=function(_,b)return b.syncId=="reading" and "cover.png" or nil end,
 loadCovers=function(_,visible)calls.covers=#visible end}
local books={{syncId="reading",title="Current book",author="Writer",format="EPUB",lastReadAt=10,readingPercent=.52},
 {syncId="q",title="Next book",format="EPUB",readNextAddedAt=30,readingPercent=0}}
desk.show(controller,books,Library);page=shown[#shown]
assert(page.taps and page.taps["desk-resume"],"desk.lua did not use the redesign")
page.taps["desk-battery"]();assert(calls.battery,"Desk did not route the battery chip to battery stats")
local sync_button_text
page.taps["desk-resume"]();assert(calls.open=="reading" and calls.ready)
local before=#closed;calls.ready();assert(#closed==before+1,"Desk did not close once the reader was ready")
desk.show(controller,books,Library);page=shown[#shown];page.taps["desk-queue"]();assert(calls.library=="readnext")
desk.show(controller,books,Library);page=shown[#shown];page.taps["desk-next-1"]();assert(calls.details=="q")
desk.show(controller,books,Library);page=shown[#shown];page.taps["tab-settings"]();assert(calls.connection)
desk.show(controller,books,Library);page=shown[#shown]
local before_status=#closed;page.taps["desk-sync"]()
assert(calls.status and #closed==before_status,"Desk closed before its sync menu opened")
desk.show(controller,books,Library);page=shown[#shown];calls.details=nil;page.taps["desk-details"]();assert(calls.details=="reading")
local style="bars";controller.deskChartStyle=function()return style end
controller.setDeskChartStyle=function(_,v)style=v end
desk.show(controller,books,Library);page=shown[#shown];local n=#shown
page.taps["chart-line"]();assert(style=="line" and #shown==n+1 and shown[#shown].taps["chart-bars"],"Desk did not redraw with the line")
controller.deskChartStyle,controller.setDeskChartStyle=nil,nil
-- Today: this Kindle or every device, switched in place; bars keep both sides either way.
do
 local original,scope,told=controller.deskReadingStats,"kindle",nil
 local others=true
 controller.deskReadingStats=function()return {today=1200,session=60,others_known=others,goal=30,goal_fraction=.66,streak=12,goal_text="45 of 30 min today",
  goal_text_all="45 of 30 min today on all devices",days={{label="Mon"},{label="Tue",seconds=600,other=0},{label="Wed",seconds=0,other=1800},
  {label="Thu",seconds=60,other=30},{label="Fri",seconds=0,other=0},{label="Sat",seconds=3600,other=600},{label="Sun",seconds=1200,other=others and 1500 or nil}}}end
 controller.deskTimeScope=function()return scope end
 controller.setDeskTimeScope=function(_,v)scope=v end
 controller.message=function(_,t)told=t end
 local original_desk,seen=R.desk,nil
 R.desk=function(m)seen=m;return original_desk(m)end
 desk.show(controller,books,Library);page=shown[#shown]
 assert(seen.today==1200 and seen.week==5460 and seen.today_scope=="kindle" and seen.streak==12 and not seen.split)
 assert(seen.goal_fraction==nil and seen.goal_text:find("on all devices",1,true),"The all-device goal was shown as this Kindle's")
 page.taps["desk-today-scope"]();page=shown[#shown]
 assert(scope=="all" and seen.split and seen.today==2700 and seen.week==5460+3930 and seen.average==(5460+3930)/6 and not told,seen.week)
 assert(seen.goal_fraction==.66 and seen.goal_text=="45 of 30 min today" and seen.streak==12)
 assert(seen.days[1].seconds==nil and seen.days[3].seconds==1800 and seen.days[3].kindle==0,"All-device days are wrong")
 page.taps["desk-today-scope"]();assert(scope=="kindle" and seen.today==1200)
 others=false;desk.show(controller,books,Library);shown[#shown].taps["desk-today-scope"]()
 assert(seen.today_scope=="kindle" and seen.today==1200 and told:find("Tap Sync",1,true),"No hint that a sync is needed")
 assert(seen.goal_fraction==.66 and seen.goal_text=="45 of 30 min today","The goal bar went missing before the first sync")
 R.desk=original_desk
 controller.deskReadingStats,controller.deskTimeScope,controller.setDeskTimeScope,controller.message=original,nil,nil,nil
end
desk.show(controller,books,Library);page=shown[#shown]
before=#closed;page.taps["tab-sync"]();assert(calls.refresh and #closed==before,"Sync hid Desk before the refresh")
ticks[#ticks]();assert(calls.covers==2,"Desk asked covers for hidden or missing cards")
page.close_callback();assert(calls.resumed and calls.resumed>=1)
controller.classicLayout=function()return true end;controller.redesign_class=nil
controller.panel_class={availableHeight=function()return 2000 end,measure=function()return 0 end,new=function(_,p)return p end}
desk.show(controller,books,Library);assert(not shown[#shown].taps and shown[#shown].buttons,"Classic layout did not use the button page")
print("PASS: desk.lua routes the redesigned Desk to the controller and keeps the classic page as a fallback")

-- Library through home.lua.
package.loaded["home_for_test"]=nil
local home=LoadHome()
local many={}
for i=1,30 do many[i]={syncId="s"..i,title="Book "..i,author="Author",format=i%2==0 and "PDF" or "EPUB",
 readingPercent=i==1 and .63 or (i==2 and 1 or 0),lastReadAt=i==1 and 100 or (i==2 and 50 or 0)}end
calls={}
local lib={bindings={},redesign_class=R,bookPath=function(_,b)return b.syncId end,isDownloaded=function(_,p)return p=="s1" end,
 currentBinding=function()return {}end,storageUsage=function()return "78.2 MB on Kindle" end,
 lastSyncText=function()return "Last sync 17:02" end,statusSync=function()return "Highlights synced · 100%" end,
 refresh=function()calls.refresh=true end,connectionMenu=function()calls.connection=true end,showDesk=function()calls.desk=true end,
 about=function()calls.about=true end,pullPosition=function()calls.pull=true end,sendPosition=function()calls.send=true end,
 openBook=function(_,b)calls.open=b.syncId end,bookDetails=function(_,b)calls.details=b.syncId end,
 onReadingResumed=function()calls.resumed=(calls.resumed or 0)+1 end,coverPath=function()return nil end,
 loadCovers=function(_,visible)calls.covers=#visible end}
home.show(lib,many,Library);page=shown[#shown]
checkFits(page,"Library portrait")
page:setSyncStatus("Syncing 70%","Syncing library… 70% · Last sync 17:02")
assert(page.live_tab[1].text=="Syncing 70%" and page.live_status[1].text:find("70%%"),"Sync progress did not reach the Library")
for _,id in ipairs({"library-search","library-sort","layout-list","chip-reading","chip-downloaded","chip-readnext","chip-finished",
  "library-resume","library-pull","library-send","page-next","tab-desk","tab-sync","tab-settings","library-about","library-close","book-1"})do
 assert(page.taps[id],"Library is missing "..id)
end
assert(not page.taps["page-previous"] and not page.taps["chip-all"] and not page.taps["tab-library"],"Current or disabled items were tappable")
local per_page=0;for id in pairs(page.taps)do if id:match("^book%-")then per_page=per_page+1 end end
assert(per_page>=4 and per_page%2==0,"Grid shows "..per_page.." books")
page.taps["page-next"]();page=shown[#shown];assert(lib.library_view.page==2 and page.taps["page-previous"])
page.next_page();assert(lib.library_view.page==3);page=shown[#shown];page.previous_page();assert(lib.library_view.page==2)
page=shown[#shown];page.taps["chip-downloaded"]();page=shown[#shown]
assert(lib.library_view.filter=="downloaded" and lib.library_view.page==1)
local count=0;for id in pairs(page.taps)do if id:match("^book%-")then count=count+1 end end;assert(count==1)
page.taps["chip-all"]();page=shown[#shown];page.taps["layout-list"]();page=shown[#shown]
assert(lib.library_view.layout=="list" and page.taps["layout-grid"] and not page.taps["layout-list"])
checkFits(page,"Library list")
page.taps["library-sort"]();assert(lib.library_view.sort=="recent")
page=shown[#shown];page.taps["library-search"]();inputs[#inputs].buttons[1][2].callback()
assert(lib.library_view.query=="second");page=shown[#shown]
-- While searching, the field has an ✕ and the dialog a Clear search button: one tap back to everything.
assert(page.taps["library-search-clear"] and page.taps["library-search"],"No clear button on an active search")
checkFits(page,"Library while searching")
page.taps["library-search"]();assert(inputs[#inputs].buttons[1][2].text=="Clear search","No Clear search in the dialog")
inputs[#inputs].buttons[1][2].callback();assert(lib.library_view.query=="","Clear search in the dialog kept the query")
page=shown[#shown];assert(not page.taps["library-search-clear"],"The ✕ stayed after clearing")
page.taps["library-search"]();inputs[#inputs].buttons[1][2].callback();assert(lib.library_view.query=="second")
page=shown[#shown];page.taps["library-search-clear"]();assert(lib.library_view.query=="","The ✕ did not clear the search")
page=shown[#shown];page.taps["library-search"]();inputs[#inputs].buttons[1][2].callback();page=shown[#shown]
assert(page.taps["library-empty"]);page.taps["library-empty"]();assert(lib.library_view.query=="" and lib.library_view.filter=="all")
-- Tags: from the search dialog, a page of tags with counts; the field shows the tag and ✕ clears it.
do
 many[1].tagsCsv="Fantasy, Kids";many[2].tagsCsv="kids";many[3].tagsCsv="Zen"
 for i=4,14 do many[i].tagsCsv="Tag "..string.format("%02d",i) end
 home.show(lib,many,Library);page=shown[#shown]
 page.taps["library-search"]()
 local tags_button;for _,b in ipairs(inputs[#inputs].buttons[1])do if b.text=="Tags" then tags_button=b end end
 assert(tags_button,"No Tags button in the search dialog");tags_button.callback()
 local picker=shown[#shown]
 assert(picker.title=="Show books tagged" and picker.buttons[1][1].text=="Kids  ·  2","Most used tag not first: "..tostring(picker.buttons[1][1].text))
 assert(#picker.buttons==9,"A tag page holds 8 tags and a navigation row")
 local nav=picker.buttons[#picker.buttons];assert(nav[#nav].text=="Next ▶")
 nav[#nav].callback();local second=shown[#shown];assert(second.buttons[1][1].text:find("^Tag 1"),"Next page did not continue the list")
 assert(second.buttons[#second.buttons][1].text=="◀ Previous")
 home.show(lib,many,Library);page=shown[#shown];page.taps["library-search"]()
 for _,b in ipairs(inputs[#inputs].buttons[1])do if b.text=="Tags" then b.callback() end end
 shown[#shown].buttons[1][1].callback()
 assert(lib.library_view.tag=="Kids" and lib.library_view.page==1)
 page=shown[#shown];local n=0;for id in pairs(page.taps)do if id:match("^book%-")then n=n+1 end end
 assert(n==2,"Tag filter shows "..n.." books")
 assert(page.taps["library-search-clear"],"No ✕ while a tag is chosen");checkFits(page,"Library with a tag")
 page.taps["library-search-clear"]();assert(lib.library_view.tag==nil,"✕ kept the tag")
 for i=1,14 do many[i].tagsCsv=nil end
end
page=shown[#shown];page.taps["library-pull"]();assert(calls.pull and calls.resumed==1,"Resume cloud position left reading paused")
home.show(lib,many,Library);page=shown[#shown];page.taps["library-send"]();assert(calls.send)
home.show(lib,many,Library);page=shown[#shown];page.taps["book-1"]();assert(calls.details)
home.show(lib,many,Library);page=shown[#shown];page.taps["library-resume"]();assert(calls.open=="s1")
home.show(lib,many,Library);page=shown[#shown];page.taps["tab-desk"]();assert(calls.desk)
home.show(lib,many,Library);page=shown[#shown];page.taps["tab-sync"]();assert(calls.refresh)
home.show(lib,many,Library);page=shown[#shown];page.taps["library-about"]();assert(calls.about)
lib.currentBinding=function()return nil end
home.show(lib,many,Library);page=shown[#shown]
assert(page.taps["library-resume"] and not page.taps["library-pull"],"Position actions shown without an open Vayana book")
ticks[#ticks]();assert(calls.covers and calls.covers>0)
W,H=1448,1072;lib.library_view.layout="grid";home.show(lib,many,Library);checkFits(shown[#shown],"Library landscape");W,H=1072,1448
print("PASS: redesigned Library keeps search, sort, layout, filters, Continue, positions, paging, tabs and book actions")

-- Settings: sections as chips, rows with live values, paging when rows do not fit.
do
 local state={auto=true,minutes=10}
 local hits={}
 local function rows(n)
  local list={}
  for i=1,n or 6 do
   list[i]={label="Setting "..i,detail="What setting "..i.." does on this Kindle.",action=function()hits[#hits+1]=i end}
  end
  list[1].kind="toggle";list[1].value=function()return state.auto and "On" or "Off"end
  list[1].action=function()state.auto=not state.auto end
  list[2].value=function()return state.minutes.." min"end
  list[6].action=nil;list[6].value=function()return "0.10.0-preview"end
  list[5].enabled=false
  return list
 end
 local opened
 local function settingsModel(page,n)
  local sections={}
  for _,id in ipairs({"connection","sync","downloads","reading","display","about"})do
   sections[#sections+1]={id=id,label=id,selected=id=="sync",callback=function()opened=id end,rows=id=="sync" and rows(n) or {}}
  end
  return {subtitle="Paperwhite · Connected",sections=sections,page=page,on_page=function(n)opened=n end,
   on_close=function()opened="closed"end,
   tabs={{id="desk",label="Desk",icon="desk",callback=function()opened="desk"end},
    {id="library",label="Library",icon="library",callback=function()opened="library"end},
    {id="sync",label="Sync",icon="sync",callback=function()end},{id="settings",label="Settings",icon="settings",current=true}}}
 end
 local page=R.settings(settingsModel(1))
 checkFits(page,"Settings portrait")
 assert(page.pages==1 and page.taps["setting-sync-1"] and page.taps["setting-sync-4"],"Settings rows missing")
 assert(not page.taps["setting-sync-5"] and not page.taps["setting-sync-6"],"Disabled or value-only rows were tappable")
 assert(page.taps["chip-connection"] and not page.taps["chip-sync"] and page.taps["tab-desk"] and not page.taps["tab-settings"])
 page.taps["chip-about"]();assert(opened=="about")
 page.taps["settings-close"]();assert(opened=="closed")
 -- A toggle redraws its own value on the next repaint, without rebuilding the page.
 local toggle=page.values[1];assert(toggle.text=="On")
 local ui=package.loaded["ui/uimanager"]
 local old_dirty=ui.setDirty
 local refreshed
 ui.setDirty=function(_,widget)refreshed=widget end
 page.taps["setting-sync-1"]();assert(toggle.text=="Off" and toggle[1][1][1].text=="Off" and refreshed==page,
  "Changing a toggle did not update its value and request a screen refresh")
 state.minutes=30;page:refreshValues();assert(page.values[2].text=="30 min")
 ui.setDirty=old_dirty
 W,H=1448,1072
 -- Six rows fit in landscape; a longer section pages.
 page=R.settings(settingsModel(1));checkFits(page,"Settings landscape");assert(page.pages==1)
 page=R.settings(settingsModel(1,9));checkFits(page,"Settings landscape page 1")
 assert(page.pages==2 and page.taps["settings-next"] and not page.taps["settings-previous"],"Landscape did not page the rows")
 page.taps["settings-next"]();assert(opened==2)
 page=R.settings(settingsModel(2,9));checkFits(page,"Settings landscape page 2")
 assert(page.taps["settings-previous"] and not page.taps["setting-sync-1"])
 W,H=1072,1448
 print("PASS: Settings page fits, pages in landscape, keeps live values and routes chips, rows and tabs")
end

-- Desk's cover ends level with the Resume button, in its own shape, however long the title is.
do
 for _,dims in ipairs({{1072,1448},{1236,1648},{1264,1680},{1448,1072},{758,1024},{600,800},{800,600}})do
  W,H=dims[1],dims[2]
  for _,title in ipairs({"Emma","The Thrice-Bound Fool","The Curious Incident of the Dog in the Night-Time",
    "The Hundred-Year-Old Man Who Climbed Out of the Window and Disappeared Without Telling Anyone at All"})do
   for _,details in ipairs({true,false})do
    local p=R.desk(model{hero={book={},title=title,author="A. Writer",percent=89,format="EPUB",ready=true,time_left="About 30 min left",
     on_open=function()end,on_details=details and function()end or nil}})
    checkFits(p,"Desk cover "..W.."x"..H)
    local row
    local function find(w)
     if type(w)~="table" or row then return end
     if #w==3 and w._count==3 and w[2].width and w[3][1] and w[3].align=="left" and w[1].bordersize then row=w;return end
     for _,child in ipairs(w)do find(child)end
    end
    find(p[1]);assert(row,"No cover row on "..W.."x"..H)
    local c,text=row[1]:getSize(),row[3]:getSize()
    assert(c.h==text.h,("Cover %d and text %d tall at %dx%d: %s"):format(c.h,text.h,W,H,title))
    assert(math.abs(c.w*3-c.h*2)<=3,("Cover lost its shape: %dx%d"):format(c.w,c.h))
    assert(c.w+row[2].width+text.w<=W,"Cover row is wider than the screen")
   end
  end
 end
 W,H=1072,1448
 print("PASS: Desk cover ends level with the Resume button in its own shape for short and long titles")
end

-- The statistics page: every month takes the same room, on every screen, and each control works.
do
 local hits={}
 local function hit(name)return function()hits[#hits+1]=name end end
 local function stats(year,month,o)
  o=o or {}
  local days={}
  for d=1,28 do days[("%04d-%02d-%02d"):format(year,month,d)]=(d%5)*1300 end
  local m={subtitle="All devices as of 20:43",streak=39,longest=365,month=ReadingStats.month(days,year,month,ReadingStats.steps(0),"2026-12-28"),
   steps=ReadingStats.steps(0),finished=o.finished or 14,books={},on_previous=hit("previous"),on_next=o.next and hit("next"),on_all=hit("all"),on_close=hit("close"),note=o.note,
   tabs={{id="desk",label="Desk",icon="desk"},{id="library",label="Library",icon="library"},{id="sync",label="Sync",icon="sync"},{id="settings",label="Settings",icon="settings"}}}
  for i=1,math.min(8,m.finished)do m.books[i]={title="Book "..i,on_tap=hit("book "..i)}end
  return R.stats(m)
 end
 for _,dims in ipairs({{1072,1448},{1236,1648},{1264,1680},{758,1024},{600,800},{1448,1072},{800,600}})do
  W,H=dims[1],dims[2]
  local first
  -- February 2027 fits four weeks, August 2026 needs six.
  for _,when in ipairs({{2026,8},{2027,2},{2026,12},{2026,2}})do
   for _,o in ipairs({{},{next=true},{finished=0},{note="Tap Sync once to fill in the earlier months."}})do
    local p=stats(when[1],when[2],o);checkFits(p,"Statistics "..W.."x"..H)
    local sizes={}
    for i,part in ipairs(p[1][1])do if i<#p[1][1] then sizes[#sizes+1]=part:getSize().h end end
    local now=table.concat(sizes," ")
    first=first or now;assert(now==first,("Statistics moved at %dx%d:\n%s\n%s"):format(W,H,first,now))
    assert(p.taps["stats-previous"] and (p.taps["stats-next"]~=nil)==(o.next==true))
   end
  end
 end
 W,H=1072,1448
 local p=stats(2026,12,{next=true})
 for _,id in ipairs({"stats-previous","stats-next","stats-all","stats-close","stats-book-1"})do p.taps[id]()end
 p:onSwipe(nil,{direction="west"});p:onSwipe(nil,{direction="east"})
 assert(table.concat(hits,",")=="previous,next,all,close,book 1,next,previous",table.concat(hits,","))
 print("PASS: Statistics page fits every screen, keeps one layout for every month and routes its controls")
end

-- Desk: STREAK opens the statistics; the finish date gives way before the time left does.
do
 local function texts(widget,out)
  if type(widget)~="table" then return out end
  if rawget(widget,"text") then out[#out+1]=widget.text end
  for _,child in ipairs(widget)do texts(child,out)end
  return out
 end
 local opened=0
 local function hero(left,finish)return {book={},title="Emma",author="A",percent=40,format="EPUB",ready=true,time_left=left,finish=finish,on_open=function()end,on_details=function()end}end
 local function line(h)return table.concat(texts(R.desk(model{hero=h,streak=39,on_streak=function()opened=opened+1 end}),{})," | ")end
 assert(line(hero("About 30 min left","tomorrow")):find("| EPUB · About 30 min left · done tomorrow |",1,true))
 assert(line(hero(nil,"tomorrow")):find("| EPUB |",1,true) and line(hero("About 1 h left")):find("| EPUB · About 1 h left |",1,true))
 for _,dims in ipairs({{1072,1448},{1448,1072},{600,800},{800,600}})do
  W,H=dims[1],dims[2]
  local long=hero("About 12 h 30 min left","by Wednesday")
  local p=R.desk(model{hero=long,streak=39,on_streak=function()opened=opened+1 end});checkFits(p,"Desk finish date "..W.."x"..H)
  local all=table.concat(texts(p,{})," | ");assert(all:find("About 12 h 30 min left",1,true),"The time left gave way: "..all)
 end
 W,H=1072,1448
 R.desk(model{streak=39,on_streak=function()opened=opened+1 end}).taps["desk-streak"]();assert(opened==1)
 assert(not R.desk(model{streak=39}).taps["desk-streak"])
 print("PASS: Desk shows a finish date where it fits and STREAK opens the statistics")
end

-- The card over the sleep picture stays on the screen, at its foot, for every kind of content.
do
 local long=("Long words of a highlight that goes on "):rep(9)
 for _,dims in ipairs({{1072,1448},{1264,1680},{600,800}})do
  W,H=dims[1],dims[2]
  for _,m in ipairs({{title="A Very Long Title That Needs More Than One Line To Be Shown In Full",percent=89,time_left="About 12 h 30 min left",streak=365},
    {title="Emma",percent=0},{streak=1},{quote=long,title="Emma"}})do
   local painted
   local picture={getSize=function()return {w=W,h=H}end,paintTo=function(_,_,x,y)assert(x==0 and y==0);painted=true end}
   local overlay=R.sleepOverlay(picture,m)
   local card=overlay[2]:getSize();checkPaintable(overlay[2])
   local x,y;overlay[2].paintTo=function(_,_,cx,cy)x,y=cx,cy end
   overlay:paintTo({},0,0)
   assert(painted and x>=0 and x+card.w<=W and y>H*0.45 and y+card.h<H,("Sleep card at %s,%s %dx%d on %dx%d"):format(x,y,card.w,card.h,W,H))
   assert(overlay:getSize().w==W and overlay:getSize().h==H)
  end
 end
 W,H=1072,1448
 print("PASS: Sleep card stays at the foot of the cover on every screen")
end

-- Setting pickers use a Vayana card, keep the selected value in view and fit long font lists.
do
 local choices={"book"}
 for i=1,30 do choices[#choices+1]="A long custom font family name "..i end
 local selected
 local function m()return {title="Font family",choices=choices,current=choices[30],single_column=true,
  label=function(v)return v=="book" and "Keep book setting" or v end,on_select=function(v)selected=v end}end
 local function checkPicker(p)
  p.card:getSize();checkPaintable(p.card)
  local r=p.card_rect
  assert(r.x>=0 and r.y>=0 and r.x+r.w<=W and r.y+r.h<=H,"Setting picker escaped the screen")
 end
 for _,dims in ipairs({{1072,1448},{1448,1072},{600,800},{800,600}})do
  W,H=dims[1],dims[2]
  local p=R.settingPicker(m());checkPicker(p)
  assert(p.page>1 and p.taps["picker-option-30"],"Picker did not start on the selected font")
  p.taps["picker-option-30"]();assert(selected==choices[30])
  p=R.settingPicker(m());p.taps["picker-previous"]()
  local previous=shown[#shown];checkPicker(previous)
  assert(previous.page==p.page-1)
  previous.taps["picker-next"]();checkPicker(shown[#shown])
  local before=selected;shown[#shown].taps["picker-cancel"]();assert(selected==before,"Cancel selected a value")
  p=R.settingPicker(m());p.taps["picker-close"]();assert(closed[#closed]==p)
  p=R.settingPicker{title="Line spacing",choices={"book",80,90,100,110,120,130,140,150,175,200},
   current=120,label=tostring,on_select=function(v)selected=v end}
  checkPicker(p);p.taps["picker-option-6"]();assert(selected==120)
 end
 W,H=1072,1448
 print("PASS: Vayana setting cards fit portrait, landscape and small screens; selection, paging, Close and Cancel work")
end

-- The PIN keypad fills the screen, limits the length and clears after a refused PIN.
do
 for _,dims in ipairs({{1072,1448},{1236,1648},{1448,1072},{600,800},{800,600}})do
  W,H=dims[1],dims[2]
  local sent,answer,cancelled=nil,"Wrong PIN. Try again.",0
  local p=R.pinPage{title="Vayana is locked",detail="Enter your Vayana PIN.",cancel_text="Close Vayana",
   on_submit=function(d)sent=d;return answer end,on_cancel=function()cancelled=cancelled+1 end}
  checkFits(p,"PIN "..W.."x"..H)
  for _,d in ipairs({"1","2","3","4","5","6","7","8","9"})do p.taps["pin-"..d]()end
  p.taps["pin-delete"]();p.taps["pin-0"]();p.taps["pin-ok"]();assert(sent=="12345670","Digits sent: "..sent)
  checkFits(p,"PIN refused")
  p.taps["pin-ok"]();assert(sent=="","A refused PIN was kept")
  p.taps["pin-4"]();answer=true;p.taps["pin-ok"]();assert(sent=="4")
  assert(p.covers_fullscreen and not p.vayana_window)
  p:onSwipe(nil,{direction="south"});assert(cancelled==1 and closed[#closed]==p)
 end
 -- On the sleep screen's cover: a card over its lower part, that Cancel takes away and a tap brings back.
 for _,dims in ipairs({{1072,1448},{1236,1648},{758,1024},{600,800}})do
  W,H=dims[1],dims[2]
  local name=" on "..W.."x"..H
  local sent,answer,left=nil,"Too many wrong tries. Try again in 15 minutes.",0
  local picture={}
  local cover={bb=picture,w=W,h=H,card={title="Emma",percent=40}}
  local p=R.pinPage{title="Vayana is locked",detail="Enter your Vayana PIN.",cancel_text="Close book",cover=cover,
   on_submit=function(d)sent=d;return answer end,on_cancel=function()left=left+1 end}
  local blits,cards=0,0
  local bb={blitFrom=function(_,from,x,y,ox,oy,w,h)assert(from==picture and x+y+ox+oy==0 and w==W and h==H);blits=blits+1 end}
  local body=p[1][1]
  assert(p.on_cover and body:getSize().w==W and body:getSize().h==H)
  local card=body[1];checkPaintable(card)
  local area=body:cardArea()
  assert(area.x>0 and area.x+area.w<W and area.y>H*0.3 and area.y+area.h<H,("PIN card %d,%d %dx%d"):format(area.x,area.y,area.w,area.h)..name)
  assert(card[1].dimen and card[1][1]:getSize().w<=card[1].dimen.w and card[1][1]:getSize().h<=card[1].dimen.h,"PIN card overflows"..name)
  card.paintTo=function(_,_,x,y)assert(x==area.x and y==area.y);cards=cards+1 end
  body.alone[2].paintTo=function()end
  body:paintTo(bb,0,0);assert(blits==1 and cards==1)
  for d=1,9 do p.taps["pin-"..d]()end
  p.taps["pin-ok"]();assert(sent=="12345678")
  p:onTapCover();assert(body[1]==card,"A tap beside the keypad closed it")
  p.taps["pin-7"]();local before=#closed
  p.taps["pin-cancel"]()
  assert(not body[1] and #closed==before and left==0,"Cancel left the cover")
  body:paintTo(bb,0,0);assert(blits==2 and cards==1,"The keypad was painted after Cancel")
  p:onTapCover();assert(body[1]==card);p.taps["pin-ok"]();assert(sent=="","Digits typed before Cancel were kept")
  p:onSwipe(nil,{direction="south"});assert(not body[1]);p:onClose();assert(body[1]==card,"Back did not bring the keypad back")
  p.taps["pin-leave"]();assert(left==1 and closed[#closed]==p)
 end
 W,H=1448,1072
 local sideways=R.pinPage{title="Vayana is locked",cancel_text="Close book",cover={bb={},w=1072,h=1448},on_submit=function()return true end}
 assert(not sideways.on_cover and not sideways.taps["pin-leave"]);checkFits(sideways,"PIN sideways")
 W,H=1072,1448
 print("PASS: Vayana PIN keypad fits every screen, takes 8 digits, clears a refused PIN and closes with Back")
end

-- Book details: B.view's content in the redesigned page; it fits and routes every action.
do
 local book={syncId="d",title="The Daughters' War",author="Christopher Buehlman",series="Blacktongue",seriesNumber=0,
  format="EPUB",readingPercent=1,finishedReadingAt=1765000000000,startedReadingAt=1765238400000,totalReadingSeconds=38400,
  rating=5,goodreadsRating=4.22,goodreadsRatingsCount=17545,originalPublicationYear=2024,
  tagsCsv="Fantasy,Fiction,Horror",description="<p>A prequel set in the goblin wars.</p>",fileAsset={sha256="x"}}
 local v=BookPage.view(book,{downloaded=true,next={title="The Blacktongue Thief",seriesNumber=1},from="library"})
 assert(v.subtitle=="Library · On this Kindle" and v.series=="BLACKTONGUE · BOOK 0" and v.finished)
 assert(v.badges[1].text=="Finished" and v.badges[1].filled and v.badges[2].text=="EPUB" and v.badges[3].text=="10 h 40 min"
  and v.badges[4].text=="On this Kindle")
 assert(v.goodreads=="4.22" and v.goodreads_count=="17,545 ratings" and v.rating_text=="5.0 / 5")
 assert(v.date.label=="FINISHED" and v.next.label=="NEXT IN SERIES · #1" and v.primary=="Open book")
 assert(v.meta[1]=="Fantasy  ·  Fiction  ·  Horror" and v.meta[2]=="First published 2024")
 local cloud=BookPage.view({title="Blindsight",readingPercent=.4,lastReadAt=1765238400000},{downloaded=false,from="desk"})
 assert(cloud.subtitle=="Desk · In cloud" and cloud.badges[1].text=="40% read" and cloud.badges[#cloud.badges].dashed)
 assert(cloud.date.label=="LAST READ" and cloud.rating==nil and cloud.rating_text=="Not rated" and not cloud.goodreads)
 assert(cloud.primary:find("Download and resume",1,true) and not cloud.has_description)
 -- Time left at this reader's pace: a badge for an unfinished book, never for a finished one.
 local timed=BookPage.view({title="Blindsight",readingPercent=.4},{downloaded=true,time_left="About 2 h left"})
 local found=false;for _,b in ipairs(timed.badges)do if b.text=="About 2 h left" then found=true end end
 assert(found,"No time-left badge")
 local done=BookPage.view(book,{downloaded=true,time_left="About 2 h left"})
 for _,b in ipairs(done.badges)do assert(b.text~="About 2 h left","A finished book shows time left")end
 assert(BookPage.model({title="B",readingPercent=.4,format="EPUB"},{time_left="About 2 h left"}).status:find("About 2 h left",1,true))
 local hits={}
 local function hit(name)return function()hits[#hits+1]=name end end
 local function details(view,extra)
  for k,f in pairs({on_back=hit("back"),on_close=hit("close"),on_open=hit("open"),on_next=hit("next"),on_rate=hit("rate"),
    on_about=hit("about")})do view[k]=f end
  view.tabs={{id="desk",label="Desk",icon="desk",callback=hit("desk")},{id="library",label="Library",icon="library",current=true},
   {id="sync",label="Sync",icon="sync",callback=hit("sync")},{id="settings",label="Settings",icon="settings",callback=hit("settings")}}
  for k,f in pairs(extra or {})do view[k]=f end
  return view
 end
 -- Finished and on the Kindle: no queue button; remove download and change rating at the foot.
 local page,shown=R.bookDetails(details(v,{on_remove=hit("remove")}))
 checkFits(page,"Book details portrait")
 assert(shown.stats and shown.about==3 and shown.next and not shown.compact,"Book details dropped a section on the Paperwhite")
 assert(not page.taps["details-queue"] and not page.taps["details-download"] and not page.taps["tab-library"])
 for _,id in ipairs({"details-back","details-close","details-open","details-next","details-rate","details-remove","details-about",
   "tab-desk","tab-sync","tab-settings"})do page.taps[id]() end
 assert(table.concat(hits,",")=="back,close,open,next,rate,remove,about,desk,sync,settings",table.concat(hits,","))
 -- Unread, in the cloud, queued: queue button and Download to Kindle; no About tap without a description.
 hits={}
 local c=details(cloud,{on_queue=hit("queue"),on_download=hit("download")});c.queued=true
 page,shown=R.bookDetails(c);checkFits(page,"Book details cloud")
 assert(page.taps["details-queue"] and page.taps["details-download"] and not page.taps["details-remove"] and not page.taps["details-about"])
 assert(not page.taps["details-next"] and not shown.next)
 page.taps["details-queue"]();page.taps["details-download"]();assert(hits[1]=="queue" and hits[2]=="download")
 -- Download progress replaces the button's text in place; the button still stops the download.
 page:setDownloadText("Downloading 40% · Tap to stop")
 local function texts(w,out)
  out=out or {}
  if type(w)~="table" then return out end
  if w.text then out[#out+1]=w.text end
  for _,child in ipairs(w)do texts(child,out)end
  return out
 end
 local found=false
 for _,t in ipairs(texts(page.live_download.slot))do if t=="Downloading 40% · Tap to stop" then found=true end end
 assert(found,"The download button did not show its progress")
 checkPaintable(page)
 page.taps["details-download"]();assert(hits[3]=="download")
 c.download_text="Downloading 70% · Tap to stop";page=R.bookDetails(c)
 local again=false
 for _,t in ipairs(texts(page.live_download.slot))do if t:find("70%%")then again=true end end
 assert(again,"A reopened page lost the download progress")
 -- Landscape keeps the actions and drops the optional parts.
 W,H=1448,1072
 page,shown=R.bookDetails(details(BookPage.view(book,{downloaded=true,next={title="The Blacktongue Thief",seriesNumber=1}}),
  {on_remove=hit("remove")}))
 checkFits(page,"Book details landscape")
 assert(page.taps["details-open"] and page.taps["details-back"] and page.taps["details-rate"],"Landscape lost an action")
 W,H=1072,1448
 print("PASS: Book details page fits portrait and landscape, shows the design's badges and stats, and routes every action")
end

-- In-book menu: a card centred over the book; taps inside go to its buttons, outside close it.
do
 local hits={}
 local function hit(name)return function()hits[#hits+1]=name end end
 local m={title="Vayana",subtitle="The Blacktongue Thief",note="2 unsent",
  stats={{label="CURRENT PAGE",value="666"},{label="SYNCED PAGE",value="Not synced yet"},{label="LAST SYNC",value="18:01"}},
  primary={id="menu-sync-now",text="Sync now",icon="sync",callback=hit("sync")},
  grid={{id="menu-resume",text="Resume cloud position",icon="download",callback=hit("resume")},
   {id="menu-status",text="Sync status",icon="clock",callback=hit("status")},
   {id="menu-library",text="Library",icon="library",callback=hit("library")}},
  device={{id="menu-shot",text="Screenshot",icon="screenshot",callback=hit("shot")},
   {id="menu-light",text="Light off",icon="light",callback=hit("light")},{id="menu-exit",text="Exit KOReader",icon="exit",callback=hit("exit")}},
  on_close=hit("x"),close_callback=hit("outside")}
 local menu=R.inBookMenu(m)
 checkPaintable(menu)
 local r=menu.card_rect
 assert(r.w<=W and r.h<H*0.7 and r.x>0 and r.y>0,"In-book menu card does not sit inside the screen")
 for _,id in ipairs({"menu-sync-now","menu-resume","menu-status","menu-library","menu-shot","menu-light","menu-exit","menu-close"})do
  menu.taps[id]()
 end
 assert(table.concat(hits,",")=="sync,resume,status,library,shot,light,exit,x",table.concat(hits,","))
 hits={}
 assert(menu:onTapOutside(nil,{pos={x=r.x+10,y=r.y+10}})==true and #hits==0,"A tap inside the card closed it")
 menu:onTapOutside(nil,{pos={x=2,y=2}});assert(hits[1]=="outside")
 W,H=1448,1072
 menu=R.inBookMenu(m);assert(menu.card_rect.h<H and menu.card_rect.y>=0,"In-book menu overflows in landscape")
 -- Every button of a Vayana book: every grid button, Reading settings included.
 for _,text in ipairs({"Contents","Bookmarks","Go to page","Search","Reading settings","Desk","Settings"})do
  m.grid[#m.grid+1]={id="menu-"..text,text=text,icon="list",callback=hit(text)} end
 menu=R.inBookMenu(m);assert(menu.card_rect.h<H and menu.card_rect.y>=0 and menu.taps["menu-Reading settings"],"Full in-book menu overflows in landscape: "..menu.card_rect.h)
 W,H=1072,1448
 print("PASS: in-book menu card fits portrait and landscape, routes every button, and closes on a tap outside")
end

-- Word card: clear of the word on the page, one dictionary at a time, long meanings scroll.
do
 stub("ui/widget/scrolltextwidget",{new=function(_,o)o.text_widget={};o.getSize=function(s)return {w=s.width,h=s.height}end;return o end})
 local hits
 local function hit(n)return function()hits[#hits+1]=n end end
 local function m(text,boxes)return {pages={{word="solemn",kind="adjective",dict="GNU Collaborative International Dictionary of English",text=text},
  {word="solemn",dict="Second",text="Grave."}},boxes=boxes,on_highlight=hit("highlight"),on_wikipedia=hit("wikipedia"),on_full=hit("full"),close_callback=hit("close")}end
 for _,dims in ipairs({{1072,1448},{1448,1072},{600,800},{800,600}})do
  W,H=dims[1],dims[2]
  for _,text in ipairs({"Serious.",("A long meaning. "):rep(300)})do
   for _,y in ipairs({math.floor(H*0.1),math.floor(H*0.85)})do
    hits={}
    local card=R.wordCard(m(text,{{x=100,y=y,w=80,h=30}}))
    checkPaintable(card);card.card:getSize()
    local r=card.card_rect
    assert(r.x>=0 and r.y>=0 and r.x+r.w<=W and r.y+r.h<=H,"Word card leaves the screen at "..W.."x"..H..": "..r.y.."+"..r.h)
    assert(r.y>=y+30 or r.y+r.h<=y,"Word card covers the word at "..W.."x"..H)
    assert((card.scroll~=nil)==(#text>100),"Only long meanings scroll")
    assert(not card.scroll or card.scroll.dialog==card)
    assert(not card.taps["word-previous"]);card.taps["word-next"]()
    local second=shown[#shown];assert(second.index==2 and closed[#closed]==card and #hits==0,"Turning to the next dictionary ended the lookup")
    second.taps["word-wikipedia"]();assert(closed[#closed]==card,"Wikipedia closed the card")
    second.taps["word-full"]();assert(closed[#closed]==second and table.concat(hits,",")=="wikipedia,full")
    second:onCloseWidget();assert(#hits==2,"Leaving the card for another window ran the reader's clean-up")
    hits={};R.wordCard(m(text)).taps["word-highlight"]();R.wordCard(m(text)).taps["word-close"]()
    assert(table.concat(hits,",")=="highlight,close",table.concat(hits,","))
   end
  end
 end
 W,H=1072,1448
 print("PASS: word card stays on screen and clear of the word, pages dictionaries, scrolls long meanings and routes every button")
end

-- Battery page: level, estimate, three rates, the 7-day chart and notes; fits portrait and landscape.
do
 local hits={}
 local function hit(n)return function()hits[#hits+1]=n end end
 local function batteryModel()
  return {subtitle="Paperwhite · On battery",level=62,estimate="About 18 h of reading left, about 9 days at your usual pace",
   stats={{label="READING",value="3.4%",foot="an hour, reading"},{label="ASLEEP",value="1.1%",foot="a day, asleep"},
    {label="SINCE CHARGE",value="3 days",foot="38% used · 6 h reading"}},
   days={{label="Sun",used=8},{label="Mon",used=12},{label="Tue"},{label="Wed",used=4},{label="Thu",used=9},{label="Fri",used=15},
    {label="Sat",used=6,today=true}},
   light="Reading with the light on uses 4.1% an hour, with it off 2.6% an hour.",note="Kept on this Kindle for 14 days.",
   on_close=hit("close"),on_clear=hit("clear"),
   tabs={{id="desk",label="Desk",icon="desk",callback=hit("desk")},{id="library",label="Library",icon="library",callback=hit("library")},
    {id="sync",label="Sync",icon="sync",callback=hit("sync")},{id="settings",label="Settings",icon="settings",current=true}}}
 end
 local page=R.battery(batteryModel());checkFits(page,"Battery portrait")
 for _,id in ipairs({"battery-close","battery-clear","tab-desk","tab-library","tab-sync"})do page.taps[id]()end
 assert(table.concat(hits,",")=="close,clear,desk,library,sync" and not page.taps["tab-settings"])
 local m=batteryModel();m.level=nil;m.light=nil;m.days={};page=R.battery(m);checkFits(page,"Battery with no data")
 W,H=1448,1072;page=R.battery(batteryModel());checkFits(page,"Battery landscape");W,H=1072,1448
 print("PASS: Battery page fits portrait and landscape, with or without data, and routes its taps")
end

-- About · Status: the real Vayana mark on a black tile, status with details on demand, a QR code.
do
 local qr_made={}
 stub("ui/widget/qrwidget",(function()local Q=class(Image);local new=Q.new
  Q.new=function(c,o)qr_made[#qr_made+1]=o.text;return new(c,o)end;return Q end)())
 local hits={}
 local function hit(name)return function()hits[#hits+1]=name end end
 local function aboutModel(details)
  return {version="0.95-preview",tagline="for Kindle · From the Labs of RJ",
   description="Your Vayana library on Kindle, with reading position and time kept in step with the Android app.",
   status={ok=true,title="All good",line="Connected · syncing every 1 min"},details=details,on_details=hit("details"),
   rows={{"KOReader","2026.07.2-362"},{"EPUB position sync","Supported"},{"Companion check","Passed"},{"Connection","Connected"},
    {"Device name","SabreKindle"},{"Automatic sync","On, every 1 min"},{"Background downloads","On"}},
   qr_url="https://ranjithj.in/vayana/",qr_text="ranjithj.in/vayana",
   links={{id="about-source",label="Source code",callback=hit("source")},{id="about-guide",label="Kindle guide",callback=hit("guide")},
    {id="about-support",label="Support",callback=hit("support")}},
   license="GNU GPL v3 or later · Vibe coded · Made in India",on_close=hit("close"),
   tabs={{id="desk",label="Desk",icon="desk",callback=hit("desk")},{id="library",label="Library",icon="library",callback=hit("library")},
    {id="sync",label="Sync",icon="sync",callback=hit("sync")},{id="settings",label="Settings",icon="settings",current=true,callback=hit("settings")}}}
 end
 local page=R.about(aboutModel(false));checkFits(page,"About portrait")
 assert(qr_made[#qr_made]=="https://ranjithj.in/vayana/","About has no QR code for the website")
 -- The app mark sits on a black 112px tile (icons load only on the Kindle, from the plugin folder).
 local found=false
 local function walk(w)if type(w)~="table" or found then return end
  if w.background==0 and w.width==112 and w.height==112 then found=true return end
  for _,c in ipairs(w)do walk(c)end end
 walk(page);assert(found,"About has no black tile for the Vayana mark")
 for _,id in ipairs({"about-close","about-details","about-source","about-guide","about-support","tab-desk","tab-library","tab-sync"})do
  assert(page.taps[id],"About lost "..id);page.taps[id]()end
 assert(table.concat(hits,",")=="close,details,source,guide,support,desk,library,sync",table.concat(hits,","))
 assert(not page.taps["tab-settings"])
 page=R.about(aboutModel(true));checkFits(page,"About with details")
 assert(page.taps["about-details"])
 W,H=1448,1072
 page=R.about(aboutModel(false));checkFits(page,"About landscape")
 page=R.about(aboutModel(true));checkFits(page,"About landscape with details")
 assert(page.taps["about-close"] and page.taps["about-details"] and page.taps["tab-desk"])
 W,H=1072,1448
 print("PASS: About page shows the Vayana mark, status and details, a QR code and links, and fits both ways")
end

-- The card on the sleep screen, with and without today's reading.
do
 local function texts(w,out)
  if type(w)~="table" then return out end
  if type(w.text)=="string" and w.text~="" then out[#out+1]=w.text end
  for _,child in ipairs(w)do texts(child,out)end
  return out
 end
 local picture={getSize=function()return {w=W,h=H}end}
 local long=string.rep("A long title of a book ",12)
 local heights={}
 for _,size in ipairs({{1072,1448},{758,1024}})do
  W,H=size[1],size[2]
  for i,m in ipairs({{title=long,percent=42,time_left="About 12 h 30 min left",streak=128},
    {title=long,percent=42,time_left="About 12 h 30 min left",today="Goal reached · 20 min today",streak=128}})do
   local page=R.sleepOverlay(picture,m);checkPaintable(page)
   local card=page[2]:getSize();heights[i]=card.h
   assert(card.w<=W and card.h+48<=H/2,"The sleep card covers the picture")
   local all=table.concat(texts(page[2],{})," | ")
   assert(all:find("128-day streak",1,true) and all:find("42%",1,true) and (not m.today or all:find(m.today,1,true)),all)
   local function rows(w)if type(w)~="table" then return end;assert(w==page[2] or w:getSize().w<=card.w,"A line leaves the card");for _,child in ipairs(w)do rows(child)end end
   rows(page[2])
  end
  assert(heights[2]>heights[1])
 end
 W,H=1072,1448
 print("PASS: sleep screen card has today's reading on a line of its own and stays inside the picture")
end

for name,value in pairs(saved)do package.loaded[name]=value end

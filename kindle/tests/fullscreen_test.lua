-- Full-screen container with recording stand-ins for KOReader widgets.
local closed,dirty={},0
local freed_bars,freed_tables=0,0
local function widget(kind)
 return {new=function(_,args)args=args or {};args.kind=kind;return args end}
end
package.loaded["ffi/blitbuffer"]={COLOR_WHITE="white"}
package.loaded["ui/widget/buttontable"]={new=function(_,args)args.kind="table"
 args.getSize=function()return {h=#args.buttons*40}end;args.button_by_id={}
 args.free=function()freed_tables=freed_tables+1 end;return args end}
package.loaded["device"]={screen={getWidth=function()return 1072 end,getHeight=function()return 1448 end,
 scaleBySize=function(_,n)return n end},hasKeys=function()return false end,isTouchDevice=function()return true end,input={group={}}}
package.loaded["ui/widget/focusmanager"]={extend=function(_,class)
 class.new=function(cls,args)args=args or {};setmetatable(args,{__index=cls});args.key_events={};args.ges_events={}
  if args.init then args:init()end;return args end
 return class end}
package.loaded["ui/widget/container/framecontainer"]=widget("frame")
package.loaded["ui/geometry"]={new=function(_,args)return args end}
package.loaded["ui/gesturerange"]={new=function(_,args)return args end}
package.loaded["ui/widget/titlebar"]={new=function(_,args)args.kind="titlebar";args.getHeight=function()return 100 end
 args.free=function()freed_bars=freed_bars+1 end;return args end}
package.loaded["ui/uimanager"]={close=function(_,w)closed[#closed+1]=w end,setDirty=function()dirty=dirty+1 end}
package.loaded["ui/widget/verticalgroup"]=widget("vgroup")
package.loaded["ui/widget/verticalspan"]=widget("vspan")
local F=LoadFullScreen()
assert(F.contentWidth()==1072-16 and F.availableHeight("Vayana","0 books")==1448-100-16)
assert(F.measure({{},{},{}})==120)
assert(freed_bars==1 and freed_tables==1,"temporary measurement widgets were not freed")
local events={}
local page=F:new{title="Vayana",subtitle="3 books",buttons={{{text="A"}}},
 close_callback=function()events.closed=true end,next_page=function()events.next=true end,previous_page=function()events.previous=true end}
assert(page.covers_fullscreen and page.dimen.w==1072 and page.dimen.h==1448 and page.ges_events.Swipe)
local frame=page[1]
assert(frame.kind=="frame" and frame.width==1072 and frame.height==1448 and frame.bordersize==0)
local group=frame[1]
assert(group[1].kind=="titlebar" and group[1].title=="Vayana" and group[1].subtitle=="3 books" and group[1].with_bottom_line)
assert(group[3]==page.buttontable and page.buttontable.width==1072-16 and page.buttontable.show_parent==page)
assert(page:onSwipe(nil,{direction="west"}) and events.next)
assert(page:onSwipe(nil,{direction="east"}) and events.previous)
assert(page:onSwipe(nil,{direction="north"})==false)
assert(page:onSwipe(nil,{direction="south"}) and events.closed and closed[1]==page)
events.closed=nil;group[1].close_callback();assert(events.closed and closed[2]==page,"Title bar close did not close the page")
page:onShow();page:onCloseWidget();assert(dirty==2)
print("PASS: full-screen container layout, swipes, title-bar close and refresh")
local anchored=F:new{title="Desk",buttons={{{text="Content"}},{{text="Library"},{text="Connection"}}},bottom_navigation=true}
local content=anchored[1][1]
assert(#anchored.buttontable.buttons==1 and anchored.footer_table.buttons[1][1].text=="Library")
assert(content[5]==anchored.footer_table)
assert(100+8+40+content[4].width+40==1448-8,"Navigation was not anchored above the bottom margin")
print("PASS: Desk navigation is pinned to the screen bottom independently of content height")

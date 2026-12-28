local R=ReadingStyle
local saved={font_size=24,line_spacing=120,side_margin=15,vertical_margin=10,font_face="Custom Serif"}
local reads=0
local settings={readSetting=function()reads=reads+1;return saved end}
assert(R.get(settings,"font_size")==24 and R.get(settings,"unknown")=="book")
saved.font_size=999;assert(R.get(settings,"font_size")=="book");saved.font_size=24
local names,custom=R.fonts({
 ["./fonts/vayana/serif.ttf"]={{name="Custom Serif"},{name="Custom Bold"}},
 ["./fonts/other.ttf"]={{name="Other"},{name="Custom Serif"}},
})
assert(#names==3 and names[1]=="Custom Bold" and names[3]=="Other" and custom["Custom Serif"])
local events={}
local c={settings=settings,currentBinding=function()return {format="EPUB"}end,
 ui={document={info={has_pages=false}},font={
 onSetFont=function(_,v)events.font=v end,onSetFontSize=function(_,v)events.size=v end,
 onSetLineSpace=function(_,v)events.spacing=v end},typeset={configurable={},
 onSetPageHorizMargins=function(_,v)events.side=v end,
 onSetPageTopAndBottomMargin=function(_,v)events.vertical=v end}}}
reads=0
assert(R.apply(c) and events.font=="Custom Serif" and events.size==24 and events.spacing==120)
assert(reads==1,"Applying reading preferences repeatedly read settings")
assert(events.side[1]==15 and events.side[2]==15 and events.vertical[1]==10)
assert(c.ui.typeset.configurable.h_page_margins[1]==15 and c.ui.typeset.configurable.t_page_margin==10)
c.ui.font.font_face="Custom Serif";c.ui.font.configurable={font_size=24,line_spacing=120}
events={};R.apply(c);assert(next(events)==nil,"Unchanged reading preferences caused another reflow")
events={};saved.font_size=30;R.apply(c,"font_size")
assert(events.size==30 and not events.font and not events.side,"Changing one setting reapplied unrelated options")
events={};saved.font_size=nil;R.apply(c,"font_size");assert(next(events)==nil,"Book setting overrode the book")
c.ui.document.info.has_pages=true;assert(not R.apply(c) and next(events)==nil,"PDF layout was changed")
c.ui.document.info.has_pages=false;c.currentBinding=function()return nil end
assert(not R.apply(c),"A non-Vayana book was changed")
print("PASS: reading preferences validate values, discover custom fonts, apply reflow layout and skip PDFs and other books")

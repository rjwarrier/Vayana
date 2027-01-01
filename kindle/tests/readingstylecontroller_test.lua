local plugin=LoadMain()
local ui=require("ui/uimanager")
local old_show,old_close=ui.show,ui.close
local old_fonts=package.loaded.fontlist
local shown,closed
ui.show=function(_,p)shown=p end;ui.close=function(_,p)closed=p end
local data,refreshes={},0
local c=setmetatable({settings={readSetting=function(_,k,d)return data[k] or d end,
 saveSetting=function(_,k,v)data[k]=v end,flush=function()end},
 vayana_page="settings",live_panel={refreshValues=function()refreshes=refreshes+1 end}}, {__index=plugin})
local rows=c:settingsRows("reading")
assert(#rows==9 and rows[1].label=="Font family" and rows[2].value()=="Book setting")
local function press(text)
 for _,row in ipairs(shown.buttons)do for _,button in ipairs(row)do
  if button.text==text then button.callback();return end
 end end
 error("Missing picker option: "..text)
end
rows[2].action();assert(not data.vayana_reading_style,"Opening picker saved a value")
press("24")
assert(rows[2].value()=="24" and data.vayana_reading_style.font_size==24 and refreshes>0)
rows[2].action();press("Next");press("48")
assert(rows[2].value()=="48","Next page did not select the requested size")
rows[2].action();press("Previous");press("Keep book setting")
assert(rows[2].value()=="Book setting" and data.vayana_reading_style.font_size==nil)
local fontinfo={["./fonts/vayana/custom.ttf"]={{name="My Font"}}}
for i=1,14 do fontinfo["./fonts/font"..i..".ttf"]={{name="Font "..i}} end
package.loaded.fontlist={fontinfo=fontinfo,getFontList=function()return {}end}
rows[1].action()
assert(shown.buttons[2][1].text=="My Font · custom","Custom font not shown first")
press("My Font · custom")
assert(data.vayana_reading_style.font_face=="My Font" and rows[1].value()=="My Font")
rows[1].action();press("Cancel")
assert(data.vayana_reading_style.font_face=="My Font","Cancel changed font")
assert(not c:setReadingStyle("font_size",999),"Invalid font size saved")
assert(not c:setReadingStyle("unknown","book"),"Unknown reading option accepted")
-- Selecting the saved value reapplies it after KOReader's own controls changed the book.
data.vayana_reading_style.font_size=24
local flushes,applied=0,0
local old_flush=c.settings.flush
c.settings.flush=function()flushes=flushes+1 end
c.currentBinding=function()return {format="EPUB"}end
c.ui={document={info={has_pages=false}},font={configurable={font_size=30},
 onSetFontSize=function(self,v)self.configurable.font_size=v;applied=applied+1 end}}
assert(c:setReadingStyle("font_size",24) and c.ui.font.configurable.font_size==24 and applied==1 and flushes==0,
 "Selecting the saved size failed to reapply it, or rewrote unchanged settings")
c:setReadingStyle("font_size",24);assert(applied==1,"Reselecting an unchanged size caused another reflow")
c.ui=nil;c.settings.flush=old_flush
local picker_model
c.redesign_class={settingPicker=function(model)picker_model=model;return {styled=true}end}
rows[1].action()
assert(shown.styled and picker_model.current=="My Font" and picker_model.single_column,
 "Reading font picker did not use Vayana's card")
local before_refresh=refreshes
picker_model.on_select("Font 1")
assert(data.vayana_reading_style.font_face=="Font 1" and refreshes==before_refresh+1,
 "Styled selection did not save and refresh exactly once")
package.loaded.fontlist=old_fonts;ui.show,ui.close=old_show,old_close
print("PASS: reading settings pickers save, refresh, page and cancel; custom font family is saved by face name")

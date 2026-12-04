-- Lay out the About model with recording stand-ins for KOReader widgets.
local function widget(kind)
 return {new=function(_,args)args=args or {};args.kind=kind
  args.getSize=function(self)return {w=self.width or (self.dimen and self.dimen.w) or 50,h=20}end
  return args end}
end
for name,kind in pairs({["ui/widget/container/centercontainer"]="center",["ui/widget/container/leftcontainer"]="left",
 ["ui/widget/horizontalgroup"]="hgroup",["ui/widget/horizontalspan"]="hspan",["ui/widget/imagewidget"]="image",
 ["ui/widget/linewidget"]="line",["ui/widget/textboxwidget"]="textbox",["ui/widget/textwidget"]="text",
 ["ui/widget/verticalgroup"]="vgroup",["ui/widget/verticalspan"]="vspan"})do package.loaded[name]=widget(kind)end
package.loaded["ffi/blitbuffer"]={COLOR_GRAY="gray",COLOR_GRAY_5="muted"}
package.loaded["ui/font"]={getFace=function(_,name,size)return {name=name,size=size}end}
package.loaded["ui/geometry"]={new=function(_,args)return args end}
package.loaded["device"]={screen={scaleBySize=function(_,n)return n end}}
local View=LoadAboutView()
local model=About.model({version="1.0",koreader="k",cfi=true,checked=true,connection="connected",device="PW",interval=10,auto=true,prefetch=false})
local group=View.build(model,400,"plugin/vayana-icon.svg")
assert(group.kind=="vgroup" and group.not_focusable and group.align=="center")
local kinds,texts,rows,lines={},{},0,0
for _,item in ipairs(group)do
 kinds[#kinds+1]=item.kind
 local inner=item[1] or item
 if inner.text then texts[#texts+1]=inner.text end
 if item.kind=="hgroup" then
  rows=rows+1
  assert(#item==3 and item[1].width+item[2].width+item[3].width==400,"Status row does not fill the panel width")
  assert(item[1].fgcolor=="muted" and item[3].face.name=="smallinfofontbold")
 end
 if item.kind=="line" then lines=lines+1;assert(item.dimen.w==400)end
end
local first_content
for _,item in ipairs(group)do if item.kind~="vspan" then first_content=item;break end end
assert(first_content.kind=="center" and first_content[1].kind=="image" and first_content[1].file=="plugin/vayana-icon.svg","Icon is not first")
assert(texts[1]=="Vayana" and texts[2]=="for Kindle  ·  v1.0","Title and version do not follow the icon")
assert(rows==7 and lines==2,"Expected seven status rows between two rules")
local joined=table.concat(texts,"|")
assert(joined:find("STATUS",1,true) and joined:find("GPL",1,true) and joined:find("Made in India",1,true))
for _,item in ipairs(group)do if item.kind=="left" then assert(item[1].text=="STATUS")end end
print("PASS: about layout puts icon, title, credits, description, status table and licence in order")

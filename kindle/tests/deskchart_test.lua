local originals={}
local function stub(name,value)originals[name]=package.loaded[name];package.loaded[name]=value end
local function class()
 local C={};C.__index=C
 function C:new(o)o=setmetatable(o or {},self);if o.init then o:init()end;return o end
 function C:extend(o)o=o or {};o.__index=o;return setmetatable(o,{__index=self})end
 function C:getSize()return self.dimen end
 function C:free()self.freed=true end
 return C
end
local W=class()
local function group(vertical)
 local G=W:extend{}
 function G:getSize()
  local size={w=0,h=0}
  for _,child in ipairs(self)do local s=child:getSize()
   if vertical then size.w=math.max(size.w,s.w);size.h=size.h+s.h
   else size.w=size.w+s.w;size.h=math.max(size.h,s.h)end
  end
  return size
 end
 function G:paintTo(bb,x,y)
  for _,child in ipairs(self)do child:paintTo(bb,x,y);local s=child:getSize()
   if vertical then y=y+s.h else x=x+s.w end
  end
 end
 return G
end
local Text=W:extend{}
function Text:init()self.dimen={w=#self.text*6,h=20}end
function Text:paintTo(bb,x,y)bb.labels[#bb.labels+1]=self.text end
local Center=W:extend{}
function Center:paintTo(bb,x,y)self[1]:paintTo(bb,x,y)end
stub("ui/widget/widget",W)
stub("ui/geometry",{new=function(_,o)return o end})
stub("ffi/blitbuffer",{COLOR_BLACK=0})
stub("ui/widget/textwidget",Text)
stub("ui/widget/verticalgroup",group(true))
stub("ui/widget/horizontalgroup",group(false))
stub("ui/widget/container/centercontainer",Center)
local chart=LoadDeskChart()
local old=W:new{}
local button={label_container={dimen={w=900,h=300}},label_widget=old}
local days={}
for i=1,7 do days[i]={label="D"..i,seconds=i==3 and nil or (i-1)*600}end
days[3].seconds=nil
assert(chart.apply(button,days) and old.freed)
local graph=button.label_widget
assert(graph:getSize().w<=900 and graph:getSize().h<=300,"Chart exceeded the button")
local bb={labels={},rectangles={}}
function bb:paintRect(x,y,w,h,color)
 assert(x>=0 and y>=0 and x+w<=900 and y+h<=300 and w>0 and h>0,"Bar paint exceeded the chart")
 self.rectangles[#self.rectangles+1]={x=x,y=y,w=w,h=h}
end
graph:paintTo(bb,0,0)
assert(#graph[2]==7 and #bb.labels==15,"Day or value labels were lost")
assert(bb.labels[2]=="0" and bb.labels[6]=="—" and bb.labels[14]=="60")
assert(graph[2][1][1][2].fill==0 and graph[2][3][1][2].fill==0)
assert(graph[2][7][1][2].fill>graph[2][2][1][2].fill,"Bar heights do not follow reading time")
for name,value in pairs(originals)do package.loaded[name]=value end
print("PASS: seven Desk bars retain labels, distinguish missing days and paint inside their bounds")

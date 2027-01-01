-- Seven static bars with numeric labels. Unknown days have a dash, not a zero.
local Widget=require("ui/widget/widget")
local Geom=require("ui/geometry")
local Blitbuffer=require("ffi/blitbuffer")
local TextWidget=require("ui/widget/textwidget")
local VerticalGroup=require("ui/widget/verticalgroup")
local HorizontalGroup=require("ui/widget/horizontalgroup")
local CenterContainer=require("ui/widget/container/centercontainer")
local Font=require("ui/font")
local Screen=require("device").screen
local C={}
local Bar=Widget:extend{}
function Bar:init() self.dimen=Geom:new{w=self.width,h=self.height}end
function Bar:paintTo(bb,x,y)
    local line=math.max(1,Screen:scaleBySize(1))
    bb:paintRect(x,y+self.height-line,self.width,line,Blitbuffer.COLOR_BLACK)
    if self.fill>0 then
        local margin=math.floor(self.width*.25)
        bb:paintRect(x+margin,y+self.height-line-self.fill,self.width-2*margin,self.fill,Blitbuffer.COLOR_BLACK)
    end
end
function C.apply(button,days,all_devices)
    local group
    local ok=pcall(function()
        local width=button.label_container.dimen.w
        local column=math.floor(width/7)
        local height=Screen:scaleBySize(78)
        local maximum=1
        for _,day in ipairs(days)do maximum=math.max(maximum,math.floor((day.seconds or 0)/60))end
        local bars=HorizontalGroup:new{align="center"}
        for _,day in ipairs(days)do
            local value=day.seconds~=nil and math.floor(math.max(0,day.seconds)/60) or nil
            bars[#bars+1]=CenterContainer:new{dimen={w=column,h=Screen:scaleBySize(112)},
                VerticalGroup:new{align="center",
                    TextWidget:new{text=value and tostring(value) or "—",face=Font:getFace("cfont",14)},
                    Bar:new{width=column-Screen:scaleBySize(6),height=height,
                        fill=value and math.floor(value/maximum*(height-Screen:scaleBySize(2))) or 0},
                    TextWidget:new{text=day.label,face=Font:getFace("cfont",13)}}}
        end
        group=VerticalGroup:new{align="center",
            TextWidget:new{text="LAST 7 DAYS · MINUTES ON "..(all_devices and "ALL DEVICES" or "THIS KINDLE"),face=Font:getFace("cfont",14)},bars}
        group:getSize()
        button.label_widget:free(true)
        button.label_widget=group
        button.label_container[1]=group
    end)
    if not ok and group then group:free()end
    return ok
end
return C

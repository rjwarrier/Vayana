-- Insert a thumbnail into an existing KOReader button, preserving its tap/focus behavior.
local ImageWidget=require("ui/widget/imagewidget")
local TextBoxWidget=require("ui/widget/textboxwidget")
local HorizontalGroup=require("ui/widget/horizontalgroup")
local CenterContainer=require("ui/widget/container/centercontainer")
local HorizontalSpan=require("ui/widget/horizontalspan")
local Font=require("ui/font")
local Screen=require("device").screen
local C={}
-- ButtonTable normally uses single-line labels. Desk cards need explicit line breaks
-- even when a cover has not been downloaded yet.
function C.applyText(button,text,size,bold)
    if not button then return false end
    local label
    local ok=pcall(function()
        local dimen=button.label_container.dimen
        label=TextBoxWidget:new{text=text,width=dimen.w,height=dimen.h,height_adjust=false,
            height_overflow_show_ellipsis=true,alignment="center",face=Font:getFace("cfont",size),bold=bold or false}
        label:getSize()
        button.label_widget:free(true)
        button.label_widget=label;button.label_container[1]=label
    end)
    if not ok and label then label:free()end
    return ok
end
function C.apply(button,path,text,layout)
    if not button or not path then return false end
    local image
    local ok=pcall(function()
        local height=Screen:scaleBySize(layout=="desk" and 140 or layout=="list" and 54 or 102)
        local width=Screen:scaleBySize(layout=="desk" and 93 or layout=="list" and 36 or 68)
        local gap=Screen:scaleBySize(8)
        local available=button.label_container.dimen.w
        if available<width+gap+Screen:scaleBySize(48) then return end
        image=ImageWidget:new{file=path,width=width,height=height,scale_factor=0,file_do_cache=true}
        image:getSize() -- Decode now so a malformed cache can fall back to text.
        local label=TextBoxWidget:new{text=text,width=available-width-gap,height=height,height_adjust=false,
            height_overflow_show_ellipsis=true,face=Font:getFace("cfont",layout=="desk" and 19 or layout=="list" and 15 or 17),bold=false}
        local group=HorizontalGroup:new{align="center",
            CenterContainer:new{dimen={w=width,h=height},image},HorizontalSpan:new{width=gap},label}
        button.label_widget:free(true)
        button.label_widget=label
        button.label_container[1]=group
    end)
    if not ok and image then image:free()end
    return ok
end
return C

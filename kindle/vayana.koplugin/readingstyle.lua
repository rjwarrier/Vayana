-- Vayana's reading preferences. KOReader still lays out the book and stores its own per-book settings.
local R = {}
local FONT_METHODS={{"font_face","onSetFont"},{"font_size","onSetFontSize"},{"line_spacing","onSetLineSpace"}}
local function range(first,last,step)
    local values={}
    for value=first,last,step do values[#values+1]=value end
    return values
end
local function margins()
    local values=range(0,30,1)
    for value=35,100,5 do values[#values+1]=value end
    return values
end
R.options = {
    font_size = {12,14,16,18,20,22,24,26,28,30,32,36,40,48,56,64},
    line_spacing = range(50,200,5),
    side_margin = margins(),
    vertical_margin = margins(),
}

function R.valid(key, value)
    if key~="font_face" and not R.options[key] then return false end
    if value == "book" then return true end
    if key == "font_face" then return type(value)=="string" and #value>0 and #value<=256 end
    for _, allowed in ipairs(R.options[key] or {}) do if value==allowed then return true end end
    return false
end

local function valueOf(saved,key)
    local value=type(saved)=="table" and saved[key] or nil
    return R.valid(key,value) and value or "book"
end

function R.get(settings, key)
    return valueOf(settings:readSetting("vayana_reading_style",{}),key)
end

-- Use KOReader's discovered font names, not filenames. Collections may contain multiple faces.
function R.fonts(info)
    local names,custom={},{}
    for path,faces in pairs(info or {}) do
        local own=path:gsub("\\","/"):find("/fonts/vayana/",1,true)~=nil
        for _,face in ipairs(faces) do
            if type(face.name)=="string" and face.name~="" then
                names[face.name]=true
                if own then custom[face.name]=true end
            end
        end
    end
    local list={}
    for name in pairs(names)do list[#list+1]=name end
    table.sort(list,function(a,b)
        if custom[a]~=custom[b] then return custom[a]==true end
        return a:lower()<b:lower()
    end)
    return list,custom
end

-- Only reflowable Vayana books. Fixed-page books retain their PDF/image layout controls.
function R.apply(controller, only)
    local ui=controller.ui
    local doc=ui and ui.document
    local binding=doc and controller:currentBinding()
    if not binding or (doc.info and doc.info.has_pages) or binding.format=="PDF" then return false end
    local saved=controller.settings:readSetting("vayana_reading_style",{})
    local function wanted(key) return not only or key==only end
    local font=ui.font
    for _,entry in ipairs(FONT_METHODS)do
        local key,method=entry[1],entry[2]
        local value=wanted(key) and valueOf(saved,key) or "book"
        local current=font and (key=="font_face" and font.font_face or (font.configurable and font.configurable[key]))
        if wanted(key) and value~="book" and value~=current and font and font[method] then font[method](font,value) end
    end
    local typeset=ui.typeset
    if typeset and typeset.configurable then
        local side=valueOf(saved,"side_margin")
        local margins=typeset.configurable.h_page_margins or {}
        if wanted("side_margin") and side~="book" and typeset.onSetPageHorizMargins
            and (margins[1]~=side or margins[2]~=side) then
            typeset.configurable.h_page_margins={side,side}
            typeset:onSetPageHorizMargins({side,side})
        end
        local vertical=valueOf(saved,"vertical_margin")
        if wanted("vertical_margin") and vertical~="book" and typeset.onSetPageTopAndBottomMargin
            and (typeset.configurable.t_page_margin~=vertical or typeset.configurable.b_page_margin~=vertical) then
            typeset.configurable.t_page_margin=vertical
            typeset.configurable.b_page_margin=vertical
            typeset:onSetPageTopAndBottomMargin({vertical,vertical})
        end
    end
    return true
end

return R

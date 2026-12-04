-- Lays out the About model as one block for ButtonDialog:addWidget(): icon and title centred,
-- muted credits, a short description, a two-column status table and a small licence footer.
local Blitbuffer = require("ffi/blitbuffer")
local CenterContainer = require("ui/widget/container/centercontainer")
local Font = require("ui/font")
local Geom = require("ui/geometry")
local HorizontalGroup = require("ui/widget/horizontalgroup")
local HorizontalSpan = require("ui/widget/horizontalspan")
local ImageWidget = require("ui/widget/imagewidget")
local LeftContainer = require("ui/widget/container/leftcontainer")
local LineWidget = require("ui/widget/linewidget")
local TextBoxWidget = require("ui/widget/textboxwidget")
local TextWidget = require("ui/widget/textwidget")
local VerticalGroup = require("ui/widget/verticalgroup")
local VerticalSpan = require("ui/widget/verticalspan")
local Screen = require("device").screen
local V = {}

local function centred(width, widget)
    return CenterContainer:new{ dimen = Geom:new{ w = width, h = widget:getSize().h }, widget }
end

local function rule(width)
    return LineWidget:new{ background = Blitbuffer.COLOR_GRAY, dimen = Geom:new{ w = width, h = Screen:scaleBySize(1) } }
end

local function gap(size) return VerticalSpan:new{ width = Screen:scaleBySize(size) } end

function V.build(model, width, icon_path)
    local muted = Blitbuffer.COLOR_GRAY_5
    local group = VerticalGroup:new{ align = "center" }
    local function add(widget) group[#group + 1] = widget end
    local size = Screen:scaleBySize(64)
    add(gap(6))
    add(centred(width, ImageWidget:new{ file = icon_path, width = size, height = size, scale_factor = 0, alpha = true }))
    add(gap(8))
    add(centred(width, TextWidget:new{ text = model.title, face = Font:getFace("tfont", 26), bold = true, max_width = width }))
    add(centred(width, TextWidget:new{ text = model.subtitle, face = Font:getFace("cfont", 16), fgcolor = muted, max_width = width }))
    add(gap(6))
    for _, credit in ipairs(model.credits) do
        add(centred(width, TextWidget:new{ text = credit, face = Font:getFace("smallinfofont", 14), fgcolor = muted, max_width = width }))
    end
    add(gap(12)); add(rule(width)); add(gap(12))
    add(TextBoxWidget:new{ text = model.description, width = width, alignment = "center", face = Font:getFace("infofont", 17) })
    add(gap(14))
    local heading = TextWidget:new{ text = "STATUS", face = Font:getFace("smallinfofontbold", 13), fgcolor = muted, max_width = width }
    add(LeftContainer:new{ dimen = Geom:new{ w = width, h = heading:getSize().h }, heading })
    add(gap(6))
    local spacing = Screen:scaleBySize(12)
    local label_width = math.floor((width - spacing) * 0.46)
    local value_width = width - spacing - label_width
    for i, row in ipairs(model.rows) do
        if i > 1 then add(gap(5)) end
        add(HorizontalGroup:new{ align = "top",
            TextBoxWidget:new{ text = row[1], width = label_width, face = Font:getFace("smallinfofont", 16), fgcolor = muted },
            HorizontalSpan:new{ width = spacing },
            TextBoxWidget:new{ text = row[2], width = value_width, face = Font:getFace("smallinfofontbold", 16) },
        })
    end
    add(gap(14)); add(rule(width)); add(gap(8))
    add(centred(width, TextWidget:new{ text = model.license, face = Font:getFace("smallinfofont", 13), fgcolor = muted, max_width = width }))
    add(gap(4))
    group.not_focusable = true
    return group
end

return V

-- Full-screen page for the Vayana library: a title bar with a close button above a ButtonTable.
-- Exposes .buttontable like ButtonDialog so cover cards can be placed on its buttons.
local Blitbuffer = require("ffi/blitbuffer")
local ButtonTable = require("ui/widget/buttontable")
local Device = require("device")
local FocusManager = require("ui/widget/focusmanager")
local FrameContainer = require("ui/widget/container/framecontainer")
local Geom = require("ui/geometry")
local GestureRange = require("ui/gesturerange")
local TitleBar = require("ui/widget/titlebar")
local UIManager = require("ui/uimanager")
local VerticalGroup = require("ui/widget/verticalgroup")
local VerticalSpan = require("ui/widget/verticalspan")
local Screen = Device.screen

local F = FocusManager:extend{
    fullscreen = true,
    title = "Vayana",
    subtitle = nil,
    buttons = nil,
    close_callback = nil, -- after the page closes from its title bar, Back or a swipe down
    next_page = nil,      -- swipe west
    previous_page = nil,  -- swipe east
}

local MARGIN = 8

function F.contentWidth()
    return Screen:getWidth() - 2 * Screen:scaleBySize(MARGIN)
end

-- Height left for the button table below the title bar.
function F.availableHeight(title, subtitle)
    local bar = TitleBar:new{ width = Screen:getWidth(), fullscreen = true, title = title, subtitle = subtitle,
        with_bottom_line = true, close_callback = function() end }
    local height=bar:getHeight()
    bar:free()
    return Screen:getHeight() - height - 2 * Screen:scaleBySize(MARGIN)
end

function F.measure(rows)
    local table_widget=ButtonTable:new{ width = F.contentWidth(), buttons = rows }
    local height=table_widget:getSize().h
    table_widget:free()
    return height
end

function F:init()
    self.dimen = Geom:new{ x = 0, y = 0, w = Screen:getWidth(), h = Screen:getHeight() }
    self.covers_fullscreen = true
    if Device:hasKeys() then self.key_events.Close = { { Device.input.group.Back } } end
    if Device:isTouchDevice() then
        self.ges_events.Swipe = { GestureRange:new{ ges = "swipe", range = self.dimen } }
    end
    self.title_bar = TitleBar:new{ width = self.dimen.w, fullscreen = true, title = self.title,
        subtitle = self.subtitle, with_bottom_line = true, close_callback = function() self:onClose() end }
    self.buttontable = ButtonTable:new{ width = F.contentWidth(), buttons = self.buttons,
        show_parent = self }
    self[1] = FrameContainer:new{ width = self.dimen.w, height = self.dimen.h, padding = 0, margin = 0,
        bordersize = 0, background = Blitbuffer.COLOR_WHITE,
        VerticalGroup:new{ align = "center", self.title_bar,
            VerticalSpan:new{ width = Screen:scaleBySize(MARGIN) }, self.buttontable } }
end

function F:onShow()
    UIManager:setDirty(self, function() return "ui", self.dimen end)
    return true
end

function F:onCloseWidget()
    UIManager:setDirty(nil, function() return "ui", self.dimen end)
end

function F:onClose()
    UIManager:close(self)
    if self.close_callback then self.close_callback() end
    return true
end

function F:onSwipe(_, ges)
    local direction = ges and ges.direction
    if direction == "west" and self.next_page then self.next_page(); return true end
    if direction == "east" and self.previous_page then self.previous_page(); return true end
    if direction == "south" then return self:onClose() end
    return false
end

return F

local ButtonDialog = require("ui/widget/buttondialog")
local directory=debug.getinfo(1,"S").source:match("^@(.+)/[^/]+$")
local CoverCard
local function coverCard()
    CoverCard=CoverCard or dofile(directory.."/covercard.lua")
    return CoverCard
end
local Device = require("device")
local UIManager = require("ui/uimanager")
local Font = require("ui/font")
local InputDialog = require("ui/widget/inputdialog")
local Screen = Device.screen
local H = {}

function H.show(controller, books, library)
    local state=controller.library_view or {filter="all",sort="recent",query="",page=1,layout="grid"}
    controller.library_view=state
    local downloaded={}
    for _,book in ipairs(books) do
        local path=controller:bookPath(book)
        downloaded[path]=controller:isDownloaded(path)
    end
    local function selected(filter)
        return library.select(books,{filter=filter or state.filter,sort=state.sort,query=state.query},downloaded,
            controller.bindings,function(book)return controller:bookPath(book)end)
    end
    local filtered=selected()
    local visible,page,pages=library.page(filtered,state.page,state.layout=="list" and 5 or 4)
    state.page=page
    local panel
    local function close(keep_paused)
        if panel then UIManager:close(panel);panel=nil end
        if not keep_paused and controller.onReadingResumed then controller:onReadingResumed()end
    end
    local function redraw() close(true);H.show(controller,books,library) end
    local function action(fn,resume) return function()close(not resume);fn()end end
    local rows={}
    local function button(text,callback,extra)
        local item={text=text,callback=callback,text_font_size=18}
        for k,v in pairs(extra or {}) do item[k]=v end
        item.font_size=item.text_font_size;item.font_bold=item.text_font_bold
        return item
    end
    rows[#rows+1]={button("Sync library",action(function()controller:refresh()end,true)),
        button("Connection",action(function()controller:connectionMenu()end)),button("Close",close)}
    if controller:currentBinding() then
        rows[#rows+1]={button("Resume cloud position",action(function()controller:pullPosition()end,true)),
            button("Send Kindle position",action(function()controller:sendPosition(false)end,true))}
    end
    local current=library.continueBook(selected("all"))
    if current then
        rows[#rows+1]={button("CONTINUE READING  ·  "..library.percent(current).."%\n"..current.title,
            action(function()controller:openBook(current,controller:bookPath(current))end),
            {height=Screen:scaleBySize(64),text_font_size=21})}
    end
    local tabs={}
    for _,tab in ipairs({{"all","All books"},{"reading","Reading"},{"downloaded","Downloaded"}}) do
        local key,label=tab[1],tab[2]
        tabs[#tabs+1]=button(label,function()state.filter=key;state.page=1;redraw()end,
            {text_font_bold=state.filter==key,bordersize=state.filter==key and Screen:scaleBySize(2) or 0})
    end
    rows[#rows+1]=tabs
    rows[#rows+1]={button(state.query=="" and "Search books" or ("Search: "..state.query),function()
        local input
        input=InputDialog:new{title="Search title or author",input=state.query,
            buttons={{{text="Cancel",id="close",callback=function()UIManager:close(input)end},
                {text="Search",callback=function()state.query=input:getInputText() or "";state.page=1;UIManager:close(input);redraw()end}}}}
        UIManager:show(input);input:onShowKeyboard()
    end),button(state.sort=="recent" and "Recent first" or "Title A-Z",function()
        state.sort=state.sort=="recent" and "title" or "recent";state.page=1;redraw()
    end),button(state.layout=="grid" and "List view" or "Grid view",function()
        state.layout=state.layout=="grid" and "list" or "grid";state.page=1;redraw()
    end)}
    local cards={}
    local function bookButton(book)
        local ready=downloaded[controller:bookPath(book)]
        local author=type(book.author)=="string" and book.author or ""
        local status=(ready and "OPEN" or "DOWNLOAD").."  ·  "..book.format.."  ·  "..library.percent(book).."%"
        local text=book.title.."\n"..author.."\n"..status
        local id="vayana-book-"..tostring(#cards+1)
        cards[#cards+1]={id=id,book=book,text=text}
        return button(text,
            action(function()controller:bookDetails(book)end),
            {id=id,height=Screen:scaleBySize(state.layout=="grid" and 122 or 65),text_font_size=state.layout=="grid" and 21 or 18,
             text_font_bold=false,align=state.layout=="grid" and "center" or "left",padding=Screen:scaleBySize(7),radius=Screen:scaleBySize(7)})
    end
    local columns=state.layout=="grid" and 2 or 1
    for i=1,#visible,columns do
        local row={}
        for n=i,math.min(i+columns-1,#visible) do row[#row+1]=bookButton(visible[n]) end
        rows[#rows+1]=row
    end
    if #visible==0 then
        rows[#rows+1]={button(state.query~="" and "No matching books. Tap to clear search." or "No books in this view.",function()
            state.query="";state.filter="all";state.page=1;redraw()
        end,{height=Screen:scaleBySize(100),text_font_bold=false})}
    end
    rows[#rows+1]={button("Previous",function()state.page=page-1;redraw()end,{enabled=page>1}),
        button(page.." / "..pages,function()end,{enabled=false}),
        button("Next",function()state.page=page+1;redraw()end,{enabled=page<pages})}
    panel=ButtonDialog:new{title="VAYANA   ·   "..#filtered.." books",title_face=Font:getFace("tfont",26),
        use_info_style=false,width=Screen:getWidth()-Screen:scaleBySize(12),buttons=rows,
        tap_close_callback=close}
    for _,card in ipairs(cards)do
        local path=controller.coverPath and controller:coverPath(card.book)
        if path and panel.buttontable then
            coverCard().apply(panel.buttontable.button_by_id[card.id],path,card.text,state.layout)
        end
    end
    UIManager:show(panel)
    if controller.loadCovers then
        UIManager:nextTick(function()
            if panel then controller:loadCovers(visible,function()if panel then redraw()end end)end
        end)
    end
end
return H

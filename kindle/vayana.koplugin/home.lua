local ButtonDialog = require("ui/widget/buttondialog")
local directory=debug.getinfo(1,"S").source:match("^@(.+)/[^/]+$")
local CoverCard
local function coverCard()
    CoverCard=CoverCard or dofile(directory.."/covercard.lua")
    return CoverCard
end
-- Full-screen page when available; the centred dialog remains as a fallback.
local FullScreen
local function fullScreen()
    if FullScreen==nil then
        local ok,loaded=pcall(function()return directory and dofile(directory.."/fullscreen.lua")end)
        FullScreen=ok and loaded or false
    end
    return FullScreen or nil
end
local Device = require("device")
local UIManager = require("ui/uimanager")
local Font = require("ui/font")
local InputDialog = require("ui/widget/inputdialog")
local Screen = Device.screen
local H = {}

-- memo: kept across redraws of one library screen (page flips, filters, covers), so a redraw
-- neither checks every download on flash again nor re-sorts a view it has already sorted.
-- Opening the library again (after a download, removal or sync) starts a new one.
function H.show(controller, books, library, memo)
    local state=controller.library_view or {filter="all",query="",page=1,layout="grid"}
    -- Desk and the statistics page open Library with only a filter.
    state.sort=state.sort or "added";state.layout=state.layout or "grid"
    controller.library_view=state
    local Page=controller.panel_class or fullScreen()
    if not memo or memo.books~=books then
        memo={books=books,views={},storage=controller.storageUsage and controller:storageUsage()}
        local downloaded={}
        for _,book in ipairs(books) do
            local path=controller:bookPath(book)
            downloaded[path]=controller:isDownloaded(path)
        end
        memo.downloaded=downloaded
    end
    local downloaded=memo.downloaded
    local function selected(filter)
        filter=filter or state.filter
        local key=filter.."|"..state.sort.."|"..state.query.."|"..(state.tag or "")
        if not memo.views[key] then
            memo.views[key]=library.select(books,{filter=filter,sort=state.sort,query=state.query,tag=state.tag},downloaded,
                controller.bindings,function(book)return controller:bookPath(book)end)
        end
        return memo.views[key]
    end
    local filtered=selected()
    local subtitle=#filtered..(#filtered==1 and " book" or " books")
    if memo.storage then subtitle=subtitle.." · "..memo.storage end
    local panel,opening
    local function close(keep_paused)
        if panel then UIManager:close(panel);panel=nil end
        if not keep_paused and controller.onReadingResumed then controller:onReadingResumed()end
    end
    local function redraw() close(true);H.show(controller,books,library,memo) end
    local function action(fn,resume) return function()close(not resume);fn()end end
    local function button(text,callback,extra)
        local item={text=text,callback=callback,text_font_size=18}
        for k,v in pairs(extra or {}) do item[k]=v end
        item.font_size=item.text_font_size;item.font_bold=item.text_font_bold
        return item
    end

    local function clearSearch()state.query="";state.tag=nil;state.page=1;redraw()end
    -- Tags from Android, most used first, a page at a time: a long tag list never runs off screen.
    local function chooseTag(from)
        local tags=library.tagCounts and library.tagCounts(books) or {}
        if #tags==0 then
            if controller.message then controller:message("No tags yet. Tags added to books in Android Vayana show here after a library sync.") end
            return
        end
        local per_page=8
        local start=math.max(1,math.min(tonumber(from) or 1,#tags))
        local dialog
        local rows={}
        for i=start,math.min(#tags,start+per_page-1)do
            local entry=tags[i]
            local current=state.tag and state.tag:lower()==entry.tag:lower()
            rows[#rows+1]={{text=(current and "✓ " or "")..entry.tag.."  ·  "..entry.count,callback=function()
                UIManager:close(dialog);state.tag=entry.tag;state.page=1;redraw()
            end}}
        end
        local nav={}
        if start>1 then nav[#nav+1]={text="◀ Previous",callback=function()UIManager:close(dialog);chooseTag(start-per_page)end}end
        if state.tag then nav[#nav+1]={text="All tags",callback=function()UIManager:close(dialog);state.tag=nil;state.page=1;redraw()end}end
        nav[#nav+1]={text="Cancel",callback=function()UIManager:close(dialog)end}
        if start+per_page<=#tags then nav[#nav+1]={text="Next ▶",callback=function()UIManager:close(dialog);chooseTag(start+per_page)end}end
        rows[#rows+1]=nav
        dialog=ButtonDialog:new{title="Show books tagged",buttons=rows}
        UIManager:show(dialog)
    end
    local function search()
        local input
        local row={{text="Cancel",id="close",callback=function()UIManager:close(input)end}}
        if state.query~="" then
            -- Back to the whole library in one tap.
            row[#row+1]={text="Clear search",callback=function()UIManager:close(input);clearSearch()end}
        end
        row[#row+1]={text="Search",is_enter_default=true,callback=function()state.query=input:getInputText() or "";state.page=1;UIManager:close(input);redraw()end}
        -- After Search, so Cancel / Clear search / Search keep their places.
        row[#row+1]={text="Tags",callback=function()UIManager:close(input);chooseTag()end}
        input=InputDialog:new{title="Search title or author",input=state.query,buttons={row}}
        UIManager:show(input);input:onShowKeyboard()
    end
    local function nextSort()
        state.sort=library.nextSort and library.nextSort(state.sort) or (state.sort=="added" and "title" or "added")
        state.page=1;redraw()
    end

    -- The redesigned page; the button-table page below stays as the fallback (and for Classic layout).
    local Redesign=controller.redesign_class
    if Redesign==nil and not controller.panel_class and directory
        and not (controller.classicLayout and controller:classicLayout()) then
        if controller.redesignModule then Redesign=controller:redesignModule()
        else
            local ok,value=pcall(dofile,directory.."/redesign.lua")
            Redesign=ok and value or nil
        end
    end
    if Redesign then
        local all=selected("all")
        local current=library.continueBook(all)
        local chips={}
        for _,tab in ipairs({{"all","All"},{"reading","Reading"},{"downloaded","Downloaded"},
                {"readnext","Read next"},{"finished","Finished"}}) do
            local key,label=tab[1],tab[2]
            if key=="all" then label=label.." · "..#all end
            chips[#chips+1]={id=key,label=label,selected=state.filter==key,
                callback=function()state.filter=key;state.page=1;redraw()end}
        end
        local cont
        if current then
            cont={title=current.title,percent=library.percent(current),
                cover=controller.coverPath and controller:coverPath(current),
                on_open=function()
                    opening=true
                    controller:openBook(current,controller:bookPath(current),function()close(true)end)
                end}
            if controller:currentBinding() then
                cont.positions={on_pull=action(function()controller:pullPosition()end,true),
                    on_send=action(function()controller:sendPosition(false)end,true)}
            end
        end
        local status=controller.lastSyncText and controller:lastSyncText() or ""
        local pending=controller.statusSync and controller:statusSync() or ""
        if pending~="" then status=pending.." · "..status end
        local syncLabel=controller.librarySyncLabel and controller:librarySyncLabel() or "Sync"
        local short_sort={added="Last added",recent="Last read",title="Title A-Z",rating="Top rated",series="By series"}
        local shown_page
        local model={subtitle=subtitle,query=state.query,tag=state.tag,layout=state.layout,on_clear_search=clearSearch,
            sort_label=short_sort[state.sort] or (library.SORT_LABELS and library.SORT_LABELS[state.sort]) or "Last added",
            on_search=search,on_sort=nextSort,
            on_layout=function(layout)state.layout=layout;state.page=1;redraw()end,
            -- About opens over Library, which stays underneath.
            on_about=controller.about and function()controller:about()end or nil,
            on_close=function()close()end,close_callback=function()
                panel=nil
                if controller.onReadingResumed then controller:onReadingResumed()end
            end,
            chips=chips,continue=cont,status_line=status,
            empty_text=(state.query~="" or state.tag) and "No matching books. Tap to clear search." or "No books in this view.",
            on_empty=function()state.query="";state.tag=nil;state.filter="all";state.page=1;redraw()end,
            paginate=function(size)
                local items,page,pages=library.page(filtered,state.page,size)
                state.page=page;shown_page=items
                return items,page,pages
            end,
            book_info=function(book)
                local percent=library.percent(book)
                local finished=library.finished and library.finished(book)
                local status=finished and "Finished ✓" or (percent>0 and ("Reading · "..percent.."%")) or book.format
                if downloaded[controller:bookPath(book)] then status=status.." · On Kindle" end
                return {title=book.title,author=type(book.author)=="string" and book.author or "",status=status,
                    fraction=(finished or percent>0) and (finished and 1 or percent/100) or nil,
                    cover=controller.coverPath and controller:coverPath(book)}
            end,
            on_book=function(book)close(true);controller:bookDetails(book)end,
            on_page=function(page)state.page=page;redraw()end,
            tabs={{id="desk",label="Desk",icon="desk",callback=controller.showDesk and action(function()controller:showDesk()end)},
                {id="library",label="Library",icon="library",current=true},
                {id="sync",label=syncLabel,icon="sync",busy=syncLabel~="Sync",callback=function()
                    -- Sync keeps the Library on screen; its tab shows progress and stops the sync when tapped again.
                    if controller.syncLibrary then controller:syncLibrary() else close();controller:refresh() end
                end},
                {id="settings",label="Settings",icon="settings",callback=action(function()
                    if controller.settingsPage then controller:settingsPage() else controller:connectionMenu() end end)}}}
        local page_ref
        model.on_closed=function()
            if controller.live_panel==page_ref then controller.live_panel=nil end
            if controller.close_library==page_ref.close_handle then controller.close_library=nil end
        end
        local ok,page=pcall(Redesign.library,model)
        if ok and page then
            panel=page;page_ref=page
            page.close_handle=function()close(true)end
            controller.close_library=page.close_handle
            controller.live_panel=page
            UIManager:show(panel)
            local visible=shown_page or {}
            if current then
                local listed=false
                for _,book in ipairs(visible)do if book==current then listed=true end end
                if not listed then
                    local list={current};for _,book in ipairs(visible)do list[#list+1]=book end;visible=list
                end
            end
            if controller.loadCovers then
                UIManager:nextTick(function()
                    if panel then controller:loadCovers(visible,function()if panel and not opening then redraw()end end,books,
                        function()return panel~=nil end)end
                end)
            end
            return
        end
        if controller.logError then controller:logError("Library redesign failed: "..tostring(page))end
    end

    -- Rows above the books: actions, the open book's position, Continue Reading, filters and search.
    local header={}
    if controller.showDesk then
        header[#header+1]={button("Home · Desk",action(function()controller:showDesk()end)),
            button("Library",function()end,{enabled=false})}
    end
    header[#header+1]={button("Sync library",action(function()controller:refresh()end,true)),
        button("Connection",action(function()controller:connectionMenu()end)),
        (Page and controller.about) and button("About",action(function()controller:about()end))
            or button("Close",close)}
    if controller:currentBinding() then
        header[#header+1]={button("Resume cloud position",action(function()controller:pullPosition()end,true)),
            button("Send Kindle position",action(function()controller:sendPosition(false)end,true))}
    end
    local current=library.continueBook(selected("all"))
    if current then
        header[#header+1]={button("CONTINUE READING  ·  "..library.percent(current).."%\n"..current.title,
            function()
                opening=true
                controller:openBook(current,controller:bookPath(current),function()close(true)end)
            end,
            {height=Screen:scaleBySize(64),text_font_size=21})}
    end
    local tabs={}
    for _,tab in ipairs({{"all","All books"},{"reading","Reading"},{"downloaded","Downloaded"},
            {"readnext","Read next"},{"finished","Finished"}}) do
        local key,label=tab[1],tab[2]
        tabs[#tabs+1]=button(label,function()state.filter=key;state.page=1;redraw()end,
            {text_font_bold=state.filter==key,bordersize=state.filter==key and Screen:scaleBySize(2) or 0})
    end
    header[#header+1]=tabs
    local searching=state.query~="" or state.tag~=nil
    local search_text=state.query=="" and "Search books" or ("Search: "..state.query)
    if state.tag then search_text=(state.query=="" and "Tag: " or (search_text.." · Tag: "))..state.tag end
    local search_row={button(search_text,search)}
    -- While searching, ✕ sits beside the search, in the same row.
    if searching then search_row[#search_row+1]=button("✕ Clear",clearSearch) end
    search_row[#search_row+1]=button(library.SORT_LABELS and library.SORT_LABELS[state.sort] or "Recently added",nextSort)
    search_row[#search_row+1]=button(state.layout=="grid" and "List view" or "Grid view",function()
        state.layout=state.layout=="grid" and "list" or "grid";state.page=1;redraw()
    end)
    header[#header+1]=search_row

    local cards={}
    local columns=state.layout=="grid" and 2 or 1
    local function bookButton(book,measuring)
        local ready=downloaded[controller:bookPath(book)]
        local author=type(book.author)=="string" and book.author or ""
        local status=(ready and "OPEN" or "DOWNLOAD").."  ·  "..book.format.."  ·  "..library.percent(book).."%"
        local text=book.title.."\n"..author.."\n"..status
        local id
        if not measuring then
            id="vayana-book-"..tostring(#cards+1)
            cards[#cards+1]={id=id,book=book,text=text}
        end
        return button(text,
            action(function()controller:bookDetails(book)end),
            {id=id,height=Screen:scaleBySize(state.layout=="grid" and 122 or 65),text_font_size=state.layout=="grid" and 21 or 18,
             text_font_bold=false,align=state.layout=="grid" and "center" or "left",padding=Screen:scaleBySize(7),radius=Screen:scaleBySize(7)})
    end
    local function footer(page,pages)
        return {button("Previous",function()state.page=page-1;redraw()end,{enabled=page>1}),
            button(page.." / "..pages,function()end,{enabled=false}),
            button("Next",function()state.page=page+1;redraw()end,{enabled=page<pages})}
    end

    -- Full screen: as many card rows as fit below the header, measured once per layout and screen size.
    local function fittedPageSize()
        -- The native subtitle is single-line, so its changing text does not change the height.
        -- Keep measurements only for this open screen, not forever for every storage total/query.
        local key=state.layout..":"..#header..":"..Screen:getWidth().."x"..Screen:getHeight()
        memo.fit=memo.fit or {}
        if memo.fit[key] then return memo.fit[key] end
        local sample=books[1]
        if not sample then return columns end
        local available=Page.availableHeight("Vayana",subtitle)
        local function measure(card_rows)
            local rows={}
            for _,row in ipairs(header)do rows[#rows+1]=row end
            for _=1,card_rows do
                local row={}
                for c=1,columns do row[c]=bookButton(sample,true) end
                rows[#rows+1]=row
            end
            rows[#rows+1]=footer(1,1)
            return Page.measure(rows)
        end
        local card_rows=1
        local first=measure(1)
        if first<available then
            local step=math.max(1,measure(2)-first)
            card_rows=1+math.floor((available-first)/step)
            while card_rows>1 and measure(card_rows)>available do card_rows=card_rows-1 end
        end
        memo.fit[key]=card_rows*columns
        return memo.fit[key]
    end
    local page_size=(Page and Page.measure) and fittedPageSize() or (state.layout=="list" and 5 or 4)
    local visible,page,pages=library.page(filtered,state.page,page_size)
    state.page=page

    local rows={}
    for _,row in ipairs(header)do rows[#rows+1]=row end
    for i=1,#visible,columns do
        local row={}
        for n=i,math.min(i+columns-1,#visible) do row[#row+1]=bookButton(visible[n]) end
        rows[#rows+1]=row
    end
    if #visible==0 then
        rows[#rows+1]={button(searching and "No matching books. Tap to clear search." or "No books in this view.",function()
            state.query="";state.tag=nil;state.filter="all";state.page=1;redraw()
        end,{height=Screen:scaleBySize(100),text_font_bold=false})}
    end
    rows[#rows+1]=footer(page,pages)

    if Page then
        panel=Page:new{title="Vayana",subtitle=subtitle,buttons=rows,
            close_callback=function()
                panel=nil
                if controller.onReadingResumed then controller:onReadingResumed()end
            end,
            next_page=function()if page<pages then state.page=page+1;redraw()end end,
            previous_page=function()if page>1 then state.page=page-1;redraw()end end}
    else
        panel=ButtonDialog:new{title="VAYANA   ·   "..#filtered.." books"..(memo.storage and ("\n"..memo.storage) or ""),title_face=Font:getFace("tfont",26),
            use_info_style=false,width=Screen:getWidth()-Screen:scaleBySize(12),buttons=rows,
            tap_close_callback=close}
    end
    for _,card in ipairs(cards)do
        local path=controller.coverPath and controller:coverPath(card.book)
        if path and panel.buttontable then
            coverCard().apply(panel.buttontable.button_by_id[card.id],path,card.text,state.layout)
        end
    end
    UIManager:show(panel)
    if controller.loadCovers then
        UIManager:nextTick(function()
            if panel then controller:loadCovers(visible,function()if panel and not opening then redraw()end end,books,
                function()return panel~=nil end)end
        end)
    end
end
return H

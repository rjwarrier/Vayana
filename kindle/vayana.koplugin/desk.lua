-- The Kindle landing page. Library remains a separate, paged screen.
local ButtonDialog = require("ui/widget/buttondialog")
local UIManager = require("ui/uimanager")
local Screen = require("device").screen
local directory = debug.getinfo(1,"S").source:match("^@(.+)/[^/]+$")
local D = {}

local function minutes(seconds)
    return tostring(math.floor(math.max(0,tonumber(seconds) or 0)/60)).." min"
end

function D.show(controller, books, library, memo)
    if controller.close_desk then controller.close_desk() end
    local Page=controller.panel_class
    if not Page then
        local ok,value=pcall(function()return dofile(directory.."/fullscreen.lua")end)
        if ok then Page=value end
    end
    local panel,close_handle,opening
    local function close(resume)
        if panel then UIManager:close(panel);panel=nil end
        if controller.close_desk==close_handle then controller.close_desk=nil end
        if resume and controller.onReadingResumed then controller:onReadingResumed() end
    end
    local function action(fn,resume)
        return function()close(resume);fn()end
    end
    local text_id=0
    local function button(text,callback,extra)
        local b={text=text,callback=callback or function()end,text_font_size=18,
            font_size=18,height=Screen:scaleBySize(38)}
        for k,v in pairs(extra or {})do b[k]=v end
        b.font_size=b.text_font_size;b.font_bold=b.text_font_bold
        if not b.id and text:find("\n",1,true)then text_id=text_id+1;b.id="desk-text-"..text_id end
        return b
    end
    local function openLibrary(filter)
        if filter then
            controller.library_view=controller.library_view or {}
            controller.library_view.filter=filter;controller.library_view.page=1
            controller.library_view.query=""
        end
        controller:browse()
    end
    if not memo or memo.books~=books then memo={books=books,downloaded={}}end
    local downloaded=memo.downloaded
    local pathFor=function(book)return controller:bookPath(book)end
    if not memo.all then
        -- These views do not filter by downloaded state. Only the visible cards need
        -- filesystem probes; a large library should not delay opening Desk.
        memo.all=library.select(books,{filter="all",sort="recent"},{},controller.bindings,pathFor)
        memo.current=library.continueBook(memo.all)
        memo.queued=library.select(books,{filter="readnext"},{},controller.bindings,pathFor)
        memo.stats=controller:deskReadingStats(os.time())
    end
    local all,current,queued,stats=memo.all,memo.current,memo.queued,memo.stats
    local visible,cards={},{}
    local function bookCard(book,id,hero)
        visible[#visible+1]=book
        local path=pathFor(book)
        if downloaded[path]==nil then downloaded[path]=controller:isDownloaded(path)end
        local ready=downloaded[path]
        local text=hero and ("CONTINUE READING · "..library.percent(book).."%\n"..book.title.."\n"..(book.author or "")
            .."\n"..(ready and "Resume reading" or "Download and resume"))
            or (book.title.."\n"..(book.author or "").."\n"..(ready and "On Kindle" or "Download"))
        cards[#cards+1]={id=id,book=book,text=text,layout=hero and "desk" or "list"}
        local callback=hero and function()
            opening=true
            controller:openBook(book,pathFor(book),function()close(false)end)
        end
            or action(function()controller:bookDetails(book)end,true)
        return button(text,callback,{id=id,height=Screen:scaleBySize(hero and 156 or 76),text_font_bold=false,
            text_font_size=hero and 21 or 17,padding=Screen:scaleBySize(7),radius=Screen:scaleBySize(7)})
    end
    local nav={button("Library",action(function()openLibrary()end)),
        button("Connection",action(function()controller:connectionMenu()end))}
    local hero={current and bookCard(current,"desk-current",true) or button(
        #all>0 and "YOUR NEXT READ\nChoose a book from your library" or "WELCOME TO VAYANA\nOpen Library to connect and get your books",
        action(function()openLibrary()end),{height=Screen:scaleBySize(100),text_font_size=21})}
    local totals={button("TODAY\n"..minutes(stats.today),nil,{height=Screen:scaleBySize(56),text_font_size=21}),
        button("THIS SESSION\n"..minutes(stats.session),nil,{height=Screen:scaleBySize(56),text_font_size=21})}
    local summary={}
    for _,day in ipairs(stats.days)do summary[#summary+1]=day.label.." "..(day.seconds~=nil and minutes(day.seconds) or "—") end
    local graph={button("LAST 7 DAYS · MINUTES ON THIS KINDLE\n"..table.concat(summary,"  "),nil,
        {id="desk-week",height=Screen:scaleBySize(150),text_font_size=14,text_font_bold=false})}
    local queueTitle={button("READ NEXT  ·  "..#queued.." queued",action(function()openLibrary("readnext")end),
        {height=Screen:scaleBySize(30),text_font_size=16})}
    local queue={}
    for i=1,math.min(2,#queued)do queue[#queue+1]=bookCard(queued[i],"desk-next-"..i,false)end
    if #queue==0 then queue={button("No books queued · Browse library",action(function()openLibrary()end),
        {height=Screen:scaleBySize(40),text_font_bold=false})}end
    local syncText=controller:lastSyncText()
    local pending=controller:statusSync()
    if pending and pending~="" then syncText=syncText.." · "..pending end
    local sync={button(syncText,action(function()controller:quickPanel()end),{text_font_size=14,text_font_bold=false}),
        button("Sync library",function()controller:refresh()end)}
    local rows={hero,totals,graph,queueTitle,queue,sync,nav}
    -- Retain the primary actions on short/landscape displays. The graph and queue are optional.
    if Page and Page.measure then
        local key=Screen:getWidth().."x"..Screen:getHeight()
        if memo.fit and memo.fit.key==key then
            local selected={};for _,i in ipairs(memo.fit.order)do selected[#selected+1]=rows[i]end
            rows=selected;hero[1].height=memo.fit.hero_height
        else
            local order={1,2,3,4,5,6,7}
            local function remove(i)table.remove(rows,i);table.remove(order,i)end
            local available=Page.availableHeight("Vayana · Desk","On this Kindle")
            if Page.measure(rows)>available then remove(5);remove(4)end
            if Page.measure(rows)>available then
                for i,row in ipairs(rows)do if row==graph then remove(i);break end end
            end
            if Page.measure(rows)>available then hero[1].height=Screen:scaleBySize(100)end
            if Page.measure(rows)>available then remove(2)end
            memo.fit={key=key,order=order,hero_height=hero[1].height}
        end
    end
    local retained={}
    for _,row in ipairs(rows)do for _,entry in ipairs(row)do if entry.id then retained[entry.id]=true end end end
    visible={}
    local seen={}
    for _,card in ipairs(cards)do
        if retained[card.id] and not seen[card.book.syncId]then
            seen[card.book.syncId]=true;visible[#visible+1]=card.book
        end
    end
    local function resume()
        panel=nil
        if controller.close_desk==close_handle then controller.close_desk=nil end
        if controller.onReadingResumed then controller:onReadingResumed()end
    end
    if Page then panel=Page:new{title="Vayana · Desk",subtitle="On this Kindle",buttons=rows,
        bottom_navigation=true,close_callback=resume}
    else panel=ButtonDialog:new{title="Vayana · Desk\nOn this Kindle",width=Screen:getWidth()-Screen:scaleBySize(12),
        buttons=rows,tap_close_callback=function()close(true)end}end
    if directory and panel.buttontable then
        local loaded,Cover=pcall(dofile,directory.."/covercard.lua")
        if loaded then
            for _,row in ipairs(rows)do for _,entry in ipairs(row)do
                if entry.id and entry.text:find("\n",1,true)then
                    Cover.applyText(panel.buttontable.button_by_id[entry.id],entry.text,entry.font_size,entry.font_bold)
                end
            end end
        end
        for _,card in ipairs(cards)do
            local target=panel.buttontable.button_by_id[card.id]
            local path=target and controller.coverPath and controller:coverPath(card.book)
            if path and not (card.layout=="desk" and hero[1].height<Screen:scaleBySize(156)) then
                if loaded then Cover.apply(target,path,card.text,card.layout)end
            end
        end
        if panel.buttontable.button_by_id["desk-week"] then
            local ok,Chart=pcall(dofile,directory.."/deskchart.lua")
            if ok then Chart.apply(panel.buttontable.button_by_id["desk-week"],stats.days) end
        end
    end
    close_handle=function()close(false)end
    controller.close_desk=close_handle
    UIManager:show(panel)
    if controller.loadCovers and #visible>0 then
        UIManager:nextTick(function()
            if panel then controller:loadCovers(visible,function()
                if panel and not opening then close(false);D.show(controller,books,library,memo)end
            end,nil,function()return panel~=nil end)end
        end)
    end
end
return D

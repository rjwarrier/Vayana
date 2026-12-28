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
    -- A redraw of the open Desk keeps where it was scrolled to; opening it afresh starts at the top.
    if not controller.close_desk then controller.desk_scroll_y=0 end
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
            controller.library_view.query="";controller.library_view.tag=nil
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
    -- Totals count this Kindle, or every synced device once a library sync has brought their time in.
    local all_devices=stats.others_known and controller.deskTimeScope and controller:deskTimeScope()=="all" or false
    local shown_days,split={},false
    for i,day in ipairs(stats.days)do
        local seconds=day.seconds
        if all_devices and day.other then seconds=(seconds or 0)+day.other end
        if all_devices and (day.other or 0)>=60 then split=true end
        shown_days[i]={label=day.label,day=day.day,seconds=seconds,kindle=day.seconds,other=day.other}
    end
    local today=stats.today
    if all_devices then today=(today or 0)+(stats.days[#stats.days].other or 0)end
    local function resume()
        panel=nil
        if controller.close_desk==close_handle then controller.close_desk=nil end
        if controller.onReadingResumed then controller:onReadingResumed()end
    end
    local function ready(book)
        local path=pathFor(book)
        if downloaded[path]==nil then downloaded[path]=controller:isDownloaded(path)end
        return downloaded[path]
    end
    local function showCovers(shown_books)
        close_handle=function()close(false)end
        controller.close_desk=close_handle
        UIManager:show(panel)
        if controller.loadCovers and #shown_books>0 then
            UIManager:nextTick(function()
                if panel then controller:loadCovers(shown_books,function()
                    if panel and not opening then close(false);D.show(controller,books,library,memo)end
                end,nil,function()return panel~=nil end)end
            end)
        end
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
        local week,known=0,0
        for _,day in ipairs(shown_days)do if day.seconds~=nil then week=week+day.seconds;known=known+1 end end
        local hero
        if current then
            hero={book=current,title=current.title,author=current.author,percent=library.percent(current),
                format=current.format,ready=ready(current),
                time_left=controller.bookTimeLeftText and controller:bookTimeLeftText(current) or nil,
                finish=controller.bookFinishText and controller:bookFinishText(current) or nil,
                cover=(controller.largeCoverPath and controller:largeCoverPath(current)) or (controller.coverPath and controller:coverPath(current)),
                on_open=function()
                    opening=true
                    controller:openBook(current,pathFor(current),function()close(false)end)
                end,
                on_details=controller.bookDetails and action(function()controller:bookDetails(current)end,true) or nil}
        else
            hero={empty_title=#all>0 and "YOUR NEXT READ" or "WELCOME TO VAYANA",
                empty_text=#all>0 and "Choose a book from your library" or "Open Library to connect and get your books",
                on_library=action(function()openLibrary()end)}
        end
        local items={}
        for i=1,math.min(2,#queued)do
            local book=queued[i]
            items[i]={book=book,title=book.title,author=book.author,
                cover=controller.coverPath and controller:coverPath(book),
                on_tap=action(function()controller:bookDetails(book)end,true)}
        end
        local pending=controller:statusSync()
        local sync_text=(pending and pending~="") and pending or (controller:lastSyncText():gsub("^Last sync","Synced"))
        -- Sync keeps Desk on screen; its tab shows progress and stops the sync when tapped again.
        local syncLabel=controller.librarySyncLabel and controller:librarySyncLabel() or "Sync"
        local function syncTab()
            if controller.syncLibrary then controller:syncLibrary() else controller:refresh() end
        end
        local battery=controller.batteryNow and controller:batteryNow()
        local model={subtitle="Desk · on this Kindle",sync_text=sync_text,
            battery_text=battery and (battery.p.."%") or "–%",
            on_battery=controller.batteryPage and function()controller:batteryPage()end or nil,
            on_highlights=controller.highlightsPage and function()controller:highlightsPage()end or nil,
            -- The sync menu opens over Desk: closing Desk first would leave KOReader's file browser behind it.
            on_sync_status=function()controller:quickPanel()end,
            on_close=function()close(true)end,close_callback=resume,hero=hero,
            today=today,session=stats.session,week=known>0 and week or nil,
            streak=stats.streak,
            on_streak=controller.statsPage and function()controller:statsPage()end or nil,
            -- The goal counts every device: its bar would mislead under this Kindle's minutes alone.
            goal_fraction=(all_devices or not stats.others_known) and stats.goal_fraction or nil,
            goal_space=stats.goal_fraction~=nil,
            goal_text=(all_devices or not stats.others_known) and stats.goal_text or stats.goal_text_all,
            average=known>0 and week/known or nil,days=shown_days,split=split,
            others_as_of=all_devices and stats.others_as_of or nil,
            today_scope=controller.setDeskTimeScope and (all_devices and "all" or "kindle") or nil,
            on_today_scope=controller.setDeskTimeScope and function()
                controller:setDeskTimeScope(all_devices and "kindle" or "all")
                close(false);D.show(controller,books,library,memo)
                if not stats.others_known then
                    controller:message("Tap Sync once to bring in the reading time from your other devices.")
                end
            end or nil,
            scroll_y=controller.desk_scroll_y,on_scroll=function(y)controller.desk_scroll_y=y end,
            chart_style=controller.deskChartStyle and controller:deskChartStyle() or "bars",
            on_chart_style=controller.setDeskChartStyle and function(style)
                controller:setDeskChartStyle(style)
                close(false);D.show(controller,books,library,memo)
            end or nil,
            queue={count=#queued,items=items,on_all=action(function()openLibrary("readnext")end),
                on_browse=action(function()openLibrary()end)},
            tabs={{id="desk",label="Desk",icon="desk",current=true},
                {id="library",label="Library",icon="library",callback=action(function()openLibrary()end)},
                {id="sync",label=syncLabel,icon="sync",busy=syncLabel~="Sync",callback=syncTab},
                {id="settings",label="Settings",icon="settings",callback=action(function()
                    if controller.settingsPage then controller:settingsPage() else controller:connectionMenu() end end)}}}
        local page_ref
        model.on_closed=function()if controller.live_panel==page_ref then controller.live_panel=nil end end
        local ok,page,shown=pcall(Redesign.desk,model)
        if ok and page and controller.logError then
            -- Written to KOReader's crash.log, to see on a real Kindle why Read next is missing.
            if #queued>0 and not (shown and shown.queue) then
                controller:logError("Desk: Read next did not fit the screen; "..#queued.." queued")
            end
            local pending=controller.readNextQueue and controller:readNextQueue()
            if #queued==0 and type(pending)=="table" and next(pending)~=nil then
                local n=0;for _ in pairs(pending)do n=n+1 end
                controller:logError("Desk: no queued books shown, but "..n.." Read next change(s) are saved on this Kindle")
            end
        end
        if ok and page then
            panel=page;page_ref=page
            controller.live_panel=page
            local shown_books={}
            if current then shown_books[1]=current end
            if shown and shown.queue then for _,item in ipairs(items)do shown_books[#shown_books+1]=item.book end end
            local seen,unique={},{}
            for _,book in ipairs(shown_books)do if not seen[book.syncId]then seen[book.syncId]=true;unique[#unique+1]=book end end
            showCovers(unique)
            return
        end
        if controller.logError then controller:logError("Desk redesign failed: "..tostring(page))end
    end
    local visible,cards={},{}
    local function bookCard(book,id,hero)
        visible[#visible+1]=book
        local path=pathFor(book)
        if downloaded[path]==nil then downloaded[path]=controller:isDownloaded(path)end
        local ready=downloaded[path]
        local left=hero and controller.bookTimeLeftText and controller:bookTimeLeftText(book)
        local text=hero and ("CONTINUE READING · "..library.percent(book).."%"..(left and (" · "..left) or "").."\n"..book.title.."\n"..(book.author or "")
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
    if controller.highlightsPage then nav[#nav+1]=button("Highlights",function()controller:highlightsPage()end)end
    local hero={current and bookCard(current,"desk-current",true) or button(
        #all>0 and "YOUR NEXT READ\nChoose a book from your library" or "WELCOME TO VAYANA\nOpen Library to connect and get your books",
        action(function()openLibrary()end),{height=Screen:scaleBySize(100),text_font_size=21})}
    local today_text="TODAY\n"..minutes(today)
    if (stats.goal or 0)>0 and (all_devices or not stats.others_known) then today_text=today_text.." of "..stats.goal end
    if (stats.streak or 0)>0 then today_text="TODAY · "..stats.streak.."-DAY STREAK"..today_text:sub(6) end
    local totals={button(today_text,nil,{height=Screen:scaleBySize(56),text_font_size=21}),
        button("THIS SESSION\n"..minutes(stats.session),nil,{height=Screen:scaleBySize(56),text_font_size=21})}
    local summary={}
    for _,day in ipairs(shown_days)do summary[#summary+1]=day.label.." "..(day.seconds~=nil and minutes(day.seconds) or "—") end
    local graph={button("LAST 7 DAYS · MINUTES ON "..(all_devices and "ALL DEVICES" or "THIS KINDLE").."\n"..table.concat(summary,"  "),nil,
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
    local sync={button(syncText,function()controller:quickPanel()end,{text_font_size=14,text_font_bold=false}),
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
            if ok then Chart.apply(panel.buttontable.button_by_id["desk-week"],shown_days,all_devices) end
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

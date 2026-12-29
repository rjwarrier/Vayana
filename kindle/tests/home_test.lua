local shown,closed={},{}
local function widget()return {new=function(_,args)return args end}end
package.loaded["ui/widget/buttondialog"]=widget()
package.loaded["ui/widget/button"]=widget()
package.loaded["ui/widget/inputdialog"]=widget()
package.loaded["device"]={screen={getWidth=function()return 1080 end,getHeight=function()return 1440 end,scaleBySize=function(_,n)return n*2 end}}
package.loaded["ui/uimanager"]={show=function(_,w)shown[#shown+1]=w end,close=function(_,w)closed[#closed+1]=w end}
package.loaded["ui/font"]={getFace=function(_,face,size)return {face,size}end}
local home=LoadHome()
local actions={}
local controller={bindings={},bookPath=function(_,b)return b.syncId end,isDownloaded=function(_,path)return path=="a" end,
 currentBinding=function()return {}end,
 refresh=function()actions.refresh=true end,connectionMenu=function()actions.connection=true end,
 pullPosition=function()actions.pull=true end,sendPosition=function()actions.send=true end,
 openBook=function(_,b)actions.open=b.syncId end,bookDetails=function(_,b)actions.details=b.syncId end}
local books={{syncId="a",title="First book",author="Writer",format="EPUB",readingPercent=.25,lastReadAt=100},
 {syncId="b",title="Second book",format="PDF",readingPercent=0,lastReadAt=0}}
home.show(controller,books,Library)
local panel=shown[#shown]
assert(panel.title=="VAYANA   ·   2 books" and #panel.buttons==7, panel.title.." rows="..#panel.buttons)
assert(panel.buttons[2][1].text=="Resume cloud position" and panel.buttons[2][2].text=="Send Kindle position")
assert(panel.buttons[3][1].text:find("CONTINUE READING",1,true))
panel.buttons[6][1].callback();assert(actions.details=="a")
home.show(controller,books,Library);panel=shown[#shown]
panel.buttons[4][3].callback();panel=shown[#shown]
assert(controller.library_view.filter=="downloaded" and panel.title=="VAYANA   ·   1 books")
assert(panel.buttons[#panel.buttons][1].enabled==false and panel.buttons[#panel.buttons][3].enabled==false)
panel.buttons[5][3].callback();assert(controller.library_view.layout=="list")
controller.library_view.query="missing";home.show(controller,books,Library);panel=shown[#shown]
assert(panel.buttons[5][1].text=="No matching books. Tap to clear search.")
assert(panel.buttons[4][2].text=="✕ Clear","Classic Library has no clear-search button while searching")
panel.buttons[5][1].callback();assert(controller.library_view.query=="" and controller.library_view.filter=="all")
local resumed=0
controller.onReadingResumed=function()resumed=resumed+1 end
home.show(controller,books,Library);panel=shown[#shown]
panel.buttons[2][2].callback()
assert(resumed==1 and actions.send,"Library send action left the current page's timer paused")
home.show(controller,books,Library);panel=shown[#shown];panel.buttons[1][1].callback()
assert(resumed==2,"Library refresh left the reader paused after a cancelled refresh")
print("PASS: home navigation, book actions, filtering, layout and empty-state integration")
-- Full-screen page: rows fill the measured height, About replaces Close, swipes page, closing resumes.
local made
local FakePage={availableHeight=function()return 1000 end,
 -- Header and footer rows are 50 high; each card row is its first card's height.
 measure=function(rows)local h=0;for _,row in ipairs(rows)do h=h+(row[1].height or 50)end;return h end,
 new=function(_,args)made=args;args.buttontable={button_by_id={}};return args end}
local many={}
for i=1,30 do many[i]={syncId="s"..i,title="Book "..i,format="EPUB",readingPercent=0,lastReadAt=0} end
local full_controller={bindings={},bookPath=function(_,b)return b.syncId end,isDownloaded=function()return false end,
 currentBinding=function()return nil end,panel_class=FakePage,about=function()actions.about=true end,
 onReadingResumed=function()actions.resumed=(actions.resumed or 0)+1 end,bookDetails=function()end}
home.show(full_controller,many,Library)
local book_rows=0
for _,row in ipairs(made.buttons)do if row[1].text and row[1].text:find("^Book ") then book_rows=book_rows+1 end end
-- 3 header rows + footer = 200; grid cards are 244 high (122 scaled by 2): three rows fit in the remaining 800.
assert(book_rows==3,"Expected three grid rows to fill the screen, got "..book_rows)
assert(made.title=="Vayana" and made.subtitle=="30 books")
assert(made.buttons[1][3].text=="About");made.buttons[1][3].callback();assert(actions.about)
local first_page=full_controller.library_view.page
made.next_page();assert(full_controller.library_view.page==first_page+1,"Swipe west did not advance")
made.previous_page();assert(full_controller.library_view.page==first_page,"Swipe east did not go back")
full_controller.library_view.page=1;home.show(full_controller,many,Library)
made.previous_page();assert(full_controller.library_view.page==1,"Swipe east went before the first page")
local resumed_before=actions.resumed or 0
made.close_callback();assert(actions.resumed==resumed_before+1,"Closing the full-screen library left reading paused")
full_controller.library_view.layout="list";full_controller.library_view.page=1
home.show(full_controller,many,Library)
book_rows=0
for _,row in ipairs(made.buttons)do if row[1].text and row[1].text:find("^Book ") then book_rows=book_rows+1 end end
assert(book_rows==6,"Expected six list rows (130 high) in 800, got "..book_rows)
-- Desk opens Library with only a filter: it still starts with the books added last, as a grid.
do
 local dated={{syncId="a",title="Aaa",format="EPUB",createdAt=1},{syncId="z",title="Zzz",format="EPUB",createdAt=2}}
 local filtered={bindings={},library_view={filter="all",page=1,query=""},bookPath=function(_,b)return b.syncId end,isDownloaded=function()return false end,
  currentBinding=function()return nil end,panel_class=FakePage,onReadingResumed=function()end,bookDetails=function()end}
 home.show(filtered,dated,Library)
 local first
 for _,row in ipairs(made.buttons)do local text=row[1].text;if not first and text and (text:find("^Aaa") or text:find("^Zzz")) then first=text:sub(1,3) end end
 assert(first=="Zzz" and filtered.library_view.sort=="added" and filtered.library_view.layout=="grid",tostring(first))
end
-- Page flips and filters redraw from the same screen's memo: downloads are checked once, views sorted once.
do
 local checks,sorts=0,0
 local counting={bindings={},bookPath=function(_,b)return b.syncId end,
  isDownloaded=function(_,path)checks=checks+1;return path=="s2" end,
  currentBinding=function()return nil end,panel_class=FakePage,onReadingResumed=function()end,bookDetails=function()end}
 local counted={}
 for k,v in pairs(Library)do counted[k]=v end
 counted.select=function(...)sorts=sorts+1;return Library.select(...)end
 home.show(counting,many,counted)
 assert(checks==30,"each download checked once on opening, got "..checks)
 local opened_sorts=sorts
 made.next_page();made.next_page();made.previous_page()
 assert(checks==30,"a page flip checked downloads again")
 assert(sorts==opened_sorts,"a page flip filtered and sorted the library again")
 -- A new filter is computed once, then reused; downloads stay as checked.
 for _,row in ipairs(made.buttons)do for _,b in ipairs(row)do if b.text=="Downloaded" then b.callback() end end end
 assert(made.subtitle=="1 books" or made.subtitle=="1 book","Downloaded filter: "..tostring(made.subtitle))
 assert(checks==30 and sorts==opened_sorts+1)
 for _,row in ipairs(made.buttons)do for _,b in ipairs(row)do if b.text=="All books" then b.callback() end end end
 assert(sorts==opened_sorts+1 and made.subtitle=="30 books","returning to All books sorted again")
 -- Opening the library again starts fresh, so a new download shows.
 home.show(counting,many,counted)
 assert(checks==60)
end
-- Storage is global to the local library, independent of filters; only opening again measures it.
do
 local measurements=0
 local fits=0
 local original_measure=FakePage.measure
 FakePage.measure=function(rows)fits=fits+1;return original_measure(rows)end
 full_controller.storageUsage=function()measurements=measurements+1;return "248.0 MB on Kindle" end
 home.show(full_controller,many,Library)
 assert(made.subtitle=="30 books · 248.0 MB on Kindle")
 local first_fits=fits
 made.next_page();made.previous_page()
 for _,row in ipairs(made.buttons)do for _,b in ipairs(row)do if b.text=="Downloaded" then b.callback()end end end
 assert(made.subtitle=="0 books · 248.0 MB on Kindle" and measurements==1)
 assert(fits==first_fits,"paging/filtering remeasured an unchanged layout")
 assert(full_controller.library_view.fit==nil,"measurement cache persisted with library preferences")
 home.show(full_controller,many,Library)
 assert(measurements==2 and fits>first_fits,"reopening did not refresh screen measurements")
 FakePage.measure=original_measure
 controller.storageUsage=function()return "248.0 MB on Kindle" end
 home.show(controller,books,Library)
 assert(shown[#shown].title:find("248.0 MB on Kindle",1,true))
end
print("PASS: full-screen library fills the screen height, pages by swipe and resumes reading on close; local storage is memoized")

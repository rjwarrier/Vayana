local shown,closed={},{}
local function widget()return {new=function(_,args)return args end}end
package.loaded["ui/widget/buttondialog"]=widget()
package.loaded["ui/widget/button"]=widget()
package.loaded["ui/widget/inputdialog"]=widget()
package.loaded["device"]={screen={getWidth=function()return 1080 end,scaleBySize=function(_,n)return n*2 end}}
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
panel.buttons[5][1].callback();assert(controller.library_view.query=="" and controller.library_view.filter=="all")
local resumed=0
controller.onReadingResumed=function()resumed=resumed+1 end
home.show(controller,books,Library);panel=shown[#shown]
panel.buttons[2][2].callback()
assert(resumed==1 and actions.send,"Library send action left the current page's timer paused")
home.show(controller,books,Library);panel=shown[#shown];panel.buttons[1][1].callback()
assert(resumed==2,"Library refresh left the reader paused after a cancelled refresh")
print("PASS: home navigation, book actions, filtering, layout and empty-state integration")

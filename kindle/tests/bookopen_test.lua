local plugin=LoadMain()
local ui=require("ui/uimanager")
local fs=require("libs/libkoreader-lfs")
local old_show,old_attributes,old_reader=ui.show,fs.attributes,package.loaded["apps/reader/readerui"]
local message,job_title,ready,closed,paused,call
ui.show=function(_,w)message=w end
fs.attributes=function()return "file"end
local c=setmetatable({settings={readSetting=function()return "repo"end},bindings={},
 onReadingPaused=function()paused=true end,queueCurrentPosition=function()end,stopAutomaticWorker=function()end,
 hashVerified=function()return true end,save=function()end,
 job=function(_,title,task,done)job_title=title;done({book=TestOpeningBook})end},{__index=plugin})
local book={syncId="book",fileHash="hash",title="The Blacktongue Thief",format="EPUB",fileAsset={sha256="sha"},lastReadAt=10}
TestOpeningBook=book
local path="/documents/Vayana/abcdef0123456789.epub"
local reader={showReader=function(_,file,provider,seamless,forced,callback)
 call="show";assert(file==path and seamless==true and provider==nil and forced==nil);ready=callback
end}
package.loaded["apps/reader/readerui"]=reader
c.vayana_page="desk"
c:openBook(book,path,function()closed=true end)
assert(paused and not closed and c.vayana_page=="desk" and call=="show")
assert(job_title:find(book.title,1,true) and message.text=="Opening\n"..book.title and not message.text:find("abcdef",1,true))
ready();assert(closed and c.vayana_page==nil)
closed=nil;ready=nil
reader.instance={document={file="another.epub"},switchDocument=function(_,file,seamless,callback)
 assert(file==path and seamless==true);call="switch";ready=callback
end}
c:openBook(book,path,function()closed=true end)
assert(call=="switch" and not closed);ready();assert(closed)
-- Cancellation/failure before handoff leaves the source page visible.
closed=nil;call=nil
c.job=function()end
c:openBook(book,path,function()closed=true end)
assert(not closed and not call)
-- Opening keeps the reader's saved pace for Time left.
c.job=function(_,title,task,done)done({book=TestOpeningBook})end
reader.instance=nil
c.bindings[path]={syncId="book",fileHash="hash",sha256="sha",format="EPUB",page_seconds=40,page_count=300}
c:openBook(book,path,function()end)
assert(c.bindings[path].page_seconds==40 and c.bindings[path].page_count==300,"Opening the book dropped its pace")
ui.show,fs.attributes,package.loaded["apps/reader/readerui"]=old_show,old_attributes,old_reader
TestOpeningBook=nil
print("PASS: book opening keeps Vayana until ready, uses the real title and suppresses the hash-filename notice")

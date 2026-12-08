-- Book checksums are not recomputed while the file is unchanged, and a send checks and publishes in one
-- background step that returns this book's record only. Runs after readershortcuts_test.lua.
local plugin=LoadMain()
local function upvalue(fn,name)
 for i=1,120 do
  local found,value=debug.getupvalue(fn,i)
  if found==nil then break end
  if found==name then return value,i end
 end
end
local checkHash=assert(upvalue(plugin.fetchCurrent,"checkHash"),"checkHash not found")
local crypto=assert(upvalue(checkHash,"crypto"),"crypto not loaded")
local lfs=require("libs/libkoreader-lfs")
local saved_attributes,saved_hash=lfs.attributes,crypto.fileHash
local size,modified=1000,50
lfs.attributes=function(_,field)
 local attributes={mode="file",size=size,modification=modified}
 if field then return attributes[field] end
 return attributes
end
local hashes,digest=0,"sha"
crypto.fileHash=function()hashes=hashes+1;return digest end
local saves=0
local binding={sha256="sha",syncId="book",fileHash="hash",format="EPUB",baseline=10}
local reader=setmetatable({bindings={["/b.epub"]=binding},saveSoon=function()saves=saves+1 end},{__index=plugin})

assert(not reader:hashVerified("/b.epub","sha"),"An unchecked file counted as verified")
local same,stamp=checkHash("/b.epub","sha",false)
assert(same and hashes==1 and stamp.size==1000 and stamp.modified==50)
reader:rememberVerified("/b.epub","sha",stamp)
assert(saves==1 and reader:hashVerified("/b.epub","sha"))
assert(checkHash("/b.epub","sha",true)==true and hashes==1,"A verified file was hashed again")
-- Any change to the file, or a different expected checksum, needs a full check again.
modified=51;assert(not reader:hashVerified("/b.epub","sha"))
modified=50;size=1001;assert(not reader:hashVerified("/b.epub","sha"))
size=1000;assert(not reader:hashVerified("/b.epub","other"))
digest="changed";assert(checkHash("/b.epub","sha",false)==false,"A changed file passed")
digest="sha"
-- A stamp for another edition of the book is not remembered.
reader:rememberVerified("/b.epub","other",{size=5,modified=5})
assert(binding.verified.sha256=="sha" and binding.verified.size==1000)
print("PASS: book checksums are skipped while size and modification time are unchanged")

-- One background step: a newer cloud position comes back for a question, otherwise the send is acknowledged.
local saved_session,session_index=upvalue(plugin.sendPosition,"session")
debug.setupvalue(plugin.sendPosition,session_index,{owner="reader",repository="library",branch="main",token="t",passphrase="p"})
local job
local asked,confirm,notes={}, nil, {}
local document={file="/b.epub",getEPubCFI=function()return "epubcfi(/6/4!/4/2/1:0)" end,info={has_pages=false}}
local sender=setmetatable({
 bindings={["/b.epub"]=binding},
 ui={document=document,rolling={getLastPercent=function()return .5 end}},
 settings={readSetting=function(_,_,default)return default end,saveSetting=function()end,flush=function()end},
 checkpointReadingTime=function()end,queueCurrentPosition=function()end,selfTestPassed=function()return true end,
 connected=function(_,action)action()end,deviceName=function()return "Kindle" end,
 job=function(_,title,_,done)job={title=title,done=done}end,
 askNewerPosition=function(_,book,after)asked={book=book,after=after}end,
 save=function()end,statusChanged=function()end,saveSoon=function()end,
},{__index=plugin})
local UIManager=require("ui/uimanager")
local saved_show=UIManager.show
UIManager.show=function(_,widget)confirm=widget end
local function after(note)notes[#notes+1]=note end
sender:sendPosition(false,after,true)
assert(job and job.title=="Syncing with Vayana…","Sync now did not use one background step")
local newer={lastLocator="epubcfi(/6/8!/4/2/1:0)",readingPercent=.7}
job.done({newer=newer})
assert(asked.book==newer and asked.after==after,"A newer cloud position did not ask which wins")
-- A newer record with no position to go to asks only whether to replace it.
job.done({newer={lastLocator=""}})
assert(confirm and confirm.ok_text=="Send Kindle position")
-- Sent: acknowledged, the file stamp remembered, and Sync now's follow-up runs instead of the message.
binding.verified=nil
job.done({timestamp=99,verified={size=1000,modified=50}})
assert(binding.baseline==99 and binding.last_synced_cfi=="epubcfi(/6/4!/4/2/1:0)")
assert(binding.verified and binding.verified.size==1000 and notes[1]=="Kindle position sent.")
-- Send Kindle position (not Sync now) keeps its own title.
sender:sendPosition(false)
assert(job.title=="Sending Kindle reading position…")
print("PASS: sends check and publish in one background step that returns this book's record only")

UIManager.show=saved_show
debug.setupvalue(plugin.sendPosition,session_index,saved_session)
lfs.attributes,crypto.fileHash=saved_attributes,saved_hash

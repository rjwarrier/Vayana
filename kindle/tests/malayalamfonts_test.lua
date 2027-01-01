-- Malayalam book fonts: exact files only, nothing left half saved, and removable.
local F=MalayalamFonts
local names={}
for _,font in ipairs(F.LIST)do
 names[#names+1]=font.name
 assert(font.url:find("^https://raw%.githubusercontent%.com/google/fonts/"..("%x"):rep(40).."/") or font.url:find("^https://gitlab%.com/smc/fonts/%l+/%-/raw/"..("%x"):rep(40).."/"),font.url)
 assert(#font.sha256==64 and font.bytes>100000,font.name)
end
assert(table.concat(names,",")=="Rachana,Meera,Manjari,Noto Serif Malayalam,Gayathri")
-- Vayana marks fonts from this folder as custom and lists them first.
assert(F.path("./fonts/vayana",F.LIST[4])=="./fonts/vayana/NotoSerifMalayalam-Regular.ttf")

local files,dirs={},{}
local old_open,old_rename,old_remove=io.open,os.rename,os.remove
local full
io.open=function(path,mode)
 assert(mode=="wb");files[path]=""
 return {write=function(self,data)if full then return nil end;files[path]=files[path]..data;return self end,close=function()return true end}
end
os.rename=function(a,b)files[b],files[a]=files[a],nil;return true end
os.remove=function(path)local had=files[path]~=nil;files[path]=nil;return had or nil end
local lfs={attributes=function(path)return files[path] and "file" or dirs[path] and "directory" or nil end,mkdir=function(path)dirs[path]=true end}
local font={name="Test Font",about="Plain",bytes=6,url="https://x/t.ttf",sha256="good"}
local body,code,limits,request={"abc","def"},200
local o={dir="./fonts/vayana",lfs=lfs,sha256=function(data)return data=="abcdef" and "good" or "bad" end,
 socketutil={set_timeout=function(_,block)limits=block end,reset_timeout=function()limits=nil end},
 https={request=function(r)
  request=r;assert(limits<=10,"A dead address would hold the download up")
  for _,chunk in ipairs(body)do local ok,err=r.sink(chunk);if not ok then return nil,err end end
  return 1,code
 end}}
local target="./fonts/vayana/TestFont-Regular.ttf"
local function count()local n=0;for _ in pairs(files)do n=n+1 end;return n end
assert(F.install(font,o).name=="Test Font" and files[target]=="abcdef" and count()==1 and F.installed(o.dir,font,lfs) and not limits)
assert(request.verify=="peer" and request.redirect==false and not request.headers.Authorization)
files={}
for _,case in ipairs({{{"abc"},200},{{"abcxyz"},200},{{"abcdef","g"},200},{{"abcdef"},404}})do
 body,code=case[1],case[2];assert(not pcall(F.install,font,o) and count()==0 and not limits,"A wrong file was kept")
end
body,code,full={"abcdef"},200,true
local ok,reason=pcall(F.install,font,o)
assert(not ok and reason:find("free space",1,true) and count()==0);full=nil

-- The list: install, then remove.
local stubs,kept={},{}
local function stub(name,value)stubs[#stubs+1]=name;kept[name]=package.loaded[name];package.loaded[name]=value end
local shown,restart,refreshed={},nil,0
local widget={new=function(_,x)return x end}
stub("ui/uimanager",{show=function(_,w)shown[#shown+1]=w end,close=function()end,event_handlers={Restart=true},askForRestart=function(_,text)restart=text end})
stub("ui/widget/menu",widget);stub("ui/widget/confirmbox",widget);stub("ui/network/manager",{willRerunWhenOnline=function()return false end})
stub("libs/libkoreader-lfs",lfs);stub("fontlist",{fontdir="./fonts"});stub("ssl.https",o.https);stub("socketutil",o.socketutil)
local style={font_face="Rachana"}
local vayana={settings={readSetting=function()return style end},setReadingStyle=function(_,_,value)style.font_face=value end,
 refreshSettingsValues=function()refreshed=refreshed+1 end,keepWifi=function()end,message=function(_,text)error(text)end,
 job=function(_,_,task,done,cleanup)local result=task();cleanup();done(result)end}
local rachana=F.LIST[1];local bytes=rachana.bytes;rachana.bytes=6
assert(F.count()=="None");F.open(vayana,function()return rachana.sha256 end)
assert(#shown[1].item_table==5 and shown[1].item_table[2].mandatory=="302 KB")
shown[1].item_table[1].callback();assert(shown[2].text:find("SIL Open Font License",1,true) and F.count()=="None","Downloaded without asking")
shown[2].ok_callback();assert(F.count()=="1 installed" and restart:find("Rachana is installed",1,true) and refreshed==1)
shown={};F.open(vayana,o.sha256);assert(shown[1].item_table[1].mandatory=="Installed")
shown[1].item_table[1].callback();assert(shown[2].ok_text=="Remove" and F.count()=="1 installed")
shown[2].ok_callback();assert(F.count()=="None" and style.font_face=="book" and restart:find("removed",1,true))
rachana.bytes=bytes
for _,name in ipairs(stubs)do package.loaded[name]=kept[name]end
io.open,os.rename,os.remove=old_open,old_rename,old_remove
print("PASS: Malayalam fonts are checked before they are saved, offered in Settings and removable")

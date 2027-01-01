-- Dictionary list and installer: open licences only, safe archives only, nothing left half installed.
local D=Dictionaries
for _,licence in ipairs({"GPLv3+","GPLv3+ and CC BY-SA 4.0","CC-BY-SA 2.5","GNU Public License","GNU/FDL","Public Domain",
 "Dual-licensed under CC-BY-SA 3.0 and GFDL","Open Data (ODbL)",
 "MIT, https://github.com/x/y","Creative Commons Attribution 3.0 Unported License","CeCILL-C"})do assert(D.isOpen(licence),licence)end
for _,licence in ipairs({"","Unknown/©Douglas Harper","http://www.dict.cc/","GPL? See http://example.com/","CC BY-NC 4.0",
 "CC BY-ND 4.0","http://example.com/GPL","jDictionary project",
 "Creative Commons Attribution-NonCommercial 3.0","Creative Commons Attribution-NoDerivs 3.0","Mitsubishi"})do assert(not D.isOpen(licence),licence)end
assert(not D.isOpen(nil))

local languages={getBCPLanguageTag=function(_,l)return ({eng="en",mal="ml"})[l] or l end,
 getLocalizedLanguage=function(_,l)return ({eng="English",mal="Malayalam"})[l] or l end}
local entries={{name="B",lang_in="eng",lang_out="mal",license="GPL",url="https://x/b.zip",entries=1},
 {name="A",lang_in="eng",lang_out="eng",license="GPL",url="https://x/a.zip",entries=1},
 {name="Plain web",lang_in="eng",lang_out="eng",license="GPL",url="http://x/a.zip",entries=1},
 {name="Closed",lang_in="mal",lang_out="eng",license="",url="https://x/c.zip",entries=1},
 {name="M",lang_in="mal",lang_out="eng",license="CC BY 4.0",url="https://x/m.zip",entries=1}}
local list=D.catalogue(entries,languages)
assert(#list==3 and list[1].ifo_lang=="en-ml" and entries[1].ifo_lang==nil and entries[1].from==nil,"KOReader's own list was changed")
local order,groups=D.byLanguage(list)
assert(table.concat(order,",")=="English,Malayalam" and groups.English[1].name=="A" and groups.English[2].name=="B")

-- A small file system and archive reader, in memory.
local files,dirs
local function reset()
 files={["/d/old/o.ifo"]="StarDict's dict ifo file\nversion=2.4.2\nbookname=Old\n"};dirs={["/d"]=true,["/d/old"]=true}
end
local lfs={attributes=function(p)return files[p] and "file" or dirs[p] and "directory" or nil end,
 dir=function(p)
  local names,seen={},{}
  for _,set in ipairs({files,dirs})do for path in pairs(set)do
   local name=path:sub(1,#p+1)==p.."/" and path:sub(#p+2):match("^[^/]+")
   if name and not seen[name] then seen[name]=true;names[#names+1]=name end
  end end
  local i=0;return function()i=i+1;return names[i]end
 end}
local function purge(p)
 for _,set in ipairs({files,dirs})do for path in pairs(set)do if path==p or path:sub(1,#p+1)==p.."/" then set[path]=nil end end end
end
local contents,available
local reader={new=function()
 return {open=function()return contents~=nil end,close=function()end,
  iterate=function()local i=0;return function()i=i+1;return contents[i]end end,
  extractToPath=function(_,key,to)
   for _,e in ipairs(contents)do if e.path==key then files[to]=e.data or "";local dir=to
    while dir:find("/") do dir=dir:match("^(.*)/");if dir~="" then dirs[dir]=true end end end end
   return true
  end}
end}
local old_rename=os.rename
os.rename=function(from,to)
 for _,set in ipairs({files,dirs})do
  local moved={}
  for path,data in pairs(set)do if path:sub(1,#from+1)==from.."/" then moved[path]=data end end
  for path,data in pairs(moved)do set[path]=nil;set[to..path:sub(#from+1)]=data end
 end
 dirs[from]=nil;dirs[to]=true;return true
end
local util={diskUsage=function()return {available=available}end,makePath=function(p)dirs[p]=true;return true end,
 getSafeFilename=function(s)return (s:gsub("[/:]","_"))end}
local function install()
 return D.install{archive="/x.zip",root="/d",tmp="/tmp",reader=reader,lfs=lfs,read=function(p)return files[p]end,util=util,ffiutil={purgeDir=purge}}
end
local function f(path,data,mode)return {path=path,data=data,size=data and #data or 1,mode=mode or "file"}end
local function ifo(name)return "StarDict's dict ifo file\nversion=2.4.2\nbookname="..name.."\r\nwordcount=1\n"end
local function good()return {f("w",nil,"directory"),f("w/w.ifo",ifo("My: Words")),f("w/w.idx","i"),f("w/w.dict.dz","d"),
 f("w/w.lua","evil"),f("w/res/a.png","p"),f("w/res/b.lua","evil"),f("w/readme.txt","t"),f("__MACOSX/w/._w.ifo","m")}end
reset();contents=good()
assert(install().names[1]=="My: Words")
assert(files["/d/My_ Words/w/w.ifo"] and files["/d/My_ Words/w/res/a.png"] and not files["/d/My_ Words/w/readme.txt"])
for path in pairs(files)do assert(not path:find("%.lua$"),"A script was unpacked: "..path)end
assert(#D.installed("/d",lfs,function(p)return files[p]end)==2)

local function refused(change,reason)
 reset();contents=good();available=nil;change(contents)
 local ok,why=pcall(install)
 assert(not ok and tostring(why):find(reason,1,true),"Expected '"..reason.."', got "..tostring(why))
 for path in pairs(files)do assert(path=="/d/old/o.ifo" or path:sub(1,5)=="/tmp/","Left behind: "..path)end
end
refused(function(c)c[#c+1]=f("../../settings/x.idx","x")end,"unsafe")
refused(function(c)c[#c+1]=f("/etc/x.idx","x")end,"unsafe")
refused(function(c)c[#c+1]=f("w/link.idx",nil,"link")end,"links")
refused(function(c)c[#c+1]=f("w/w.idx","again")end,"twice")
refused(function(c)table.remove(c,3)end,"incomplete")
refused(function(c)for i=#c,1,-1 do c[i]=nil end end,"No StarDict")
refused(function(c)c[2].data=ifo("Old")end,"already installed")
refused(function(c)c[2].data="not a dictionary"end,"not valid")
refused(function()available=D.RESERVE end,"free space")
refused(function()contents=nil end,"not an archive")
os.rename=old_rename

-- Vayana's own list: English to Indian languages, all open and all offered.
assert(#D.INDIAN==8 and #D.catalogue(D.INDIAN,languages)==8,"An Indian language dictionary is not offered")
for _,entry in ipairs(D.INDIAN)do assert(entry.entries>15000 and entry.lang_in=="eng" and entry.url:find("^https://github%.com/rjwarrier/Vayana/releases/download/dictionaries%-1/english%-[%l%-]+%.tar%.gz$"),entry.name)end
-- Moved downloads: only that project's newest-release address changes, and only in the copy.
local moved={{name="W",lang_in="mal",lang_out="eng",license="GPLv3+",url="https://github.com/xxyzz/wiktionary_stardict/releases/latest/download/ml-en.tar.zst"},
 {name="K",lang_in="eng",lang_out="eng",license="GPLv3+",url="https://github.com/koreader/x/releases/latest/download/en-en.zip"}}
local repaired=D.catalogue(moved,languages)
assert(repaired[1].url=="https://github.com/xxyzz/wiktionary_stardict/releases/download/20261128/ml-en.tar.zst" and repaired[2].url==moved[2].url)
assert(moved[1].url:find("/latest/",1,true),"KOReader's own list was changed")

-- Fonts that come with a dictionary go ahead of FreeSans, once, and never past the 15 KOReader can use.
files={["/d/A/vayana-font.ttf"]="f",["/d/B/b.ifo"]="i"};dirs={["/d"]=true,["/d/A"]=true,["/d/B"]=true}
local paths=D.fonts("/d",lfs)
assert(#paths==1 and paths[1]=="/d/A/vayana-font.ttf" and #D.fonts("/none",{dir=function()error("no folder")end})==0)
local fonts={fallbacks={"NotoSans-Regular.ttf","nerdfonts/symbols.ttf","freefont/FreeSans.ttf","freefont/FreeSerif.ttf"},faces={a={fallbacks={1}}}}
assert(D.useFonts(fonts,paths) and fonts.fallbacks[3]==paths[1] and fonts.fallbacks[4]=="freefont/FreeSans.ttf" and fonts.faces.a.fallbacks==nil)
assert(not D.useFonts(fonts,paths) and #fonts.fallbacks==5,"A font was added twice")
assert(not D.useFonts(fonts,{"data/dict/x/vayana-font.ttf"}),"KOReader would look for this font in its own folder")
for i=1,20 do D.useFonts(fonts,{"./data/"..i.."/vayana-font.ttf"})end
assert(#fonts.fallbacks==15)

-- The list of Indian languages: says what is installed, asks before installing, then hands the entry to KOReader.
do
 local stubs,kept={},{}
 local function stub(name,value)stubs[#stubs+1]=name;kept[name]=package.loaded[name];package.loaded[name]=value end
 local shown,said,downloaded={}
 local widget={new=function(_,o)return o end}
 stub("ui/uimanager",{show=function(_,w)shown[#shown+1]=w end,close=function()end})
 stub("ui/widget/menu",widget);stub("ui/widget/confirmbox",widget);stub("ui/data/isolanguage",languages)
 stub("ui/network/manager",{willRerunWhenOnline=function()return false end});stub("libs/libkoreader-lfs",lfs)
 files={};dirs={["/d"]=true}
 local vayana={ui={dictionary={data_dir="/d",downloadDictionary=function(_,entry)downloaded=entry end}},keepWifi=function()end,message=function(_,text)said=text end}
 D.indian(vayana)
 local malayalam
 for _,item in ipairs(shown[1].item_table)do if item.text=="English to Malayalam · Olam" then malayalam=item end end
 assert(shown[1].item_table[4].text=="English to Malayalam · E.K. Kurup" and shown[1].item_table[4].mandatory=="16,952 words")
 assert(#shown[1].item_table==8 and malayalam.mandatory=="59,074 words")
 malayalam.callback()
 assert(shown[2].text:find("ODbL",1,true) and not downloaded,"Installed without asking")
 shown[2].ok_callback()
 assert(downloaded.name=="English-Malayalam (Olam)" and downloaded.ifo_lang=="en-ml" and downloaded.url:find("english-malayalam.tar.gz",1,true))
 local old_listed=D.installed;D.installed=function()return {{name="English-Malayalam (Olam)",ifo="/d/m/m.ifo"}}end
 shown={};D.indian(vayana)
 for _,item in ipairs(shown[1].item_table)do if item.text:find("Olam",1,true) then assert(item.mandatory=="Installed");item.callback()end end
 assert(shown[1].item_table[4].mandatory=="16,952 words","Olam also counted as E.K. Kurup's")
 assert(#shown==1 and said:find("already installed",1,true))
 D.installed=old_listed
 for _,name in ipairs(stubs)do package.loaded[name]=kept[name]end
end

-- Removing: the dictionary's own folder, only its files when the folder is shared, never anything outside.
local a,b={name="A",ifo="/d/a/x/a.ifo"},{name="B",ifo="/d/a/b.ifo"}
assert(D.removal("/d",a,{a}).folder=="/d/a")
local shared=D.removal("/d",a,{a,b});assert(not shared.folder and shared.files[1]=="/d/a/x/a.ifo")
assert(D.removal("/d",{ifo="/d/loose.ifo"},{}).files[1]=="/d/loose.ifo")
assert(D.removal("/d",{ifo="/other/a.ifo"},{})==nil and D.removal("/d",{ifo="/d/../s/a.ifo"},{})==nil and D.removal("/d",{ifo="/dx/a.ifo"},{})==nil)
print("PASS: dictionary list keeps open licences; installs refuse unsafe, incomplete, duplicate and oversized archives and scripts")

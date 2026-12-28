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

-- Removing: the dictionary's own folder, only its files when the folder is shared, never anything outside.
local a,b={name="A",ifo="/d/a/x/a.ifo"},{name="B",ifo="/d/a/b.ifo"}
assert(D.removal("/d",a,{a}).folder=="/d/a")
local shared=D.removal("/d",a,{a,b});assert(not shared.folder and shared.files[1]=="/d/a/x/a.ifo")
assert(D.removal("/d",{ifo="/d/loose.ifo"},{}).files[1]=="/d/loose.ifo")
assert(D.removal("/d",{ifo="/other/a.ifo"},{})==nil and D.removal("/d",{ifo="/d/../s/a.ifo"},{})==nil and D.removal("/d",{ifo="/dx/a.ifo"},{})==nil)
print("PASS: dictionary list keeps open licences; installs refuse unsafe, incomplete, duplicate and oversized archives and scripts")

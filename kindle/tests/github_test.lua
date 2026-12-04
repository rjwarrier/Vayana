local count = 0
local function test(name, fn)
    local ok, reason = pcall(fn)
    if not ok then error(name .. ": " .. tostring(reason)) end
    count = count + 1
end
local function client()
    return GitHub.new({owner="reader",repository="library",branch="main",token="fixture-token"},Protocol,function(s)return s end)
end
test("HTTPS authentication policy", function()
    MockResponseCode=200;MockResponseBody="hello"
    assert(client():request("GET","git/ref/heads/main",nil,100)=="hello")
    assert(LastRequest.url=="https://api.github.com/repos/reader/library/git/ref/heads/main")
    assert(LastRequest.verify=="peer" and LastRequest.cafile=="data/ca-bundle.crt")
    assert(LastRequest.redirect==false and LastRequest.headers.Authorization=="Bearer fixture-token")
end)
test("response bound", function()
    MockResponseCode=200;MockResponseBody="too big"
    local ok,reason=pcall(function() client():request("GET","unused",nil,1) end)
    assert(not ok and tostring(reason):find("exceeds",1,true))
end)
test("only a rejected ref update is a sync race", function()
    MockResponseCode=422;MockResponseBody="{}"
    local ok,reason=pcall(function()client():request("PATCH","git/refs/heads/main",{sha="x"},100)end)
    assert(not ok and reason=="SYNC_RACE")
    ok,reason=pcall(function()client():request("POST","git/trees",{tree={}},100)end)
    assert(not ok and reason~="SYNC_RACE" and tostring(reason):find("HTTP 422",1,true),"Tree validation error was retried as a race")
    MockResponseCode=200
end)
test("no error-body credential echo", function()
    MockResponseCode=403;MockResponseBody="secret-response-do-not-echo"
    local ok,reason=pcall(function() client():request("GET","unused",nil,100) end)
    assert(not ok and not tostring(reason):find(MockResponseBody,1,true))
    MockResponseCode=200
end)
local function state()
    return {commit=string.rep("a",40),manifest={formatVersion=1,sliceVersion=2,
        future="preserved",settings={theme="dark"},appBuild={versionCode=7},slices={
        books="vayana/snapshot-slices/1/books.zip",annotations="vayana/snapshot-slices/1/annotations.zip"}}}
end
local function book()
    return {syncId="book",fileHash=string.rep("b",64),lastReadAt=10,updatedAt=30,totalReadingSeconds=600}
end
local old_time=os.time
os.time=function()return 2000.5 end
test("atomic two-file commit preserves unrelated tree", function()
    local c,s,calls=client(),state(),{}
    function c:api(method,endpoint,body)
        calls[#calls+1]={method=method,endpoint=endpoint,body=body}
        if endpoint=="git/commits/"..s.commit then return {tree={sha=string.rep("c",40)}} end
        return {sha=string.rep("d",40)}
    end
    assert(c:publishPosition(s,book(),"epubcfi(/6/2!/4/2/1:0)",.4,10)==2000500)
    -- Contents are inlined in the tree: no separate blob requests.
    assert(#calls==4 and calls[1].endpoint=="git/commits/"..s.commit)
    assert(calls[2].endpoint=="git/trees" and calls[2].body.base_tree==string.rep("c",40) and #calls[2].body.tree==2)
    assert(calls[2].body.tree[1].path=="vayana/snapshot-slices/2000500/reading-progress.json")
    assert(calls[2].body.tree[1].content=="encoded" and calls[2].body.tree[1].sha==nil)
    assert(calls[3].body.parents[1]==s.commit)
    assert(calls[4].method=="PATCH" and calls[4].endpoint=="git/refs/heads/main" and calls[4].body.force==false)
    assert(s.manifest.future=="preserved" and s.manifest.settings.theme=="dark")
    assert(s.manifest.deviceLabel=="Kindle (KOReader)")
    assert(s.manifest.slices.annotations=="vayana/snapshot-slices/1/annotations.zip" and s.manifest.appBuild==nil)
end)
test("newer remote position blocks all writes", function()
    local c=client();function c:api()error("Unexpected GitHub write")end
    local ok,reason=pcall(function()c:publishPosition(state(),book(),"cfi",.2,9)end)
    assert(not ok and reason=="REMOTE_POSITION_CHANGED")
end)
test("legacy manifest blocks writes", function()
    local c,s=client(),state();s.manifest.sliceVersion=1
    function c:api()error("Unexpected GitHub write")end
    assert(not pcall(function()c:publishPosition(s,book(),"cfi",.2,10)end))
end)
test("clock skew blocks writes", function()
    local c,b=client(),book();b.lastReadAt=3000000
    function c:api()error("Unexpected GitHub write")end
    assert(not pcall(function()c:publishPosition(state(),b,"cfi",.2,3000000)end))
end)
test("concurrent writer never causes forced ref update", function()
    local c,s=client(),state()
    function c:api(method,endpoint,body)
        if endpoint=="git/commits/"..s.commit then return {tree={sha=string.rep("c",40)}} end
        if method=="PATCH" then assert(body.force==false);error("SYNC_RACE",0) end
        return {sha=string.rep("d",40)}
    end
    local ok,reason=pcall(function()c:publishPosition(s,book(),"cfi",.2,10)end)
    assert(not ok and reason=="SYNC_RACE")
end)
test("custom Kindle identity published",function()
    local c,s=client(),state()
    function c:api(method,endpoint,body)
        if endpoint=="git/commits/"..s.commit then return {tree={sha=string.rep("c",40)}} end
        return {sha=string.rep("d",40)}
    end
    c:publishPosition(s,book(),"epubcfi(/6/2!/4/2/1:0)",.4,10,"  My Paperwhite ")
    assert(s.manifest.deviceLabel=="My Paperwhite")
    assert(s.manifest.settings.theme=="dark")
end)
test("invalid identity blocks publication",function()
    local c=client();function c:api()error("Unexpected GitHub write")end
    local ok,reason=pcall(function()c:publishPosition(state(),book(),"cfi",.4,10,"")end)
    assert(not ok and tostring(reason):find("device name",1,true))
end)
test("write-once slices are served from cache; the manifest is keyed by commit", function()
    local store,kept={},nil
    local cache={read=function(key)return store[key]end,write=function(key,text)store[key]=text end,keep=function(keys)kept=keys end}
    local c=GitHub.new({owner="reader",repository="library",branch="main",token="fixture-token"},Protocol,function(s)return s end,cache)
    local fetched={}
    local json=require("json");local decode=json.decode
    json.decode=function(text)
        if text=="not json" then error("invalid")end
        if text=="manifest" then return {formatVersion=1,sliceVersion=2,slices={books="vayana/snapshot-slices/9/books.zip"}}end
        return {formatVersion=1,books={}}
    end
    function c:read(path)fetched[#fetched+1]=path;return "{}" end
    assert(c:document("vayana/snapshot-slices/1/books.zip",string.rep("a",40)))
    assert(c:document("vayana/snapshot-slices/1/books.zip",string.rep("b",40)))
    assert(#fetched==1 and store["vayana/snapshot-slices/1/books.zip"]=="{}")
    c:document("vayana/snapshot-latest.json",string.rep("a",40))
    c:document("vayana/snapshot-latest.json",string.rep("b",40))
    assert(#fetched==3 and store["vayana/snapshot-latest.json@"..string.rep("a",40)])
    store["vayana/snapshot-slices/2/books.zip"]="not json"
    c:document("vayana/snapshot-slices/2/books.zip",string.rep("a",40))
    assert(#fetched==4,"A corrupt cache entry was trusted")
    function c:api()return {object={sha=string.rep("e",40)}}end
    function c:read(path)return path=="vayana/snapshot-latest.json" and "manifest" or "books" end
    c:snapshot()
    json.decode=decode
    assert(kept["vayana/snapshot-latest.json@"..string.rep("e",40)] and kept["vayana/snapshot-slices/9/books.zip"])
    assert(not kept["vayana/snapshot-slices/1/books.zip"],"Unreferenced slices were kept")
end)
test("sync races retry against a fresh snapshot, conflicts do not", function()
    local c,snapshots,attempts=client(),0,0
    function c:snapshot()snapshots=snapshots+1;return {commit="fresh"..snapshots}end
    local result=c:retrying({commit="old"},function(state)
        attempts=attempts+1
        if attempts<3 then error("SYNC_RACE",0)end
        return state.commit
    end)
    assert(result=="fresh2" and snapshots==2)
    attempts=0
    local ok,reason=pcall(c.retrying,c,{commit="old"},function()attempts=attempts+1;error("REMOTE_POSITION_CHANGED",0)end)
    assert(not ok and reason=="REMOTE_POSITION_CHANGED" and attempts==1)
    ok,reason=pcall(c.retrying,c,{},function()error("SYNC_RACE",0)end)
    assert(not ok and reason=="SYNC_RACE","Endless retry on a busy branch")
end)
test("findBook rejects a replaced source", function()
    local state={library={{syncId="a",fileHash="h",fileAsset={sha256="s"}}}}
    assert(GitHub.findBook(state,"a","h","s"))
    assert(not pcall(GitHub.findBook,state,"a","h","other"))
    assert(not pcall(GitHub.findBook,state,"missing","h","s"))
end)
os.time=old_time
print("PASS: "..count.." transport and publication tests")

-- Exercise the on-device self-check flow with LuaSocket's real two-result MIME API contract.
-- This checks Lua/IO integration; native cryptography is still tested on the Kindle itself.
local original_io, original_remove = io, os.remove
local original_json, original_mime, original_cre = package.loaded.json, package.loaded.mime, package.loaded["document/credocument"]
local files, writes = {}, 0
local expected_hash=string.rep("b",64)
local fixture={password="fixture-password",setup="encoded-setup",zip="encoded-zip",book="encoded-book",
    bookId="fixture_asset_id_1234",bookSize=1234,bookSha256=expected_hash}
local setup={format="vayana.github-sync-settings",formatVersion=1,settings={
    ["sync.github_owner"]="reader",["sync.github_repository"]="library",["sync.github_token"]="fixture-token"}}
package.loaded.json={decode=function(value)
    if value=="fixtures-json" then return fixture end
    if value=="setup-json" then return setup end
    if value=="books-json" then return {formatVersion=1,books={}} end
    error("Unexpected JSON fixture")
end}
package.loaded.mime={unb64=function(value)
    local decoded=({["encoded-setup"]="setup",["encoded-zip"]="archive",["encoded-book"]="encrypted-book"})[value]
    return decoded,nil -- The second value caused the reported native file:write error.
end}
package.loaded["document/credocument"]={getPageEPubCFI=function()end,getEPubCFI=function()end}
io={open=function(path,mode)
    if path=="plugin/fixtures.json" then return {read=function()return "fixtures-json" end,close=function()end} end
    if path=="common/ssl/https.lua" then return {read=function()return "checkhostname" end,close=function()end} end
    if mode=="wb" then
        files[path]=""
        return {write=function(_, ...)
            for i=1,select("#",...) do
                local value=select(i,...)
                assert(type(value)=="string", "file:write received a non-string argument")
                files[path]=files[path]..value
            end
            writes=writes+1
            return true
        end,close=function()end}
    end
    if files[path] then return {read=function()return files[path] end,close=function()end} end
end}
os.remove=function(path)files[path]=nil;return true end
local random_counter=0
local crypto={randomId=function()random_counter=random_counter+1;return string.format("%032x",random_counter)end,sha256=function()return "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" end,
    decrypt=function(data,password,aad)
        assert(data=="setup" and password==fixture.password and aad=="vayana.github-sync-settings.v1")
        return "setup-json"
    end,
    decryptFile=function(source,destination,password,aad,size,hash)
        assert(files[source]=="encrypted-book")
        if hash~=expected_hash then files[destination]=nil;error("Wrong hash") end
        files[destination]="plain-fixture"
    end,
    fileHash=function(path)assert(files[path]=="plain-fixture");return expected_hash end}
local zip={unpack=function(data,maximum)assert(data=="archive" and maximum>1);return "books-json" end}
local ok,report=pcall(RunSelfTest,"plugin","cache",crypto,zip,Protocol,CFI)
io,os.remove=original_io,original_remove
package.loaded.json,package.loaded.mime,package.loaded["document/credocument"]=original_json,original_mime,original_cre
assert(ok,report)
assert(type(report)=="string" and report:find("checks passed",1,true) and writes==1)
assert(next(files)==nil,"Self-check temporary files were retained")
print("PASS: complete self-check flow with two-result MIME decoder")

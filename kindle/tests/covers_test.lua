local function book(size)
 return {coverAsset={id="fixture_asset_id_1234",sha256=string.rep("a",64),sizeBytes=size or 1024}}
end
assert(Covers.reference(book(),Protocol) and Covers.path("covers",book(),Protocol)=="covers/"..string.rep("a",64)..".png")
assert(not Covers.reference({},Protocol) and not Covers.reference(book(Covers.MAX_BYTES+1),Protocol))
local invalid=book();invalid.coverAsset.sha256="../invalid";assert(not Covers.path("covers",invalid,Protocol))
-- Large copies for the book page sit beside the thumbnails; only the newest are kept.
assert(Covers.largePath("covers",book(),Protocol)=="covers/"..string.rep("a",64)..".large.png")
assert(not Covers.largePath("covers",invalid,Protocol))
local stale=Covers.staleLarge({{name="a.large.png",modified=3},{name="b.large.png",modified=1},{name="c.png",modified=0},
 {name="d.large.png",modified=2}},2)
assert(#stale==1 and stale[1]=="b.large.png",table.concat(stale,","))
local old_remove,old_rename=os.remove,os.rename
local old_render=package.loaded["ui/renderimage"]
local removed,downloaded,decrypted,freed={}
os.remove=function(path)removed[path]=true;return true end
local renamed
os.rename=function(from,to)renamed={from,to};return true end
local fail=false
package.loaded["ui/renderimage"]={renderImageFile=function(_,path,frames,width,height)
 assert(path:match("plain.part$") and frames==false and width==160 and height==240)
 if fail then error("Unsupported image")end
 return {writeToFile=function(_,path,format)assert(path:match(".tmp$") and format=="png");return true end,
 free=function()freed=true end}
end}
local client={config={passphrase="dummy-password"},download=function(_,asset,commit,path,limit)
 assert(commit=="fixture-commit" and limit==asset.sizeBytes+53);downloaded=path
end}
local crypto={decryptFile=function(source,destination,password,aad,size,sha)
 assert(source==downloaded and password=="dummy-password" and aad:match("^vayana.asset.v1:") and size==1024 and sha==string.rep("a",64))
 decrypted=true
end}
assert(Covers.fetch(book(),"fixture-commit","covers",client,crypto,Protocol))
assert(decrypted and freed and renamed[2]==Covers.path("covers",book(),Protocol))
assert(removed[downloaded] and removed[downloaded:gsub("encrypted.part$","plain.part")])
fail=true;renamed=nil
assert(not Covers.fetch(book(),"fixture-commit","covers",client,crypto,Protocol) and renamed==nil)
os.remove,os.rename=old_remove,old_rename
package.loaded["ui/renderimage"]=old_render
print("PASS: cover limits, verified decrypt, bounded thumbnail rendering and failure cleanup")

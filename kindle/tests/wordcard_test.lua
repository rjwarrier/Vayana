-- The word card over KOReader's lookup: when it is used, what each way of closing does, and the fallback.
local plugin=LoadMain()
local ui=require("ui/uimanager")
local old_show,old_in,old_util=ui.show,ui.scheduleIn,package.loaded.util
local shown,later
ui.show=function(_,w)shown=w end;ui.scheduleIn=function(_,_,fn)later=fn end
package.loaded.util={htmlEntitiesToUtf8=function(s)return s end}
local data,log={},{}
local model,fail,binding
binding={syncId="b"}
local full=0
local dictionary={showDict=function(module,word,results,_,_,after)full=full+1;log[#log+1]="full:"..word;assert(module and results);return after end,
 dismissLookupInfo=function()log[#log+1]="dismiss"end}
local highlight={getClearId=function()return 7 end,clear=function(_,id)log[#log+1]="clear:"..tostring(id)end,saveHighlight=function()log[#log+1]="save"end}
local c=setmetatable({settings={readSetting=function(_,k,d)if data[k]==nil then return d end;return data[k]end,
 saveSetting=function(_,k,v)data[k]=v end,flush=function()end},ui={dictionary=dictionary,handleEvent=function(_,e)log[#log+1]=e[1]..":"..e[2]end},
 currentBinding=function()return binding end,
 redesign_class={wordCard=function(m)if fail then error("cannot draw")end;model=m;return {card=true}end}},{__index=plugin})
c:installWordCard();local wrapped=dictionary.showDict;c:installWordCard()
assert(dictionary.showDict==wrapped,"The lookup was wrapped twice")
local results={{word="solemn",dict="D",definition="Serious."},{word="solemn",dict="E",definition="Grave."}}
local closed=0
local function look(r)log,shown,model,later={},nil,nil,nil;dictionary:showDict("solemn",r or results,{},nil,function()closed=closed+1 end)end
-- No selection on the page (vocabulary builder, nested lookups): KOReader's window.
look();assert(full==1 and not shown)
dictionary.highlight=highlight
look();assert(full==1 and shown.card and #model.pages==2 and model.pages[2].text=="Grave." and log[1]=="dismiss")
model.close_callback();assert(closed==1 and #log==1,"The selection was cleared at once")
later();assert(log[2]=="clear:7")
look();model.on_highlight();assert(table.concat(log,",")=="dismiss,save,clear:nil" and closed==2,table.concat(log,","))
look();model.on_wikipedia();assert(log[2]=="LookupWikipedia:solemn" and closed==2,"Wikipedia closed the lookup")
look();model.on_full();assert(full==2 and closed==2 and log[2]=="full:solemn","Full entry must leave the clean-up to KOReader")
-- Any book, Vayana's or not. Switched off, cancelled, or a card that cannot be drawn: KOReader's window.
binding=nil;look();assert(full==2 and shown.card,"Other books keep the old window");model.on_full();binding={}
c:toggleWordCard();look();assert(full==4 and data.simple_word_lookup==false);c:toggleWordCard()
look({{word="x"},lookup_cancelled=true});assert(full==5)
fail=true;look();assert(full==6 and not shown and #log==1,"A failed card must open KOReader's window once");fail=false
local rows=c:settingsRows("reading")
assert(rows[6].label=="Dictionaries" and rows[6].value()=="None" and rows[7].kind=="toggle" and rows[7].value()=="On")
ui.show,ui.scheduleIn,package.loaded.util=old_show,old_in,old_util
print("PASS: word card replaces KOReader's window for page selections in every book, tidies the selection and falls back when it cannot be drawn")

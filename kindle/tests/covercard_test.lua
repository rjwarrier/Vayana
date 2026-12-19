local names={"ui/widget/imagewidget","ui/widget/textboxwidget","ui/widget/horizontalgroup",
 "ui/widget/container/centercontainer","ui/widget/horizontalspan"}
local originals={}
for _,name in ipairs(names)do
 originals[name]=package.loaded[name]
 package.loaded[name]={new=function(_,args)
  args.getSize=function()return {w=args.width,h=args.height}end
  args.free=function()end
  return args
 end}
end
local card=LoadCoverCard()
local freed=false
local button={label_container={dimen={w=400}},label_widget={free=function()freed=true end}}
assert(card.apply(button,"fixture.png","Book title","grid") and freed)
local group=button.label_container[1]
assert(group[1][1].file=="fixture.png" and group[1][1].scale_factor==0)
assert(group[3].text=="Book title" and group[3].width>0 and button.label_widget==group[3])
local multiline={label_container={dimen={w=400,h=80}},label_widget={free=function()end}}
assert(card.applyText(multiline,"TODAY\n20 min",21,true))
assert(multiline.label_widget.text=="TODAY\n20 min" and multiline.label_widget.height==80
 and multiline.label_widget.alignment=="center" and multiline.label_widget.bold)
for _,name in ipairs(names)do package.loaded[name]=originals[name]end
print("PASS: native card composition preserves button geometry and adds aspect-fit cover with title")
